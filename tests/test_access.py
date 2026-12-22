import json

import pytest
import requests
from shapely.geometry import LineString, Point, box, mapping

from wildice import access
from wildice.access import (NATIVE, PRIVATE, PUBLIC, UNCLEAR, WATER, anchorage_owner, checkable, judge, kenai_owner,
                            matsu_owner, review_text)
from wildice.catalog import build_catalog
from wildice.models import Lake
from wildice.publish import land_permits
from wildice.osm_extract import is_private_way
from tests.test_catalog import cfg, layers  # noqa: F401  (fixtures)

BUF = 30
LAKE = box(30, 30, 270, 270)  # the catalog outline: 30 m inside a 300 m square lake
LAND = box(-200, -200, 500, 500)


def _judge(parcels, ways=(), points=()):
    return judge(LAKE, list(parcels), list(ways), list(points), BUF)[0]


def test_private_all_around_is_private():
    assert _judge([(LAND, PRIVATE)]) == PRIVATE


def test_public_land_at_the_shore_keeps_the_lake():
    assert _judge([(LAND, PRIVATE), (box(300, 0, 340, 60), PUBLIC)]) == PUBLIC


def test_public_land_set_back_from_the_shore_does_not_count():
    assert _judge([(LAND, PRIVATE), (box(400, 0, 500, 60), PUBLIC)]) == PRIVATE


def test_public_road_or_listed_access_keeps_the_lake():
    assert _judge([(LAND, PRIVATE)], ways=[LineString([(320, -100), (320, 400)])]) == PUBLIC
    assert _judge([(LAND, PRIVATE)], points=[Point(400, 100)]) == PUBLIC
    assert _judge([(LAND, PRIVATE)], ways=[LineString([(420, -100), (420, 400)])]) == PRIVATE


def test_gap_between_parcels_may_be_a_right_of_way():
    strip = box(290, 100, 500, 118)  # 60 ft wide, from the water out
    assert _judge([(LAND.difference(strip), PRIVATE)]) == UNCLEAR


def test_drawing_slivers_are_not_a_right_of_way():
    sliver = box(290, 100, 500, 101)
    shore_mismatch = box(-8, -8, 308, 308)  # parcels stop 8 m short of the mapped shore
    assert _judge([(LAND.difference(sliver).difference(shore_mismatch), PRIVATE)]) == PRIVATE


def test_native_corporation_land_needs_a_permit():
    assert _judge([(LAND.difference(box(300, 0, 500, 200)), PRIVATE), (box(300, 0, 500, 200), NATIVE)]) == NATIVE


def test_permit_lakes_name_the_corporation_and_survive_an_outage(monkeypatch):
    around = mapping(box(-149.6, 61.5, -149.4, 61.7))
    asked = []

    def fake(session, url, **params):
        asked.append(params["where"])
        return [{"geometry": around, "properties": {params["outFields"]: "Knikatnu Inc"}}]
    monkeypatch.setattr(access, "query", fake)
    v = {"w1": (NATIVE, "")}
    assert access.permit_lakes([_lake()], v, None, BUF, {}) == {"w1": ["KNIKATNU INC"]}
    assert all("NATIVE" in w.upper() for w in asked)  # never asks who any other owner is

    def down(*a, **k):
        raise requests.ConnectionError("down")
    monkeypatch.setattr(access, "query", down)
    assert access.permit_lakes([_lake()], v, None, BUF, {"w1": ["CIRI"]}) == {"w1": ["CIRI"]}


def test_permit_links_come_from_config(cfg):  # noqa: F811
    got = land_permits({"w1": ["SNAI SETTLEMENT TRUST", "SALAMATOF NATIVE ASSN INC"], "w2": ["COOK INLET REGION INC"],
                        "w3": ["SOMEBODY ELSE INC"], "w4": []}, cfg.land_permits)
    assert [e["name"] for e in got["w1"]] == ["Salamatof Native Association"]
    assert got["w2"][0]["permit"] and got["w2"][0]["url"].startswith("https://www.ciri.com/")
    assert got["w3"] == [{"name": "Somebody Else Inc", "url": None, "permit": False}]
    assert "w4" not in got


