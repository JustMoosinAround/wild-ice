import json
from datetime import date
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import pytest
import requests
import responses

from wildice.config import load_config
from wildice.models import SourceUnavailable
from wildice.weather import (
    ARCHIVE_URL, FORECAST_URL, cell_of, fetch_daily, parse_location, season_start,
    update_cache,
)

FIX = Path(__file__).parent / "fixtures"
cfg = load_config(Path("config.yaml"))


@pytest.fixture(autouse=True)
def no_real_sleep(monkeypatch):
    """update_cache pauses between batches by default; never actually wait in tests."""
    import time
    monkeypatch.setattr(time, "sleep", lambda s: None)


def block(days, mean=None, snow=None):
    n = len(days)
    return {"time": days,
            "temperature_2m_min": [-5.0] * n, "temperature_2m_max": [-1.0] * n,
            "temperature_2m_mean": mean if mean is not None else [-3.0] * n,
            "snowfall_sum": snow if snow is not None else [0.0] * n,
            "rain_sum": [0.0] * n, "wind_gusts_10m_max": [10.0] * n}


def test_season_start_before_oct():
    assert season_start(date(2026, 2, 1), cfg) == date(2025, 10, 1)


def test_season_start_after_oct():
    assert season_start(date(2026, 11, 5), cfg) == date(2026, 10, 1)


def test_season_start_on_day():
    assert season_start(date(2026, 10, 1), cfg) == date(2026, 10, 1)


def test_cell_rounding():
    assert cell_of(60.7725, -148.7965) == (60.8, -148.8)


def test_parse_drops_null_mean():
    b = block(["2025-11-01", "2025-11-02", "2025-11-03"], mean=[-3.0, -4.0, None])
    assert [d.day for d in parse_location(b)] == [date(2025, 11, 1), date(2025, 11, 2)]


def test_parse_null_snow_is_zero():
    b = block(["2025-11-01"], snow=[None])
    days = parse_location(b)
    assert days[0].snowfall_cm == 0.0


@responses.activate
def test_fetch_two_cells_fixture():
    data = json.loads((FIX / "openmeteo_two_cells.json").read_text())
    responses.add(responses.GET, ARCHIVE_URL, json=data)
    out = fetch_daily([(60.8, -148.8), (61.0, -149.5)], date(2025, 11, 1),
                      date(2025, 11, 2), requests.Session(), archive=True)
    assert out[(61.0, -149.5)][0].snowfall_cm == 0.0
    assert out[(60.8, -148.8)][1].snowfall_cm == 1.5
    q = parse_qs(urlparse(responses.calls[0].request.url).query)
    assert q["start_date"] == ["2025-11-01"] and q["timezone"] == ["America/Anchorage"]


@responses.activate
def test_fetch_single_location_object():
    responses.add(responses.GET, FORECAST_URL, json={"daily": block(["2025-11-01"])})
    out = fetch_daily([(60.8, -148.8)], date(2025, 11, 1), date(2025, 11, 1),
                      requests.Session(), archive=False)
    assert len(out[(60.8, -148.8)]) == 1


@responses.activate
def test_fetch_forecast_trims_to_end():
    responses.add(responses.GET, FORECAST_URL,
                  json={"daily": block(["2025-11-01", "2025-11-02", "2025-11-03"])})
    out = fetch_daily([(60.8, -148.8)], date(2025, 11, 1), date(2025, 11, 2),
                      requests.Session(), archive=False)
    assert [d.day for d in out[(60.8, -148.8)]] == [date(2025, 11, 1), date(2025, 11, 2)]
    q = parse_qs(urlparse(responses.calls[0].request.url).query)
    assert q["past_days"] == ["14"] and q["forecast_days"] == ["1"]


