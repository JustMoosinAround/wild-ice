"""Wind on big lakes and slow-freezing slush: replay the ice model with and without them.
Walled off: nothing in the daily run reads this folder.

    python -m reference.wind.replay fetch [weather.json.gz]     # needs Open-Meteo
    python -m reference.wind.replay compare [weather.json.gz]   # offline, writes REPORT.md

`fetch` saves the weather for cases.yaml (as the daily run sees it: archive weather, wet
snow, measured snow) and this season's raw weather for every catalog cell (archive, with
the last two weeks from the forecast model; wet snow is applied when replaying, measured
snow is not). `compare` replays three versions of the model on it:

- Dec 29: the model on main before this change (slush freezes at once, no wind rule)
- slush: slush freezes only as fast as the day's cold allows
- fix: config.yaml as it is (slush and wind)

Big-lake measured ice comes from reference/measured/weather.json.
"""
from __future__ import annotations

import gzip
import json
import sys
from dataclasses import replace
from datetime import date
from pathlib import Path

import yaml

from wildice.config import Config, load_config
from wildice.icemodel import IceRun
from wildice.models import DayWeather
from wildice.weather import wet_snow

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
WEATHER = HERE / "weather.json.gz"
REPORT = HERE / "REPORT.md"
IN = 2.54


def lakes() -> dict[str, dict]:
    data = json.loads((ROOT / "site" / "data" / "lakes.geojson").read_text(encoding="utf-8"))
    return {f["properties"]["id"]: f["properties"] for f in data["features"]}


def _rows(wx: list[DayWeather]) -> list[list]:
    return [[d.day.isoformat(), d.t_min, d.t_max, d.t_mean, d.snowfall_cm, d.rain_mm, d.gust_kmh] for d in wx]


def _days(rows: list[list]) -> list[DayWeather]:
    return [DayWeather(date.fromisoformat(r[0]), *r[1:]) for r in rows]


def _when(value) -> date:
    return value if isinstance(value, date) else date.fromisoformat(str(value))


def fetch(out: Path) -> None:
    from wildice.backtest import season_weather
    from wildice.catalog import load_catalog
    from wildice.weather import cell_of, cell_points, fetch_daily, make_session, season_start

    cfg = load_config(ROOT / "config.yaml")
    lake_list = load_catalog(ROOT / "site" / "data" / "lakes.geojson")
    by_id = {l.id: l for l in lake_list}
    points = cell_points(lake_list)
    session = make_session()
    snow_cache: dict = {}
    doc = yaml.safe_load((HERE / "cases.yaml").read_text(encoding="utf-8"))
    saved: dict = {"cases": {}, "season": {}, "season_cells": {}}
    wanted = [(c["lake_id"], _when(c["day"])) for c in doc["cases"]]
    wanted += [(lid, _when(end)) for lid in doc["seasons"]["lakes"] for end in doc["seasons"]["ends"]]
    for lid, day in wanted:
        lake = by_id.get(lid)
        if lake is None:
            print(f"{lid}: not in the catalog")
            continue
        try:
            saved["cases"][f"{lid}|{day}"] = _rows(season_weather(lake, min(day, date.today()), cfg,
                                                                  session, points, snow_cache))
        except Exception as exc:  # one bad case shouldn't lose the rest
            print(f"{lid} {day}: {exc}")
    today = date.today()
    start = season_start(today, cfg)
    cells = sorted({cell_of(l.lat, l.lon) for l in lake_list})
    archive = fetch_daily(cells, start, today, session, archive=True, points=points, pause_s=2)
    recent = fetch_daily(cells, start, today, session, archive=False, points=points, pause_s=2)
    for cell in cells:
        merged = {d.day: d for d in archive.get(cell, [])}
        merged.update({d.day: d for d in recent.get(cell, [])})
        saved["season"][f"{cell[0]},{cell[1]}"] = _rows([merged[k] for k in sorted(merged)])
    saved["season_cells"] = {l.id: f"{c[0]},{c[1]}" for l in lake_list for c in [cell_of(l.lat, l.lon)]}
    with gzip.open(out, "wt", encoding="utf-8") as f:
        json.dump(saved, f, separators=(",", ":"))
    print(f"saved {len(saved['cases'])} cases and {len(saved['season'])} cells to {out}")


