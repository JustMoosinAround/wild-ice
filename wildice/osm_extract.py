"""Lakes, roads and trails from the Geofabrik Alaska OpenStreetMap extract.

The extract is downloaded once (about 140 MB) and read locally with pyosmium.
Features come out in the same GeoJSON shape the catalog builder expects:
properties {"type": "way"|"relation", "id": int, "tags": {...}}.
"""
from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path

import osmium
import requests
from shapely import wkb
from shapely.geometry import box
from shapely.prepared import prep

EXTRACT_URL = "https://download.geofabrik.de/north-america/us/alaska-latest.osm.pbf"
USER_AGENT = "wildice/0.1 (personal lake-ice skating tool)"
MAX_AGE_S = 7 * 24 * 3600  # reuse a downloaded extract for up to a week
TIMEOUT_S = 120

Bbox = tuple[float, float, float, float]  # south, west, north, east

_LAKE_WATER = {"lake", "pond", "reservoir"}
_ROAD = re.compile(r"^(motorway|trunk|primary|secondary|tertiary|unclassified"
                   r"|residential|service)(_link)?$")
_TRAIL = re.compile(r"^(path|track|footway|bridleway)$")
_SNOWMOBILE = {"yes", "designated"}


def download_extract(path: Path, session: requests.Session) -> Path:
    """Download the Alaska extract to path unless a copy under a week old is there."""
    if path.exists() and time.time() - path.stat().st_mtime < MAX_AGE_S:
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(path.name + ".part")
    try:
        with session.get(EXTRACT_URL, stream=True, timeout=TIMEOUT_S,
                         headers={"User-Agent": USER_AGENT}) as resp:
            resp.raise_for_status()
            with open(part, "wb") as out:
                for chunk in resp.iter_content(chunk_size=1 << 20):
                    out.write(chunk)
        os.replace(part, path)
    finally:
        part.unlink(missing_ok=True)
    return path


def _is_lake(tags) -> bool:
    return tags.get("natural") == "water" and tags.get("water", "lake") in _LAKE_WATER


def _is_road(tags) -> bool:
    return bool(_ROAD.match(tags.get("highway", "")))


def _is_trail(tags) -> bool:
    return bool(_TRAIL.match(tags.get("highway", ""))) or tags.get("snowmobile") in _SNOWMOBILE


def is_private_way(tags) -> bool:
    """A road or trail the public can't use: a gated road, or somebody's driveway."""
    access = tags.get("access")
    return access in ("private", "no") or (tags.get("service") == "driveway" and access is None)


def read_public_ways(pbf_path: Path, boxes: tuple[Bbox, ...]) -> list:
    """Shapes of the public roads and trails that touch any of the boxes."""
    from shapely.ops import unary_union
    region = prep(unary_union([box(w, s, e, n) for s, w, n, e in boxes]))
    factory = osmium.geom.WKBFactory()
    out = []
    for obj in (osmium.FileProcessor(str(pbf_path)).with_locations()
                .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))):
        tags = obj.tags
        if not (_is_road(tags) or _is_trail(tags)) or is_private_way(tags) or len(obj.nodes) < 2:
            continue
        try:
            geom = wkb.loads(factory.create_linestring(obj), hex=True)
        except (RuntimeError, osmium.InvalidLocationError):
            continue
        if region.intersects(geom):
            out.append(geom)
    return out


def _feature(kind: str, osm_id: int, tags, geom) -> dict:
    return {"type": "Feature",
            "properties": {"type": kind, "id": osm_id, "tags": dict(tags)},
            "geometry": json.loads(json.dumps(geom.__geo_interface__))}


def read_layers(pbf_path: Path, bbox: Bbox, area_names: tuple[str, ...] = (),
                river_names: tuple[str, ...] = (),
                extra_ids: tuple[str, ...] = (), statewide: Bbox | None = None,
                statewide_min_acres: float = 0.0,
                places: list[dict] | None = None,
                more_boxes: tuple[Bbox, ...] = ()) -> tuple[list[dict], list[dict], list[dict]]:
    """(water, roads, trails) features that touch bbox, read from an OSM file. Named
    wetlands in `area_names` (marshes people skate) come with the water, marked skate_area.
    Lakes in `extra_ids` ("w123", "r456") come with the water wherever they are. With
    `statewide` (a bigger bbox), lakes there of `statewide_min_acres` or more come too,
    marked outside (roads and trails stay inside bbox), and communities (place nodes:
    city, town, village, hamlet) are added to `places`."""
    from wildice.geo import area_acres
    extra = set(extra_ids)
    wide = prep(box(statewide[1], statewide[0], statewide[3], statewide[2])) if statewide else None
    wanted = set(area_names)
    rivers = set(river_names)  # named river/slough lines, skated as a strip (catalog.river_areas)
    from shapely.ops import unary_union
    boxes = [bbox] + list(more_boxes)
    region = prep(unary_union([box(w, s, e, n) for s, w, n, e in boxes]))
    factory = osmium.geom.WKBFactory()
    water: list[dict] = []
    roads: list[dict] = []
    trails: list[dict] = []
    processor = (osmium.FileProcessor(str(pbf_path))
                 .with_locations()
                 .with_areas(osmium.filter.TagFilter(("natural", "water"), ("natural", "wetland"))))
    for obj in processor:
        if obj.is_node():
            if places is not None and wide is not None and obj.tags.get("place") in ("city", "town", "village", "hamlet"):
                loc = obj.location
                if loc.valid():
                    places.append({"name": obj.tags.get("name"), "place": obj.tags.get("place"),
                                   "lat": loc.lat, "lon": loc.lon})
            continue
        if obj.is_area():
            # a named marsh or river skated as one area (its water polygons, any water type)
            area = obj.tags.get("natural") in ("wetland", "water") and obj.tags.get("name") in wanted
            if not (_is_lake(obj.tags) or area):
                continue
            try:
                geom = wkb.loads(factory.create_multipolygon(obj), hex=True)
            except (RuntimeError, osmium.InvalidLocationError):
                continue  # broken multipolygon in the source data
            kind = "way" if obj.from_way() else "relation"
            inside = region.intersects(geom)
            outside = (not inside and wide is not None and _is_lake(obj.tags) and wide.intersects(geom)
                       and area_acres(geom) >= statewide_min_acres)
            if inside or outside or (kind[0] + str(obj.orig_id())) in extra:
                feat = _feature(kind, obj.orig_id(), obj.tags, geom)
                if not inside:
                    feat["properties"]["outside"] = True
                if area:
                    feat["properties"]["skate_area"] = True
                water.append(feat)
        elif obj.is_way():
            tags = obj.tags
            road, trail = _is_road(tags), _is_trail(tags)
            river = tags.get("waterway") in ("river", "stream", "canal") and tags.get("name") in rivers
            if not (road or trail or river) or len(obj.nodes) < 2:
                continue
            try:
                geom = wkb.loads(factory.create_linestring(obj), hex=True)
            except (RuntimeError, osmium.InvalidLocationError):
                continue
            if not region.intersects(geom):
                continue
            feat = _feature("way", obj.id, tags, geom)
            if river:
                feat["properties"]["river_line"] = True
                water.append(feat)
            if road:
                roads.append(feat)
            if trail:
                trails.append(feat)
    return water, roads, trails
