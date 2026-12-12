"""Snow in the next two days: the forecast sum per cell, and the warning it puts on lakes."""
from datetime import datetime, timezone

import pytest

from wildice.models import SourceUnavailable
from wildice.weather import FORECAST_URL, fetch_snow_forecast

NOW = datetime(2026, 12, 12, 17, 20, tzinfo=timezone.utc)


class Resp:
    def __init__(self, data):
        self.data = data

    def raise_for_status(self):
        pass

    def json(self):
        return self.data


class Session:
    def __init__(self, data):
        self.data, self.calls = data, []

    def get(self, url, params=None, timeout=None):
        self.calls.append((url, params))
        return Resp(self.data)


def hourly(start_day, hours, snow, rain=None, temp=None):
    times = [f"{start_day}T{h:02d}:00" for h in range(24)]
    times += [f"2026-12-13T{h:02d}:00" for h in range(24)] + [f"2026-12-14T{h:02d}:00" for h in range(24)]
    times = times[:hours]
    n = len(times)
    return {"hourly": {"time": times, "snowfall": snow(n), "rain": rain(n) if rain else [0.0] * n,
                       "temperature_2m": temp(n) if temp else [-5.0] * n}}


def test_sums_the_next_48_hours_only():
    # 0.1 cm every hour for three days: only the 48 hours after 17:20 UTC count
    loc = hourly("2026-12-12", 72, lambda n: [0.1] * n)
    s = Session([loc])
    out = fetch_snow_forecast([(61.2, -149.9)], {(61.2, -149.9): (61.21, -149.88)}, s, NOW, 2.0, 0.55)
    assert out == {(61.2, -149.9): pytest.approx(4.8)}
    url, params = s.calls[0]
    assert url == FORECAST_URL
    assert params["latitude"] == "61.21" and params["longitude"] == "-149.88"
    assert params["forecast_days"] == 3 and "snowfall" in params["hourly"]


def test_rain_near_freezing_counts_as_wet_snow():
    loc = hourly("2026-12-12", 72, lambda n: [0.0] * n, rain=lambda n: [1.0] * n,
                 temp=lambda n: [1.5 if i % 2 else 4.0 for i in range(n)])
    out = fetch_snow_forecast([(61.2, -149.9)], {}, Session([loc]), NOW, 2.0, 0.55)
    assert out[(61.2, -149.9)] == pytest.approx(24 * 0.55)  # every other hour is cold enough


def test_a_cell_with_no_hours_is_left_out():
    out = fetch_snow_forecast([(61.2, -149.9)], {}, Session([{"hourly": {}}]), NOW, 2.0, 0.55)
    assert out == {}


def test_wrong_number_of_locations_is_an_outage():
    with pytest.raises(SourceUnavailable):
        fetch_snow_forecast([(61.2, -149.9), (61.3, -149.9)], {}, Session([{"hourly": {}}]), NOW, 2.0, 0.55)
