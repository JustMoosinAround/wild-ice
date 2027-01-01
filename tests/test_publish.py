import json
from datetime import date, timedelta

from wildice.models import Confidence, Label, Lake, Score
from wildice.publish import build_status, load_history, write_outputs

RUN = date(2025, 11, 12)
lake = Lake("w123", "Foo", 50, 1, None, 61.0, -149.0, None, "thin shore · east")
hist = {"w123": [{"day": "2025-11-11", "label": "freezing"}]}


def status(stale=None):
    sc = {"w123": Score("w123", Label.LIKELY_BLACK_ICE, Confidence.HIGH, "why", 12.0, date(2025, 11, 11))}
    return build_status([lake], sc, frozenset({"w123"}), frozenset(), hist, RUN, stale)


def test_status_schema(tmp_path):
    s = status()
    assert s["run_date"] == "2025-11-12" and s["stale_since"] is None
    assert s["disclaimer"] == "Rough estimate only. Check the ice yourself."
    e = s["lakes"]["w123"]
    assert set(e) == {"name", "label", "confidence", "reason", "thickness_cm", "last_clear_day",
                      "browser_url", "thumb", "pinned", "hidden", "warning", "kind", "history",
                      "came_in", "last_report", "featured_photo", "timeline", "hazards", "photo_box", "why"}
    assert (e["name"], e["label"], e["confidence"], e["reason"]) == ("Foo", "likely_black_ice", "high", "why")
    assert e["thickness_cm"] == 12.0 and e["last_clear_day"] == "2025-11-11"
    assert "fromTime=2025-11-11" in e["browser_url"]
    assert e["pinned"] is True and e["hidden"] is False and e["warning"] == "thin shore · east"
    assert e["history"] == hist["w123"]
    site = tmp_path / "data"
    write_outputs(s, site, RUN)
    raw = (site / "status.json").read_bytes()
    assert b"\r\n" not in raw and "·".encode() in raw
    out = json.loads(raw)
    assert out["lakes"]["w123"]["thumb"] is None
    # history and timeline stay out of the startup file; the newest crack day stays in
    assert "history" not in out["lakes"]["w123"] and "timeline" not in out["lakes"]["w123"]
    assert "why" not in out["lakes"]["w123"]  # goes to the series file's season
    assert out["lakes"]["w123"]["crack_day"] is None
    assert json.loads((site / "history" / "2025-11-12.json").read_text(encoding="utf-8")) == {"w123": "likely_black_ice"}


def test_thumb_only_when_file_exists(tmp_path):
    (tmp_path / "thumbs").mkdir()
    (tmp_path / "thumbs" / "w123.png").write_bytes(b"x")
    write_outputs(status(), tmp_path, RUN)
    assert json.loads((tmp_path / "status.json").read_text(encoding="utf-8"))["lakes"]["w123"]["thumb"] == "thumbs/w123.png"


def test_photo_prefers_the_jpeg_then_older_pngs(tmp_path):
    thumbs = tmp_path / "thumbs"
    thumbs.mkdir()
    (thumbs / "w123-p3.png").write_bytes(b"x")
    write_outputs(status(), tmp_path, RUN)
    photo = lambda: json.loads((tmp_path / "status.json").read_text(encoding="utf-8"))["lakes"]["w123"]["photo"]
    assert photo() == "thumbs/w123-p3.png"
    (thumbs / "w123-p6.jpg").write_bytes(b"x")
    write_outputs(status(), tmp_path, RUN)
    assert photo() == "thumbs/w123-p6.jpg"


def test_stale_since_written(tmp_path):
    write_outputs(status(date(2025, 11, 10)), tmp_path, RUN)
    assert json.loads((tmp_path / "status.json").read_text(encoding="utf-8"))["stale_since"] == "2025-11-10"


def test_history_window(tmp_path):
    h = tmp_path / "history"
    h.mkdir()
    for i in range(20):
        d = RUN - timedelta(days=i)
        (h / f"{d}.json").write_text(json.dumps({"w1": "freezing"}), encoding="utf-8")
    got = load_history(h, RUN)
    assert len(got["w1"]) == 14
    days = [x["day"] for x in got["w1"]]
    assert days == sorted(days) and days[-1] == "2025-11-12" and days[0] == "2025-10-30"
    assert load_history(tmp_path / "missing", RUN) == {}


def test_status_unnamed_lake_name():
    unnamed = Lake("w9", None, 34.2, 1, None, 61.0, -149.0, None, None)
    s = build_status([unnamed], {}, frozenset(), frozenset(), {}, RUN, None)
    assert s["lakes"]["w9"]["name"] == "Unnamed lake (34 ac)"


def test_thickness_rounded_to_whole_cm():
    sc = {"w123": Score("w123", Label.FREEZING, Confidence.LOW, "why", 7.6180339, None)}
    e = build_status([lake], sc, frozenset(), frozenset(), {}, RUN, None)["lakes"]["w123"]
    assert e["thickness_cm"] == 8 and isinstance(e["thickness_cm"], int)


