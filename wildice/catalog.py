"""Build the watched-lake catalog from the OpenStreetMap Alaska extract."""
from __future__ import annotations

import json
from dataclasses import replace
from pathlib import Path

import requests
from shapely.geometry import Point, mapping, shape

from wildice.depths import attach_depths, load_points
from wildice.config import Config, load_config
from wildice.geo import LineIndex, area_acres, interior
from wildice.models import Lake
from wildice.osm_extract import download_extract, read_layers

NARROW_WARNING = "Lake too narrow for satellite readings"
EXTRACT_PATH = Path(".cache/osm/alaska-latest.osm.pbf")
DRAWN_PATH = Path("areas.geojson")  # hand-drawn skate areas (marsh, river...) the map lacks


def _lake_id(feat: dict) -> str:
    p = feat["properties"]
    return ("r" if p["type"] == "relation" else "w") + str(p["id"])


def _line_geoms(feats: list[dict]) -> list:
    geoms = []
    for f in feats:
        g = shape(f["geometry"])
        if g.geom_type in ("Polygon", "MultiPolygon"):
            g = g.boundary
        if not g.is_empty:
            geoms.append(g)
    return geoms


def _plain(geom) -> dict:
    return json.loads(json.dumps(mapping(geom)))


def min_acres_near_road(road_mi: float, f) -> float:
    """Smallest lake kept at this distance from a road: grows linearly with distance."""
    frac = min(1.0, max(0.0, road_mi / f.max_road_miles)) if f.max_road_miles > 0 else 1.0
    return f.min_area_acres_at_road + (f.min_area_acres - f.min_area_acres_at_road) * frac


def build_catalog(water: list[dict], roads: list[dict], trails: list[dict],
                  cfg: Config, drawn: list[dict] = ()) -> list[Lake]:
    road_idx = LineIndex(_line_geoms(roads))
    trail_idx = LineIndex(_line_geoms(trails))
    f = cfg.filters
    pinned = set(cfg.pinned)
    include = set(cfg.include_lakes)  # named lakes people skate, kept whatever their size or access
    lakes: list[Lake] = []
    areas = [replace(a, road_mi=road_idx.nearest_miles(shape(a.interior)),
                     trail_mi=trail_idx.nearest_miles(shape(a.interior)))
             for a in skate_areas(water, cfg) + river_areas(water, cfg) + drawn_areas(drawn)]
    for feat in water:
        if feat["properties"].get("skate_area"):
            continue
        geom = shape(feat["geometry"])
        if geom.geom_type not in ("Polygon", "MultiPolygon") or geom.is_empty:
            continue
        lake_id = _lake_id(feat)
        is_pinned = lake_id in pinned or (feat["properties"].get("tags") or {}).get("name") in include
        acres = area_acres(geom)
        smallest = min(f.min_area_acres, f.min_area_acres_at_road)
        if acres < smallest and not is_pinned:
            continue
        road = road_idx.nearest_miles(geom)
        trail = trail_idx.nearest_miles(geom)
        near_road = (road is not None and road <= f.max_road_miles
                     and acres >= min_acres_near_road(road, f))
        near_trail = (trail is not None and trail <= f.max_trail_miles
                      and acres >= f.min_area_acres)
        if not (near_road or near_trail) and not is_pinned:
            continue
        inner = interior(geom, cfg.imagery.shore_buffer_m)
        if inner is None and not is_pinned:
            continue
        pt = geom.representative_point()
        lakes.append(Lake(
            id=lake_id,
            name=(feat["properties"].get("tags") or {}).get("name"),
            area_acres=acres,
            road_mi=road,
            trail_mi=trail,
            lat=pt.y,
            lon=pt.x,
            interior=_plain(inner) if inner is not None else None,
            warning=NARROW_WARNING if inner is None else None,
        ))
    # Ponds inside a skate area are part of it.
    shapes = [shape(a.interior) for a in areas]
    lakes = [l for l in lakes if not any(s.contains(Point(l.lon, l.lat)) for s in shapes)]
    return drop_duplicates(lakes) + areas


def skate_areas(water: list[dict], cfg: Config) -> list[Lake]:
    """Named wetlands people skate as one big area (config skate_areas, e.g. Potter
    Marsh): every mapped piece with that name joined into one, kept whatever its size
    or road distance. No ice model for them: their state comes from skaters' reports."""
    from shapely.ops import unary_union
    pieces: dict[str, list] = {}
    for feat in water:
        if feat["properties"].get("skate_area"):
            name = (feat["properties"].get("tags") or {}).get("name")
            pieces.setdefault(name, []).append(feat)
    out = []
    for name, feats in pieces.items():
        geom = unary_union([shape(f["geometry"]) for f in feats])
        if geom.is_empty:
            continue
        biggest = max(feats, key=lambda f: shape(f["geometry"]).area)
        tags = biggest["properties"].get("tags") or {}
        kind = "marsh" if tags.get("natural") == "wetland" else "river" if tags.get("water") in ("river", "stream", "canal", "oxbow") else "marsh"
        pt = geom.representative_point()
        out.append(Lake(id=_lake_id(biggest), name=name, area_acres=area_acres(geom), road_mi=None,
                        trail_mi=None, lat=pt.y, lon=pt.x, interior=_plain(geom.simplify(0.0001)),
                        warning=None, kind=kind))
    return out


