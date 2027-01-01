"""Your on-the-ice reports ("How was it?") feeding back into the daily labels.

The map saves each report to ratings/<day>-<ms>-<lake>.json. The newest report per
lake this season wins:
  water   the ice estimate restarts from zero after the report day
  skated  shown as likely black ice until snow covers it
  snow    shown as snow covered until a satellite image sees dark ice again
  rough   label unchanged, note shown
Reports older than REPORT_DAYS stop changing the label (an open-water report keeps
its effect through the restarted ice estimate).
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass, replace
from collections.abc import Mapping, Sequence
from datetime import date
from pathlib import Path

from wildice.config import Config
from wildice.icemodel import IceRun, ice_run, TraceRow, run_ice_model
from wildice.models import Confidence, DayWeather, IceState, Label, Score, SurfaceClass

log = logging.getLogger(__name__)

RATINGS = ("skated", "snow", "water", "rough")
REPORT_DAYS = 7
_PHRASE = {"skated": "skateable ice", "snow": "snow on the ice", "water": "open water",
           "rough": "rough ice"}


GRADES = ("A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-",
          "D+", "D", "D-", "F+", "F", "F-")


@dataclass(frozen=True)
class Report:
    day: date
    rating: str
    note: str
    grade: str | None = None   # A+ ... F- (F = unskateable); water / snow reports are always an F
    source: str = "owner"      # "owner" or "friend" (friends' notes are never shown publicly)
    verified: str = "ok"       # "ok" or "no_gps" (friend report without a location)
    week_count: int = 1        # reports on this lake in the last 7 days
    track_minutes: int | None = None  # from an uploaded GPX/FIT track
    # Optional field measurements (Ice Log form, Dec 2026), metric. Not used by the
    # model yet: collected to tune it (water lag, growth, snow and thaw rules).
    ice_cm: float | None = None        # clear (black) ice
    white_ice_cm: float | None = None  # snow ice / refrozen slush on top
    snow_cm: float | None = None       # snow on the ice
    water_c: float | None = None       # water near shore
    stage: str | None = None           # freeze-up: open | edges | partial | full
    hazards: tuple[str, ...] = ()      # flagged with the grade: see HAZARDS


HAZARDS = ("cracks", "ridges", "thin", "open_water", "snow")


STAGES = ("open", "edges", "partial", "full")


def good_grade(grade: str, minimum: str) -> bool:
    return GRADES.index(grade) <= GRADES.index(minimum)


def load_reports(ratings_dir: Path, run_date: date, season_start: date) -> dict[str, Report]:
    """Newest valid report per lake from this season, up to run_date."""
    ratings_dir = Path(ratings_dir)
    out: dict[str, Report] = {}
    if not ratings_dir.is_dir():
        return out
    for f in sorted(ratings_dir.glob("*.json"), key=lambda p: p.name):
        try:
            item = json.loads(f.read_text(encoding="utf-8"))
            lake_id, rating = str(item["lake_id"]), str(item["rating"])
            day = date.fromisoformat(str(item["day"]))
        except (ValueError, KeyError, TypeError) as e:
            log.warning("skipping malformed report %s: %r", f.name, e)
            continue
        if rating not in RATINGS:
            log.warning("skipping report %s: unknown rating %r", f.name, rating)
            continue
        if not season_start <= day <= run_date:
            continue
        prev = out.get(lake_id)
        if prev is None or day >= prev.day:
            out[lake_id] = Report(day, rating, str(item.get("note") or "")[:200])
    return out


def ice_with_report(days: Sequence[DayWeather], cfg: Config,
                    s2_classes: Mapping[date, SurfaceClass] | None, area_acres: float | None,
                    report: Report | None, trace: list[TraceRow] | None = None,
                    depth_m: float | None = None) -> IceState:
    """Ice model, restarted from open water (at 0 C) after an open-water report."""
    if report is None or report.rating != "water":
        return run_ice_model(days, cfg, s2_classes, area_acres, trace, depth_m)
    before = [d for d in days if d.day < report.day]
    after = [d for d in days if d.day > report.day]
    if trace is not None:
        run_ice_model(before, cfg, s2_classes, area_acres, trace, depth_m)  # what it thought
        if any(d.day == report.day for d in days):
            trace.append((report.day, 0.0, 0.0))
    later = {k: v for k, v in (s2_classes or {}).items() if k > report.day}
    return run_ice_model(after, cfg, later, None, trace)


def ice_run_with_report(days: Sequence[DayWeather], cfg: Config,
                        s2_classes: Mapping[date, SurfaceClass] | None, area_acres: float | None,
                        report: Report | None, depth_m: float | None = None) -> IceRun:
    """`ice_with_report` as a run that can be stepped on (forecasts): the same state."""
    if report is None or report.rating != "water":
        return ice_run(days, cfg, s2_classes, area_acres, depth_m=depth_m)
    after = [d for d in days if d.day > report.day]
    later = {k: v for k, v in (s2_classes or {}).items() if k > report.day}
    run = ice_run(after, cfg, later, None)
    if run.last_day is None and days:
        run.last_day = days[-1].day
    return run


def _fmt(d: date) -> str:
    return f"{d:%b} {d.day}"


def apply_report(score: Score, report: Report | None, ice: IceState,
                 s2_classes: Mapping[date, SurfaceClass], run_date: date, cfg: Config) -> Score:
    if report is None or (run_date - report.day).days > REPORT_DAYS:
        return score
    label, conf = score.label, score.confidence
    grade = f" ({report.grade})" if report.grade else ""
    said = (f"{'You' if report.source == 'owner' else 'A skater'} reported "
            f"{_PHRASE[report.rating]} on {_fmt(report.day)}{grade}")
    lasts = f"A report sets the color for {REPORT_DAYS} days"
    why = score.why
    if report.rating in ("skated", "rough"):
        snowed = (ice.last_snow_day is not None and ice.last_snow_day > report.day
                  and ice.snow_since_reset_cm > cfg.snow.cover_cm)
        if not snowed:
            if report.rating == "skated" and (
                    report.grade is None or good_grade(report.grade, cfg.icelog.good_grade_min)):
                label, conf = Label.LIKELY_BLACK_ICE, Confidence.HIGH
            elif report.rating == "skated" or report.grade is not None:
                label, conf = Label.ROUGH_ICE, Confidence.HIGH
            if label is not score.label or label in (Label.LIKELY_BLACK_ICE, Label.ROUGH_ICE):
                why = (said + ".", lasts + ", unless more snow falls on the ice.")
        else:
            why = (*score.why, f"{said}, but more snow fell after it, so the report no longer sets the color.")
    elif report.rating == "snow":
        cleared = any(d > report.day and c in (SurfaceClass.CRACKED, SurfaceClass.ICE) for d, c in s2_classes.items())
        if not cleared:
            label, conf = Label.SNOW_COVERED, Confidence.HIGH
            why = (said + ".", lasts + ", unless a clear satellite look shows bare ice.")
        else:
            why = (*score.why, f"{said}, but a clear satellite look after it showed bare ice.")
    elif report.rating == "water":
        if label is Label.OPEN_WATER:
            conf = Confidence.HIGH
        why = (f"{said}, so the ice model started over from open water that day.", *score.why)
    who = "You reported" if report.source == "owner" else "Reported"
    # Notes are never published (status.json is public): they stay on the review page.
    parts = [f"{who} {_PHRASE[report.rating]} on {_fmt(report.day)}{grade}"]
    if report.week_count >= 2:
        parts.append(f"{report.week_count} reports this week")
    reason = "; ".join([*parts, score.reason])
    return replace(score, label=label, confidence=conf, reason=reason, why=why)
