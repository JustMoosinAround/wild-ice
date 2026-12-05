from tools.try_read_page import flatten, side_by_side, worker_url


def test_worker_url_comes_from_the_site_config():
    cfg = 'export const WORKER_URL = "https://ice.example.dev";\nexport const OTHER = "x";\n'
    assert worker_url(cfg) == "https://ice.example.dev"


def test_flatten_names_nested_fields_like_unsure_does():
    read = {"lake": "Mirror Lake", "surface": ["glassy", "cracks"],
            "sites": [{"clear_in": 4.5, "slush": False}], "average": {"clear_in": 4.5}, "unsure": ["grade"]}
    flat = flatten(read)
    assert flat["lake"] == "Mirror Lake"
    assert flat["surface"] == "glassy, cracks"
    assert flat["sites.0.clear_in"] == "4.5"
    assert flat["sites.0.slush"] == "False"
    assert flat["average.clear_in"] == "4.5"
    assert flat["unsure"] == "grade"


def test_side_by_side_lists_every_field_once_per_model():
    rows = side_by_side({"m1": {"lake": "Mirror", "grade": "B+"}, "m2": {"lake": "Mirro", "wind": 1}})
    assert rows == [("grade", ["B+", ""]), ("lake", ["Mirror", "Mirro"]), ("wind", ["", "1"])]
    assert side_by_side({"m1": None, "m2": {"lake": "X"}}) == [("lake", ["(failed)", "X"])]
