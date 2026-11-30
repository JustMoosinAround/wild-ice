"""Stand-in groups: remote lakes near each other share one satellite check.

Lots of small backcountry lakes (the Swanson River and Swan Lake canoe country, say) sit
within a few miles of each other and freeze alike, and few people skate them. Checking
each one costs satellite requests every run. Instead the biggest lake of a cluster is
checked and the others borrow its look ("via <lake>"); each lake still runs its own ice
model on its own weather, and the borrowed look never feeds that model.
"""
from __future__ import annotations

import math

from wildice.models import Lake


def _miles(a: Lake, b: Lake) -> float:
    k = math.cos(math.radians((a.lat + b.lat) / 2))
    return math.hypot((a.lat - b.lat) * 69.05, (a.lon - b.lon) * 69.17 * k)


def stand_ins(lakes: list[Lake], radius_mi: float, max_acres: float, min_road_mi: float,
              keep: frozenset[str] = frozenset()) -> dict[str, str]:
    """{member lake id: stand-in lake id}. Members: lakes up to `max_acres`, at least
    `min_road_mi` from a road (or unknown), not in `keep` (pinned, skated, named
    favourites) and not marshes or rivers. The biggest ungrouped one leads a group of
    the others within `radius_mi`; a lake alone stays on its own."""
    if radius_mi <= 0:
        return {}
    pool = [l for l in lakes if l.interior is not None and l.kind is None and l.id not in keep
            and l.area_acres <= max_acres and (l.road_mi is None or l.road_mi >= min_road_mi)]
    pool.sort(key=lambda l: (-l.area_acres, l.id))
    out: dict[str, str] = {}
    led: set[str] = set()
    for lead in pool:
        if lead.id in out or lead.id in led:
            continue
        members = [l for l in pool if l.id != lead.id and l.id not in out and l.id not in led
                   and _miles(lead, l) <= radius_mi]
        if not members:
            continue
        led.add(lead.id)
        for m in members:
            out[m.id] = lead.id
    return out
