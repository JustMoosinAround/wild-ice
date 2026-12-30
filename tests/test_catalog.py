import json
from dataclasses import replace
from pathlib import Path

import osm2geojson
import pytest
from shapely.geometry import shape

from wildice.catalog import build_catalog, load_catalog, min_acres_near_road, write_catalog
from wildice.config import load_config

FIX = Path(__file__).parent / "fixtures"


@pytest.fixture
def cfg():
    # The fixture lakes are 40+ acres, so test with the old flat 20-acre minimum.
    c = load_config(Path(__file__).parent.parent / "config.yaml")
    return replace(c, filters=replace(c.filters, min_area_acres=20, min_area_acres_at_road=20))


def _feats(kind):
    return osm2geojson.json2geojson(json.loads((FIX / f"overpass_{kind}.json").read_text()))["features"]


@pytest.fixture
def layers():
    return _feats("water"), _feats("roads"), _feats("trails")


def test_filters(layers, cfg):
    assert {l.id for l in build_catalog(*layers, cfg)} == {"w1001", "w1002"}


def test_distances_and_fields(layers, cfg):
    by_id = {l.id: l for l in build_catalog(*layers, cfg)}
    a, b = by_id["w1001"], by_id["w1002"]
    assert a.road_mi == pytest.approx(1.5, rel=0.05)
    assert b.road_mi == pytest.approx(3.0, rel=0.05)
    assert b.trail_mi == pytest.approx(0.5, rel=0.1)
    assert a.area_acres == pytest.approx(40, rel=0.1)
    assert a.interior["type"] in ("Polygon", "MultiPolygon")
    assert a.warning is None
    assert 61.0 < b.lat < 61.01 and -148.92 < b.lon < -148.90


def test_pinned_bypasses(layers, cfg):
    got = {l.id for l in build_catalog(*layers, replace(cfg, pinned=("w1003",)))}
    assert got == {"w1001", "w1002", "w1003"}


def test_pinned_small_lake_included(layers, cfg):
    got = {l.id for l in build_catalog(*layers, replace(cfg, pinned=("w1004",)))}
    assert "w1004" in got


def test_unnamed_name_none(layers, cfg):
    by_id = {l.id: l for l in build_catalog(*layers, cfg)}
    assert by_id["w1001"].name is None
    assert by_id["w1002"].name == "Bravo Lake"


def test_narrow_lake_dropped_unless_pinned(cfg):
    # ~40 m wide, 800 m long, right beside the road
    ring = [(61.0, -148.9990), (61.0, -148.9983), (61.0072, -148.9983), (61.0072, -148.9990), (61.0, -148.9990)]
    geom = {"type": "Polygon", "coordinates": [[[lon, lat] for lat, lon in ring]]}
    narrow = {"type": "Feature", "geometry": geom,
              "properties": {"type": "way", "id": 9, "tags": {"natural": "water"}}}
    roads = _feats("roads")
    assert build_catalog([narrow], roads, [], cfg) == []
    got = build_catalog([narrow], roads, [], replace(cfg, pinned=("w9",)))
    assert len(got) == 1
    assert got[0].interior is None
    assert got[0].warning == "Lake too narrow for satellite readings"


def test_relation_id_prefix(cfg):
    ring = [[-148.99, 61.0], [-148.98, 61.0], [-148.98, 61.01], [-148.99, 61.01], [-148.99, 61.0]]
    rel = {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
           "properties": {"type": "relation", "id": 77, "tags": {"natural": "water"}}}
    road = _feats("roads")
    got = build_catalog([rel], road, [], replace(cfg, pinned=("r77",)))
    assert [l.id for l in got] == ["r77"]


def test_no_roads_or_trails_only_pinned(layers, cfg):
    water = layers[0]
    assert build_catalog(water, [], [], cfg) == []
    assert [l.id for l in build_catalog(water, [], [], replace(cfg, pinned=("w1001",)))] == ["w1001"]


def test_catalog_roundtrip(tmp_path, layers, cfg):
    lakes = build_catalog(*layers, replace(cfg, pinned=("w1003",)))
    p = tmp_path / "lakes.geojson"
    write_catalog(lakes, p)
    assert json.loads(p.read_text())["type"] == "FeatureCollection"
    assert load_catalog(p) == lakes


