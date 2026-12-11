from datetime import date, datetime, timezone

from shapely.geometry import box, mapping

from wildice.models import Lake
from wildice.passes import load_log, log_scenes, save_log, upcoming
from wildice.scenes import Scene

UTC = timezone.utc
NOW = datetime(2026, 11, 20, 0, 0, tzinfo=UTC)


def lake(lake_id, west, south, size=0.01):
    return Lake(lake_id, None, 100.0, 1.0, None, south, west,
                mapping(box(west, south, west + size, south + size)), None)


A = lake("wA", -149.5, 61.0)
B = lake("wB", -147.0, 62.0)
FOOT = box(-150.0, 60.5, -148.5, 61.5)  # covers A only


def at(day, hour=21, minute=10):
    return datetime(2026, 11, day, hour, minute, tzinfo=UTC)


def test_log_scenes_adds_covered_lakes_and_folds_tiles_of_one_pass():
    scenes = [Scene("s2", at(12), FOOT), Scene("s2", at(12, 21, 12), FOOT), Scene("s1", at(14, 3), FOOT)]
    log = log_scenes({}, [A, B], scenes)
    assert log == {"wA": {"s2": [at(12)], "s1": [at(14, 3)]}}


def test_upcoming_projects_one_cycle_on():
    got = upcoming({"s2": [at(12)], "ls": [at(8)], "s1": [at(14, 3)]}, NOW, horizon_days=10)
    assert got == [("s2", at(22)), ("ls", at(24)), ("s1", at(26, 3))]


def test_upcoming_drops_a_satellite_that_stopped():
    # last Sentinel-2 pass more than a cycle ago: no prediction (winter dark, plan change)
    assert upcoming({"s2": [at(5)]}, NOW) == []


def test_upcoming_steps_whole_cycles_and_skips_passes_after_now():
    got = upcoming({"s2": [at(11), at(19, 21, 0), at(21)]}, NOW, horizon_days=12)
    dec1 = datetime(2026, 12, 1, 21, 10, tzinfo=UTC)
    assert got == [("s2", at(21)), ("s2", at(29, 21, 0)), ("s2", dec1)]


def test_upcoming_handles_none():
    assert upcoming(None, NOW) == []


def test_log_round_trips_and_prunes(tmp_path):
    path = tmp_path / "pass_log.json"
    save_log(path, {"wA": {"s2": [at(1), at(12)], "bogus": [at(12)]}}, since=date(2026, 11, 5))
    assert load_log(path, since=date(2026, 11, 1)) == {"wA": {"s2": [at(12)]}}
    path.write_text('{"wA": {"s2": ["nope", "2026-11-12T21:10:00+00:00"]}, "x": 3}')
    assert load_log(path, since=date(2026, 11, 1)) == {"wA": {"s2": [at(12)]}}
