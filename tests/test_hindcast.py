"""The past-season forecast test's own logic (reference/forecast/hindcast.py), offline."""
from datetime import date

from reference.forecast import hindcast as hc


def test_daily_from_hourly_drops_partial_days():
    times = [f"2025-12-0{d}T{h:02d}:00" for d in (1, 2) for h in range(24)] + ["2025-12-03T00:00"]
    n = len(times)
    hourly = {"time": times, "temperature_2m": [-4.0] * 24 + [-2.0] * 24 + [0.0],
              "snowfall": [0.1] * n, "rain": [0.0] * n, "wind_gusts_10m": [20.0] * 47 + [60.0, 5.0]}
    days = hc.daily_from_hourly(hourly)
    assert [d.day for d in days] == [date(2025, 12, 1), date(2025, 12, 2)]
    assert days[0].t_mean == -4.0 and round(days[0].snowfall_cm, 1) == 2.4
    assert days[1].gust_kmh == 60.0


def test_issue_days_keep_the_skating_season():
    days = hc.issue_days(date(2025, 3, 30), date(2025, 10, 10), 7)
    assert [d.isoformat() for d in days] == ["2025-03-30", "2025-04-06", "2025-04-13", "2025-10-05"]


def test_render_with_no_cases():
    assert "No cases" in hc.render([], [], ["2025-01-01: down"], [], [], 5)


def test_render_tables():
    c = hc.Case("Lake", date(2025, 12, 1), 1, 10.0, 12.54, 10.0, "snow_covered", "snow_covered", "likely_black_ice")
    text = hc.render([c], [], [], [date(2025, 12, 1)], ["x"], 5)
    assert "| **1** | 1.00 in | 1.00 in | -1.00 in |" in text
    assert "| **1** | 100% | 0% | 1 of 1 |" in text
    assert "| **Bare ice ends (snow)** | 1 | 1 | 1 | 1 | 0 |" in text
