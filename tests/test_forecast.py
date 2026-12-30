"""Forward forecasts: the ice model carried on past today (wildice/forecast.py)."""
from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

from wildice import forecast as fc
from wildice.config import load_config
from wildice.icemodel import IceRun, ice_run, run_ice_model
from wildice.models import DayWeather, Label, Lake
from wildice.reports import Report, ice_run_with_report, ice_with_report

REPO = Path(__file__).resolve().parents[1]
CFG = load_config(REPO / "config.yaml")
START = date(2025, 10, 1)
TODAY = date(2025, 12, 1)
LAKE = Lake(id="w1", name="Lake", area_acres=120.0, road_mi=0.5, trail_mi=None, lat=61.0,
            lon=-149.5, interior=None, warning=None)


def day(d: date, t: float, snow: float = 0.0, rain: float = 0.0, gust: float = 10.0) -> DayWeather:
    return DayWeather(d, t - 3, t + 3, t, snow, rain, gust)


def season(t: float, end: date = TODAY) -> list[DayWeather]:
    return [day(START + timedelta(days=i), t) for i in range((end - START).days + 1)]


def ahead(temps: list[float], snow: dict[int, float] | None = None) -> list[DayWeather]:
    snow = snow or {}
    return [day(TODAY + timedelta(days=i + 1), t, snow.get(i + 1, 0.0)) for i, t in enumerate(temps)]


def test_stepper_matches_one_replay_and_forks_independently():
    hist = season(-6.0)
    whole = hist + ahead([-6.0] * 5)
    run = ice_run(hist, CFG, area_acres=120.0)
    fork = run.fork()
    for d in whole[len(hist):]:
        fork.step(d)
    assert fork.state() == run_ice_model(whole, CFG, area_acres=120.0)
    assert run.state() == run_ice_model(hist, CFG, area_acres=120.0)  # the original is untouched


def test_run_with_report_matches_ice_with_report():
    hist = season(-6.0)
    rep = Report(day=date(2025, 11, 10), rating="water", note="")
    run = ice_run_with_report(hist, CFG, {}, 120.0, rep)
    assert run.state() == ice_with_report(hist, CFG, {}, 120.0, rep)


def test_open_lake_freezes_and_becomes_new_ice_in_the_forecast():
    hist = season(4.0)  # mild fall: open water today
    run = ice_run(hist, CFG, area_acres=120.0)
    assert run.state().thickness_cm == 0
    out = fc.step_forecast(run.fork(), Label.OPEN_WATER.value, hist, ahead([-4.0] * 16), CFG)
    labels = [d.label for d in out]
    assert labels[0] == Label.OPEN_WATER.value
    assert Label.FREEZING.value in labels
    assert labels[-1] == fc.NEW_ICE  # skate-thick, no snow on it since it formed
    s = fc.summary(run.state(), Label.OPEN_WATER.value, out, CFG)
    assert s["freeze"] is not None and s["skate"] is not None
    assert s["freeze"] <= s["skate"]


def test_snow_ends_a_bare_ice_window_on_the_day_it_passes_cover():
    hist = season(-8.0)
    run = ice_run(hist, CFG, area_acres=120.0)
    out = fc.step_forecast(run.fork(), Label.LIKELY_BLACK_ICE.value, hist,
                           ahead([-8.0] * 10, snow={3: 1.0, 5: 1.5}), CFG)
    assert [d.label for d in out[:4]] == [Label.LIKELY_BLACK_ICE.value] * 4  # 1 cm is under cover_cm
    assert out[4].label == Label.SNOW_COVERED.value  # 2.5 cm since today
    s = fc.summary(run.state(), Label.LIKELY_BLACK_ICE.value, out, CFG)
    assert s["bare_until"] == (TODAY + timedelta(days=4)).isoformat()
    assert s["bare_ends_by"] == Label.SNOW_COVERED.value


def test_bare_ice_that_holds_through_the_forecast():
    hist = season(-8.0)
    run = ice_run(hist, CFG, area_acres=120.0)
    out = fc.step_forecast(run.fork(), Label.LIKELY_BLACK_ICE.value, hist, ahead([-8.0] * 16), CFG)
    assert fc.summary(run.state(), Label.LIKELY_BLACK_ICE.value, out, CFG)["bare_until"] is None


def test_a_thaw_weakens_the_ice():
    hist = season(-8.0)
    run = ice_run(hist, CFG, area_acres=120.0)
    out = fc.step_forecast(run.fork(), Label.LIKELY_BLACK_ICE.value, hist, ahead([3.0] * 6), CFG)
    assert out[-1].label == fc.THAW  # 18 thaw degree-days: past thaw.weak_cdd
    assert fc.summary(run.state(), Label.LIKELY_BLACK_ICE.value, out, CFG)["thaw"] is not None


def test_snow_covered_stays_covered_but_a_refreeze_is_flagged():
    hist = season(-8.0)
    run = ice_run(hist, CFG, area_acres=120.0)
    out = fc.step_forecast(run.fork(), Label.SNOW_COVERED.value, hist,
                           ahead([2.0, 2.0, 2.0, -6.0, -6.0]), CFG)
    assert all(d.label in (Label.SNOW_COVERED.value, fc.THAW) for d in out)
    assert out[3].clearing  # thaw, then a freeze: the model's "likely" reset
    s = fc.summary(run.state(), Label.SNOW_COVERED.value, out, CFG)
    assert s["clearing"] == (TODAY + timedelta(days=4)).isoformat()


