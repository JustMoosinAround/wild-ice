"""Collect measured lake ice thickness from agencies into observations.yaml. Walled off.

    python -m reference.measured.fetch

Sources (all public, no key):
- NWS Alaska-Pacific River Forecast Center ice thickness map (weather.gov/aprfc/IceThickness):
  the JSON files behind it, history and this season. Readings are inches.
- Alaska DOT&PF Lake Hood ice depth table (dot.alaska.gov), 2-4 drill holes at 8 spots.
  The page only shows the latest round, so history builds up one run at a time.
- Municipality of Anchorage ice status (the Muni rows the app already keeps, /api/muni):
  measured depth at Westchester, Cheney, DeLong and Jewel. Also latest only.

New readings are merged into observations.yaml (nothing is ever dropped). Only readings on
a lake in our catalog are kept: the site point inside the outline or within MATCH_M of it.
Nothing in the daily run reads this. Compare with the model: reference.measured.compare.
"""
from __future__ import annotations

import html
import json
import re
import sys
from datetime import date, datetime
from pathlib import Path

import yaml
from shapely.geometry import Point, shape

from wildice.weather import make_session

HERE = Path(__file__).parent
OBS = HERE / "observations.yaml"
LAKES = Path("site/data/lakes.geojson")
NWS = "https://www.weather.gov/source/aprfc/"
DOT_URL = "https://dot.alaska.gov/anc/business-lake-hood-ice-conditions.shtml"
MUNI_URL = "https://wild-ice.wild-ice-worker.workers.dev/api/muni"
LAKE_HOOD = "r2314121"
MATCH_M = 100
CM = 2.54
# dot.alaska.gov rejects plain script user agents.
BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"

HEADER = """\
# Measured lake ice thickness from agencies, matched to lakes in our catalog.
# WALLED OFF: nothing in the daily run, alerts or labels reads this file. Written by
# `python -m reference.measured.fetch`; compared with the ice model by
# `python -m reference.measured.compare`. Delete reference/measured/ to roll it back.
# thickness_cm: mean of the readings that day; readings_cm: each hole, where given.
# snow_cm: snow on the ice where the source gives it. Sources: FINDINGS.md.
"""


class Matcher:
    """Lake id for a point: inside an outline, or the nearest one within MATCH_M."""

    def __init__(self, path: Path = LAKES):
        fc = json.loads(Path(path).read_text(encoding="utf-8"))
        self.shapes = {f["properties"]["id"]: shape(f["geometry"]) for f in fc["features"] if f.get("geometry")}
        self.ids = {f["properties"]["id"] for f in fc["features"]}

    def lake_at(self, lon: float, lat: float) -> str | None:
        pt = Point(lon, lat)
        best, hit = None, None
        for lake_id, g in self.shapes.items():
            if g.contains(pt):
                return lake_id
            d = g.distance(pt) * 111_000  # degrees to metres, near enough at this scale
            if d <= MATCH_M and (best is None or d < best):
                best, hit = d, lake_id
        return hit


def _num(text) -> float | None:
    try:
        v = float(str(text).strip())
    except (TypeError, ValueError):
        return None
    return v if v >= 0 else None


def nws_features(docs: list[dict]) -> list[dict]:
    """Every site feature in the NWS files, whatever their nesting (years/months)."""
    out = []

    def walk(node):
        if isinstance(node, dict):
            if node.get("type") == "Feature":
                out.append(node)
                return
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)

    for d in docs:
        walk(d)
    return out


def nws_observations(features: list[dict], match: Matcher) -> list[dict]:
    rows = []
    for f in features:
        p = f.get("properties") or {}
        lon, lat = f["geometry"]["coordinates"][:2]
        lake_id = match.lake_at(lon, lat)
        if not lake_id:
            continue
        snow = _num(p.get("snowDepth"))
        for when, value in p.get("data") or []:
            inches = _num(value)
            if inches is None:
                continue
            row = {"lake_id": lake_id, "day": str(when)[:10], "thickness_cm": round(inches * CM, 1),
                   "source": "nws", "site": p.get("lid") or p.get("name"), "site_name": p.get("name")}
            if snow is not None:
                row["snow_cm"] = round(snow * CM, 1)
            if p.get("publicNotes"):
                row["note"] = str(p["publicNotes"])
            rows.append(row)
    return rows


