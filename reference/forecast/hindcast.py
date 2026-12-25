"""Test the forward ice forecast on past seasons. Walled off: nothing in the daily run reads it.

    python -m reference.forecast.hindcast [--every N] [--since YYYY-MM-DD]

For each lake with measured ice (reference/measured/observations.yaml) and each issue
day (every N days, Oct 1 to Apr 15, from the start of Open-Meteo's archive of past
forecast runs), it does what the daily run would have done that morning:

1. replays the season to the issue day on archive weather (wet snow and measured snow
   included, as the daily run sees it);
2. carries the model forward on the ECMWF IFS forecast run made that day (Open-Meteo's
   single-runs archive, 15 days), with the forecast label rules (wildice/forecast.py);
3. carries the same model forward on the weather that actually happened (archive).

Step 3 is the yardstick: the difference between 2 and 3 is the error that the weather
forecast adds. Today's thickness held flat ("no forecast") is the baseline to beat.
Where an agency measured the ice during the 15 days, both are also compared with it.

Satellite looks can't be replayed here, so labels are weather-only: each issue day
starts from "bare" when the lake is skate-thick with no snow since it was last bare
(the best case for skating), and the test is whether the forecast called the snow,
thaw and freeze-up that ended or began it on the right day.

The ensemble (odds to 35 days) has no public archive of past runs, so it can't be
tested this way; the daily run's forecast log scores it going forward
(python -m wildice.forecast_verify). Writes REPORT.md.
"""
from __future__ import annotations

import sys
import time
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests

from wildice.catalog import load_catalog
from wildice.config import load_config
from wildice.forecast import THAW, step_forecast
from wildice.icemodel import ice_run
from wildice.models import DayWeather, Label, SourceUnavailable
from wildice.snowobs import apply_measured, fetch_observations, match_station
from wildice.weather import (
    _get, cell_of, cell_points, fetch_daily, make_session, season_start, wet_snow,
)

from reference.measured.fetch import OBS, load

HERE = Path(__file__).parent
REPORT = HERE / "REPORT.md"
SINGLE_RUNS_URL = "https://single-runs-api.open-meteo.com/v1/forecast"
MODEL = "ecmwf_ifs"
ARCHIVE_FROM = date(2024, 3, 15)  # first day of Open-Meteo's archive of IFS runs
LEAD_DAYS = 15
TZ = "America/Anchorage"
IN = 2.54
PAUSE_S = 5.0  # the free plan allows 600 calls a minute; a 20-point run counts as ~20


def daily_from_hourly(hourly: dict) -> list[DayWeather]:
    """Alaska-day weather from hourly values (times already local: timezone=TZ)."""
    by_day: dict[date, dict[str, list]] = defaultdict(lambda: defaultdict(list))
    times = hourly.get("time", [])
    for i, t in enumerate(times):
        d = date.fromisoformat(t[:10])
        for key in ("temperature_2m", "snowfall", "rain", "wind_gusts_10m"):
            v = (hourly.get(key) or [None] * len(times))[i]
            if v is not None:
                by_day[d][key].append(v)
    out = []
    for d in sorted(by_day):
        h = by_day[d]
        temps = h["temperature_2m"]
        if len(temps) < 20:  # a partial day at either end of the run
            continue
        out.append(DayWeather(d, min(temps), max(temps), sum(temps) / len(temps),
                              sum(h["snowfall"]), sum(h["rain"]),
                              max(h["wind_gusts_10m"]) if h["wind_gusts_10m"] else 0.0))
    return out


def fetch_run(points: list[tuple[float, float]], issued: date, session: requests.Session) -> list[list[DayWeather]]:
    """The IFS run started at 00 UTC on the issue day (3 pm the day before in Alaska), as
    daily weather for each point."""
    params = {"latitude": ",".join(str(p[0]) for p in points),
              "longitude": ",".join(str(p[1]) for p in points),
              "hourly": "temperature_2m,snowfall,rain,wind_gusts_10m",
              "models": MODEL, "timezone": TZ, "forecast_days": 16,
              "run": datetime(issued.year, issued.month, issued.day, tzinfo=timezone.utc).strftime("%Y-%m-%dT%H:%M")}
    locations = _get(session, SINGLE_RUNS_URL, params, time.sleep)
    return [daily_from_hourly(loc.get("hourly") or {}) for loc in locations]


@dataclass
class Case:
    lake: str
    issued: date
    lead: int
    fc_cm: float
    truth_cm: float
    flat_cm: float
    fc_label: str
    truth_label: str
    base: str


def issue_days(since: date, until: date, every: int) -> list[date]:
    out, d = [], since
    while d <= until:
        if d.month >= 10 or (d.month < 4 or (d.month == 4 and d.day <= 15)):
            out.append(d)
        d += timedelta(days=every)
    return out