def test_catalog_roundtrip_null_interior(tmp_path):
    from wildice.models import Lake
    lakes = [Lake("w1", None, 25.0, None, 0.5, 61.0, -149.0, None, "Lake too narrow for satellite readings")]
    p = tmp_path / "l.geojson"
    write_catalog(lakes, p)
    assert load_catalog(p) == lakes


def test_catalog_writes_points_and_outline_tiles(tmp_path, layers, cfg):
    from wildice.catalog import decode_ring
    lakes = build_catalog(*layers, replace(cfg, pinned=("w1003",)))
    p = tmp_path / "lakes.geojson"
    write_catalog(lakes, p)
    full = json.loads(p.read_text())
    points = json.loads((tmp_path / "lakes.points.json").read_text())
    assert [f["properties"]["id"] for f in points["features"]] == [l.id for l in lakes]
    for a, b in zip(full["features"], points["features"]):
        pb = b["properties"]
        assert b["geometry"] is None and pb["name"] == a["properties"]["name"]
        assert abs(pb["lat"] - a["properties"]["lat"]) < 1e-5
        if a["geometry"] is None:
            assert pb["tile"] is None
            continue
        enc = json.loads((tmp_path / "outlines" / f"{pb['tile']}.json").read_text())[pb["id"]]
        polys = [{"type": "Polygon", "coordinates": [decode_ring(r) for r in poly]} for poly in enc]
        area = sum(shape(g).area for g in polys)
        assert area == pytest.approx(shape(a["geometry"]).area, rel=0.05)


def test_outline_ring_round_trips_to_about_5_m():
    from wildice.catalog import decode_ring, encode_ring
    ring = [[-149.12345, 61.54321], [-149.1, 61.54321], [-149.1, 61.5], [-149.12345, 61.54321]]
    back = decode_ring(encode_ring(ring))
    assert all(abs(x - u) < 5e-5 and abs(y - v) < 5e-5 for (x, y), (u, v) in zip(ring, back))


def test_site_points_match_the_catalog():
    # The app starts from lakes.points.json; it must list the same lakes as the catalog.
    root = Path(__file__).resolve().parents[1] / "site" / "data"
    full = json.loads((root / "lakes.geojson").read_text())
    small = json.loads((root / "lakes.points.json").read_text())
    assert [f["properties"]["id"] for f in small["features"]] == [f["properties"]["id"] for f in full["features"]]
    for f in small["features"]:
        t = f["properties"]["tile"]
        assert t is None or (root / "outlines" / f"{t}.json").exists()


def test_min_acres_slides_with_road_distance(cfg):
    f = replace(cfg.filters, min_area_acres=50, min_area_acres_at_road=5, max_road_miles=2)
    assert min_acres_near_road(0.0, f) == pytest.approx(5)
    assert min_acres_near_road(1.0, f) == pytest.approx(27.5)
    assert min_acres_near_road(2.0, f) == pytest.approx(50)
    assert min_acres_near_road(5.0, f) == pytest.approx(50)


def _square(lake_id, lon0, side_deg):
    # side_deg of latitude; longitude side doubled for ~square at 61 N
    ring = [[lon0, 61.0], [lon0 + 2 * side_deg, 61.0], [lon0 + 2 * side_deg, 61.0 + side_deg],
            [lon0, 61.0 + side_deg], [lon0, 61.0]]
    return {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
            "properties": {"type": "way", "id": lake_id, "tags": {"natural": "water"}}}


def test_small_lake_kept_only_when_close_to_road(cfg):
    c = replace(cfg, filters=replace(cfg.filters, min_area_acres=50, min_area_acres_at_road=5))
    roads = _feats("roads")
    road_lon = -149.0  # the fixture road runs north-south along this line
    small_near = _square(21, road_lon + 0.0002, 0.0018)   # ~10 acres, beside the road
    by_road = {l.id for l in build_catalog([small_near], roads, [], c)}
    assert by_road == {"w21"}, by_road
    lake = build_catalog([small_near], roads, [], c)[0]
    assert 8 < lake.area_acres < 20 and lake.road_mi < 0.3
    # same lake far from any road is dropped
    small_far = _square(22, -148.80, 0.0018)
    assert build_catalog([small_far], roads, [], c) == []