def fetch_nws(session, today: date) -> list[dict]:
    docs = []
    names = ["it_extra"] + [f"it_waterYr_{y}" for y in (today.year - 1, today.year, today.year + 1)] \
        + [f"it_{y}" for y in (today.year - 1, today.year)]
    for name in names:
        r = session.get(NWS + name + ".json", timeout=60)
        if r.status_code != 200:
            continue  # next water year's file doesn't exist yet
        try:
            docs.append(r.json())
        except ValueError:
            pass
    return nws_features(docs)


def dot_observations(page: str) -> list[dict]:
    """Lake Hood table: Location | Date Taken | Depth ('11" 10" 9"'). One row per day,
    all holes together."""
    by_day: dict[str, list[float]] = {}
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", page, flags=re.S | re.I):
        cells = [html.unescape(re.sub(r"<[^>]+>", "", c)).strip()
                 for c in re.findall(r"<td[^>]*>(.*?)</td>", tr, flags=re.S | re.I)]
        if len(cells) < 3:
            continue
        try:
            day = datetime.strptime(cells[1], "%m/%d/%Y").date().isoformat()
        except ValueError:
            continue
        inches = [float(x) for x in re.findall(r"(\d+(?:\.\d+)?)\s*(?:\"|”|in)", cells[2])]
        by_day.setdefault(day, []).extend(inches)
    rows = []
    for day, inches in sorted(by_day.items()):
        if not inches:
            continue
        cm = [round(i * CM, 1) for i in inches]
        rows.append({"lake_id": LAKE_HOOD, "day": day, "thickness_cm": round(sum(cm) / len(cm), 1),
                     "readings_cm": cm, "source": "dot", "site": "lake-hood-8-spots",
                     "site_name": "Lake Hood Seaplane Base (Hood and Spenard)"})
    return rows


def muni_observations(rows: list[dict], lake_ids: set[str]) -> list[dict]:
    out = []
    for r in rows:
        if r.get("source") != "muni" or r.get("place_id") not in lake_ids:
            continue
        inches = _num(r.get("depth_in"))
        if inches is None or not r.get("muni_day"):
            continue
        out.append({"lake_id": r["place_id"], "day": r["muni_day"], "thickness_cm": round(inches * CM, 1),
                    "source": "muni", "site": r["place_id"], "note": r.get("condition") or None})
    return [{k: v for k, v in o.items() if v is not None} for o in out]


def key(o: dict) -> tuple:
    return (o["source"], str(o["site"]), o["lake_id"], str(o["day"]))


def merge(old: list[dict], new: list[dict]) -> tuple[list[dict], int]:
    seen = {key(o): o for o in old}
    added = 0
    for o in new:
        if key(o) not in seen:
            added += 1
        seen[key(o)] = o  # a source may correct a reading: keep its latest
    rows = sorted(seen.values(), key=lambda o: (str(o["day"]), o["lake_id"], o["source"], str(o["site"])))
    return rows, added


def load(path: Path = OBS) -> list[dict]:
    if not path.exists():
        return []
    doc = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    return doc.get("observations") or []


def save(rows: list[dict], path: Path = OBS) -> None:
    for r in rows:
        r["day"] = str(r["day"])
    body = yaml.safe_dump({"title": "Measured lake ice thickness", "observations": rows},
                          sort_keys=False, allow_unicode=True, width=120)
    path.write_text(HEADER + body, encoding="utf-8", newline="\n")


def main() -> int:
    session = make_session()
    match = Matcher()
    new, notes = [], []
    try:
        new += nws_observations(fetch_nws(session, date.today()), match)
    except Exception as exc:  # one source down shouldn't stop the others
        notes.append(f"nws: {exc}")
    try:
        r = session.get(DOT_URL, timeout=60, headers={"User-Agent": BROWSER_UA, "Accept": "text/html"})
        r.raise_for_status()
        dot = dot_observations(r.text)
        if not dot:
            notes.append("dot: no table rows (page changed or rejected)")
        new += dot
    except Exception as exc:
        notes.append(f"dot: {exc}")
    try:
        r = session.get(MUNI_URL, timeout=60)
        r.raise_for_status()
        new += muni_observations(r.json().get("rows") or [], match.ids)
    except Exception as exc:
        notes.append(f"muni: {exc}")
    rows, added = merge(load(), new)
    save(rows)
    by_src = {s: sum(o["source"] == s for o in rows) for s in ("nws", "dot", "muni")}
    print(f"{added} new reading(s); {len(rows)} in all ({', '.join(f'{k} {v}' for k, v in by_src.items())})")
    for n in notes:
        print("skipped " + n)
    return 0


if __name__ == "__main__":
    sys.exit(main())