def test_unknown_owner_or_no_records_is_unclear():
    assert _judge([]) == UNCLEAR
    assert _judge([(LAND, PRIVATE), (box(300, 0, 340, 60), UNCLEAR)]) == UNCLEAR


def test_a_lake_parcel_is_water_not_land():
    assert _judge([(LAND.difference(box(-40, -40, 340, 340)), PRIVATE), (box(-40, -40, 340, 340), WATER)]) != PUBLIC
    assert _judge([(LAND, PRIVATE), (box(-10, -10, 310, 310), WATER)]) == PRIVATE


@pytest.mark.parametrize("fn,attrs,want", [
    (anchorage_owner, {"Exemption_Types_All": "MOA OWNED (EXC. SCHOOLS) - LAND", "Class": "undefined"}, PUBLIC),
    (anchorage_owner, {"Exemption_Types_All": "OWNERS PRIMARY RESIDENCE", "Class": "Residential"}, PRIVATE),
    (anchorage_owner, {"Exemption_Types_All": "", "Class": "Residential"}, PRIVATE),
    (anchorage_owner, {"Exemption_Types_All": "", "Class": "undefined"}, UNCLEAR),
    (anchorage_owner, {"Exemption_Types_All": None, "Class": None}, UNCLEAR),
    (matsu_owner, {"GENOWN": "PRIVATE", "FTYPE": "PARCEL"}, PRIVATE),
    (matsu_owner, {"GENOWN": "NATIVE CORP", "FTYPE": "PARCEL"}, NATIVE),
    (kenai_owner, {"OWN_TYPE_1": "Native"}, NATIVE),
    (anchorage_owner, {"Exemption_Types_All": "NATIVE GROUPS / CORP OWNED - LAND", "Class": "undefined"}, NATIVE),
    (matsu_owner, {"GENOWN": "STATE", "FTYPE": "PARCEL"}, PUBLIC),
    (matsu_owner, {"GENOWN": "NO DATA", "FTYPE": "AGENCY"}, UNCLEAR),
    (matsu_owner, {"GENOWN": "NO DATA", "FTYPE": "HYDRO"}, WATER),
    (kenai_owner, {"OWN_TYPE_1": "Native Allotment"}, PRIVATE),
    (kenai_owner, {"OWN_TYPE_1": "Borough"}, PUBLIC),
    (kenai_owner, {"OWN_TYPE_1": None}, UNCLEAR),
])
def test_owner_kinds(fn, attrs, want):
    assert fn(attrs) == want


def _lake(lake_id="w1", **kw):
    base = dict(id=lake_id, name=None, area_acres=20, road_mi=None, trail_mi=None, lat=61.6, lon=-149.5,
                interior=mapping(box(-149.503, 61.598, -149.497, 61.602)), warning=None)
    return Lake(**{**base, **kw})


def test_only_ordinary_lakes_in_the_boroughs_are_checked():
    assert checkable(_lake())
    assert not checkable(_lake(kind="marsh"))
    assert not checkable(_lake(interior=None))
    assert not checkable(_lake(area_acres=5000))
    assert not checkable(_lake(lat=64.8, lon=-147.7))


def test_a_server_that_fails_leaves_the_lake_unclear(monkeypatch):
    def fake(session, url, **params):
        if url == access.ACCESS_POINTS_URL:
            return []
        raise requests.ConnectionError("down")
    monkeypatch.setattr(access, "query", fake)
    assert access.check_lakes([_lake()], [], None, BUF)["w1"][0] == UNCLEAR


