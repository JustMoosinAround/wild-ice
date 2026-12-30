"""Forward forecasts: the ice model carried past today on forecast weather.

The model's only forcing is daily weather, so it can be stepped on from today's state
(the same replay the daily run scores with) on the weather forecast:

- Deterministic: Open-Meteo's forecast for up to 16 days, one run per lake.
- Ensemble: an Open-Meteo ensemble (GEFS 0.5 degree by default, 31 members, 35 days),
  one run per member. Each output becomes a probability: the share of members.

Satellite looks can't be forecast, so a forecast label starts from today's label and
changes only on modelled events (thin ice, new snow, a thaw), first match wins:

1. open water: thinner than ice.open_cm
2. freezing: thinner than ice.skate_cm
3. ice that was open or thin earlier in the forecast and is now skate-thick: snow
   covered if more than snow.cover_cm fell since it formed, thaw-weakened after a
   thaw, otherwise "new_ice" (skate-thick, no snow on it, not seen yet); on a lake
   past the water lag's cap (big_lake), unknown instead
4. snow covered: today snow covered, or more than snow.cover_cm of new snow since today
5. thaw-weakened: the thaw note's threshold (thaw.weak_cdd) is passed
6. otherwise today's label carries forward

Nothing here changes the nowcast, its labels or the reset rules; forecasts are extra
output on the lake pages (owner-only until site.ice_forecast_public is on) and a log
for scoring them later (wildice/forecast_verify.py).
"""
from __future__ import annotations

import json
import logging
import math
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import date, timedelta
from pathlib import Path

import requests

from wildice.config import Config
from wildice.geo import longest_span_mi
from wildice.hazards import lead_note, ridge_note
from wildice.icemodel import _LAG_MAX, IceRun, water_lag_days
from wildice.models import DayWeather, IceState, Label, Lake, ResetKind, SourceUnavailable
from wildice.weather import (
    BATCH, DAILY_VARS, FORECAST_URL, SOURCE, TIMEZONE, Cell, Point, _get, parse_location, wet_snow,
)

log = logging.getLogger(__name__)

ENSEMBLE_URL = "https://ensemble-api.open-meteo.com/v1/ensemble"
ENSEMBLE_BATCH = 10  # ensemble answers are big: fewer locations per request

# Forecast labels: the nowcast's, plus two that only a forecast can give.
NEW_ICE = "new_ice"              # skate-thick ice that formed in the forecast, no snow on it
THAW = "thaw_weakened"           # the thaw note's threshold passed
SKATEABLE = frozenset({Label.LIKELY_BLACK_ICE.value, NEW_ICE})
# One letter per label for the forecast log (state/forecast_log/).
CODE = {Label.OPEN_WATER.value: "o", Label.FREEZING.value: "f", Label.LIKELY_BLACK_ICE.value: "b",
        Label.SNOW_COVERED.value: "s", Label.ROUGH_ICE.value: "r", Label.UNKNOWN.value: "u",
        NEW_ICE: "n", THAW: "t"}
_THIN = frozenset({Label.OPEN_WATER.value, Label.FREEZING.value})


@dataclass(frozen=True)
class FcDay:
    """One forecast day for one lake (one ensemble member, or the deterministic run)."""
    day: date
    ice_cm: float
    label: str
    new_snow_cm: float          # forecast snow on the ice since today, cumulative
    clearing: bool = False      # a modelled thaw-and-refreeze or wind reset today
    notes: tuple[str, ...] = ()  # hazard notes on this day (deterministic run only)


# --- weather -------------------------------------------------------------------------

def fetch_forecast(cells: Sequence[Cell], points: Mapping[Cell, Point], run_date: date,
                   session: requests.Session, days: int, pause_s: float = 0.0,
                   sleep: Callable[[float], None] | None = None) -> dict[Cell, list[DayWeather]]:
    """Daily forecast weather after `run_date`, up to `days` days, per cell (the same six
    variables the nowcast uses). Cells the service leaves out are left out."""
    sleep = sleep or time.sleep
    cells = list(cells)
    out: dict[Cell, list[DayWeather]] = {}
    for i in range(0, len(cells), BATCH):
        if i and pause_s > 0:
            sleep(pause_s)
        batch = cells[i:i + BATCH]
        pts = [points.get(c, c) for c in batch]
        params = {"latitude": ",".join(str(p[0]) for p in pts),
                  "longitude": ",".join(str(p[1]) for p in pts),
                  "daily": DAILY_VARS, "timezone": TIMEZONE,
                  "forecast_days": min(16, days + 1)}  # today counts as a forecast day
        locations = _get(session, FORECAST_URL, params, sleep)
        if len(locations) != len(batch):
            raise SourceUnavailable(SOURCE, f"expected {len(batch)} locations, got {len(locations)}")
        for cell, loc in zip(batch, locations):
            out[cell] = [d for d in parse_location(loc["daily"])
                         if run_date < d.day <= run_date + timedelta(days=days)]
    return out