def test_unnamed_copy_of_a_named_lake_is_dropped():
    from wildice.catalog import drop_duplicates
    from wildice.models import Lake
    sq = {"type": "Polygon", "coordinates": [[[-150, 61], [-149.99, 61], [-149.99, 61.01], [-150, 61.01], [-150, 61]]]}
    near = {"type": "Polygon", "coordinates": [[[-149.98, 61], [-149.97, 61], [-149.97, 61.01], [-149.98, 61.01], [-149.98, 61]]]}
    named = Lake("w1", "Cheney Lake", 25, 0.1, None, 61, -150, sq, None)
    copy = Lake("r9", None, 25, 0.1, None, 61, -150, sq, None)
    other = Lake("w2", None, 25, 0.1, None, 61, -149.97, near, None)
    assert [l.id for l in drop_duplicates([copy, named, other])] == ["w1", "w2"]


def _sq(osm_id, lon0, lat0, d, tags, skate=False):
    ring = [[lon0, lat0], [lon0 + d, lat0], [lon0 + d, lat0 + d], [lon0, lat0 + d], [lon0, lat0]]
    props = {"type": "way", "id": osm_id, "tags": tags}
    if skate:
        props["skate_area"] = True
    return {"type": "Feature", "properties": props, "geometry": {"type": "Polygon", "coordinates": [ring]}}


def test_skate_area_is_one_lake_and_swallows_its_ponds(cfg):
    """Potter Marsh: mapped as wetland pieces with ponds inside; it becomes one area."""
    cfg = replace(cfg, skate_areas=("Potter Marsh",))
    marsh = [_sq(1, -149.81, 61.050, 0.01, {"natural": "wetland", "name": "Potter Marsh"}, skate=True),
             _sq(2, -149.80, 61.050, 0.01, {"natural": "wetland", "name": "Potter Marsh"}, skate=True)]
    pond = _sq(3, -149.805, 61.054, 0.002, {"natural": "water"})
    road = {"type": "Feature", "properties": {"type": "way", "id": 9, "tags": {"highway": "primary"}},
            "geometry": {"type": "LineString", "coordinates": [[-149.79, 61.05], [-149.79, 61.06]]}}
    lakes = build_catalog(marsh + [pond], [road], [], cfg)
    assert [l.name for l in lakes] == ["Potter Marsh"]
    m = lakes[0]
    assert m.kind == "marsh" and m.area_acres > 100 and m.road_mi is not None


def test_marsh_label_comes_from_reports_only():
    from datetime import date, timedelta
    from wildice.models import Confidence, Label, Score
    from wildice.reports import Report
    from wildice.run_daily import marsh_score
    run = date(2026, 11, 26)
    sc = Score(lake_id="w1", label=Label.SNOW_COVERED, confidence=Confidence.MEDIUM, reason="model", thickness_cm=20,
               last_clear_day=None)
    assert marsh_score(sc, None, run).label == Label.UNKNOWN
    assert marsh_score(sc, Report(run - timedelta(days=1), "skated", "", grade="B"), run).label == Label.LIKELY_BLACK_ICE
    assert marsh_score(sc, Report(run - timedelta(days=1), "skated", "", grade="D"), run).label == Label.ROUGH_ICE
    assert marsh_score(sc, Report(run - timedelta(days=20), "skated", ""), run).label == Label.UNKNOWN


def test_named_lake_kept_whatever_its_size(cfg):
    """Grey Lake: small and off the road network, but skated: kept by name."""
    cfg = replace(cfg, include_lakes=("Grey Lake",))
    tiny = _sq(5, -149.0, 61.5, 0.001, {"natural": "water", "name": "Grey Lake"})
    other = _sq(6, -149.1, 61.5, 0.001, {"natural": "water", "name": "Other Pond"})
    assert [l.name for l in build_catalog([tiny, other], [], [], cfg)] == ["Grey Lake"]


def test_named_river_is_a_skate_area(cfg):
    """Twentymile River: its named water polygons join into one area of kind 'river'."""
    cfg = replace(cfg, skate_areas=("Twentymile River",))
    river = _sq(7, -148.98, 60.83, 0.01, {"natural": "water", "water": "river", "name": "Twentymile River"}, skate=True)
    lakes = build_catalog([river], [], [], cfg)
    assert [(l.name, l.kind) for l in lakes] == [("Twentymile River", "river")]


