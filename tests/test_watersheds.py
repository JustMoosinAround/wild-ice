from tools.watersheds import zones


def _square(x0, y0, size, huc, name):
    ring = [[x0, y0], [x0 + size, y0], [x0 + size, y0 + size], [x0, y0 + size], [x0, y0]]
    return {"type": "Feature", "properties": {"huc10": huc, "name": name},
            "geometry": {"type": "Polygon", "coordinates": [ring]}}


def test_keeps_only_watersheds_with_a_lake():
    feats = [_square(-150, 61, 1, 1902040101, "Has a lake"), _square(-140, 61, 1, 1902040102, "Empty")]
    got = zones(feats, 10, [(-149.5, 61.5)])
    assert [f["properties"] for f in got] == [{"id": "1902040101", "name": "Has a lake", "level": 10}]
    assert got[0]["geometry"]["type"] == "Polygon"