@responses.activate
def test_fetch_batches():
    def cb(request):
        q = parse_qs(urlparse(request.url).query)
        n = len(q["latitude"][0].split(","))
        assert n <= 50
        body = [{"daily": block(["2025-11-01"])} for _ in range(n)]
        return 200, {}, json.dumps(body)
    responses.add_callback(responses.GET, FORECAST_URL, callback=cb,
                           content_type="application/json")
    cells = [(60.0 + i * 0.1, -148.0) for i in range(120)]
    out = fetch_daily(cells, date(2025, 11, 1), date(2025, 11, 1),
                      requests.Session(), archive=False)
    assert len(responses.calls) == 3
    assert len(out) == 120


@responses.activate
def test_fetch_failure_raises_source_unavailable():
    responses.add(responses.GET, FORECAST_URL, status=503)
    with pytest.raises(SourceUnavailable) as ei:
        fetch_daily([(60.8, -148.8)], date(2025, 11, 1), date(2025, 11, 1),
                    requests.Session(), archive=False)
    assert ei.value.source == "open-meteo"


@responses.activate
def test_cache_backfills_then_merges(tmp_path):
    cell = (60.8, -148.8)
    arch = {"daily": block(["2025-10-01", "2025-10-02"], snow=[1.0, 2.0])}
    fc1 = {"daily": block(["2025-10-02", "2025-10-03"], snow=[9.0, 3.0])}
    responses.add(responses.GET, ARCHIVE_URL, json=arch)
    responses.add(responses.GET, FORECAST_URL, json=fc1)
    out = update_cache(tmp_path, [cell], date(2025, 10, 3), cfg, requests.Session())
    assert [d.day for d in out[cell]] == [date(2025, 10, d) for d in (1, 2, 3)]
    assert out[cell][1].snowfall_cm == 9.0  # forecast overwrites archive
    assert (tmp_path / "60.8_-148.8.json").exists()
    q = parse_qs(urlparse(responses.calls[0].request.url).query)
    assert q["start_date"] == ["2025-10-01"] and q["end_date"] == ["2025-10-03"]
    assert len(responses.calls) == 2

    responses.calls.reset()
    responses.replace(responses.GET, FORECAST_URL,
                      json={"daily": block(["2025-10-03", "2025-10-04"], snow=[7.0, 4.0])})
    out = update_cache(tmp_path, [cell], date(2025, 10, 4), cfg, requests.Session())
    assert len(responses.calls) == 1
    assert responses.calls[0].request.url.startswith(FORECAST_URL)
    assert [d.day for d in out[cell]] == [date(2025, 10, d) for d in (1, 2, 3, 4)]
    assert out[cell][2].snowfall_cm == 7.0
    assert out[cell][1].snowfall_cm == 9.0


def _seed(tmp_path, cell, days):
    from datetime import timedelta
    from wildice.weather import _save
    from wildice.models import DayWeather
    _save(tmp_path / f"{cell[0]}_{cell[1]}.json",
          [DayWeather(d, -5.0, -1.0, -3.0, 0.0, 0.0, 10.0) for d in days])


def _iso(d):
    return d.isoformat()


@responses.activate
def test_cache_stale_tail_triggers_archive(tmp_path):
    from datetime import timedelta
    cell = (60.8, -148.8)
    start, run = date(2025, 10, 1), date(2025, 10, 31)
    _seed(tmp_path, cell, [start + timedelta(days=i) for i in range(10)])  # last Oct 10
    all_days = [_iso(start + timedelta(days=i)) for i in range(31)]
    responses.add(responses.GET, ARCHIVE_URL, json={"daily": block(all_days[:29])})
    responses.add(responses.GET, FORECAST_URL, json={"daily": block(all_days[17:])})
    out = update_cache(tmp_path, [cell], run, cfg, requests.Session())
    assert any(c.request.url.startswith(ARCHIVE_URL) for c in responses.calls)
    assert [d.day for d in out[cell]] == [start + timedelta(days=i) for i in range(31)]