def test_drawn_areas_absorb_ponds_inside(cfg):
    """A hand-drawn marsh and river: both kept with their kinds; a pond inside the marsh joins it."""
    pond = _sq(8, -149.0, 60.85, 0.001, {"natural": "water"})
    marsh = {"type": "Feature", "properties": {"id": "a-marsh", "name": "Twentymile Marsh", "kind": "marsh"},
             "geometry": {"type": "Polygon", "coordinates": [[[-149.01, 60.84], [-148.99, 60.84], [-148.99, 60.86], [-149.01, 60.86], [-149.01, 60.84]]]}}
    river = {"type": "Feature", "properties": {"id": "a-river", "name": "Twentymile River", "kind": "river"},
             "geometry": {"type": "Polygon", "coordinates": [[[-148.99, 60.86], [-148.98, 60.86], [-148.98, 60.9], [-148.99, 60.9], [-148.99, 60.86]]]}}
    lakes = build_catalog([pond], [], [], cfg, [marsh, river])
    assert sorted((l.id, l.name, l.kind) for l in lakes) == [("a-marsh", "Twentymile Marsh", "marsh"), ("a-river", "Twentymile River", "river")]


def test_named_slough_becomes_a_skinny_strip(cfg):
    """Rabbit Slough: its mapped line becomes a strip of the configured width, kind river."""
    cfg = replace(cfg, river_areas=({"name": "Rabbit Slough", "id": "a-rabbit-slough", "width_m": 50},))
    line = {"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[-149.30, 61.52], [-149.25, 61.54]]},
            "properties": {"type": "way", "id": 9, "tags": {"waterway": "river", "name": "Rabbit Slough"}, "river_line": True}}
    lakes = build_catalog([line], [], [], cfg)
    assert [(l.id, l.name, l.kind) for l in lakes] == [("a-rabbit-slough", "Rabbit Slough", "river")]
    s = lakes[0]
    assert 40 < s.area_acres < 60  # ~3.4 km long x 50 m wide = ~42 acres


def test_focus_area_keeps_small_named_lakes_by_a_trail(cfg):
    """Hatcher Pass (config focus_areas): Gold Cord Lake is small and up a trail, so the
    usual rules leave it out; inside the area a named lake by a trail is kept. An unnamed
    tarn, a named lake far from any trail, and the same small lake outside the area are not."""
    from wildice.config import FocusAreaCfg
    area = FocusAreaCfg(name="Hatcher Pass", bbox=(61.72, -149.55, 61.88, -149.05), min_acres=2, max_miles=0.5)
    cfg = replace(cfg, filters=replace(cfg.filters, min_area_acres=50, min_area_acres_at_road=5), focus_areas=(area,))
    d = 0.0015  # ~3 acres at 61.8 N
    gold = _sq(11, -149.28, 61.79, d, {"natural": "water", "name": "Gold Cord Lake"})
    tarn = _sq(12, -149.25, 61.79, d, {"natural": "water"})
    far = _sq(13, -149.10, 61.86, d, {"natural": "water", "name": "Far Lake"})
    valley = _sq(14, -149.40, 61.60, d, {"natural": "water", "name": "Valley Pond"})
    trail = {"type": "Feature", "properties": {"type": "way", "id": 90, "tags": {"highway": "path"}},
             "geometry": {"type": "LineString", "coordinates": [[-149.40, 61.595], [-149.20, 61.795]]}}
    trail2 = {"type": "Feature", "properties": {"type": "way", "id": 91, "tags": {"highway": "path"}},
              "geometry": {"type": "LineString", "coordinates": [[-149.30, 61.7905], [-149.24, 61.7905]]}}
    lakes = build_catalog([gold, tarn, far, valley], [], [trail, trail2], cfg)
    assert [l.name for l in lakes] == ["Gold Cord Lake"]


def test_focus_lakes_stay_out_of_clusters(cfg):
    from wildice.catalog import focus_lakes
    from wildice.config import FocusAreaCfg
    from wildice.models import Lake
    area = FocusAreaCfg(name="Hatcher Pass", bbox=(61.72, -149.55, 61.88, -149.05), min_acres=2, max_miles=0.5)
    mk = lambda i, name, lat, lon: Lake(id=i, name=name, area_acres=3, road_mi=None, trail_mi=0.1,
                                         lat=lat, lon=lon, interior=None, warning=None)
    lakes = [mk("w1", "Gold Cord Lake", 61.79, -149.28), mk("w2", None, 61.79, -149.25),
             mk("w3", "Valley Pond", 61.60, -149.40)]
    assert focus_lakes(lakes, replace(cfg, focus_areas=(area,))) == {"w1"}