def base_label(run, cfg) -> str:
    """Weather-only label at the issue day (no satellite): thin, snow, or bare."""
    h = run.thickness
    if h < cfg.ice.open_cm:
        return Label.OPEN_WATER.value
    if h < cfg.ice.skate_cm:
        return Label.FREEZING.value
    return Label.SNOW_COVERED.value if run.snow_since_bare_cm > cfg.snow.cover_cm else Label.LIKELY_BLACK_ICE.value


def coarse(label: str) -> str:
    return {"open_water": "thin", "freezing": "thin", "snow_covered": "snow", THAW: "thaw"}.get(label, "bare")


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    every = int(args[args.index("--every") + 1]) if "--every" in args else 5
    since = date.fromisoformat(args[args.index("--since") + 1]) if "--since" in args else ARCHIVE_FROM
    root = Path.cwd()
    cfg = load_config(root / "config.yaml")
    lakes_all = {l.id: l for l in load_catalog(root / "site" / "data" / "lakes.geojson")}
    measured = defaultdict(list)
    for r in load(OBS):
        measured[r["lake_id"]].append((date.fromisoformat(str(r["day"])), float(r["thickness_cm"])))
    lakes = [lakes_all[i] for i in sorted(measured) if i in lakes_all]
    points = cell_points(lakes)
    cells = sorted(points)
    session = make_session()
    today = datetime.now(timezone.utc).date()
    days = issue_days(max(since, ARCHIVE_FROM), today - timedelta(days=LEAD_DAYS + 3), every)
    print(f"{len(lakes)} lakes in {len(cells)} weather cells, {len(days)} issue days", flush=True)

    archive: dict[tuple, list[DayWeather]] = {}  # (cell, season) -> the season's archive weather
    snow: dict[date, tuple] = {}
    cases: list[Case] = []
    meas_rows: list[tuple] = []
    skipped: list[str] = []
    for issued in days:
        season = season_start(issued, cfg)
        try:
            for cell in cells:
                if (cell, season) not in archive:
                    end = min(date(season.year + 1, 5, 15), today - timedelta(days=2))
                    got = fetch_daily([cell], season, end, session, archive=True, points=points)[cell]
                    archive[(cell, season)] = wet_snow(got, cfg.snow.wet_snow_max_c, cfg.snow.wet_snow_cm_per_mm)
                    time.sleep(PAUSE_S)
            if season not in snow:
                snow[season] = fetch_observations(session, season, min(date(season.year + 1, 5, 15), today), cfg)
            runs = dict(zip(cells, fetch_run([points[c] for c in cells], issued, session)))
            time.sleep(PAUSE_S)
        except SourceUnavailable as exc:
            skipped.append(f"{issued}: {exc}")
            print(f"skipped {issued}: {exc}", flush=True)
            continue
        stations, meas_snow = snow[season]
        for lake in lakes:
            cell = cell_of(lake.lat, lake.lon)
            st = match_station(lake, stations, cfg)
            wx = archive[(cell, season)]
            wx = apply_measured(wx, meas_snow.get(st.id, {})) if st else wx
            hist = [d for d in wx if d.day <= issued]
            after = [d for d in wx if issued < d.day <= issued + timedelta(days=LEAD_DAYS)]
            fc = wet_snow([d for d in runs.get(cell, []) if issued < d.day <= issued + timedelta(days=LEAD_DAYS)],
                          cfg.snow.wet_snow_max_c, cfg.snow.wet_snow_cm_per_mm)
            if not hist or len(fc) < 10 or len(after) < 10:
                continue
            run = ice_run(hist, cfg, area_acres=lake.area_acres, depth_m=lake.depth_m)
            base = base_label(run, cfg)
            flat = run.thickness
            f_days = step_forecast(run.fork(), base, hist, fc, cfg)
            t_days = step_forecast(run.fork(), base, hist, after, cfg)
            truth = {d.day: d for d in t_days}
            for i, f in enumerate(f_days):
                t = truth.get(f.day)
                if t is None:
                    continue
                cases.append(Case(lake.name or lake.id, issued, i + 1, f.ice_cm, t.ice_cm, flat,
                                  f.label, t.label, base))
            for mday, mcm in measured[lake.id]:
                f = next((x for x in f_days if x.day == mday), None)
                t = truth.get(mday)
                if f and t:
                    meas_rows.append((lake.name or lake.id, issued, (mday - issued).days, mcm, f.ice_cm, t.ice_cm, flat))
        print(f"{issued}: {len(cases)} lake-days so far", flush=True)

    text = render(cases, meas_rows, skipped, days, lakes, every)
    REPORT.write_text(text, encoding="utf-8", newline="\n")
    print(text)
    return 0


def _mean(xs):
    return sum(xs) / len(xs) if xs else float("nan")


