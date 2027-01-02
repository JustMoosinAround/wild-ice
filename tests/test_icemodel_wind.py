"""Slush freezes at the day's rate (ice.snow_ice_rate) and wind keeps big lakes open
(ice.wind_*): Portage Lake, Jan 2027."""
from dataclasses import replace
from datetime import date, timedelta
from pathlib import Path

import pytest

from wildice.config import load_config
from wildice.icemodel import IceRun, ice_run, slush_freeze_cm
from wildice.models import DayWeather

base = load_config(Path("config.yaml"))
at_once = replace(base, ice=replace(base.ice, snow_ice_rate=False, wind_acres=0.0))
slush = replace(base, ice=replace(base.ice, wind_acres=0.0))


def wx(i, t_mean, snow=0.0, gust=0.0):
    return DayWeather(date(2026, 12, 1) + timedelta(i), t_mean - 3, t_mean + 3, t_mean, snow, 0.0, gust)


def test_slush_freezes_only_as_fast_as_the_cold_allows():
    # Portage, Dec 2026: 4 in of ice, 20 in of wet snow, then a day at -0.3 C
    days = [wx(i, -10) for i in range(4)] + [wx(4, 0.5, snow=50)] + [wx(5, -0.3)]
    old = ice_run(days, at_once)
    new = ice_run(days, slush)
    assert old.thickness - new.thickness > 20  # the Dec 29 model froze it all overnight
    assert new.slush_cm > 20
    # a cold week freezes it
    cold = days + [wx(6 + i, -12) for i in range(7)]
    assert ice_run(cold, slush).slush_cm < new.slush_cm - 15


def test_ice_under_slush_waits():
    days = [wx(i, -10) for i in range(4)] + [wx(4, 0.5, snow=50)] + [wx(5, -0.3)]
    run = ice_run(days, slush)
    before = run.thickness + run.slush_cm
    run.step(wx(6, -5))
    # the day's cold went into the slush: total (ice + slush) is unchanged
    assert run.thickness + run.slush_cm == pytest.approx(before)


def test_slush_rate_per_degree_day():
    # about 0.65 cm of snow ice per degree-day C at 150 kg/m^3, nothing above freezing
    assert slush_freeze_cm(1.0, 20, 150) == pytest.approx(0.67, abs=0.03)
    assert slush_freeze_cm(0.0, 20, 150) == 0.0


def cooled(days, cfg, acres):
    """A lake whose water has already cooled to 0 C, stepped through `days`."""
    run = IceRun(cfg, area_acres=acres)
    run.water = 0.0
    for d in days:
        run.step(d)
    return run


def test_gale_keeps_a_big_lake_from_catching():
    calm = [wx(i, -10) for i in range(3)]
    windy = [wx(i, -10, gust=base.ice.wind_catch_gust_kmh + 5) for i in range(3)]
    assert cooled(calm, base, 1300).freeze_up is not None
    assert cooled(windy, base, 1300).freeze_up is None
    # a small lake catches anyway
    assert cooled(windy, base, 200).freeze_up is not None


def test_gale_breaks_thin_ice_on_a_big_lake():
    days = [wx(i, -8) for i in range(2)] + [wx(2, -3, gust=base.ice.wind_break_gust_kmh + 5)]
    run = cooled(days, base, 1300)
    assert run.freeze_up is None and run.thickness == 0
    # thick ice holds
    thick = [wx(i, -15) for i in range(20)] + [wx(20, -3, gust=base.ice.wind_break_gust_kmh + 5)]
    assert cooled(thick, base, 1300).thickness > base.ice.wind_break_cm


def test_deep_windy_lake_cools_slower():
    # Portage: 1,277 acres, 37 m deep: the whole depth has to cool (50-day cap)
    deep = IceRun(base, area_acres=1277, depth_m=37.1)
    assert deep.lag == pytest.approx(50.0)
    off = IceRun(replace(base, ice=replace(base.ice, mixed_lag_days_per_m=0.0)), area_acres=1277, depth_m=37.1)
    assert off.lag < 40
    # a small deep lake isn't mixed to the bottom: unchanged
    small = IceRun(base, area_acres=200, depth_m=37.1)
    small_off = IceRun(replace(base, ice=replace(base.ice, mixed_lag_days_per_m=0.0)), area_acres=200, depth_m=37.1)
    assert small.lag == small_off.lag