@pytest.mark.parametrize("agency,want", [("State", UNCLEAR), ("Private", PRIVATE)])
def test_blm_has_to_agree(monkeypatch, agency, want):
    around = mapping(box(-149.6, 61.5, -149.4, 61.7))

    def fake(session, url, **params):
        if url == access.ACCESS_POINTS_URL:
            return []
        props = {"AGENCY_NAME": agency} if url == access.BLM_URL else {"GENOWN": "PRIVATE", "FTYPE": "PARCEL"}
        return [{"geometry": around, "properties": props}]
    monkeypatch.setattr(access, "query", fake)
    assert access.check_lakes([_lake()], [], None, BUF)["w1"][0] == want


def test_query_reads_every_page():
    class Resp:
        def __init__(self, body): self.body = body
        def raise_for_status(self): pass
        def json(self): return self.body

    class Session:
        def post(self, url, data, timeout):
            first = data["resultOffset"] == 0
            return Resp({"features": [{"n": 1 if first else 2}], "properties": {"exceededTransferLimit": first}})
    assert [f["n"] for f in access.query(Session(), "u")] == [1, 2]


def test_no_owner_names_are_requested():
    for src in access.SOURCES:
        assert set(src.fields.split(",")) <= {"Exemption_Types_All", "Class", "GENOWN", "FTYPE", "OWN_TYPE_1"}


def test_review_lists_undecided_private_lakes_reported_first():
    lakes = [_lake("w1", name="Alpha"), _lake("w2", name="Bravo"), _lake("w3", name="Settled"), _lake("w4", name="Open")]
    v = {i: (PRIVATE, "") for i in ("w1", "w2", "w3")} | {"w4": (PUBLIC, "")}
    text = review_text(lakes, v, {}, {"w2"}, {"w3"})
    assert text.index("Bravo") < text.index("Alpha")
    assert "Settled" not in text and "Open" not in text


def test_private_ways():
    assert is_private_way({"highway": "service", "access": "private"})
    assert is_private_way({"highway": "service", "service": "driveway"})
    assert not is_private_way({"highway": "service", "service": "driveway", "access": "yes"})
    assert not is_private_way({"highway": "residential"})


def test_private_lake_pages(monkeypatch, tmp_path):
    around = mapping(box(-149.6, 61.5, -149.4, 61.7))

    def fake(session, url, **params):
        row = {"geometry": around, "properties": {"GENOWN": "PRIVATE", "FTYPE": "PARCEL", "OWNER_1": "Somebody"}}
        return [row, row]
    monkeypatch.setattr(access, "query", fake)
    (tmp_path / "w9.json").write_text("{}")  # no longer private
    access.write_pages([_lake(), _lake("w2", name="Bravo")], {"w1": "Wasilla 3"}, None, BUF, tmp_path)
    index = json.loads((tmp_path / "index.json").read_text())
    assert [(l["id"], l["name"]) for l in index] == [("w1", "Wasilla 3"), ("w2", "Bravo")]
    page = json.loads((tmp_path / "w1.json").read_text())
    assert page["shore"]["type"] == "Polygon" and [k for k, _ in page["parcels"]] == [PRIVATE]
    assert "Somebody" not in (tmp_path / "w1.json").read_text()
    assert not (tmp_path / "w9.json").exists()

    def down(*a, **k):
        raise requests.ConnectionError("down")
    monkeypatch.setattr(access, "query", down)
    access.write_pages([_lake()], {}, None, BUF, tmp_path)
    assert json.loads((tmp_path / "w1.json").read_text()) == page  # an outage keeps the page


def test_private_lakes_come_from_either_catalog():
    here, apart = _lake("w1"), _lake("w2")
    assert [l.id for l in access.private_lakes(("w1", "w2", "w3"), [here, _lake("w5")], [apart])] == ["w1", "w2"]


def test_private_road_keeps_the_lake_but_is_not_its_access(layers, cfg):  # noqa: F811
    water, roads, trails = layers
    gated = [{**r, "properties": {**r["properties"], "tags": {**(r["properties"].get("tags") or {}), "access": "private"}}}
             for r in roads]
    by_id = {l.id: l for l in build_catalog(water, gated, trails, cfg)}
    assert "w1001" in by_id and by_id["w1001"].road_mi is None
