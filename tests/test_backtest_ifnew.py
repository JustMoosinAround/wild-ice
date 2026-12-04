from wildice.backtest import case_keys


def test_case_keys_match_items_and_posted_rows():
    items = [{"lake_id": "w1", "day": "2026-11-11", "observed": "skated"}]
    posted = [{"lake_id": "w1", "day": "2026-11-11", "observed": "skated", "predicted": "snow", "match": False}]
    assert case_keys(items) <= case_keys(posted)
    assert not case_keys(items + [{"lake_id": "w2", "day": "2026-12-01", "observed": "skated"}]) <= case_keys(posted)
