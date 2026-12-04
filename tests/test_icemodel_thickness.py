from datetime import date, timedelta
from pathlib import Path

import pytest

from wildice.config import load_config
from tests.rules import classic
from wildice.icemodel import ashton_thickness_cm, run_ice_model, water_lag_days
from wildice.models import DayWeather, ResetEvent, ResetKind

cfg = classic(load_config(Path("config.yaml")))


def wx(day_offset, t_mean, snow=0.0, rain=0.0, gust=0.0):
    return DayWeather(day=date(2025, 11, 1) + timedelta(day_offset), t_min=t_mean - 3,
                      t_max=t_mean + 3, t_mean=t_mean, snowfall_cm=snow, rain_mm=rain,
                      gust_kmh=gust)


def test_cold_week_thickness():
    s = run_ice_model([wx(i, -5) for i in range(7)], cfg)
    assert s.cum_fdd == 35
    assert s.thickness_cm == pytest.approx(12.63, abs=0.01)  # Ashton (1989), H = 20


def test_thaw_melts_at_the_ashton_bilello_rate():
    # lakeice.org "Thawed Ice": 0.15" per thaw degree-day F = 0.69 cm per C day
    cold = run_ice_model([wx(i, -5) for i in range(5)], cfg)
    s = run_ice_model([wx(i, -5) for i in range(5)] + [wx(5, 3)], cfg)
    assert s.thickness_cm == pytest.approx(cold.thickness_cm - 3 * 0.69, abs=0.01)
    # cum_fdd follows the thinner ice, so the next cold day grows it from there
    assert ashton_thickness_cm(s.cum_fdd, cfg.ice.ashton_h) == pytest.approx(s.thickness_cm)


def test_thaw_rate_slow_in_low_sun_fast_in_wind_or_shallow_pond():
    base = [wx(i, -5) for i in range(5)]
    cold = run_ice_model(base, cfg).thickness_cm
    def loss(day, **kw):
        return cold - run_ice_model(base + [day], cfg, **kw).thickness_cm
    assert loss(wx(5, 2, gust=50)) == pytest.approx(2 * 1.14, abs=0.01)
    assert loss(wx(5, 2), area_acres=None, depth_m=1.0) == pytest.approx(2 * 1.14, abs=0.01)
    assert loss(wx(5, 2), depth_m=5.0) == pytest.approx(2 * 0.69, abs=0.01)
    low = [DayWeather(date(2025, 12, 1) + timedelta(i), -8, -2, -5, 0, 0, 0) for i in range(5)]
    thaw = DayWeather(date(2025, 12, 6), -1, 5, 2, 0, 0, 0)
    assert (run_ice_model(low, cfg).thickness_cm - run_ice_model(low + [thaw], cfg).thickness_cm
            == pytest.approx(2 * 0.37, abs=0.01))


def test_warm_snow_day_is_not_a_thaw_for_the_ice():
    base = [wx(i, -5) for i in range(5)]
    s = run_ice_model(base + [wx(5, 0.5, snow=6)], cfg)
    assert s.thickness_cm == pytest.approx(run_ice_model(base, cfg).thickness_cm)


def test_never_negative():
    s = run_ice_model([wx(i, 4) for i in range(4)], cfg)
    assert s.cum_fdd == 0 and s.thickness_cm == 0 and s.freeze_up is None


def test_freeze_up_is_first_reset():
    s = run_ice_model([wx(0, 1), wx(1, -5)], cfg)  # 5 degC-days -> 2.5 cm, caught
    assert s.freeze_up == date(2025, 11, 2)
    assert s.last_reset == ResetEvent(date(2025, 11, 2), ResetKind.FREEZE_UP)


def test_full_melt_then_new_freeze_up():
    s = run_ice_model([wx(0, -5), wx(1, 6), wx(2, -5)], cfg)
    assert s.freeze_up == date(2025, 11, 3)


def test_empty_days():
    s = run_ice_model([], cfg)
    assert s.thickness_cm == 0 and s.freeze_up is None


@pytest.mark.parametrize("fdd, cm", [(0, 0.0), (2, 1.08), (5, 2.53), (35, 12.63), (100, 26.07)])
def test_ashton_thickness(fdd, cm):
    assert ashton_thickness_cm(fdd, cfg.ice.ashton_h) == pytest.approx(cm, abs=0.01)


def test_thin_ice_grows_slower_than_stefan_said():
    # One barely-freezing day must not count as real ice (the Ewan Lake bug).
    s = run_ice_model([wx(0, -0.4)], cfg)
    assert s.thickness_cm < 0.5 and s.freeze_up is None


