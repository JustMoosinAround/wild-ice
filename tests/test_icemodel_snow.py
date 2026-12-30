"""Snow on the ice slows its growth (ice.snow_insulation)."""
from dataclasses import replace
from datetime import date, timedelta
from pathlib import Path

import pytest

from wildice.config import load_config
from wildice.icemodel import (ashton_thickness_cm, grow_under_snow_cm, ice_run, run_ice_model,
                              snow_conductivity, snow_ice_cm)
from wildice.models import DayWeather

base = load_config(Path("config.yaml"))
on = replace(base, ice=replace(base.ice, snow_insulation=True, snow_ice=False))
off = replace(base, ice=replace(base.ice, snow_insulation=False))


def wx(i, t_mean, snow=0.0):
    return DayWeather(date(2025, 11, 1) + timedelta(i), t_mean - 3, t_mean + 3, t_mean, snow, 0.0, 0.0)


def test_no_snow_matches_ashton_exactly():
    days = [wx(i, -10) for i in range(60)]
    assert run_ice_model(days, on).thickness_cm == run_ice_model(days, off).thickness_cm
    x = 0.0
    for _ in range(60):
        x = grow_under_snow_cm(x, 10, on.ice.ashton_h, 0.0, 0.1)
    assert x == pytest.approx(ashton_thickness_cm(600, on.ice.ashton_h))


def test_snow_slows_growth():
    days = [wx(i, -15) for i in range(10)] + [wx(10, -10, snow=20)] + [wx(i, -15) for i in range(11, 70)]
    bare = run_ice_model(days, off)
    snowy = run_ice_model(days, on)
    assert snowy.thickness_cm < bare.thickness_cm - 5
    assert snowy.snow_on_ice_cm > 0
    # deeper snow, slower growth
    deep = [wx(i, -15) for i in range(10)] + [wx(10, -10, snow=40)] + [wx(i, -15) for i in range(11, 70)]
    assert run_ice_model(deep, on).thickness_cm < snowy.thickness_cm


def test_snow_packs_down_and_melts():
    days = [wx(i, -10) for i in range(10)] + [wx(10, -5, snow=20)]
    fresh = run_ice_model(days, on).snow_on_ice_cm
    packed = run_ice_model(days + [wx(i, -10) for i in range(11, 60)], on).snow_on_ice_cm
    assert packed < fresh
    melted = run_ice_model(days + [wx(i, 5) for i in range(11, 15)], on).snow_on_ice_cm
    assert melted < fresh


def test_snow_on_open_water_or_skim_ice_does_not_count():
    days = [wx(0, -1, snow=30)] + [wx(i, -10) for i in range(1, 30)]  # skim ice under 2 cm that day
    assert run_ice_model(days, on).thickness_cm == run_ice_model(days, off).thickness_cm


def test_conductivity_rises_with_density():
    assert snow_conductivity(100) < snow_conductivity(250) < snow_conductivity(400)
    assert snow_conductivity(300) == pytest.approx(0.126, abs=0.002)  # Sturm et al. 1997


def test_heavy_snow_on_thin_ice_floods_to_snow_ice():
    # 10 cm of ice holds up 8.3 kg/m^2 of snow before it floods
    assert snow_ice_cm(10, 5, 200) == 0.0
    grown = snow_ice_cm(10, 100, 200)
    assert grown > 0
    # after flooding the ice floats level: the snow left equals the new ice's buoyancy
    assert 100 - 200 * grown / 100 == pytest.approx((1000 - 917) * (10 + grown) / 100)


def test_fork_keeps_the_snow():
    days = [wx(i, -10) for i in range(10)] + [wx(10, -5, snow=20)]
    run = ice_run(days, on)
    a, b = run.fork(), run.fork()
    a.step(wx(11, -10, snow=30))
    b.step(wx(11, -10))
    assert a.state().snow_on_ice_cm > b.state().snow_on_ice_cm
    assert run.last_day == date(2025, 11, 11)  # the run itself didn't move


def test_thaw_melts_the_snow_before_the_ice():
    cold = [wx(i, -10) for i in range(20)]
    snowy = cold + [wx(20, -5, snow=30)] + [wx(i, -10) for i in range(21, 30)]
    thaw = [wx(30, 2)]
    under = run_ice_model(snowy, on)
    after = run_ice_model(snowy + thaw, on)
    assert after.thickness_cm == pytest.approx(under.thickness_cm)  # the snow took the heat
    assert after.snow_on_ice_cm < under.snow_on_ice_cm
    bare = run_ice_model(cold, on)
    assert run_ice_model(cold + [wx(20, 2)], on).thickness_cm < bare.thickness_cm


def test_a_forked_run_carries_on_with_the_same_physics():
    days = ([wx(i, -10) for i in range(15)] + [wx(15, -4, snow=25)] + [wx(i, -12) for i in range(16, 40)]
            + [wx(40, 3)] + [wx(i, -8, snow=3) for i in range(41, 60)])
    whole = run_ice_model(days, base)
    run = ice_run(days[:30], base).fork()
    for d in days[30:]:
        run.step(d)
    assert run.state().thickness_cm == pytest.approx(whole.thickness_cm)
    assert run.state().snow_on_ice_cm == pytest.approx(whole.snow_on_ice_cm)
