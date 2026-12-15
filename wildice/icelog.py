"""The daily job's view of the Ice Log: reports, pin/hide prefs and the review count,
fetched from the Cloudflare worker (worker/) with a service token.

Friends' reports never touch the public repo. A friend's report whose photo or phone
location is too far from the chosen lake is dropped as "wrong lake"; one without any
location is kept and flagged. The owner's reports are always trusted.
"""
from __future__ import annotations

import logging
from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field, replace
from datetime import date, timedelta

import requests
import shapely
from shapely.geometry import shape

from wildice.config import Config
from wildice.geo import _project, _TO_AK
from wildice.models import Lake
from wildice.reports import GRADES, HAZARDS, RATINGS, STAGES, Report

log = logging.getLogger(__name__)

TIMEOUT_S = 30


@dataclass(frozen=True)
class Export:
    reports: list[dict]
    prefs: list[dict]
    pending_comments: int
    pending_photos: int
    featured: list[dict] = field(default_factory=list)  # {lake_id, public_id, created_at}
    owner_saved: list[str] = field(default_factory=list)  # the owner's "My lakes"


def fetch_export(base_url: str, token: str, since: date,
                 session: requests.Session) -> Export | None:
    """Everything the daily run needs from the worker; None (and a log line) on any
    failure, so a worker outage never stops the run. The token is never logged."""
    try:
        r = session.get(f"{base_url.rstrip('/')}/api/export", params={"since": since.isoformat()},
                        headers={"Authorization": f"Bearer {token}"}, timeout=TIMEOUT_S)
        r.raise_for_status()
        data = r.json()
        pending = data["pending"]
        return Export(list(data["reports"]), list(data["prefs"]),
                      int(pending["comments"]), int(pending["photos"]),
                      list(data.get("featured") or []),
                      [str(i) for i in (data.get("owner_saved") or [])])
    except requests.HTTPError as exc:
        status = exc.response.status_code if exc.response is not None else "?"
        log.error("ice log unavailable: HTTP %s", status)
    except requests.RequestException as exc:
        log.error("ice log unavailable: %s", type(exc).__name__)
    except (ValueError, KeyError, TypeError) as exc:
        log.error("ice log: unexpected response (%s)", type(exc).__name__)
    return None


def _distance_m(lake: Lake, lat: float, lon: float) -> float:
    x, y = _TO_AK.transform(lon, lat)
    return _project(shape(lake.interior)).distance(shapely.Point(x, y))


def _hazards(v) -> tuple[str, ...]:
    """The worker sends hazards as "cracks,snow"; unknown ones are dropped."""
    got = str(v or "").split(",")
    return tuple(h for h in HAZARDS if h in got)


def _num(v) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def reports_from_export(rows: Iterable[Mapping], lakes: Mapping[str, Lake], run_date: date,
                        season_start: date, cfg: Config) -> dict[str, Report]:
    """Newest usable report per lake, with how many usable reports it had this week."""
    kept: dict[str, list[tuple[date, str, Report]]] = defaultdict(list)
    for row in rows:
        try:
            lake = lakes.get(str(row["lake_id"]))
            day = date.fromisoformat(str(row["day"]))
            rating, grade = row["rating"], row.get("grade")
        except (KeyError, TypeError, ValueError):
            continue
        if lake is None or rating not in RATINGS or (grade is not None and grade not in GRADES):
            continue
        if not season_start <= day <= run_date:
            continue
        source = "owner" if row.get("role") == "owner" else "friend"
        verified = "ok"
        lat, lon = row.get("lat"), row.get("lon")
        if source == "friend":
            if lat is None or lon is None:
                verified = "no_gps"
            elif lake.interior is not None and _distance_m(lake, lat, lon) > cfg.icelog.max_gps_m:
                continue  # wrong lake
        tm = row.get("track_minutes")
        report = Report(day, rating, str(row.get("note") or ""), grade=grade, source=source,
                        verified=verified, track_minutes=int(tm) if isinstance(tm, int) else None,
                        ice_cm=_num(row.get("ice_cm")), white_ice_cm=_num(row.get("white_ice_cm")),
                        snow_cm=_num(row.get("snow_cm")), water_c=_num(row.get("water_c")),
                        stage=row.get("stage") if row.get("stage") in STAGES else None,
                        hazards=_hazards(row.get("hazards")))
        kept[lake.id].append((day, str(row.get("created_at") or ""), report))
    out: dict[str, Report] = {}
    week_start = run_date - timedelta(days=6)
    for lake_id, items in kept.items():
        items.sort(key=lambda t: (t[0], t[1]))
        week = sum(1 for d, _, _ in items if d >= week_start)
        newest = items[-1][2]
        out[lake_id] = replace(newest, week_count=max(1, week))
    return out


def merge_reports(repo: Mapping[str, Report], icelog: Mapping[str, Report]) -> dict[str, Report]:
    """Repo reports (owner, before the Ice Log) and Ice Log reports: later day wins,
    the Ice Log on a tie."""
    out = dict(repo)
    for lake_id, rep in icelog.items():
        old = out.get(lake_id)
        if old is None or rep.day >= old.day:
            out[lake_id] = rep
    return out
