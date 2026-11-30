from wildice.groups import stand_ins
from wildice.models import Lake

SQ = {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]]}


def lake(i, lat, lon, acres, road=1.0, kind=None):
    return Lake(id=i, name=None, area_acres=acres, road_mi=road, trail_mi=None, lat=lat, lon=lon,
                interior=SQ, warning=None, kind=kind)


def test_biggest_nearby_remote_lake_stands_in():
    lakes = [lake("big", 60.7, -150.5, 200), lake("a", 60.71, -150.5, 40), lake("b", 60.72, -150.51, 20),
             lake("far", 61.5, -150.5, 30),            # alone: keeps its own check
             lake("road", 60.705, -150.5, 30, road=0.1),  # by the road
             lake("huge", 60.703, -150.5, 900),        # too big
             lake("kept", 60.706, -150.5, 30),         # reported / pinned
             lake("marsh", 60.707, -150.5, 30, kind="marsh")]
    got = stand_ins(lakes, radius_mi=3, max_acres=500, min_road_mi=0.25, keep=frozenset({"kept"}))
    assert got == {"a": "big", "b": "big"}


def test_off_when_radius_zero():
    assert stand_ins([lake("a", 60, -150, 10), lake("b", 60, -150, 10)], 0, 500, 0) == {}