def river_areas(water: list[dict], cfg: Config) -> list[Lake]:
    """Rivers and sloughs people skate (config river_areas): a strip `width_m` wide
    along every mapped line with that name, kind 'river' (labelled from reports)."""
    import math
    from shapely import transform as _tf
    from shapely.ops import unary_union
    out = []
    for r in cfg.river_areas:
        lines = [shape(f["geometry"]) for f in water if f["properties"].get("river_line")
                 and (f["properties"].get("tags") or {}).get("name") == r["name"]]
        if not lines:
            continue
        geom = unary_union(lines)
        k = 111_320 * math.cos(math.radians(geom.centroid.y))
        to_m = lambda xy: xy * [k, 110_540]
        strip = _tf(_tf(geom, to_m).buffer(r["width_m"] / 2, cap_style=2), lambda xy: xy / [k, 110_540])
        strip = strip.simplify(0.00003)
        pt = strip.representative_point()
        out.append(Lake(id=r["id"], name=r["name"], area_acres=area_acres(strip), road_mi=None, trail_mi=None,
                        lat=pt.y, lon=pt.x, interior=_plain(strip), warning=None, kind="river"))
    return out


def drawn_areas(features) -> list[Lake]:
    """Skate areas drawn by hand (areas.geojson) where the map has no outline, e.g. a
    marsh and the river through it, which freeze differently. Each feature needs
    properties id, name and kind; ponds inside one become part of it."""
    out = []
    for f in features:
        p = f["properties"]
        geom = shape(f["geometry"])
        if geom.is_empty:
            continue
        pt = geom.representative_point()
        out.append(Lake(id=p["id"], name=p["name"], area_acres=area_acres(geom), road_mi=None, trail_mi=None,
                        lat=pt.y, lon=pt.x, interior=_plain(geom), warning=None, kind=p["kind"]))
    return out


def load_drawn(path: Path = DRAWN_PATH) -> list[dict]:
    if not path.exists():
        return []
    return json.loads(path.read_text(encoding="utf-8"))["features"]


def drop_duplicates(lakes: list[Lake]) -> list[Lake]:
    """OpenStreetMap sometimes maps a lake twice (a named way and an unnamed relation):
    drop an unnamed lake that mostly overlaps a named one."""
    from shapely import STRtree
    named = [(l, shape(l.interior)) for l in lakes if l.name and l.interior]
    if not named:
        return lakes
    tree = STRtree([g for _, g in named])
    drop = set()
    for lake in lakes:
        if lake.name or not lake.interior:
            continue
        g = shape(lake.interior)
        for j in tree.query(g):
            h = named[j][1]
            if g.intersection(h).area > 0.5 * min(g.area, h.area):
                drop.add(lake.id)
                break
    return [l for l in lakes if l.id not in drop]


def write_catalog(lakes: list[Lake], path: Path) -> None:
    features = []
    for lake in lakes:
        props = {k: v for k, v in lake.__dict__.items() if k != "interior"}
        features.append({"type": "Feature", "geometry": lake.interior, "properties": props})
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"type": "FeatureCollection", "features": features}),
                    encoding="utf-8", newline="\n")
    write_map_catalog(lakes, map_path(path))


# The map's copy (lakes.map.geojson beside the catalog): coordinates to 5 decimals (~1 m)
# and outlines simplified by ~1 m, about a sixth of the download. Only the app reads it;
# the model keeps using the full catalog, so forecasts don't change.
MAP_TOLERANCE_DEG = 1e-5
MAP_DIGITS = 5


def _round_coords(c):
    if isinstance(c[0], (int, float)):
        return [round(c[0], MAP_DIGITS), round(c[1], MAP_DIGITS)]
    return [_round_coords(x) for x in c]


def _map_props(props: dict) -> dict:
    out = {}
    for k, v in props.items():
        if isinstance(v, float):
            v = round(v, MAP_DIGITS if k in ("lat", "lon") else 3)
        out[k] = v
    return out


def map_path(path: Path) -> Path:
    path = Path(path)
    return path.with_name(path.name.replace(".geojson", ".map.geojson"))


def write_map_catalog(lakes: list[Lake], path: Path) -> None:
    features = []
    for lake in lakes:
        geometry = None  # too narrow for an interior: no outline, as in the catalog
        if lake.interior:
            g = shape(lake.interior)
            small = g.simplify(MAP_TOLERANCE_DEG, preserve_topology=True)
            geom = mapping(small if not small.is_empty else g)
            geometry = {"type": geom["type"], "coordinates": _round_coords(json.loads(json.dumps(geom["coordinates"])))}
        props = {k: v for k, v in lake.__dict__.items() if k != "interior"}
        features.append({"type": "Feature", "geometry": geometry, "properties": _map_props(props)})
    Path(path).write_text(json.dumps({"type": "FeatureCollection", "features": features}, separators=(",", ":")),
                          encoding="utf-8", newline="\n")


def load_catalog(path: Path) -> list[Lake]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    return [Lake(interior=f["geometry"], **f["properties"]) for f in data["features"]]


def main() -> None:
    cfg = load_config(Path("config.yaml"))
    pbf = download_extract(EXTRACT_PATH, requests.Session())
    water, roads, trails = read_layers(pbf, cfg.region.bbox, cfg.skate_areas,
                                       tuple(r["name"] for r in cfg.river_areas))
    lakes = attach_depths(build_catalog(water, roads, trails, cfg, load_drawn()), load_points())
    write_catalog(lakes, Path("site/data/lakes.geojson"))
    print(f"wrote {len(lakes)} lakes")


if __name__ == "__main__":
    main()