def render(cases: list[Case], meas_rows: list[tuple], skipped: list[str], days: list[date],
           lakes: list, every: int) -> str:
    lines = ["# Forward forecast on past seasons", "",
             "> Written by `python -m reference.forecast.hindcast`. The ice model carried forward on past "
             "ECMWF IFS forecast runs, against the same model on the weather that happened. Nothing in the "
             "daily run reads this.", ""]
    if not cases:
        return "\n".join(lines + ["No cases: " + "; ".join(skipped[:5]), ""])
    lines += [f"- **Lakes:** {len(lakes)} with measured ice",
              f"- **Issue days:** {len(days)}, every {every} days from {days[0]} to {days[-1]}, October to mid-April",
              f"- **Lake-days scored:** {len(cases)}", "", "---", "",
              "## Thickness by lead day", "",
              "Typical miss (mean absolute difference) against the model run on the weather that happened. "
              "\"No forecast\" holds today's thickness flat.", "",
              "| Lead day | Forecast | No forecast | Forecast bias |", "|---|---|---|---|"]
    by_lead = defaultdict(list)
    for c in cases:
        by_lead[c.lead].append(c)
    for lead in sorted(by_lead):
        cs = by_lead[lead]
        lines.append(f"| **{lead}** | {_mean([abs(c.fc_cm - c.truth_cm) for c in cs]) / IN:.2f} in "
                     f"| {_mean([abs(c.flat_cm - c.truth_cm) for c in cs]) / IN:.2f} in "
                     f"| {_mean([c.fc_cm - c.truth_cm for c in cs]) / IN:+.2f} in |")

    lines += ["", "---", "", "## Surface class by lead day", "",
              "Weather-only classes (thin, snow, bare, thaw) against the same rules on the weather that "
              "happened. \"No forecast\" keeps the issue day's class. \"Changes\" counts lake-days whose "
              "class changed from the issue day, and how many of those the forecast called.", "",
              "| Lead day | Forecast right | No forecast right | Changes caught |", "|---|---|---|---|"]
    for lead in sorted(by_lead):
        cs = by_lead[lead]
        right = sum(coarse(c.fc_label) == coarse(c.truth_label) for c in cs) / len(cs)
        keep = sum(coarse(c.base) == coarse(c.truth_label) for c in cs) / len(cs)
        changed = [c for c in cs if coarse(c.base) != coarse(c.truth_label)]
        caught = sum(coarse(c.fc_label) == coarse(c.truth_label) for c in changed)
        lines.append(f"| **{lead}** | {right:.0%} | {keep:.0%} | {caught} of {len(changed)} |")

    lines += ["", "---", "", "## Events", "",
              "For issue days that start open or bare, the first day the class changes on the weather "
              "that happened, and how far off the forecast's day was (within the 15 days).", "",
              "| Event | Cases | Same day | Within 1 day | Within 2 days | Missed |", "|---|---|---|---|---|---|"]
    for name, start, end in (("Freeze-up (open to ice)", {"thin"}, {"bare", "snow", "thaw"}),
                             ("Bare ice ends (snow)", {"bare"}, {"snow"}),
                             ("Bare ice ends (thaw)", {"bare"}, {"thaw"})):
        offs = []
        groups = defaultdict(list)
        for c in cases:
            groups[(c.lake, c.issued)].append(c)
        n = 0
        for cs in groups.values():
            cs.sort(key=lambda c: c.lead)
            if coarse(cs[0].base) not in start:
                continue
            t = next((c.lead for c in cs if coarse(c.truth_label) in end and coarse(c.truth_label) != coarse(cs[0].base)), None)
            if t is None:
                continue
            n += 1
            f = next((c.lead for c in cs if coarse(c.fc_label) in end and coarse(c.fc_label) != coarse(cs[0].base)), None)
            offs.append(None if f is None else abs(f - t))
        if not n:
            continue
        lines.append(f"| **{name}** | {n} | {sum(o == 0 for o in offs)} | {sum(o is not None and o <= 1 for o in offs)} "
                     f"| {sum(o is not None and o <= 2 for o in offs)} | {sum(o is None for o in offs)} |")

    if meas_rows:
        lines += ["", "---", "", "## Against measured ice", "",
                  "Measured days that fell inside a forecast. The model's own thick bias (see "
                  "reference/measured/FINDINGS.md) shows in both columns.", "",
                  f"- **Forecast minus measured:** mean {_mean([r[4] - r[3] for r in meas_rows]) / IN:+.1f} in, "
                  f"typical miss {_mean([abs(r[4] - r[3]) for r in meas_rows]) / IN:.1f} in (n={len(meas_rows)})",
                  f"- **Model on actual weather minus measured:** mean {_mean([r[5] - r[3] for r in meas_rows]) / IN:+.1f} in, "
                  f"typical miss {_mean([abs(r[5] - r[3]) for r in meas_rows]) / IN:.1f} in",
                  f"- **No forecast minus measured:** mean {_mean([r[6] - r[3] for r in meas_rows]) / IN:+.1f} in, "
                  f"typical miss {_mean([abs(r[6] - r[3]) for r in meas_rows]) / IN:.1f} in"]
    if skipped:
        lines += ["", "Skipped issue days:", ""] + [f"- {s}" for s in skipped[:20]]
    return "\n".join(lines + [""])


if __name__ == "__main__":
    sys.exit(main())