def parse_members(daily: dict) -> list[list[DayWeather]]:
    """Split one ensemble daily block into members. Open-Meteo names the control run's
    columns plainly ("temperature_2m_mean") and the others with a suffix
    ("temperature_2m_mean_member01"). Members missing a temperature are dropped."""
    names = ("temperature_2m_min", "temperature_2m_max", "temperature_2m_mean",
             "snowfall_sum", "rain_sum", "wind_gusts_10m_max")
    suffixes = {""}
    for key in daily:
        for n in names:
            if key.startswith(n + "_member"):
                suffixes.add(key[len(n):])
    members = []
    for suf in sorted(suffixes):
        block = {"time": daily.get("time", [])}
        for n in names:
            block[n] = daily.get(n + suf) or [None] * len(block["time"])
        days = parse_location(block)
        if days:
            members.append(days)
    return members


def fetch_ensemble(points: Sequence[Point], run_date: date, session: requests.Session,
                   model: str, days: int, pause_s: float = 0.0,
                   sleep: Callable[[float], None] | None = None) -> list[list[list[DayWeather]]]:
    """Ensemble daily forecast after `run_date` at each point: [point][member][day]."""
    sleep = sleep or time.sleep
    out: list[list[list[DayWeather]]] = []
    for i in range(0, len(points), ENSEMBLE_BATCH):
        if i and pause_s > 0:
            sleep(pause_s)
        batch = points[i:i + ENSEMBLE_BATCH]
        params = {"latitude": ",".join(str(p[0]) for p in batch),
                  "longitude": ",".join(str(p[1]) for p in batch),
                  "daily": DAILY_VARS, "timezone": TIMEZONE, "models": model,
                  "forecast_days": days + 1}
        locations = _get(session, ENSEMBLE_URL, params, sleep)
        if len(locations) != len(batch):
            raise SourceUnavailable(SOURCE, f"expected {len(batch)} locations, got {len(locations)}")
        for loc in locations:
            members = parse_members(loc.get("daily") or {})
            out.append([[d for d in m if run_date < d.day <= run_date + timedelta(days=days)]
                        for m in members])
    return out


def ensemble_points(lakes: Sequence[Lake], deg: float, max_points: int,
                    first: frozenset[str] = frozenset()) -> dict[tuple[int, int], Point]:
    """One request point per `deg` grid square holding lakes (the largest lake in it),
    at most `max_points`: squares with a lake in `first` (saved lakes, lakes with a
    report) come first, then the squares with the most lakes."""
    groups: dict[tuple[int, int], list[Lake]] = {}
    for lake in lakes:
        groups.setdefault((math.floor(lake.lat / deg), math.floor(lake.lon / deg)), []).append(lake)
    ranked = sorted(groups, key=lambda k: (-any(l.id in first for l in groups[k]), -len(groups[k]), k))
    out = {}
    for key in ranked[:max_points]:
        big = max(groups[key], key=lambda l: l.area_acres)
        out[key] = (big.lat, big.lon)
    return out


def nearest_point(lake: Lake, points: Mapping[tuple[int, int], Point],
                  max_km: float) -> tuple[int, int] | None:
    """The ensemble point nearest the lake, if within `max_km`."""
    best, best_km = None, max_km
    for key, (lat, lon) in points.items():
        dy = (lat - lake.lat) * 111.2
        dx = (lon - lake.lon) * 111.2 * math.cos(math.radians(lake.lat))
        km = math.hypot(dx, dy)
        if km <= best_km:
            best, best_km = key, km
    return best


