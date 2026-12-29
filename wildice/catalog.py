"""Build the watched-lake catalog from the OpenStreetMap Alaska extract."""
from __future__ import annotations

import json
import math
from dataclasses import replace
from pathlib import Path

import requests
from shapely.geometry import Point, mapping, shape

from wildice.depths import attach_depths, load_points
from wildice.config import Config, load_config
from wildice.geo import LineIndex, area_acres, interior
from wildice.models import Lake
from wildice.osm_extract import download_extract, is_private_way, read_layers

NARROW_WARNING = "Lake too narrow for satellite readings"
EXTRACT_PATH = Path(".cache/osm/alaska-latest.osm.pbf")
PRIVATE_PATH = Path("state/private_lakes.geojson")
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


def _public(feats: list[dict]) -> list[dict]:
    return [f for f in feats if not is_private_way(f["properties"].get("tags") or {})]


def _plain(geom) -> dict:
    return json.loads(json.dumps(mapping(geom)))


def min_acres_near_road(road_mi: float, f) -> float:
    """Smallest lake kept at this distance from a road: grows linearly with distance."""
    frac = min(1.0, max(0.0, road_mi / f.max_road_miles)) if f.max_road_miles > 0 else 1.0
    return f.min_area_acres_at_road + (f.min_area_acres - f.min_area_acres_at_road) * frac


BIG_LAKE_ACRES = 1000


def near_town(geom, places: list[dict], miles: float) -> bool:
    """Is any community within `miles` of the lake's shore?"""
    import math
    from shapely.ops import nearest_points
    if not places or miles <= 0:
        return False
    c = geom.representative_point()
    k = math.cos(math.radians(c.y))
    for p in places:
        if abs(p["lat"] - c.y) > 0.5 or abs(p["lon"] - c.x) * k > 0.5:
            continue  # ~35 mi away at least: skip the exact check
        q = nearest_points(geom, Point(p["lon"], p["lat"]))[0]
        if math.hypot((q.x - p["lon"]) * 69.17 * k, (q.y - p["lat"]) * 69.0) <= miles:
            return True
    return False


def average_clusters(lakes: list[Lake], cfg: Config, keep: set[str] = frozenset(),
                     places: list[dict] = ()) -> list[Lake]:
    """Clusters of small lakes far from roads (config lake_areas) become one area each:
    their outlines joined, so the satellite look and the ice model cover them together.
    Lakes in `keep` (pinned, named in include_lakes, extra_lakes) stay on their own.
    The area's id is "g" + its biggest lake's id, so it stays put between rebuilds while
    that lake is in it."""
    import math
    import statistics
    from shapely.ops import unary_union
    if cfg.area_min_lakes <= 0:
        return lakes
    small = [l for l in lakes if l.kind is None and l.interior is not None and l.id not in keep
             and l.area_acres < cfg.area_max_acres and (l.road_mi is None or l.road_mi > cfg.area_min_road_mi)]

    def miles(a: Lake, b: Lake) -> float:
        k = math.cos(math.radians((a.lat + b.lat) / 2))
        return math.hypot((a.lon - b.lon) * 69.17 * k, (a.lat - b.lat) * 69.0)

    band = cfg.area_link_mi / 69.0
    order = sorted(range(len(small)), key=lambda i: small[i].lat)
    seen: set[int] = set()
    groups: list[list[Lake]] = []
    for start in order:
        if start in seen:
            continue
        seen.add(start)
        stack, group = [start], []
        while stack:
            i = stack.pop()
            group.append(small[i])
            for j, other in enumerate(small):
                if j not in seen and abs(other.lat - small[i].lat) <= band and miles(small[i], other) <= cfg.area_link_mi:
                    seen.add(j)
                    stack.append(j)
        if len(group) >= cfg.area_min_lakes:
            groups.append(group)
    gone = {l.id for g in groups for l in g}
    areas = []
    for g in groups:
        biggest = max(g, key=lambda l: l.area_acres)
        named = max((l for l in g if l.name), key=lambda l: l.area_acres, default=None)
        geom = unary_union([shape(l.interior) for l in g])
        pt = geom.representative_point()
        depths = [l.depth_m for l in g if l.depth_m is not None]
        roads = [l.road_mi for l in g if l.road_mi is not None]
        if named:
            name = f"Small lakes around {named.name}"
        else:  # no lake in it has a name: the nearest community's (within ~60 mi)
            near = min((p for p in places if p.get("name")),
                       key=lambda p: (p["lat"] - pt.y) ** 2 + ((p["lon"] - pt.x) * math.cos(math.radians(pt.y))) ** 2,
                       default=None)
            close = near and math.hypot(near["lat"] - pt.y, (near["lon"] - pt.x) * math.cos(math.radians(pt.y))) < 0.9
            name = f"Small lakes near {near['name']}" if close else "Small lakes"
        areas.append(Lake(
            id="g" + biggest.id,
            name=name,
            # The ice model sizes freeze-up by a lake's area: the typical member's.
            area_acres=statistics.median(l.area_acres for l in g),
            road_mi=min(roads) if roads else None, trail_mi=None, lat=pt.y, lon=pt.x,
            interior=_plain(geom.simplify(0.0001)),
            warning=(f"Averaged over {len(g)} small lakes far from a road "
                     f"({round(sum(l.area_acres for l in g)):,} acres in all). Each lake can differ."),
            depth_m=statistics.median(depths) if depths else None, kind="lakes"))
    return [l for l in lakes if l.id not in gone] + areas


