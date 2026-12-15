"""Saves the map's zones: USGS watersheds around our lakes, to site/data/watersheds.geojson.

Zoomed out, the map shows lakes as zones, like an avalanche forecast map: the large
watersheds (HUC8) all the way out, the smaller ones (HUC10) one step in. The browser
colors each zone from that day's lake labels (site/calmmap.js), so this only needs a
rerun when the lake catalog grows into a new area:

    python tools/watersheds.py

Source: USGS Watershed Boundary Dataset (public domain), from The National Map.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import requests
from shapely.geometry import Point, mapping, shape

ROOT = Path(__file__).resolve().parents[1]
LAKES = ROOT / "site/data/lakes.geojson"
OUT = ROOT / "site/data/watersheds.geojson"
WBD = "https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/{layer}/query"
LEVELS = {8: 4, 10: 5}  # HUC level -> map service layer
SIMPLIFY = {8: 0.006, 10: 0.003}  # degrees; borders stay smooth at the zooms they show


def fetch(level: int, bbox: tuple[float, float, float, float], session=requests) -> list[dict]:
    r = session.get(WBD.format(layer=LEVELS[level]), timeout=120, params={
        "geometry": ",".join(f"{v:.3f}" for v in bbox), "geometryType": "esriGeometryEnvelope", "inSR": 4326,
        "spatialRel": "esriSpatialRelIntersects", "outFields": f"huc{level},name", "outSR": 4326,
        "maxAllowableOffset": SIMPLIFY[level] / 2, "geometryPrecision": 4, "f": "geojson"})
    r.raise_for_status()
    data = r.json()
    if data.get("exceededTransferLimit"):
        raise SystemExit(f"HUC{level}: the service cut the list short; split the box")
    return data["features"]


def zones(features: list[dict], level: int, points: list[tuple[float, float]]) -> list[dict]:
    """The watersheds that hold at least one lake, simplified, as {id, name, level} features."""
    out = []
    for f in features:
        g = shape(f["geometry"])
        if not any(g.contains(Point(p)) for p in points):
            continue
        g = g.simplify(SIMPLIFY[level], preserve_topology=True)
        p = f["properties"]
        out.append({"type": "Feature", "properties": {"id": str(p[f"huc{level}"]), "name": p["name"], "level": level},
                    "geometry": json.loads(json.dumps(mapping(g)), parse_float=lambda s: round(float(s), 4))})
    return out


def main() -> None:
    lakes = json.loads(LAKES.read_text(encoding="utf-8"))["features"]
    points = [(f["properties"]["lon"], f["properties"]["lat"]) for f in lakes]
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    bbox = (min(xs) - 0.1, min(ys) - 0.1, max(xs) + 0.1, max(ys) + 0.1)
    feats = []
    for level in LEVELS:
        got = zones(fetch(level, bbox), level, points)
        print(f"HUC{level}: {len(got)} watersheds with lakes", file=sys.stderr)
        feats += got
    OUT.write_text(json.dumps({"type": "FeatureCollection", "source": "USGS Watershed Boundary Dataset (public domain)",
                               "features": feats}, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