def test_lake_series_keeps_last_days_and_matches_model_rows():
    from datetime import date, timedelta
    from wildice.models import DayWeather
    from wildice.publish import lake_series
    d0 = date(2025, 10, 1)
    wx = [DayWeather(d0 + timedelta(i), -6.04, 1.0, -2.5, 0.25, 0.0, 10.0) for i in range(40)]
    trace = [(d0 + timedelta(i), 3.33, float(i)) for i in range(1, 40)]  # day 0 missing
    s = lake_series(wx, trace, days=35)
    assert s["day"][0] == (d0 + timedelta(5)).isoformat() and len(s["day"]) == 35
    assert s["t_min"][0] == -6.0 and s["snow_cm"][0] == 0.2 and s["water_c"][0] == 3.3
    assert s["ice_cm"][-1] == 39.0


def test_status_carries_explore_fields():
    sc = {"w123": Score("w123", Label.LIKELY_BLACK_ICE, Confidence.HIGH, "why", 12.0, date(2025, 11, 11))}
    other = Lake("w9", "Bar", 50, 1, None, 61.0, -149.0, None, None)
    ex = {"w123": {"came_in": "2025-11-10", "last_report": {"day": "2025-11-11", "rating": "skated", "grade": "B+"},
                   "featured_photo": "p1", "timeline": [{"day": "2025-11-11", "kind": "report", "text": "Skated (B+)"}]}}
    s = build_status([lake, other], sc, frozenset(), frozenset(), {}, RUN, None, explore=ex)["lakes"]
    assert s["w123"]["came_in"] == "2025-11-10" and s["w123"]["featured_photo"] == "p1"
    assert s["w123"]["last_report"]["grade"] == "B+" and len(s["w123"]["timeline"]) == 1
    assert (s["w9"]["came_in"], s["w9"]["last_report"], s["w9"]["featured_photo"], s["w9"]["timeline"]) == (None, None, None, [])


def test_status_carries_hazards():
    sc = {"w123": Score("w123", Label.LIKELY_BLACK_ICE, Confidence.HIGH, "why", 12.0, date(2025, 11, 11))}
    ex = {"w123": {"hazards": [{"label": "Big ice", "text": "Big ice (4.6 mi): expect leads"}]}}
    s = build_status([lake], sc, frozenset(), frozenset(), {}, RUN, None, explore=ex)["lakes"]["w123"]
    assert s["hazards"] == [{"label": "Big ice", "text": "Big ice (4.6 mi): expect leads"}]


def test_no_skating_lake_has_no_forecast():
    sc = {"w123": Score("w123", Label.LIKELY_BLACK_ICE, Confidence.HIGH, "why", 12.0, date(2025, 11, 11))}
    e = build_status([lake], sc, frozenset(), frozenset(), {}, RUN, None,
                     no_skating={"w123": "Seaplane base"})["lakes"]["w123"]
    assert (e["label"], e["reason"], e["no_skating"]) == ("no_skating", "Seaplane base", "Seaplane base")
    assert e["thickness_cm"] is None and e["hazards"] == []


def test_label_runs_from_history_then_daily(tmp_path):
    from wildice.publish import load_label_runs, save_label_runs, season_series, update_label_runs
    hist_dir = tmp_path / "history"
    hist_dir.mkdir()
    days = {"2026-07-30": "open_water", "2026-11-20": "open_water", "2026-11-21": "freezing",
            "2026-11-22": "freezing", "2026-11-24": "unknown"}
    for d, lab in days.items():
        (hist_dir / f"{d}.json").write_text(json.dumps({"a": lab}), encoding="utf-8")
    path = tmp_path / "label_runs.json"
    runs = load_label_runs(path, hist_dir, date(2026, 11, 25))
    # last season (before Aug 1) drops off; gaps in the files stay in the run they fall in
    assert runs["a"] == [["2026-11-20", "2026-11-20", "open_water", []],
                         ["2026-11-21", "2026-11-22", "freezing", []],
                         ["2026-11-24", "2026-11-24", "unknown", []]]
    runs = update_label_runs(runs, {"a": {"label": "unknown", "why": ["No look yet."]},
                                    "b": {"label": "open_water", "why": []}}, date(2026, 11, 25))
    assert runs["a"][-1] == ["2026-11-24", "2026-11-25", "unknown", ["No look yet."]]
    assert runs["b"] == [["2026-11-25", "2026-11-25", "open_water", []]]
    # a same-day rerun with a new color replaces today, it doesn't stack
    runs = update_label_runs(runs, {"a": {"label": "snow_covered", "why": ["White."]}}, date(2026, 11, 25))
    assert runs["a"][-2:] == [["2026-11-24", "2026-11-24", "unknown", ["No look yet."]],
                              ["2026-11-25", "2026-11-25", "snow_covered", ["White."]]]
    save_label_runs(path, runs)
    again = load_label_runs(path, hist_dir, date(2026, 11, 26))
    assert again == runs
    assert season_series(again["a"])[0] == {"from": "2026-11-20", "to": "2026-11-20",
                                            "label": "open_water", "why": []}


def test_label_runs_new_season_drops_old(tmp_path):
    from wildice.publish import update_label_runs
    old = {"a": [["2025-12-01", "2026-05-01", "snow_covered", []]]}
    assert update_label_runs(old, {"a": {"label": "open_water", "why": []}}, date(2026, 8, 2)) == {
        "a": [["2026-08-02", "2026-08-02", "open_water", []]]}