def build_catalog(water: list[dict], roads: list[dict], trails: list[dict],
                  cfg: Config, drawn: list[dict] = (), places: list[dict] = ()) -> list[Lake]:
    road_idx = LineIndex(_line_geoms(roads))
    trail_idx = LineIndex(_line_geoms(trails))
    # Every road decides which lakes are kept; only public ones count as a lake's access.
    public_road_idx = LineIndex(_line_geoms(_public(roads)))
    public_trail_idx = LineIndex(_line_geoms(_public(trails)))
    f = cfg.filters
    pinned = set(cfg.pinned)
    include = set(cfg.include_lakes)  # named lakes people skate, kept whatever their size or access
    extra = set(cfg.extra_lakes)  # well-measured lakes outside the region (config extra_lakes)
    lakes: list[Lake] = []
    areas = [replace(a, road_mi=public_road_idx.nearest_miles(shape(a.interior)),
                     trail_mi=public_trail_idx.nearest_miles(shape(a.interior)))
             for a in skate_areas(water, cfg) + river_areas(water, cfg) + drawn_areas(drawn)]
    for feat in water:
        if feat["properties"].get("skate_area"):
            continue
        geom = shape(feat["geometry"])
        if geom.geom_type not in ("Polygon", "MultiPolygon") or geom.is_empty:
            continue
        lake_id = _lake_id(feat)
        is_pinned = (lake_id in pinned or lake_id in extra
                     or (feat["properties"].get("tags") or {}).get("name") in include)
        acres = area_acres(geom)
        if feat["properties"].get("outside"):
            # Statewide (config statewide): big lakes anywhere, medium ones by a community.
            # No roads are read out there, so no road or trail distance.
            keep = (acres >= cfg.statewide_min_acres
                    or (acres >= cfg.statewide_town_acres and near_town(geom, places, cfg.statewide_town_miles)))
            if not keep and not is_pinned:
                continue
            road = trail = None
        else:
            pt = geom.representative_point()
            focus = (feat["properties"].get("tags") or {}).get("name") and next(
                (a for a in cfg.focus_areas if a.holds(pt.y, pt.x)), None)
            smallest = min(f.min_area_acres, f.min_area_acres_at_road, focus.min_acres if focus else math.inf)
            if acres < smallest and not is_pinned:
                continue
            road = road_idx.nearest_miles(geom)
            trail = trail_idx.nearest_miles(geom)
            near_road = (road is not None and road <= f.max_road_miles
                         and acres >= min_acres_near_road(road, f))
            near_trail = (trail is not None and trail <= f.max_trail_miles
                          and acres >= f.min_area_acres)
            # Focus areas (config focus_areas): a named lake by a road or trail, from min_acres.
            in_focus = bool(focus) and acres >= focus.min_acres and any(
                d is not None and d <= focus.max_miles for d in (road, trail))
            if in_focus:
                is_pinned = True  # kept even if too narrow for satellite readings
            if not (near_road or near_trail or in_focus) and not is_pinned:
                continue
            road = public_road_idx.nearest_miles(geom)
            trail = public_trail_idx.nearest_miles(geom)
        inner = interior(geom, cfg.imagery.shore_buffer_m)
        if inner is None and not is_pinned:
            continue
        if inner is not None and acres > BIG_LAKE_ACRES:
            # Big lakes: an outline as fine as a satellite pixel is enough (Iliamna's full
            # shoreline is megabytes). Tolerance grows with the lake: ~2 m at 1,000 acres,
            # ~50 m at Iliamna, so the map and the satellite statistics barely change.
            tol_m = math.sqrt(acres * 4046.86) / 1000
            inner = inner.simplify(tol_m / 111_000, preserve_topology=True)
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


# The map's copies, beside the catalog (only the app reads them; the model keeps using the
# full catalog, so forecasts don't change). For slow connections the map starts from a small
# points file (lakes.points.json: every lake's properties, no outline) and fetches outlines
# in tiles (outlines/<tile>.json) as you zoom into an area. Lakes of BIG_TILE_ACRES or more
# share one tile, "big", fetched after the map is up: they show zoomed out.
# Outline encoding: each polygon is a list of rings; a ring is a flat list of integers,
# x and y times COORD_SCALE (~5 m), the first point whole and each next one as the change
# from the one before. Outlines are simplified by ~1 m first (bigger lakes more).
MAP_TOLERANCE_DEG = 1e-5
MAP_DIGITS = 5
COORD_SCALE = 20_000
BIG_TILE_ACRES = 5000


def _map_props(props: dict) -> dict:
    out = {}
    for k, v in props.items():
        if isinstance(v, float):
            v = round(v, MAP_DIGITS if k in ("lat", "lon") else 3)
        out[k] = v
    return out


