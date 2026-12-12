"""The "Snow coming" warning the daily run puts on lakes from the 48-hour forecast."""
from datetime import datetime, timezone

from wildice.run_daily import add_snow_warnings

NOW = datetime(2026, 12, 12, 17, 20, tzinfo=timezone.utc)


def status():
    return {"lakes": {
        "a": {"label": "likely_black_ice", "hazards": [{"label": "Pressure ridges", "text": "x"}]},
        "b": {"label": "freezing", "hazards": []},
        "c": {"label": "open_water", "hazards": []},
        "d": {"label": "rough_ice", "hazards": []},
        "e": {"label": "snow_covered", "hazards": []},
    }}


def test_warns_where_the_forecast_reaches_snow_cover():
    s = status()
    add_snow_warnings(s, {"a": 5.0, "b": 1.0, "c": 9.0, "e": 9.0}, 2.0, NOW)
    a, b, c, d = (s["lakes"][k] for k in "abcd")
    assert a["snow_soon_cm"] == 5.0
    assert a["hazards"][0]["label"] == "Snow coming" and "about 2 in" in a["hazards"][0]["text"]
    assert a["hazards"][1]["label"] == "Pressure ridges"  # other hazards stay
    assert "snow_soon_cm" not in b and b["hazards"] == []  # under the cover depth
    assert "snow_soon_cm" not in c  # open water: nothing to bury
    assert "snow_soon_cm" not in d  # no forecast for it
    assert "snow_soon_cm" not in s["lakes"]["e"]  # already under snow
    assert s["snow_soon_at"] == "2026-12-12T17:20+00:00" and s["snow_soon_hours"] == 48


def test_a_rerun_does_not_stack_warnings():
    s = status()
    add_snow_warnings(s, {"a": 3.0}, 2.0, NOW)
    add_snow_warnings(s, {"a": 3.0}, 2.0, NOW)
    assert [h["label"] for h in s["lakes"]["a"]["hazards"]] == ["Snow coming", "Pressure ridges"]
    assert "about 1 in" in s["lakes"]["a"]["hazards"][0]["text"]