def variants(cfg: Config) -> dict[str, Config]:
    off = replace(cfg.ice, wind_acres=0.0)
    return {"Dec 29": replace(cfg, ice=replace(off, snow_ice_rate=False)),
            "slush": replace(cfg, ice=off),
            "fix": cfg}


def replay(wx: list[DayWeather], cfg: Config, lake: dict, trace: list | None = None) -> IceRun:
    run = IceRun(cfg, area_acres=lake["area_acres"], depth_m=lake.get("depth_m"))
    for d in wx:
        run.step(d)
        if trace is not None:
            trace.append((d, run.thickness, run.freeze_up))
    return run


def _cm(x: float) -> str:
    return f"{x / IN:.0f} in" if x > 0 else "none"


def compare(weather: Path) -> str:
    cfg = load_config(ROOT / "config.yaml")
    vs = variants(cfg)
    names = list(vs)
    lk = lakes()
    with gzip.open(weather, "rt", encoding="utf-8") as f:
        saved = json.load(f)
    wet = lambda rows: wet_snow(_days(rows), cfg.snow.wet_snow_max_c, cfg.snow.wet_snow_cm_per_mm)
    out = ["# Wind on big lakes and slow-freezing slush", "",
           "> Written by `python -m reference.wind.replay compare`. Walled off: nothing in the daily run reads this.",
           "", f"Versions: **Dec 29** = main before this change; **slush** = slush freezes only as fast as the "
           f"cold allows; **fix** = slush and the wind rule (lakes of {cfg.ice.wind_acres:,.0f}+ acres: no catch "
           f"in gusts of {cfg.ice.wind_catch_gust_kmh:.0f}+ km/h, ice under {cfg.ice.wind_break_cm:.0f} cm breaks "
           f"up in gusts of {cfg.ice.wind_break_gust_kmh:.0f}+ km/h).", ""]

    # 1. what people saw
    doc = yaml.safe_load((HERE / "cases.yaml").read_text(encoding="utf-8"))
    out += ["---", "", "## What people saw", "", "| day | lake | seen | " + " | ".join(names) + " |",
            "|---|---|---|" + "---|" * len(names)]
    for c in doc["cases"]:
        key = f"{c['lake_id']}|{_when(c['day'])}"
        if key not in saved["cases"]:
            continue
        lake = lk[c["lake_id"]]
        wx = _days(saved["cases"][key])
        cells = [_cm(replay(wx, v, lake).thickness) for v in vs.values()]
        out.append(f"| {c['day']} | {lake['name']} | {c['expect']} | " + " | ".join(cells) + " |")

    # 2. measured ice on the big lakes
    measured = json.loads((ROOT / "reference" / "measured" / "weather.json").read_text(encoding="utf-8"))
    obs = yaml.safe_load((ROOT / "reference" / "measured" / "observations.yaml").read_text(encoding="utf-8"))
    obs = obs["observations"] if isinstance(obs, dict) else obs
    got: dict[str, list[float]] = {}
    for r in obs:
        got.setdefault(f"{r['lake_id']}|{_when(r['day'])}", []).append(r["thickness_cm"])
    out += ["", "## Measured ice on lakes of 800+ acres", "",
            "| day | lake | measured | " + " | ".join(names) + " |", "|---|---|---|" + "---|" * len(names)]
    for key, rows in measured.items():
        lid, day = key.split("|")
        lake = lk.get(lid)
        if lake is None or lake["area_acres"] < 800 or key not in got:
            continue
        m = sum(got[key]) / len(got[key])
        cells = [f"{replay(_days(rows), v, lake).thickness / IN:.1f} in" for v in vs.values()]
        out.append(f"| {day} | {lake['name'] or lid} | {m / IN:.1f} in | " + " | ".join(cells) + " |")

    # 3. freeze-up in past seasons
    out += ["", "## First catch in past seasons", "", "| lake | season | " + " | ".join(names) + " |",
            "|---|---|" + "---|" * len(names)]
    for lid in doc["seasons"]["lakes"]:
        for end in doc["seasons"]["ends"]:
            key = f"{lid}|{_when(end)}"
            if key not in saved["cases"]:
                continue
            lake = lk[lid]
            wx = _days(saved["cases"][key])
            cells = []
            for v in vs.values():
                trace: list = []
                replay(wx, v, lake, trace)
                first = next((fu for _, _, fu in trace if fu is not None), None)
                breaks = sum(1 for (a, b) in zip(trace, trace[1:]) if a[2] is not None and b[2] is None)
                cells.append((first.strftime("%b %d") if first else "never") + (f" ({breaks} breakup{'s' if breaks > 1 else ''})" if breaks else ""))
            out.append(f"| {lake['name']} | {_when(end).year - 1}-{_when(end).year % 100:02d} | " + " | ".join(cells) + " |")

    # 4. this season, every lake
    cell_of = saved["season_cells"]
    now: dict[str, list[float]] = {}
    last = None
    for lid, lake in lk.items():
        rows = saved["season"].get(cell_of.get(lid, ""))
        if not rows:
            continue
        wx = wet(rows)
        last = wx[-1].day
        now[lid] = [replay(wx, v, lake).thickness for v in vs.values()]
    out += ["", f"## Every lake this season, ice on {last}", ""]
    for i, name in enumerate(names[1:], 1):
        thinner = [l for l, t in now.items() if t[i] < t[0] - 5]
        gone = [l for l, t in now.items() if t[0] > 0 and t[i] == 0]
        out.append(f"- **{name}:** {len(thinner)} of {len(now)} lakes 2+ in thinner than Dec 29, "
                   f"{len(gone)} with no ice at all")
    out += ["", "Biggest changes (fix vs Dec 29):", "", "| lake | acres | Dec 29 | slush | fix |", "|---|---|---|---|---|"]
    for lid, t in sorted(now.items(), key=lambda kv: kv[1][-1] - kv[1][0])[:40]:
        lake = lk[lid]
        out.append(f"| {lake['name'] or lid} | {lake['area_acres']:,.0f} | " + " | ".join(_cm(x) for x in t) + " |")

    # 5. Portage day by day
    rows = saved["season"].get(cell_of.get("r21378422", ""))
    if rows:
        wx = wet(rows)[-40:]
        full = wet(rows)
        traces = []
        for v in vs.values():
            tr: list = []
            replay(full, v, lk["r21378422"], tr)
            traces.append(tr[-40:])
        out += ["", "## Portage Lake day by day", "",
                "| day | mean C | gust km/h | snow cm | rain mm | " + " | ".join(names) + " |",
                "|---|---|---|---|---|" + "---|" * len(names)]
        for k, d in enumerate(wx):
            out.append(f"| {d.day} | {d.t_mean:+.1f} | {d.gust_kmh:.0f} | {d.snowfall_cm:.1f} | {d.rain_mm:.1f} | "
                       + " | ".join(_cm(tr[k][1]) for tr in traces) + " |")
    text = "\n".join(out) + "\n"
    REPORT.write_text(text, encoding="utf-8", newline="\n")
    return text


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    mode = args[0] if args else "compare"
    path = Path(args[1]) if len(args) > 1 else WEATHER
    if mode == "fetch":
        fetch(path)
    else:
        print(compare(path))
    return 0


if __name__ == "__main__":
    sys.exit(main())