def map_path(path: Path) -> Path:
    path = Path(path)
    return path.with_name(path.name.replace(".geojson", ".points.json"))


def tile_of(lake: Lake) -> str:
    """The outline tile a lake is in: 1 degree of latitude by 2 of longitude, by its point."""
    if lake.area_acres >= BIG_TILE_ACRES:
        return "big"
    return f"{math.floor(lake.lat)}_{math.floor(lake.lon / 2) * 2}"


def encode_ring(ring) -> list[int]:
    out: list[int] = []
    prev = None
    for x, y in ring:
        q = (round(x * COORD_SCALE), round(y * COORD_SCALE))
        if prev is None:
            out += q
        elif q != prev:
            out += [q[0] - prev[0], q[1] - prev[1]]
        else:
            continue
        prev = q
    return out


def decode_ring(flat: list[int]) -> list[list[float]]:
    pts, x, y = [], 0, 0
    for i in range(0, len(flat), 2):
        x, y = (flat[i], flat[i + 1]) if i == 0 else (x + flat[i], y + flat[i + 1])
        pts.append([x / COORD_SCALE, y / COORD_SCALE])
    return pts


def encode_outline(geom: dict) -> list:
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    return [[encode_ring(r) for r in poly] for poly in polys]


def write_map_catalog(lakes: list[Lake], path: Path) -> None:
    path = Path(path)
    tiles: dict[str, dict] = {}
    points = []
    for lake in lakes:
        props = _map_props({k: v for k, v in lake.__dict__.items() if k != "interior"})
        props["tile"] = None  # too narrow for an interior: no outline, as in the catalog
        if lake.interior:
            g = shape(lake.interior)
            tol = MAP_TOLERANCE_DEG
            if lake.area_acres > BIG_LAKE_ACRES:  # a big lake is seen zoomed out: ~10 m at 1,000 acres
                tol = max(tol, math.sqrt(lake.area_acres * 4046.86) / 200 / 111_000)
            small = g.simplify(tol, preserve_topology=True)
            props["tile"] = tile_of(lake)
            tiles.setdefault(props["tile"], {})[lake.id] = encode_outline(mapping(small if not small.is_empty else g))
        points.append({"type": "Feature", "geometry": None, "properties": props})
    compact = {"separators": (",", ":")}
    path.write_text(json.dumps({"type": "FeatureCollection", "features": points}, **compact),
                    encoding="utf-8", newline="\n")
    out = path.parent / "outlines"
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.json"):  # tiles no lake is in any more
        if old.stem not in tiles:
            old.unlink()
    for key, outlines in tiles.items():
        (out / f"{key}.json").write_text(json.dumps(outlines, **compact), encoding="utf-8", newline="\n")


def focus_lakes(lakes: list[Lake], cfg: Config) -> set[str]:
    """Ids of the named lakes inside a focus area (config focus_areas)."""
    return {l.id for l in lakes if l.name and any(a.holds(l.lat, l.lon) for a in cfg.focus_areas)}


def load_catalog(path: Path) -> list[Lake]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    return [Lake(interior=f["geometry"], **f["properties"]) for f in data["features"]]


def write_private(lakes: list[Lake], path: Path) -> None:
    """Outlines of the private lakes, which aren't in the catalog: wildice/access.py makes
    their pages from these."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": l.interior, "properties": {k: v for k, v in l.__dict__.items() if k != "interior"}}
        for l in lakes]}), encoding="utf-8", newline="\n")


def main() -> None:
    cfg = load_config(Path("config.yaml"))
    pbf = download_extract(EXTRACT_PATH, requests.Session())
    places: list[dict] = []
    water, roads, trails = read_layers(pbf, cfg.region.bbox, cfg.skate_areas,
                                       tuple(r["name"] for r in cfg.river_areas), cfg.extra_lakes,
                                       cfg.statewide_bbox, min(cfg.statewide_min_acres, cfg.statewide_town_acres),
                                       places, cfg.region.more)
    lakes = attach_depths(build_catalog(water, roads, trails, cfg, load_drawn(), places), load_points())
    write_private([l for l in lakes if l.id in cfg.private_lakes], PRIVATE_PATH)
    lakes = [l for l in lakes if l.id not in cfg.private_lakes]
    keep = set(cfg.pinned) | set(cfg.extra_lakes) | {l.id for l in lakes if l.name in cfg.include_lakes}
    keep |= focus_lakes(lakes, cfg)  # e.g. Hatcher Pass: each popular lake on its own
    # Lakes skaters have reported on stay on their own (their reports are filed by lake).
    status_path = Path("site/data/status.json")
    if status_path.exists():
        st = json.loads(status_path.read_text(encoding="utf-8")).get("lakes") or {}
        keep |= {i for i, d in st.items() if d.get("last_report") or d.get("featured_photo")}
    lakes = average_clusters(lakes, cfg, keep, places)
    write_catalog(lakes, Path("site/data/lakes.geojson"))
    print(f"wrote {len(lakes)} lakes")


if __name__ == "__main__":
    main()