def test_lake_catches_only_at_open_cm():
    days = [wx(i, -1) for i in range(3)]       # 3 degC-days -> ~1.5 cm, not caught
    assert run_ice_model(days, cfg).freeze_up is None
    days.append(wx(3, -1))                     # 4 degC-days -> ~2.06 cm, caught
    assert run_ice_model(days, cfg).freeze_up == date(2025, 11, 4)


def test_snow_before_catch_is_not_counted():
    # Snow on open water or skim ice melts; only snow after the lake catches counts.
    days = [wx(0, -0.5), wx(1, -0.5, snow=15), wx(2, -8), wx(3, -8, snow=1)]
    s = run_ice_model(days, cfg)
    assert s.freeze_up == date(2025, 11, 3)
    assert s.snow_since_reset_cm == pytest.approx(1.0)


def test_ewan_lake_october_2026():
    """Real Open-Meteo daily means and snowfall for Ewan Lake's cell, Oct 16-28 2026."""
    temps = [-0.4, -0.4, -0.9, 0.2, -0.3, -4.1, -8.3, -11.7, -8.6, -2.8, -2.6, -6.2, -6.7]
    snow = [0.6, 0, 0, 6.7, 15.4, 0.2, 0, 0, 0, 1.2, 0.3, 0, 0]
    start = date(2026, 10, 16)
    days = [DayWeather(start + timedelta(i), t - 3, t + 3, t, sn, 0.0, 20.0)
            for i, (t, sn) in enumerate(zip(temps, snow))]
    s = run_ice_model(days, cfg)
    assert s.freeze_up == date(2026, 10, 21)
    assert s.snow_since_reset_cm == pytest.approx(1.7)    # Oct 21 onward; was 24.5 cm
    assert s.snow_since_reset_cm <= cfg.snow.cover_cm     # so not "snow-covered"


# --- water temperature lag ---------------------------------------------------

def test_water_lag_grows_with_lake_size():
    assert water_lag_days(10) == 5            # floor: small ponds track the air
    assert water_lag_days(1000) == pytest.approx(27, abs=0.1)
    assert water_lag_days(100000) == 50       # cap


def test_warm_water_delays_ice_on_a_small_lake():
    days = [wx(i, -5) for i in range(20)]
    no_lag = run_ice_model(days, cfg)
    small = run_ice_model(days, cfg, area_acres=50)
    assert small.freeze_up is not None and small.freeze_up > no_lag.freeze_up
    assert 0 < small.thickness_cm < no_lag.thickness_cm
    assert small.water_c == 0


def test_big_lake_stays_open_through_cold_weeks():
    s = run_ice_model([wx(i, -4) for i in range(18)], cfg, area_acres=14500)
    assert s.thickness_cm == 0 and s.freeze_up is None and s.water_c > 0


def test_water_warms_again_after_ice_melts():
    days = [wx(i, -10) for i in range(15)] + [wx(15 + i, 8) for i in range(25)]
    s = run_ice_model(days, cfg, area_acres=50)
    assert s.thickness_cm == 0 and s.freeze_up is None and s.water_c > 1


def test_trace_has_one_row_per_day():
    trace = []
    days = [wx(i, -5) for i in range(10)]
    s = run_ice_model(days, cfg, area_acres=50, trace=trace)
    assert [r[0] for r in trace] == [d.day for d in days]
    assert trace[0][1] < cfg.ice.water_start_c          # cooling from the start value
    assert trace[-1] == (days[-1].day, s.water_c, s.thickness_cm)


def _nights(day_offset, t_mean, t_min):
    return DayWeather(day=date(2025, 11, 1) + timedelta(day_offset), t_min=t_min,
                      t_max=2 * t_mean - t_min, t_mean=t_mean, snowfall_cm=0.0, rain_mm=0.0,
                      gust_kmh=0.0)


def test_cold_nights_finish_cooling_a_small_lake():
    # Below 4 C a small lake's surface loses heat on cold nights faster than the daily
    # mean suggests (Lake Lucille, Mirror and Campbell were skated in late October while
    # the mean-only model still had them at 1-5 C).
    mild = [_nights(i, 1, 1) for i in range(30)]
    frosty = [_nights(i, 1, -6) for i in range(30)]
    assert run_ice_model(mild, cfg, area_acres=50).water_c > 0
    assert run_ice_model(frosty, cfg, area_acres=50).water_c == 0  # ready for the first freezing day


def test_cold_nights_dont_hurry_a_big_lake():
    # Big lakes keep mixing in the wind; their freeze-up still follows the daily mean.
    mild = [_nights(i, 1, 1) for i in range(30)]
    frosty = [_nights(i, 1, -6) for i in range(30)]
    a = run_ice_model(mild, cfg, area_acres=2000)
    b = run_ice_model(frosty, cfg, area_acres=2000)
    assert a.water_c == b.water_c
