"""Bare ice needs proof newer than the last real snowfall (Dec 21, 2026: 45 lakes showed as
likely skateable under 3 to 12 in of snow, on November photos and radar)."""
from dataclasses import replace
from datetime import date, timedelta
from pathlib import Path

import pytest

from tests.rules import classic
from wildice.config import load_config
from wildice.icemodel import run_ice_model
from wildice.models import (
    Confidence, DayWeather, IceState, ImageryStats, Label, Lake, ResetEvent, ResetKind, S1Obs, SurfaceClass,
)
from wildice.score import score_lake

LIVE = load_config(Path("config.yaml"))
OLD = classic(LIVE)
FRESH = replace(OLD, snow=replace(OLD.snow, needs_image=True, fresh_look_only=True))
LAKE = Lake("w1", "Test", 500, 1, None, 61, -149, None, None)
CRACKED, WHITE = SurfaceClass.CRACKED, SurfaceClass.WHITE


def d(offset):
    return date(2026, 1, 20) + timedelta(offset)  # outside the low-sun window


def days(n, snow=None, gust=None, warm=()):
    snow, gust = snow or {}, gust or {}
    return [DayWeather(d(i), t - 3, t + 3, t, snow.get(i, 0.0), 0.0, gust.get(i, 0.0))
            for i in range(n) for t in [3 if i in warm else -10]]


def label(cfg, n, looks=None, **wx):
    looks = {d(k): v for k, v in (looks or {}).items()}
    ice = run_ice_model(days(n, **wx), cfg, looks)
    return score_lake(LAKE, ice, None, d(n - 1), cfg, s2_history=looks)


# --- the ice model counts snow since the ice was last known bare ---

def test_timer_does_not_erase_snow_since_bare():
    cfg = replace(OLD, reset=replace(OLD.reset, snow_age_days=7))
    ice = run_ice_model(days(20, snow={5: 30.0}), cfg)
    assert ice.snow_since_reset_cm == 0
    assert ice.snow_since_bare_cm == pytest.approx(30.0)
    assert ice.last_bare.kind is ResetKind.FREEZE_UP


WIND = replace(OLD.reset, wind_clear_gust_kmh=45, wind_clear_cm=10)


def test_wind_is_not_proof_of_bare_ice():
    ice = run_ice_model(days(12, snow={5: 8.0}, gust={7: 60.0}), replace(OLD, reset=WIND))
    assert ice.snow_since_reset_cm == 0
    assert ice.snow_since_bare_cm == pytest.approx(8.0)


def test_wind_counts_as_proof_when_the_config_says_so():
    cfg = replace(OLD, reset=replace(WIND, wind_proves_bare=True))
    ice = run_ice_model(days(12, snow={5: 8.0}, gust={7: 60.0}), cfg)
    assert ice.snow_since_bare_cm == 0 and ice.last_bare.day == d(7)


def test_thaw_and_refreeze_leaves_bare_ice():
    ice = run_ice_model(days(30, snow={15: 8.0}, warm=(18, 19)), OLD)
    assert ice.snow_since_bare_cm == 0
    assert ice.last_bare == ResetEvent(d(20), ResetKind.LIKELY)


def test_each_bare_look_restarts_the_count():
    # neither snowfall is over cover_cm alone, and the look in between showed bare ice
    ice = run_ice_model(days(20, snow={8: 1.5, 14: 1.5}), OLD, {d(11): CRACKED})
    assert ice.snow_since_bare_cm == pytest.approx(1.5)
    assert ice.last_bare == ResetEvent(d(11), ResetKind.CONFIRMED)


def test_full_melt_forgets_the_bare_day():
    ice = run_ice_model(days(25, snow={3: 5.0}, warm=range(5, 25)), OLD)
    assert ice.freeze_up is None and ice.last_bare is None and ice.snow_since_bare_cm == 0


# --- the label ---

@pytest.mark.parametrize("rules", [dict(snow_age_days=7), dict(wind_clear_gust_kmh=45, wind_clear_cm=10)])
def test_look_from_before_the_snow_proves_nothing(rules):
    cfg = replace(FRESH, reset=replace(FRESH.reset, **rules))
    sc = label(cfg, 25, looks={8: CRACKED}, snow={12: 8.0}, gust={14: 60.0})
    assert sc.label is Label.UNKNOWN


def test_look_after_the_snow_proves_bare_ice():
    assert label(FRESH, 25, looks={15: CRACKED}, snow={12: 8.0}).label is Label.LIKELY_BLACK_ICE


def test_a_dusting_after_the_look_is_still_skateable():
    assert label(FRESH, 25, looks={8: CRACKED}, snow={12: 1.0}).label is Label.LIKELY_BLACK_ICE


def test_white_photo_after_modeled_wind_clearing_is_snow_not_frost():
    cfg = replace(FRESH, snow=replace(FRESH.snow, white_is_frost_days=5), reset=WIND)
    sc = label(cfg, 25, looks={20: WHITE}, snow={12: 8.0}, gust={14: 60.0})
    assert sc.label is Label.SNOW_COVERED