@responses.activate
def test_cache_middle_gap_triggers_archive(tmp_path):
    from datetime import timedelta
    cell = (60.8, -148.8)
    start, run = date(2025, 10, 1), date(2025, 10, 10)
    have = [start + timedelta(days=i) for i in range(10) if i != 4]
    _seed(tmp_path, cell, have)
    all_days = [_iso(start + timedelta(days=i)) for i in range(10)]
    responses.add(responses.GET, ARCHIVE_URL, json={"daily": block(all_days)})
    responses.add(responses.GET, FORECAST_URL, json={"daily": block(all_days[-5:])})
    out = update_cache(tmp_path, [cell], run, cfg, requests.Session())
    assert any(c.request.url.startswith(ARCHIVE_URL) for c in responses.calls)
    assert len(out[cell]) == 10


def test_make_session_retries_post_and_get():
    from wildice.weather import make_session
    retry = make_session().get_adapter("https://").max_retries
    assert retry.total == 3 and retry.backoff_factor == 2
    assert 503 in retry.status_forcelist and 429 in retry.status_forcelist
    assert retry.allowed_methods >= {"GET", "POST"}


# --- per-lake request point (largest lake in each cell) ---

def _lake(id, lat, lon, area):
    from wildice.models import Lake
    return Lake(id, None, area, 1, None, lat, lon, None, None)


def test_cell_points_use_largest_lake():
    from wildice.weather import cell_points
    lakes = [_lake("a", 60.81, -148.79, 40), _lake("b", 60.77, -148.83, 300),
             _lake("c", 61.02, -149.48, 25)]
    assert cell_points(lakes) == {(60.8, -148.8): (60.77, -148.83),
                                  (61.0, -149.5): (61.02, -149.48)}


@responses.activate
def test_update_cache_requests_lake_coordinates_keys_by_cell(tmp_path):
    cell, point = (60.8, -148.8), (60.7725, -148.7965)
    responses.add(responses.GET, ARCHIVE_URL, json={"daily": block(["2025-10-01"])})
    responses.add(responses.GET, FORECAST_URL, json={"daily": block(["2025-10-01"])})
    out = update_cache(tmp_path, {cell: point}, date(2025, 10, 1), cfg, requests.Session(),
                       sleep=lambda s: None)
    assert len(responses.calls) == 2
    for call in responses.calls:
        q = parse_qs(urlparse(call.request.url).query)
        assert q["latitude"] == ["60.7725"] and q["longitude"] == ["-148.7965"]
    assert list(out) == [cell]
    assert (tmp_path / "60.8_-148.8.json").exists()


# --- rate limits: pause between batches, one slow retry on 429, keep progress ---

def _multi_cb(request):
    q = parse_qs(urlparse(request.url).query)
    n = len(q["latitude"][0].split(","))
    return 200, {}, json.dumps([{"daily": block(["2025-10-01"])} for _ in range(n)])


@responses.activate
def test_fetch_pauses_between_batches():
    responses.add_callback(responses.GET, FORECAST_URL, callback=_multi_cb,
                           content_type="application/json")
    sleeps = []
    cells = [(60.0 + i * 0.1, -148.0) for i in range(120)]
    fetch_daily(cells, date(2025, 10, 1), date(2025, 10, 1), requests.Session(),
                archive=False, pause_s=10, sleep=sleeps.append)
    assert len(responses.calls) == 3
    assert sleeps == [10, 10]  # between batches, not before the first


@responses.activate
def test_update_cache_pauses_by_config_between_archive_and_forecast(tmp_path):
    assert cfg.weather.batch_pause_s == 10
    responses.add(responses.GET, ARCHIVE_URL, json={"daily": block(["2025-10-01"])})
    responses.add(responses.GET, FORECAST_URL, json={"daily": block(["2025-10-01"])})
    sleeps = []
    update_cache(tmp_path, [(60.8, -148.8)], date(2025, 10, 1), cfg, requests.Session(),
                 sleep=sleeps.append)
    assert len(responses.calls) == 2 and sleeps == [10]


