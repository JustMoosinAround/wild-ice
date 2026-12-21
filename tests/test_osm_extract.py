import os
import time
from pathlib import Path

import pytest
import requests
import responses

from wildice.catalog import build_catalog
from wildice.config import load_config
from wildice.osm_extract import EXTRACT_URL, USER_AGENT, download_extract, read_layers

FIX = Path(__file__).parent / "fixtures"
OSM = FIX / "extract_small.osm"
BOX = (61.0, -150.0, 61.5, -149.0)  # south, west, north, east


def ids(feats):
    return sorted((f["properties"]["type"], f["properties"]["id"]) for f in feats)


def test_water_lakes_from_ways_and_relations():
    water, _, _ = read_layers(OSM, BOX)
    # w100 closed-way lake and r500 multipolygon lake; river (w300) and the
    # out-of-box pond (w301) are skipped.
    assert ids(water) == [("relation", 500), ("way", 100)]


def test_water_feature_shape_matches_build_catalog_input():
    water, _, _ = read_layers(OSM, BOX)
    lake = next(f for f in water if f["properties"]["id"] == 100)
    assert lake["type"] == "Feature"
    assert lake["geometry"]["type"] in ("Polygon", "MultiPolygon")
    assert lake["properties"]["tags"]["name"] == "Test Lake"


def test_roads_and_trails():
    _, roads, trails = read_layers(OSM, BOX)
    assert ids(roads) == [("way", 400)]
    assert ids(trails) == [("way", 401), ("way", 402)]
    assert all(f["geometry"]["type"] == "LineString" for f in roads + trails)


def test_layers_feed_build_catalog():
    cfg = load_config(Path(__file__).parent.parent / "config.yaml")
    lakes = build_catalog(*read_layers(OSM, BOX), cfg)
    by_id = {lake.id: lake for lake in lakes}
    assert set(by_id) == {"w100", "r500"}
    assert by_id["w100"].name == "Test Lake"


@responses.activate
def test_download_saves_file_with_app_name(tmp_path):
    responses.get(EXTRACT_URL, body=b"PBFDATA")
    path = tmp_path / "alaska.osm.pbf"
    download_extract(path, requests.Session())
    assert path.read_bytes() == b"PBFDATA"
    assert responses.calls[0].request.headers["User-Agent"] == USER_AGENT
    assert not list(tmp_path.glob("*.part"))


@responses.activate
def test_recent_download_is_reused(tmp_path):
    path = tmp_path / "alaska.osm.pbf"
    path.write_bytes(b"OLD")
    download_extract(path, requests.Session())
    assert len(responses.calls) == 0 and path.read_bytes() == b"OLD"


@responses.activate
def test_stale_download_is_replaced(tmp_path):
    responses.get(EXTRACT_URL, body=b"NEW")
    path = tmp_path / "alaska.osm.pbf"
    path.write_bytes(b"OLD")
    week_ago = time.time() - 8 * 24 * 3600
    os.utime(path, (week_ago, week_ago))
    download_extract(path, requests.Session())
    assert path.read_bytes() == b"NEW"


@responses.activate
def test_failed_download_keeps_no_partial_file(tmp_path):
    responses.get(EXTRACT_URL, status=503)
    path = tmp_path / "alaska.osm.pbf"
    with pytest.raises(requests.HTTPError):
        download_extract(path, requests.Session())
    assert not path.exists() and not list(tmp_path.glob("*.part"))


def test_extra_lakes_come_with_the_water_outside_the_box():
    water, _, _ = read_layers(OSM, BOX, extra_ids=("w301",))
    assert ids(water) == [("relation", 500), ("way", 100), ("way", 301)]


def test_extra_lakes_kept_far_from_roads():
    from dataclasses import replace
    cfg = replace(load_config(Path(__file__).parent.parent / "config.yaml"), extra_lakes=("w301",))
    lakes = build_catalog(*read_layers(OSM, BOX, extra_ids=cfg.extra_lakes), cfg)
    assert "w301" in {lake.id for lake in lakes}


def _square(osm_id, lon, lat, half_deg, outside=True):
    ring = [[lon - half_deg * 2, lat - half_deg], [lon + half_deg * 2, lat - half_deg], [lon + half_deg * 2, lat + half_deg],
            [lon - half_deg * 2, lat + half_deg], [lon - half_deg * 2, lat - half_deg]]
    props = {"type": "way", "id": osm_id, "tags": {"natural": "water", "name": f"L{osm_id}"}}
    if outside:
        props["outside"] = True
    return {"type": "Feature", "properties": props, "geometry": {"type": "Polygon", "coordinates": [ring]}}


def test_statewide_keeps_big_lakes_anywhere_and_medium_ones_by_a_town():
    from dataclasses import replace
    cfg = replace(load_config(Path(__file__).parent.parent / "config.yaml"),
                  statewide_min_acres=1000, statewide_town_acres=50, statewide_town_miles=3)
    big = _square(1, -147.0, 64.0, 0.03)       # ~2,500 ac, nowhere near a town
    medium = _square(2, -147.5, 64.5, 0.005)   # ~70 ac, by a village
    lonely = _square(3, -148.0, 65.0, 0.005)   # ~70 ac, no town
    town = [{"name": "Village", "place": "village", "lat": 64.52, "lon": -147.5}]
    lakes = build_catalog([big, medium, lonely], [], [], cfg, places=town)
    assert {l.id for l in lakes} == {"w1", "w2"}
    assert all(l.road_mi is None for l in lakes)


def test_small_remote_lakes_in_a_cluster_become_one_area():
    from dataclasses import replace
    from wildice.catalog import average_clusters
    from wildice.models import Lake
    cfg = replace(load_config(Path(__file__).parent.parent / "config.yaml"),
                  area_max_acres=250, area_min_road_mi=0.5, area_link_mi=2, area_min_lakes=3)

    def lake(i, lon, acres=40, road=3.0, name=None):
        ring = [[lon, 60.7], [lon + 0.004, 60.7], [lon + 0.004, 60.702], [lon, 60.702], [lon, 60.7]]
        return Lake(i, name, acres, road, None, 60.701, lon + 0.002, {"type": "Polygon", "coordinates": [ring]}, None)

    lakes = [lake("w1", -150.50, 80, name="Drake Lake"), lake("w2", -150.52), lake("w3", -150.54),
             lake("w4", -150.56, road=0.1),             # by the road: on its own
             lake("w5", -150.58, acres=900),             # big: on its own
             lake("w6", -151.50)]                        # far from the rest
    out = {l.id: l for l in average_clusters(lakes, cfg, keep={"w3"})}
    assert set(out) == {"w1", "w2", "w3", "w4", "w5", "w6"}  # w1 and w2 alone are too few with w3 kept
    out = {l.id: l for l in average_clusters(lakes, cfg)}
    assert set(out) == {"gw1", "w4", "w5", "w6"}
    area = out["gw1"]
    assert area.kind == "lakes" and area.name == "Small lakes around Drake Lake"
    assert "3 small lakes" in area.warning and area.area_acres == 40


def test_more_region_boxes_come_from_config():
    cfg = load_config(Path(__file__).parent.parent / "config.yaml")
    assert (62.8, -149.0, 63.45, -145.4) in cfg.region.more  # Denali Highway corridor