def downscale(members: Sequence[Sequence[DayWeather]], local: Sequence[DayWeather]
              ) -> list[list[DayWeather]]:
    """Shift coarse ensemble members to a lake's own forecast cell: over the days both
    cover, the mean difference between the local deterministic forecast and the
    ensemble mean is added to every member's temperatures and gusts, and precipitation
    is scaled by the ratio of the two totals (within 1/3 to 3). Each member keeps its
    own ups and downs; the offset is one number per variable, so the spread survives."""
    if not members or not local:
        return [list(m) for m in members]
    by_day = {d.day: d for d in local}
    common = sorted(set.intersection(*(set(d.day for d in m) for m in members)) & set(by_day))
    if not common:
        return [list(m) for m in members]
    n = len(members)
    by_member = [{d.day: d for d in m} for m in members]
    mean = {day: [sum(getattr(m[day], f) for m in by_member) / n
                  for f in ("t_mean", "t_min", "t_max", "gust_kmh", "snowfall_cm", "rain_mm")]
            for day in common}
    k = len(common)
    dt_mean = sum(by_day[d].t_mean - mean[d][0] for d in common) / k
    dt_min = sum(by_day[d].t_min - mean[d][1] for d in common) / k
    dt_max = sum(by_day[d].t_max - mean[d][2] for d in common) / k
    dgust = sum(by_day[d].gust_kmh - mean[d][3] for d in common) / k

    def ratio(local_total: float, ens_total: float) -> float:
        if ens_total < 1.0:
            return 1.0
        return min(3.0, max(1 / 3, local_total / ens_total))

    snow_r = ratio(sum(by_day[d].snowfall_cm for d in common), sum(mean[d][4] for d in common))
    rain_r = ratio(sum(by_day[d].rain_mm for d in common), sum(mean[d][5] for d in common))
    return [[replace(d, t_mean=d.t_mean + dt_mean, t_min=d.t_min + dt_min, t_max=d.t_max + dt_max,
                     gust_kmh=max(0.0, d.gust_kmh + dgust), snowfall_cm=d.snowfall_cm * snow_r,
                     rain_mm=d.rain_mm * rain_r) for d in m] for m in members]


# --- the model, carried forward ------------------------------------------------------

def _thaw_dd(seq: Sequence[DayWeather], i: int, since: date | None, cfg: Config) -> float:
    """hazards.thaw_degree_days for seq[i].day, walking back from i (seq ascending)."""
    t = cfg.thaw
    run_date = seq[i].day
    start = run_date - timedelta(days=t.lookback_days - 1)
    if since is not None:
        start = max(start, since)
    total, cold_run = 0.0, 0
    for j in range(i, -1, -1):
        d = seq[j]
        if d.day < start:
            break
        if d.t_mean < 0:
            cold_run += 1
            if cold_run >= t.recover_days:
                break
            continue
        cold_run = 0
        if d.t_mean > 0 and d.snowfall_cm < cfg.snow.cover_cm:
            total += d.t_mean
    return total


def big_lake(lake: Lake) -> bool:
    """Lakes past the size (or depth) the water lag was fitted on: the lag tops out at its
    cap, and such lakes freeze in patches over weeks (an ice edge the model can't show).
    Their freeze-up is a rough guess, and new ice on them isn't called skateable."""
    return water_lag_days(lake.area_acres, lake.depth_m) >= _LAG_MAX


def step_forecast(run: IceRun, base_label: str, history: Sequence[DayWeather],
                  fc: Sequence[DayWeather], cfg: Config, lake: Lake | None = None,
                  big: bool = False) -> list[FcDay]:
    """Step a forked run through the forecast days. `run` must stand at the last day of
    `history` (today); it is changed. With `lake`, hazard notes (leads, ridges) are
    worked out for each day too, which is slower: the deterministic run only."""
    tail = list(history[-cfg.thaw.lookback_days:])
    seq = tail + list(fc)
    thin = base_label in _THIN
    new_snow = 0.0
    out: list[FcDay] = []
    # Leads and ridges need a lake a mile or two across: skip the geometry otherwise.
    if lake is not None and (lake.interior is None or longest_span_mi(lake.interior)
                             < min(cfg.ridges.min_span_mi, cfg.ridges.lead_min_span_mi)):
        lake = None
    for k, d in enumerate(fc):
        run.step(d)
        h = run.thickness
        if run.freeze_up is not None:
            new_snow += d.snowfall_cm
        thaw = h >= cfg.ice.open_cm and _thaw_dd(seq, len(tail) + k, run.freeze_up, cfg) >= cfg.thaw.weak_cdd
        if h < cfg.ice.open_cm:
            label = Label.OPEN_WATER.value
            thin = True
        elif h < cfg.ice.skate_cm:
            label = Label.FREEZING.value
            thin = True
        elif thin:
            label = (Label.SNOW_COVERED.value if run.snow_since_bare_cm > cfg.snow.cover_cm
                     else THAW if thaw else Label.UNKNOWN.value if big else NEW_ICE)
        elif base_label == Label.SNOW_COVERED.value or new_snow > cfg.snow.cover_cm:
            label = Label.SNOW_COVERED.value
        elif thaw:
            label = THAW
        else:
            label = base_label
        # A thaw, then a freeze, can crust or clear light snow, not a deep pack: only call
        # it when the modelled snow lying on the ice is light (snow.light_fades_cm).
        clearing = (run.reset_today is not None and run.reset_today.kind is ResetKind.LIKELY
                    and run.snow_depth_cm <= cfg.snow.light_fades_cm)
        notes: tuple[str, ...] = ()
        if lake is not None and h >= cfg.ice.open_cm:
            st = run.state()
            window = seq[max(0, len(tail) + k - 9): len(tail) + k + 1]
            notes = tuple(n for n in (lead_note(lake, window, st, d.day, cfg),
                                      ridge_note(lake, window, st, d.day, cfg)) if n)
        out.append(FcDay(d.day, round(h, 1), label, round(new_snow, 1), clearing, notes))
    return out