@responses.activate
def test_429_waits_then_retries_once():
    responses.add(responses.GET, FORECAST_URL, status=429)
    responses.add(responses.GET, FORECAST_URL, json={"daily": block(["2025-10-01"])})
    sleeps = []
    out = fetch_daily([(60.8, -148.8)], date(2025, 10, 1), date(2025, 10, 1),
                      requests.Session(), archive=False, sleep=sleeps.append)
    assert len(out[(60.8, -148.8)]) == 1
    assert sleeps == [60] and len(responses.calls) == 2


@responses.activate
def test_429_twice_is_source_unavailable():
    responses.add(responses.GET, FORECAST_URL, status=429)
    sleeps = []
    with pytest.raises(SourceUnavailable):
        fetch_daily([(60.8, -148.8)], date(2025, 10, 1), date(2025, 10, 1),
                    requests.Session(), archive=False, sleep=sleeps.append)
    assert sleeps == [60] and len(responses.calls) == 2


def test_retry_error_from_429s_waits_then_retries_once():
    """make_session's urllib3 Retry turns repeated 429s into a RetryError."""
    class Resp:
        def raise_for_status(self):
            pass

        def json(self):
            return {"daily": block(["2025-10-01"])}

    class Sess:
        calls = 0

        def get(self, url, params, timeout):
            Sess.calls += 1
            if Sess.calls == 1:
                raise requests.exceptions.RetryError(
                    "Max retries exceeded (Caused by ResponseError("
                    "'too many 429 error responses'))")
            return Resp()

    sleeps = []
    out = fetch_daily([(60.8, -148.8)], date(2025, 10, 1), date(2025, 10, 1), Sess(),
                      archive=False, sleep=sleeps.append)
    assert len(out[(60.8, -148.8)]) == 1 and sleeps == [60] and Sess.calls == 2


@responses.activate
def test_500_is_not_retried_by_rate_limit_path():
    responses.add(responses.GET, FORECAST_URL, status=500)
    sleeps = []
    with pytest.raises(SourceUnavailable):
        fetch_daily([(60.8, -148.8)], date(2025, 10, 1), date(2025, 10, 1),
                    requests.Session(), archive=False, sleep=sleeps.append)
    assert sleeps == [] and len(responses.calls) == 1


@responses.activate
def test_failed_batch_keeps_earlier_batches_cached(tmp_path, monkeypatch):
    from wildice import weather
    monkeypatch.setattr(weather, "BATCH", 1)
    a, b = (60.8, -148.8), (61.0, -149.5)
    responses.add(responses.GET, ARCHIVE_URL, json={"daily": block(["2025-10-01"])})
    responses.add(responses.GET, FORECAST_URL,
                  json={"daily": block(["2025-10-01", "2025-10-02"], snow=[0.0, 4.0])})
    responses.add(responses.GET, FORECAST_URL, status=503)
    with pytest.raises(SourceUnavailable):
        update_cache(tmp_path, [a, b], date(2025, 10, 2), cfg, requests.Session(),
                     sleep=lambda s: None)
    saved_a = json.loads((tmp_path / "60.8_-148.8.json").read_text(encoding="utf-8"))
    assert [r["day"] for r in saved_a] == ["2025-10-01", "2025-10-02"]
    assert saved_a[1]["snowfall_cm"] == 4.0  # forecast batch for a was saved
    saved_b = json.loads((tmp_path / "61.0_-149.5.json").read_text(encoding="utf-8"))
    assert [r["day"] for r in saved_b] == ["2025-10-01"]  # archive progress kept


def _w(t_mean, rain, snow=0.0, t_min=None):
    from datetime import date as _date
    from wildice.models import DayWeather
    return DayWeather(_date(2026, 11, 19), t_mean - 3 if t_min is None else t_min, t_mean + 2,
                      t_mean, snow, rain, 30.0)