def test_white_photo_on_ice_known_bare_is_still_frost():
    cfg = replace(FRESH, snow=replace(FRESH.snow, white_is_frost_days=5))
    sc = label(cfg, 25, looks={15: CRACKED, 22: WHITE}, snow={12: 8.0})
    assert sc.label is Label.LIKELY_BLACK_ICE and "frosty" in sc.reason


def test_borrowed_look_newer_than_all_snow_counts():
    # a stand-in's look never feeds the lake's own ice model (run_daily), so the count
    # still holds the old snow: the look's date settles it
    ice = run_ice_model(days(25, snow={12: 8.0}), FRESH)
    assert ice.snow_since_bare_cm == pytest.approx(8.0)
    sc = score_lake(LAKE, ice, None, d(24), FRESH, s2_history={d(15): CRACKED})
    assert sc.label is Label.LIKELY_BLACK_ICE


def _radar(cfg):
    ice = IceState(400, 30, d(0), None, 0.0, None, ())
    img = ImageryStats((), (S1Obs(d(23), -15),), -20)
    return score_lake(LAKE, ice, img, d(24), cfg)


def test_radar_alone_is_not_bare_ice():
    assert _radar(FRESH).label is Label.LIKELY_BLACK_ICE
    sc = _radar(replace(FRESH, imagery=replace(FRESH.imagery, radar_proves_bare=False)))
    assert sc.label is Label.UNKNOWN and "radar" not in sc.reason


# --- the reason names all the snow since the ice was bare, not the last week's ---

def test_reason_counts_snow_from_the_last_bare_day():
    cfg = replace(FRESH, reset=replace(FRESH.reset, snow_age_days=7))
    sc = label(cfg, 25, looks={8: CRACKED}, snow={12: 7.62, 24: 2.54})
    assert "4 in snow since Jan 28" in sc.reason


def test_reason_never_calls_wind_a_thaw():
    sc = label(replace(FRESH, reset=WIND), 25, looks={8: CRACKED}, snow={12: 8.0}, gust={14: 60.0})
    assert "rain/thaw" not in sc.reason and "3.1 in snow since Jan 28" in sc.reason


# --- light snow fades: a few inches blow off or settle within a week, deep snow stays ---

FADE = replace(FRESH, snow=replace(FRESH.snow, light_fades_cm=10, light_fades_days=7))


def test_light_snow_stops_counting_after_a_quiet_week():
    assert label(FADE, 25, looks={8: CRACKED}, snow={12: 8.0}).label is Label.LIKELY_BLACK_ICE
    assert label(FADE, 19, looks={8: CRACKED}, snow={12: 8.0}).label is Label.UNKNOWN  # 6 days on


def test_deep_snow_never_fades():
    # each fall is light, together they aren't
    assert label(FADE, 60, looks={8: CRACKED}, snow={12: 6.0, 14: 6.0}).label is Label.UNKNOWN


def test_new_snow_keeps_the_light_snow_counting():
    assert label(FADE, 25, looks={8: CRACKED}, snow={12: 5.0, 22: 3.0}).label is Label.UNKNOWN


def test_reason_names_faded_snow():
    ice = IceState(400, 30, d(0), None, 0.0, d(12), (), snow_since_bare_cm=7.62,
                   last_bare=ResetEvent(d(8), ResetKind.CONFIRMED), recent_snow_cm=0.0)
    sc = score_lake(LAKE, ice, None, d(24), FADE, s2_history={d(8): CRACKED})
    assert "3 in snow since Jan 28, little in the last 7 days" in sc.reason


def test_faded_snow_with_a_fresh_enough_look_is_medium():
    cfg = replace(FADE, imagery=replace(FADE.imagery, fresh_days=30))
    sc = label(cfg, 25, looks={8: CRACKED}, snow={12: 8.0})
    assert sc.label is Label.LIKELY_BLACK_ICE and sc.confidence is Confidence.MEDIUM


def test_white_photo_on_faded_snow_is_snow_not_frost():
    cfg = replace(FADE, snow=replace(FADE.snow, white_is_frost_days=5))
    assert label(cfg, 25, looks={8: CRACKED, 22: WHITE}, snow={12: 8.0}).label is Label.SNOW_COVERED


# --- the live settings ---

def test_live_config_leaves_a_foot_of_quiet_snow_unknown():
    assert label(LIVE, 35, looks={8: CRACKED}, snow={12: 30.0}).label is Label.UNKNOWN


def test_live_config_reads_a_white_photo_on_a_foot_of_snow_as_snow():
    assert label(LIVE, 35, looks={28: WHITE}, snow={12: 30.0}).label is Label.SNOW_COVERED


def test_live_config_does_not_trust_radar_alone():
    assert _radar(LIVE).label is Label.UNKNOWN


def test_live_config_lets_light_snow_fade():
    assert label(LIVE, 35, looks={8: CRACKED}, snow={12: 8.0}).label is Label.LIKELY_BLACK_ICE