def _first(days: Sequence[FcDay], test) -> date | None:
    return next((d.day for d in days if test(d)), None)


def summary(today_ice: IceState, base_label: str, det: Sequence[FcDay], cfg: Config,
            big: bool = False) -> dict:
    """The few dates a lake page leads with, from the deterministic run:
    freeze: first day with ice (if open today); skate: first skate-thick day (if thin
    today); bare_until: last day bare ice holds (if bare today; None if it holds through
    the forecast); snow_on: the day snow ends it; thaw: first thaw-weakened day."""
    out: dict = {}
    h = today_ice.thickness_cm
    if h < cfg.ice.open_cm:
        d = _first(det, lambda x: x.ice_cm >= cfg.ice.open_cm)
        out["freeze"] = d.isoformat() if d else None
    if h < cfg.ice.skate_cm:
        d = _first(det, lambda x: x.ice_cm >= cfg.ice.skate_cm)
        out["skate"] = d.isoformat() if d else None
    if big and ("freeze" in out or "skate" in out):
        out["big"] = True  # freeze-up on a lake this size is a rough guess (big_lake)
    if base_label == Label.LIKELY_BLACK_ICE.value and det:
        end = _first(det, lambda x: x.label != base_label)
        if end is not None:
            last = end - timedelta(days=1)
            out["bare_until"] = last.isoformat()
            ender = next(x for x in det if x.day == end)
            out["bare_ends_by"] = ender.label
        else:
            out["bare_until"] = None
    if base_label != THAW:
        d = _first(det, lambda x: x.label == THAW)
        if d:
            out["thaw"] = d.isoformat()
    d = _first(det, lambda x: x.clearing)
    if d and base_label == Label.SNOW_COVERED.value:
        out["clearing"] = d.isoformat()
    return out


def ensemble_stats(runs: Sequence[Sequence[FcDay]], cfg: Config) -> dict:
    """Per forecast day, over members: share skateable (bare or new ice), snow covered,
    open water, with ice (>= open_cm), skate-thick (>= skate_cm), thaw-weakened; and the
    10th, 50th and 90th percentile thickness (cm)."""
    runs = [r for r in runs if r]
    if not runs:
        return {}
    n_days = min(len(r) for r in runs)
    n = len(runs)

    def share(i: int, test) -> float:
        return round(sum(1 for r in runs if test(r[i])) / n, 2)

    def pct(vals: list[float], q: float) -> float:
        vals = sorted(vals)
        return round(vals[min(len(vals) - 1, int(q * (len(vals) - 1) + 0.5))], 1)

    out = {"members": n, "day": [], "p_skate": [], "p_snow": [], "p_open": [], "p_ice": [],
           "p_thick": [], "p_thaw": [], "ice_p10": [], "ice_p50": [], "ice_p90": []}
    for i in range(n_days):
        out["day"].append(runs[0][i].day.isoformat())
        out["p_skate"].append(share(i, lambda x: x.label in SKATEABLE))
        out["p_snow"].append(share(i, lambda x: x.label == Label.SNOW_COVERED.value))
        out["p_open"].append(share(i, lambda x: x.label == Label.OPEN_WATER.value))
        out["p_ice"].append(share(i, lambda x: x.ice_cm >= cfg.ice.open_cm))
        out["p_thick"].append(share(i, lambda x: x.ice_cm >= cfg.ice.skate_cm))
        out["p_thaw"].append(share(i, lambda x: x.label == THAW))
        ice = [r[i].ice_cm for r in runs]
        out["ice_p10"].append(pct(ice, 0.1))
        out["ice_p50"].append(pct(ice, 0.5))
        out["ice_p90"].append(pct(ice, 0.9))
    return out


