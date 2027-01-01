"""Wind on big lakes and slow-freezing slush: replay the ice model with and without them.
Walled off: nothing in the daily run reads this folder.

    python -m reference.wind.replay fetch [weather.json.gz]     # needs Open-Meteo
    python -m reference.wind.replay compare [weather.json.gz]   # offline, writes REPORT.md

`fetch` saves the weather for cases.yaml before the wet-snow rule (archive weather; this
season's last days, which the archive doesn't have yet, come from the forecast model) and
the nearest snow station's measured new snow, so each version below applies its own
wet-snow rule, then measured snow, as the daily run does. `compare` replays:

- Dec 29: the model before PR #11 (slush freezes at once, no wind rule)
- #11: slush freezes only as fast as the day's cold allows; wind on big lakes
- now: config.yaml as it is (#11, plus the rain/snow split and the deep-lake water lag)

With looks.json (python -m reference.wind.looks), it also scores each version against
clear satellite looks: Landsat's thermal band for open water, white or below-freezing
for ice.

Big-lake measured ice comes from reference/measured/weather.json.
"""
from __future__ import annotations

import gzip
import json
import sys
from dataclasses import replace
from datetime import date, timedelta
from pathlib import Path

import yaml

from wildice.config import Config, load_config
from wildice.icemodel import IceRun
from wildice.models import DayWeather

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
    from wildice.catalog import load_catalog
    from wildice.snowobs import fetch_observations, match_station
    from wildice.weather import cell_of, cell_points, fetch_daily, make_session, season_start

    cfg = load_config(ROOT / "config.yaml")
    lake_list = load_catalog(ROOT / "site" / "data" / "lakes.geojson")
    by_id = {l.id: l for l in lake_list}
    points = cell_points(lake_list)
    session = make_session()
    snow_cache: dict = {}
    doc = yaml.safe_load((HERE / "cases.yaml").read_text(encoding="utf-8"))
    saved: dict = {"cases": {}}
    wanted = [(c["lake_id"], _when(c["day"])) for c in doc["cases"]]
    wanted += [(lid, _when(end)) for lid in doc["seasons"]["lakes"] for end in doc["seasons"]["ends"]]
    for lid, want in wanted:
        lake = by_id.get(lid)
        if lake is None:
            print(f"{lid}: not in the catalog")
            continue
        try:
            day = min(want, date.today())
            cell = cell_of(lake.lat, lake.lon)
            start = season_start(day, cfg)
            wx = fetch_daily([cell], start, day, session, archive=True, points=points)[cell]
            if day >= date.today() - timedelta(days=14):
                # the archive lags a few days: fill in from the forecast model's past days
                have = max(d.day for d in wx)
                wx += [d for d in fetch_daily([cell], start, day, session, archive=False, points=points)[cell]
                       if have < d.day <= day]
            if start not in snow_cache:
                snow_cache[start] = fetch_observations(session, start, day, cfg)
            stations, measured = snow_cache[start]
            st = match_station(lake, stations, cfg)
            got = measured.get(st.id, {}) if st else {}
            saved["cases"][f"{lid}|{want}"] = {
                "raw": _rows([d for d in wx if d.day <= day]),
                "measured": {k.isoformat(): v for k, v in got.items() if start <= k <= day}}
        except Exception as exc:  # one bad case shouldn't lose the rest
            print(f"{lid} {want}: {exc}")
    with gzip.open(out, "wt", encoding="utf-8") as f:
        json.dump(saved, f, separators=(",", ":"))
    print(f"saved {len(saved['cases'])} cases to {out}")


def variants(cfg: Config) -> dict[str, Config]:
    old_snow = replace(cfg.snow, wet_snow_max_c=2.0, wet_snow_share_0c=1.0, wet_snow_share_per_c=0.0,
                       wet_snow_share_max=1.0)
    pr11 = replace(cfg, snow=old_snow, ice=replace(cfg.ice, mixed_lag_days_per_m=0.0))
    dec29 = replace(pr11, ice=replace(pr11.ice, snow_ice_rate=False, wind_acres=0.0))
    return {"Dec 29": dec29, "#11": pr11, "now": cfg}


def weather(case: dict, cfg: Config) -> list[DayWeather]:
    """The case's weather as the daily run would see it under `cfg`: wet snow, then
    measured snow."""
    from wildice.snowobs import apply_measured
    from wildice.weather import wet_snow_for
    measured = {date.fromisoformat(k): v for k, v in case["measured"].items()}
    return apply_measured(wet_snow_for(_days(case["raw"]), cfg.snow), measured)


def replay(wx: list[DayWeather], cfg: Config, lake: dict, trace: list | None = None) -> IceRun:
    run = IceRun(cfg, area_acres=lake["area_acres"], depth_m=lake.get("depth_m"))
    for d in wx:
        run.step(d)
        if trace is not None:
            trace.append((d, run.thickness, run.freeze_up))
    return run


def _cm(x: float) -> str:
    return f"{x / IN:.0f} in" if x > 0 else "none"