def test_near_freezing_rain_counts_as_wet_snow():
    from wildice.weather import wet_snow
    cold_wet, warm = _w(1.5, 21.6), _w(4.0, 10.0)
    out = wet_snow([cold_wet, warm, _w(-3, 0.0, snow=2.0)], max_c=2.0, cm_per_mm=0.55)
    assert out[0].snowfall_cm == pytest.approx(21.6 * 0.55) and out[0].rain_mm == 0
    assert out[1] == warm                      # a warm rain stays rain
    assert out[2].snowfall_cm == 2.0           # real snow untouched


def test_near_freezing_rain_splits_by_temperature():
    from wildice.weather import wet_snow
    # share = 0.8 - 0.3 t, at most 0.9: half at +1 C, none past +2.7 C
    one, cold, warm = _w(1.0, 10.0), _w(-2.0, 10.0), _w(3.0, 10.0)
    out = wet_snow([one, cold, warm], max_c=2.7, cm_per_mm=0.55, share_0c=0.8, share_per_c=0.3, share_max=0.9)
    assert out[0].rain_mm == pytest.approx(5.0) and out[0].snowfall_cm == pytest.approx(5.0 * 0.55)
    assert out[1].rain_mm == pytest.approx(1.0)   # 90% snow below freezing
    assert out[2] == warm


def test_anchorage_nov_storm_leaves_lakes_snow_covered():
    """Cheney Lake's recorded weather for Nov 2026: the storm fell as 4-8 in of wet snow."""
    from datetime import date as _date, timedelta
    from pathlib import Path
    from wildice.config import load_config
    from wildice.icemodel import run_ice_model
    from wildice.models import DayWeather
    from wildice.weather import wet_snow
    cfg = load_config(Path("config.yaml"))
    start = _date(2026, 10, 25)
    days = [DayWeather(start + timedelta(i), -10, -4, -7, 0.0, 0.0, 10.0) for i in range(24)]  # to Nov 17
    days += [DayWeather(_date(2026, 11, 18), -3.4, 4.0, 0.9, 0.14, 5.2, 40.0),
             DayWeather(_date(2026, 11, 19), 0.1, 3.0, 1.5, 0.0, 21.6, 37.8),
             DayWeather(_date(2026, 11, 20), -10.5, 0.5, -6.1, 0.0, 0.0, 40.7),
             DayWeather(_date(2026, 11, 21), -7.4, 1.9, -1.2, 0.0, 0.0, 44.6)]
    s = run_ice_model(wet_snow(days, cfg.snow.wet_snow_max_c, cfg.snow.wet_snow_cm_per_mm), cfg)
    assert 10 <= s.snow_since_reset_cm <= 20      # owner observed 4-8 inches: all of it as snow
    # Since Jan 2027 only a share of near-freezing "rain" counts as snow (airport reports,
    # reference/stations): this storm, which was all snow, comes out near 2 in. The lake
    # still ends up snow covered.
    from wildice.weather import wet_snow_for
    split = run_ice_model(wet_snow_for(days, cfg.snow), cfg)
    assert 4 <= split.snow_since_reset_cm < 10
    assert split.snow_since_reset_cm > cfg.snow.cover_cm


@responses.activate
def test_snow_forecast_sums_the_next_48_hours_only():
    from datetime import datetime, timezone
    from wildice.weather import fetch_snow_forecast
    times = [f"2026-12-12T{h:02d}:00" for h in range(24)] + [f"2026-12-13T{h:02d}:00" for h in range(24)] \
        + [f"2026-12-14T{h:02d}:00" for h in range(24)]
    snow = [1.0] * len(times)  # 1 cm an hour
    responses.add(responses.GET, FORECAST_URL, json=[{"hourly": {"time": times, "snowfall": snow}},
                                                     {"hourly": {"time": times, "snowfall": [None] * len(times)}}])
    got = fetch_snow_forecast([(61.2, -149.9), (61.6, -149.4)], {}, requests.Session(),
                              datetime(2026, 12, 12, 6, tzinfo=timezone.utc))
    assert got == {(61.2, -149.9): 48.0, (61.6, -149.4): 0.0}  # 06:00 Dec 12 to 06:00 Dec 14, not all 72 hours