def det_series(det: Sequence[FcDay], fc: Sequence[DayWeather]) -> dict:
    """The deterministic forecast for the lake page: weather, ice and label by day, and
    hazard notes as [day, text]."""
    wx = {d.day: d for d in fc}
    days = [d for d in det if d.day in wx]
    return {
        "day": [d.day.isoformat() for d in days],
        "t_min": [round(wx[d.day].t_min, 1) for d in days],
        "t_max": [round(wx[d.day].t_max, 1) for d in days],
        "t_mean": [round(wx[d.day].t_mean, 1) for d in days],
        "snow_cm": [round(wx[d.day].snowfall_cm, 1) for d in days],
        "ice_cm": [d.ice_cm for d in days],
        "label": [d.label for d in days],
        "notes": [[d.day.isoformat(), n] for d in days for n in d.notes],
    }


@dataclass
class LakeForecast:
    det: list[FcDay] = field(default_factory=list)
    det_weather: list[DayWeather] = field(default_factory=list)
    ens: dict = field(default_factory=dict)
    summary: dict = field(default_factory=dict)


def forecast_lake(run: IceRun, base_label: str, history: Sequence[DayWeather],
                  fc: Sequence[DayWeather], members: Sequence[Sequence[DayWeather]],
                  lake: Lake, cfg: Config) -> LakeForecast:
    """Deterministic and ensemble forecasts for one lake from its run at today."""
    today = run.state()
    big = big_lake(lake)
    det = step_forecast(run.fork(), base_label, history, fc, cfg, lake, big) if fc else []
    ens_runs = [step_forecast(run.fork(), base_label, history, m, cfg, big=big) for m in members if m]
    return LakeForecast(det, list(fc), ensemble_stats(ens_runs, cfg) if ens_runs else {},
                        summary(today, base_label, det, cfg, big))


# --- the log, for scoring forecasts once their days have passed ----------------------

def log_entry(fc: LakeForecast) -> dict:
    """Compact: one letter per day for the deterministic labels, thickness in whole cm,
    and the ensemble's skateable share as one digit per day (0-9 tenths, A = all)."""
    entry: dict = {}
    if fc.det:
        entry["l"] = "".join(CODE.get(d.label, "?") for d in fc.det)
        entry["h"] = [round(d.ice_cm) for d in fc.det]
    if fc.ens:
        entry["p"] = "".join("A" if p >= 0.95 else str(int(p * 10 + 0.5)) for p in fc.ens["p_skate"])
    return entry


def save_log(log_dir: Path, run_date: date, entries: Mapping[str, dict], today: Mapping[str, str],
             keep_days: int) -> None:
    """state/forecast_log/<run_date>.json: today's label letter and the forecast per lake.
    Files older than `keep_days` are removed."""
    log_dir = Path(log_dir)
    log_dir.mkdir(parents=True, exist_ok=True)
    rows = {lake_id: {"t": CODE.get(today.get(lake_id, ""), "?"), **e}
            for lake_id, e in sorted(entries.items()) if e}
    path = log_dir / f"{run_date.isoformat()}.json"
    path.write_text(json.dumps({"run_date": run_date.isoformat(), "lakes": rows},
                               separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    cut = run_date - timedelta(days=keep_days)
    for old in log_dir.glob("*.json"):
        try:
            day = date.fromisoformat(old.stem)
        except ValueError:
            continue
        if day < cut:
            old.unlink()


def prepare_weather(fc: Mapping[Cell, list[DayWeather]], cfg: Config) -> dict[Cell, list[DayWeather]]:
    """Forecast "rain" near freezing counted as wet snow, as the nowcast does."""
    return {c: wet_snow(days, cfg.snow.wet_snow_max_c, cfg.snow.wet_snow_cm_per_mm)
            for c, days in fc.items()}
