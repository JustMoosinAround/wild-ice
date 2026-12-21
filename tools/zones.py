"""Saves the map's zones to site/data/zones.geojson: NWS public forecast zones around our lakes.

Zoomed out, the map shows lakes as zones, like an avalanche forecast map. The zones are the
National Weather Service's Alaska forecast zones (the ones in winter storm warnings: Lower
Matanuska Valley, NW Kenai Peninsula...), since they're drawn around shared weather. The
browser colors each zone from that day's lake labels (site/calmmap.js), so this only needs
a rerun when the lake catalog grows into a new area or GROW changes:

    python tools/zones.py

Sources (public domain): api.weather.gov zones, and USGS Watershed Boundary Dataset
watersheds for the hand-made changes in GROW.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import requests
from shapely.geometry import Point, mapping, shape
from shapely.ops import polylabel, unary_union

ROOT = Path(__file__).resolve().parents[1]
LAKES = ROOT / "site/data/lakes.geojson"
OUT = ROOT / "site/data/zones.geojson"
NWS = "https://api.weather.gov/zones"
WBD = "https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/5/query"  # HUC10
HEADERS = {"User-Agent": "wild-ice-map (ice condition map)", "Accept": "application/geo+json"}
SIMPLIFY = 0.005  # degrees (~3 px at zoom 9, the closest zones show); a smaller download

# Whole watersheds (HUC10) added to a zone and cut out of its neighbors (owner's picks).
GROW = {
    "AKZ704": ["1902030202", "1902030203"],  # Portage: Twentymile River (and its flats), Placer River
}


def fetch_zones(session) -> list[dict]:
    r = session.get(NWS, params={"area": "AK", "type": "public", "include_geometry": "false"}, headers=HEADERS, timeout=60)
    r.raise_for_status()
    out = []
    for z in r.json()["features"]:
        zid = z["properties"]["id"]
        for attempt in range(3):
            try:
                g = session.get(f"{NWS}/forecast/{zid}", headers=HEADERS, timeout=60)
                g.raise_for_status()
                break
            except requests.RequestException:
                if attempt == 2:
                    raise
                time.sleep(2)
        d = g.json()
        if d.get("geometry"):
            out.append({"id": zid, "name": d["properties"]["name"], "geometry": shape(d["geometry"]).buffer(0)})
        time.sleep(0.2)
    return out


def fetch_watersheds(codes: list[str], session) -> dict:
    r = session.get(WBD, timeout=120, params={"where": "huc10 IN (%s)" % ",".join(f"'{c}'" for c in codes),
                                               "outFields": "huc10,name", "outSR": 4326, "f": "geojson"})
    r.raise_for_status()
    return {f["properties"]["huc10"]: shape(f["geometry"]).buffer(0) for f in r.json()["features"]}


def grow(zones: list[dict], adds: dict) -> list[dict]:
    """Add each zone's extra area to it and cut that area out of every other zone."""
    for zid, extra in adds.items():
        for z in zones:
            g = z["geometry"]
            z["geometry"] = (g.union(extra) if z["id"] == zid else g.difference(extra)).buffer(0)
    return [z for z in zones if not z["geometry"].is_empty]


def keep(zones: list[dict], points: list[tuple[float, float]]) -> list[dict]:
    """The zones that hold at least one lake, simplified, with a spot for the name, as GeoJSON."""
    out = []
    for z in zones:
        g = z["geometry"]
        if not any(g.contains(Point(p)) for p in points):
            continue
        g = g.simplify(SIMPLIFY, preserve_topology=True)
        biggest = max(getattr(g, "geoms", [g]), key=lambda part: part.area)
        at = polylabel(biggest, 0.005)
        out.append({"type": "Feature",
                    "properties": {"id": z["id"], "name": z["name"], "label_at": [round(at.x, 4), round(at.y, 4)]},
                    "geometry": json.loads(json.dumps(mapping(g)), parse_float=lambda s: round(float(s), 3))})  # ~100 m
    return out


def main() -> None:
    lakes = json.loads(LAKES.read_text(encoding="utf-8"))["features"]
    points = [(f["properties"]["lon"], f["properties"]["lat"]) for f in lakes]
    session = requests.Session()
    zones = fetch_zones(session)
    sheds = fetch_watersheds([c for codes in GROW.values() for c in codes], session)
    adds = {zid: unary_union([sheds[c] for c in codes]) for zid, codes in GROW.items()}
    feats = keep(grow(zones, adds), points)
    print(f"{len(feats)} forecast zones with lakes", file=sys.stderr)
    OUT.write_text(json.dumps({"type": "FeatureCollection",
                               "source": "NWS public forecast zones; USGS Watershed Boundary Dataset (public domain)",
                               "features": feats}, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
