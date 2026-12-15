from shapely.geometry import box

from tools.zones import grow, keep


def test_grow_adds_to_one_zone_and_cuts_it_from_the_rest():
    zones = [{"id": "A", "name": "A", "geometry": box(0, 0, 1, 1)}, {"id": "B", "name": "B", "geometry": box(1, 0, 3, 1)}]
    got = {z["id"]: z["geometry"] for z in grow(zones, {"A": box(1, 0, 2, 1)})}
    assert got["A"].equals(box(0, 0, 2, 1))
    assert got["B"].equals(box(2, 0, 3, 1))


def test_keeps_only_zones_with_a_lake_and_a_name_spot_inside():
    zones = [{"id": "AKZ1", "name": "Has a lake", "geometry": box(-150, 61, -149, 62)},
             {"id": "AKZ2", "name": "Empty", "geometry": box(-140, 61, -139, 62)}]
    got = keep(zones, [(-149.5, 61.5)])
    assert [f["properties"]["id"] for f in got] == ["AKZ1"]
    x, y = got[0]["properties"]["label_at"]
    assert -150 < x < -149 and 61 < y < 62