def compare(weather_path: Path) -> str:
    cfg = load_config(ROOT / "config.yaml")
    vs = variants(cfg)
    names = list(vs)
    lk = lakes()
    with gzip.open(weather_path, "rt", encoding="utf-8") as f:
        saved = json.load(f)
    out = ["# Wind on big lakes and slow-freezing slush", "",
           "> Written by `python -m reference.wind.replay compare`. Walled off: nothing in the daily run reads this.",
           "", "Versions: **Dec 29** = before PR #11; **#11** = slush freezes at the day's rate, wind on big "
           f"lakes (lakes of {cfg.ice.wind_acres:,.0f}+ acres: no catch in gusts of {cfg.ice.wind_catch_gust_kmh:.0f}+ km/h, "
           f"ice under {cfg.ice.wind_break_cm:.0f} cm breaks up in gusts of {cfg.ice.wind_break_gust_kmh:.0f}+ km/h); "
           f"**now** = #11 plus part of near-freezing rain as snow (share {cfg.snow.wet_snow_share_0c} - "
           f"{cfg.snow.wet_snow_share_per_c} x mean C) and {cfg.ice.mixed_lag_days_per_m} days of water lag per meter "
           "of depth on big lakes.", ""]

    # 1. what people saw
    doc = yaml.safe_load((HERE / "cases.yaml").read_text(encoding="utf-8"))
    out += ["---", "", "## What people saw", "", "| day | lake | seen | " + " | ".join(names) + " |",
            "|---|---|---|" + "---|" * len(names)]
    for c in doc["cases"]:
        key = f"{c['lake_id']}|{_when(c['day'])}"
        if key not in saved["cases"]:
            continue
        lake = lk[c["lake_id"]]
        cells = [_cm(replay(weather(saved["cases"][key], v), v, lake).thickness) for v in vs.values()]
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
    out += ["", "## First catch each season, and the ice at its end", "", "| lake | season | " + " | ".join(names) + " |",
            "|---|---|" + "---|" * len(names)]
    for lid in doc["seasons"]["lakes"]:
        for end in doc["seasons"]["ends"]:
            key = f"{lid}|{_when(end)}"
            if key not in saved["cases"]:
                continue
            lake = lk[lid]
            cells = []
            for v in vs.values():
                trace: list = []
                replay(weather(saved["cases"][key], v), v, lake, trace)
                first = next((fu for _, _, fu in trace if fu is not None), None)
                breaks = sum(1 for (a, b) in zip(trace, trace[1:]) if a[2] is not None and b[2] is None)
                cells.append((first.strftime("%b %d") if first else "never")
                             + (f", {breaks} breakup{'s' if breaks > 1 else ''}" if breaks else "")
                             + f"; {_cm(trace[-1][1])} on {trace[-1][0].day:%b %d}")
            out.append(f"| {lake['name']} | {_when(end).year - 1}-{_when(end).year % 100:02d} | " + " | ".join(cells) + " |")

    # 5. Portage day by day
    case = saved["cases"].get("r21378422|2027-01-01")
    if case:
        wx = weather(case, cfg)[-40:]
        traces = []
        for v in vs.values():
            tr: list = []
            replay(weather(case, v), v, lk["r21378422"], tr)
            traces.append(tr[-40:])
        out += ["", "## Portage Lake day by day", "",
                "| day | mean C | gust km/h | snow cm | rain mm | " + " | ".join(names) + " |",
                "|---|---|---|---|---|" + "---|" * len(names)]
        for k, d in enumerate(wx):
            out.append(f"| {d.day} | {d.t_mean:+.1f} | {d.gust_kmh:.0f} | {d.snowfall_cm:.1f} | {d.rain_mm:.1f} | "
                       + " | ".join(_cm(tr[k][1]) for tr in traces) + " |")
    looks_path = HERE / "looks.json"
    if looks_path.exists():
        looks = json.loads(looks_path.read_text(encoding="utf-8"))
        out += ["", "## Clear satellite looks (Nov to Mar)", "",
                "Landsat dark and above freezing = open water; white, or dark and below freezing = ice. "
                "Early-season Landsat 'ice' on deep lakes may be cold open water.", "",
                "| | " + " | ".join(names) + " |", "|---|" + "---|" * len(names)]
        score = {n: [0, 0, 0] for n in names}
        for key, rows in looks.items():
            case = saved["cases"].get(key)
            if case is None:
                continue
            lake = lk[key.split("|")[0]]
            for n, v in vs.items():
                tr: list = []
                replay(weather(case, v), v, lake, tr)
                by = {d.day.isoformat(): t for d, t, _ in tr}
                for day, _sensor, cls, _temp in rows:
                    seen = "open" if cls == "water" else "ice" if cls in ("ice", "white", "cracked") else None
                    if seen is None or day not in by or day[5:7] == "10":
                        continue
                    model = "ice" if by[day] > 0 else "open"
                    score[n][0 if seen == model else 1 if seen == "open" else 2] += 1
        for i, label in enumerate(("**agree**", "**model has ice, satellite sees open water**",
                                   "**model has open water, satellite sees ice**")):
            out.append(f"| {label} | " + " | ".join(str(score[n][i]) for n in names) + " |")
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
