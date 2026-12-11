"""When each satellite should next pass over a lake.

Each satellite's orbit repeats exactly: a Sentinel-2 satellite is back over the same
ground every 10 days, Sentinel-1 every 12, Landsat 8 or 9 every 16. So a pass logged
over a lake in the last cycle predicts the next one: same time of day, one cycle later.
Several satellites of a kind and overlapping paths just mean more logged passes.

The log fills from the scene catalog whenever the daily run asks it (before any cloud
filtering: a cloudy pass still happened). A satellite that stopped imaging, like the
photo satellites in the dark of winter, drops out once its last pass is a cycle old.
"""
from __future__ import annotations

import json
from collections.abc import Iterable, Mapping
from datetime import date, datetime, timedelta
from pathlib import Path

from shapely import STRtree
from shapely.geometry import shape

from wildice.models import Lake
from wildice.scenes import SENSORS, Scene

CYCLE_DAYS = {"s2": 10, "s1": 12, "ls": 16}
KEEP_DAYS = 40            # log long enough to hold two Landsat cycles
SAME_PASS = timedelta(minutes=30)  # neighbouring tiles of one pass are minutes apart
SLACK = timedelta(days=1)

# lake id -> sensor -> pass times (UTC)
PassLog = dict[str, dict[str, list[datetime]]]


def _distinct(times: Iterable[datetime]) -> list[datetime]:
    """Sorted, with tiles of the same pass (minutes apart) folded into the first."""
    out: list[datetime] = []
    for t in sorted(times):
        if not out or t - out[-1] > SAME_PASS:
            out.append(t)
    return out


def log_scenes(log: PassLog, lakes: Iterable[Lake], scenes: list[Scene]) -> PassLog:
    """Add each scene's time to every lake it covers."""
    if not scenes:
        return log
    tree = STRtree([s.footprint for s in scenes])
    for lake in lakes:
        if lake.interior is None:
            continue
        hits = tree.query(shape(lake.interior), predicate="intersects")
        if not len(hits):
            continue
        by_sensor = log.setdefault(lake.id, {})
        for i in hits:
            sc = scenes[int(i)]
            by_sensor.setdefault(sc.sensor, []).append(sc.time)
        for sensor in by_sensor:
            by_sensor[sensor] = _distinct(by_sensor[sensor])
    return log


def load_log(path: Path, since: date) -> PassLog:
    """Saved pass times from `since` on; junk dropped."""
    try:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    out: PassLog = {}
    if not isinstance(raw, dict):
        return out
    for lake_id, by_sensor in raw.items():
        if not isinstance(by_sensor, dict):
            continue
        kept: dict[str, list[datetime]] = {}
        for sensor, times in by_sensor.items():
            if sensor not in SENSORS or not isinstance(times, list):
                continue
            good = []
            for t in times:
                try:
                    when = datetime.fromisoformat(str(t))
                except ValueError:
                    continue
                if when.tzinfo is not None and when.date() >= since:
                    good.append(when)
            if good:
                kept[sensor] = _distinct(good)
        if kept:
            out[str(lake_id)] = kept
    return out


def save_log(path: Path, log: PassLog, since: date) -> None:
    """Write the log, dropping passes before `since`."""
    data = {}
    for lake_id in sorted(log):
        by_sensor = {s: [t.isoformat() for t in ts if t.date() >= since]
                     for s, ts in sorted(log[lake_id].items())}
        by_sensor = {s: ts for s, ts in by_sensor.items() if ts}
        if by_sensor:
            data[lake_id] = by_sensor
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(data, fh, separators=(",", ":"))
        fh.write("\n")


def upcoming(by_sensor: Mapping[str, list[datetime]] | None, now: datetime,
             horizon_days: int = 16) -> list[tuple[str, datetime]]:
    """Predicted passes after `now` and within the horizon, soonest first.

    Only passes from the last cycle (plus a day of slack) are projected forward, so a
    satellite that stopped imaging the lake stops being predicted."""
    out: list[tuple[str, datetime]] = []
    end = now + timedelta(days=horizon_days)
    for sensor, times in (by_sensor or {}).items():
        cycle = timedelta(days=CYCLE_DAYS[sensor])
        predicted = []
        for t in times:
            if t <= now - cycle - SLACK or t > now:
                continue
            nxt = t + cycle
            while nxt <= now:
                nxt += cycle
            while nxt <= end:
                predicted.append(nxt)
                nxt += cycle
        out += [(sensor, t) for t in _distinct(predicted)]
    return sorted(out, key=lambda p: p[1])