def test_ensemble_stats_shares_and_percentiles():
    d1 = TODAY + timedelta(days=1)
    runs = [[fc.FcDay(d1, 6.0, Label.LIKELY_BLACK_ICE.value, 0.0)],
            [fc.FcDay(d1, 4.0, Label.FREEZING.value, 0.0)],
            [fc.FcDay(d1, 8.0, Label.SNOW_COVERED.value, 3.0)],
            [fc.FcDay(d1, 7.0, fc.NEW_ICE, 0.0)]]
    s = fc.ensemble_stats(runs, CFG)
    assert s["members"] == 4
    assert s["p_skate"] == [0.5]
    assert s["p_snow"] == [0.25]
    assert s["p_thick"] == [0.75]
    assert s["ice_p50"] == [7.0]


def test_parse_members_splits_the_control_run_and_members():
    daily = {"time": ["2025-12-02", "2025-12-03"]}
    for n in ("temperature_2m_min", "temperature_2m_max", "temperature_2m_mean",
              "snowfall_sum", "rain_sum", "wind_gusts_10m_max"):
        daily[n] = [1.0, 2.0]
        daily[n + "_member01"] = [3.0, 4.0]
        daily[n + "_member02"] = [None, None]  # no data: dropped
    members = fc.parse_members(daily)
    assert len(members) == 2
    assert [d.t_mean for d in members[0]] == [1.0, 2.0]
    assert [d.t_mean for d in members[1]] == [3.0, 4.0]


def test_downscale_moves_members_to_the_lake_and_keeps_their_spread():
    days = [TODAY + timedelta(days=i + 1) for i in range(3)]
    a = [day(d, -10.0, snow=2.0) for d in days]
    b = [day(d, -6.0, snow=2.0) for d in days]
    local = [day(d, -4.0, snow=4.0) for d in days[:2]]  # 4 C warmer, twice the snow
    out = fc.downscale([a, b], local)
    assert [d.t_mean for d in out[0]] == [-6.0] * 3
    assert [d.t_mean for d in out[1]] == [-2.0] * 3
    assert out[0][2].snowfall_cm == 4.0


def test_ensemble_points_put_saved_lakes_first():
    lakes = [LAKE, Lake("w2", None, 500.0, None, None, 63.5, -147.2, None, None),
             Lake("w3", None, 50.0, None, None, 61.2, -149.8, None, None)]
    pts = fc.ensemble_points(lakes, 1.0, 1, first=frozenset({"w2"}))
    assert list(pts.values()) == [(63.5, -147.2)]
    assert fc.nearest_point(LAKE, pts, 150.0) is None  # ~280 km away
    assert fc.nearest_point(lakes[1], pts, 150.0) is not None


def test_forecast_lake_and_log(tmp_path):
    hist = season(-8.0)
    run = ice_run(hist, CFG, area_acres=120.0)
    det = ahead([-8.0] * 16, snow={10: 3.0})
    members = [ahead([-8.0] * 35), ahead([-8.0] * 35, snow={2: 3.0})]
    f = fc.forecast_lake(run, Label.LIKELY_BLACK_ICE.value, hist, det, members, LAKE, CFG)
    assert len(f.det) == 16 and f.ens["members"] == 2
    assert f.ens["p_skate"][0] == 1.0 and f.ens["p_skate"][1] == 0.5
    entry = fc.log_entry(f)
    assert entry["l"].startswith("bbbbbbbbbs")
    assert entry["p"][:3] == "A55"  # snow on day 2 in one of two members
    old = tmp_path / "2025-10-01.json"
    old.write_text("{}", encoding="utf-8")
    fc.save_log(tmp_path, TODAY, {"w1": entry}, {"w1": "likely_black_ice"}, keep_days=40)
    saved = json.loads((tmp_path / "2025-12-01.json").read_text(encoding="utf-8"))
    assert saved["lakes"]["w1"]["t"] == "b"
    assert not old.exists()


def test_forecast_never_touches_the_run_it_starts_from():
    hist = season(-8.0)
    run = ice_run(hist, CFG, area_acres=120.0)
    before = run.state()
    fc.forecast_lake(run, Label.LIKELY_BLACK_ICE.value, hist, ahead([5.0] * 16), [ahead([5.0] * 35)],
                     LAKE, CFG)
    assert run.state() == before
    assert isinstance(run, IceRun)


def test_no_clearing_called_under_a_deep_snow_pack():
    hist = season(-8.0)
    hist = [d if i % 5 else day(d.day, -8.0, snow=6.0) for i, d in enumerate(hist)]  # ~70 cm since Oct
    run = ice_run(hist, CFG, area_acres=120.0)
    assert run.snow_depth_cm > CFG.snow.light_fades_cm
    out = fc.step_forecast(run.fork(), Label.SNOW_COVERED.value, hist,
                           ahead([2.0, 2.0, 2.0, -6.0, -6.0]), CFG)
    assert not any(d.clearing for d in out)  # a thaw can't clear a pack that deep
    assert "clearing" not in fc.summary(run.state(), Label.SNOW_COVERED.value, out, CFG)


def test_a_huge_lake_gets_no_new_ice_and_a_rough_freeze_up():
    huge = Lake(id="r1", name="Huge", area_acres=650000.0, road_mi=None, trail_mi=None, lat=59.6,
                lon=-155.1, interior=None, warning=None)
    assert fc.big_lake(huge) and not fc.big_lake(LAKE)
    hist = season(-1.0)
    run = ice_run(hist, CFG, area_acres=huge.area_acres)
    f = fc.forecast_lake(run, Label.OPEN_WATER.value, hist, ahead([-12.0] * 16), [ahead([-12.0] * 35)],
                         huge, CFG)
    assert fc.NEW_ICE not in {d.label for d in f.det}
    assert f.ens["p_skate"][-1] == 0.0
    assert f.summary.get("big") is True and f.summary.get("freeze")
