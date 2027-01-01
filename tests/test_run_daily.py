from tests.rules import classic_yaml
import json
import logging
import shutil
from datetime import date, timedelta
from datetime import datetime, timezone
from pathlib import Path

import pytest
import requests
import responses as responses_lib
from shapely.geometry import box

from wildice import run_daily
from wildice.models import LSObs, S1Obs, S2Obs, SourceUnavailable
from wildice.scenes import Scene
from wildice.run_daily import run
from wildice.weather import ARCHIVE_URL, FORECAST_URL

REPO = Path(__file__).resolve().parent.parent
RUN = date(2025, 11, 12)
SEASON_START = date(2025, 10, 1)
YESTERDAY_PASS = datetime(2025, 11, 11, 21, 5, tzinfo=timezone.utc)
ENV = {"NTFY_TOPIC_ALERTS": "alerts-topic", "NTFY_TOPIC_OPS": "ops-topic"}
ALERTS_URL = "https://ntfy.sh/alerts-topic"
OPS_URL = "https://ntfy.sh/ops-topic"
POLY = {"type": "Polygon", "coordinates": [[[-149.51, 60.99], [-149.49, 60.99],
                                             [-149.49, 61.01], [-149.51, 61.01],
                                             [-149.51, 60.99]]]}


def _feature(lake_id, area, interior=POLY):
    return {"type": "Feature", "geometry": interior,
            "properties": {"id": lake_id, "name": f"Lake {lake_id}", "area_acres": area,
                           "road_mi": 0.5, "trail_mi": None, "lat": 61.0, "lon": -149.5,
                           "warning": None}}


@pytest.fixture(autouse=True)
def no_sleep(monkeypatch):
    """Weather pauses between batches; tests must not actually wait."""
    import time
    monkeypatch.setattr(time, "sleep", lambda s: None)


@pytest.fixture
def tmp_repo(tmp_path):
    shutil.copy(REPO / "config.yaml", tmp_path / "config.yaml")
    # Stand-in groups off by default here (tests/test_groups.py and the test below cover them).
    cfg_text = classic_yaml((tmp_path / "config.yaml").read_text(encoding="utf-8"))
    (tmp_path / "config.yaml").write_text(cfg_text.replace("  radius_mi: 3 ", "  radius_mi: 0 "), encoding="utf-8")
    data = tmp_path / "site" / "data"
    data.mkdir(parents=True)
    (data / "lakes.geojson").write_text(json.dumps({
        "type": "FeatureCollection", "features": [_feature("w1", 120.0)]}), encoding="utf-8")
    return tmp_path


def _daily(t_mean, end=RUN):
    days = [SEASON_START + timedelta(days=i) for i in range((end - SEASON_START).days + 1)]
    n = len(days)
    return {"latitude": 61.0, "longitude": -149.5, "daily": {
        "time": [d.isoformat() for d in days],
        "temperature_2m_min": [t_mean - 3] * n, "temperature_2m_max": [t_mean + 3] * n,
        "temperature_2m_mean": [t_mean] * n, "snowfall_sum": [0.0] * n,
        "rain_sum": [0.0] * n, "wind_gusts_10m_max": [10.0] * n}}


@pytest.fixture
def mocked():
    with responses_lib.RequestsMock(assert_all_requests_are_fired=False) as rsps:
        rsps.add(responses_lib.POST, ALERTS_URL, status=200)
        rsps.add(responses_lib.POST, OPS_URL, status=200)
        yield rsps


def cold_weather(rsps, t_mean=-5.0):
    for url in (ARCHIVE_URL, FORECAST_URL):
        rsps.add(responses_lib.GET, url, json=[_daily(t_mean)], status=200)


def ntfy_calls(rsps, topic):
    return sum(1 for c in rsps.calls if c.request.url == f"https://ntfy.sh/{topic}")


def ntfy_bodies(rsps, topic):
    return [c.request.body.decode("utf-8") if isinstance(c.request.body, bytes)
            else c.request.body
            for c in rsps.calls if c.request.url == f"https://ntfy.sh/{topic}"]


def _cracked_png():
    import io
    import numpy as np
    from PIL import Image
    a = np.full((300, 300), 0.12)
    for k in range(10, 300, 25):
        a[k:k + 2, :] = 0.3
        a[:, k:k + 1] = 0.3
    v = (a * 2.5 * 255).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(np.dstack([v, v, v, np.full_like(v, 255)])).save(buf, format="PNG")
    return buf.getvalue()


def _photo_png() -> bytes:
    import io
    from PIL import Image
    b = io.BytesIO()
    Image.new("RGB", (40, 40), (90, 120, 140)).save(b, "PNG")
    return b.getvalue()


class FakeClient:
    """Stands in for CopernicusClient (Task 7 methods)."""

    def __init__(self, s2=None, s1=None, fail=None, scenes=None, scenes_fail=None, ls=None):
        self.calls = []
        self.s2 = s2 if s2 is not None else [S2Obs(RUN - timedelta(days=1), 0.95, 0.05, 0.05, 0.02)]
        self.s1 = s1 if s1 is not None else []
        self.ls = ls if ls is not None else []
        self.fail = fail
        # default: one new photo from each camera and one radar pass over the whole
        # region yesterday
        self.scene_list = scenes if scenes is not None else [
            Scene("s2", YESTERDAY_PASS, box(-153, 59, -143, 63)),
            Scene("s1", YESTERDAY_PASS, box(-153, 59, -143, 63)),
            Scene("ls", YESTERDAY_PASS, box(-153, 59, -143, 63))]
        self.scenes_fail = scenes_fail

    def scenes(self, bbox, start, end):
        self.calls.append(("scenes", start, end))
        if self.scenes_fail:
            raise self.scenes_fail
        return list(self.scene_list)

    def s2_stats(self, geometry, start, end):
        self.calls.append(("s2", start, end))
        if self.fail:
            raise self.fail
        return list(self.s2)

    def s1_stats(self, geometry, start, end):
        self.calls.append(("s1", start, end))
        if self.fail:
            raise self.fail
        return list(self.s1)

    def ls_stats(self, geometry, start, end):
        self.calls.append(("ls", start, end))
        if self.fail:
            raise self.fail
        return list(self.ls)

    def lake_photo_png(self, geometry, day, sensor="s2", window_days=None):
        self.calls.append(("photo", day, day))
        return _photo_png()

    def summer_water_png(self, geometry, year):
        self.calls.append(("summer", year, year))
        return b"\x89PNG mask"

    def truecolor_png(self, geometry, day, sensor="s2", width=256, height=256, bounds=None):
        # crack checks ask for a bigger image than the 256 px thumbnail; by default the
        # lake shows a crack network, so a dark look is confirmed ice
        if (width, height) != (256, 256):
            self.calls.append(("crack", day, day))
            return _cracked_png()
        self.calls.append(("png", day, day))
        self.png_sensors = getattr(self, "png_sensors", []) + [sensor]
        return b"\x89PNG fake"

    def baseline_calls(self):
        return [c for c in self.calls if c[0] == "s1" and c[2] < RUN - timedelta(days=14)]


def status_of(root):
    return json.loads((root / "site/data/status.json").read_text(encoding="utf-8"))


def session():
    return requests.Session()


def test_happy_path_writes_status_and_alerts(tmp_repo, mocked):
    cold_weather(mocked)
    client = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    status = status_of(tmp_repo)
    assert status["run_date"] == "2025-11-12"
    assert status["stale_since"] is None
    assert status["lakes"]["w1"]["label"] == "likely_black_ice"
    assert ntfy_calls(mocked, "alerts-topic") == 1
    assert ntfy_calls(mocked, "ops-topic") == 0
    assert (tmp_repo / "site/data/history/2025-11-12.json").exists()
    labels = json.loads((tmp_repo / "state/labels.json").read_text(encoding="utf-8"))
    assert labels == {"w1": "likely_black_ice"}
    usage = json.loads((tmp_repo / "state/usage.json").read_text(encoding="utf-8"))
    assert usage["month"] == "2025-11"


def test_second_run_same_result_no_alert(tmp_repo, mocked):
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    assert ntfy_calls(mocked, "alerts-topic") == 1


def test_rerun_same_day_excludes_today_from_history(tmp_repo, mocked):
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    first = status_of(tmp_repo)["lakes"]["w1"]["came_in"]
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    # today's own history entry, written by the first run, doesn't move "came in" on a rerun
    assert status_of(tmp_repo)["lakes"]["w1"]["came_in"] == first


def test_no_candidates_no_push(tmp_repo, mocked):
    cold_weather(mocked, t_mean=5.0)  # warm: open water everywhere
    client = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert status_of(tmp_repo)["lakes"]["w1"]["label"] == "open_water"
    assert ntfy_calls(mocked, "alerts-topic") == 0
    assert client.calls == []  # not shortlisted


PREVIOUS = {"run_date": "2025-11-11", "stale_since": None, "disclaimer": "x",
            "lakes": {"w1": {"name": "Lake w1", "label": "freezing", "last_clear_day": None}}}


def _write_prev(root, prev):
    (root / "site/data/status.json").write_text(json.dumps(prev), encoding="utf-8")


def test_weather_down_marks_stale_and_pings_ops(tmp_repo, mocked, caplog):
    caplog.set_level(logging.DEBUG)
    _write_prev(tmp_repo, PREVIOUS)
    mocked.add(responses_lib.GET, ARCHIVE_URL, status=500)
    mocked.add(responses_lib.GET, FORECAST_URL, status=500)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 1
    status = status_of(tmp_repo)
    assert status["stale_since"] == "2025-11-11"  # previous good run date
    assert status["lakes"] == PREVIOUS["lakes"]
    assert ntfy_calls(mocked, "ops-topic") == 1
    assert ntfy_bodies(mocked, "ops-topic") == ["open-meteo unavailable"]
    assert ntfy_calls(mocked, "alerts-topic") == 0
    assert not (tmp_repo / "site/data/history/2025-11-12.json").exists()
    assert "ops-topic" not in caplog.text and "alerts-topic" not in caplog.text


def test_already_stale_keeps_stale_since(tmp_repo, mocked):
    _write_prev(tmp_repo, {**PREVIOUS, "run_date": "2025-11-11", "stale_since": "2025-11-09"})
    mocked.add(responses_lib.GET, ARCHIVE_URL, status=500)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 1
    assert status_of(tmp_repo)["stale_since"] == "2025-11-09"


def test_no_previous_status_writes_empty_stale(tmp_repo, mocked):
    mocked.add(responses_lib.GET, ARCHIVE_URL, status=500)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 1
    status = status_of(tmp_repo)
    assert status["lakes"] == {}
    assert status["stale_since"] == "2025-11-12"


def test_copernicus_down_marks_stale(tmp_repo, mocked):
    _write_prev(tmp_repo, PREVIOUS)
    cold_weather(mocked)
    client = FakeClient(fail=SourceUnavailable("copernicus", "boom"))
    assert run(RUN, tmp_repo, ENV, session(), client) == 1
    assert status_of(tmp_repo)["stale_since"] == "2025-11-11"
    assert ntfy_bodies(mocked, "ops-topic") == ["copernicus unavailable"]


def test_other_exception_pings_ops_and_reraises(tmp_repo, mocked):
    cold_weather(mocked)
    client = FakeClient(fail=RuntimeError("secret detail"))
    with pytest.raises(RuntimeError):
        run(RUN, tmp_repo, ENV, session(), client)
    assert ntfy_bodies(mocked, "ops-topic") == ["RuntimeError"]


def test_baseline_cached(tmp_repo, mocked):
    cold_weather(mocked)
    first = FakeClient(s1=[S1Obs(SEASON_START - timedelta(days=5), -20.0)])
    assert run(RUN, tmp_repo, ENV, session(), first) == 0
    assert len(first.baseline_calls()) == 1
    baselines = json.loads((tmp_repo / "state/baselines.json").read_text(encoding="utf-8"))
    # freeze-up waits for the 7 C water to cool, five days into the cold
    assert baselines == {"w1:2025-10-06": -20.0}
    second = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), second) == 0
    assert second.baseline_calls() == []


def test_budget_exhausted_skips_imagery(tmp_repo, mocked):
    cold_weather(mocked)
    (tmp_repo / "state").mkdir()
    (tmp_repo / "state/usage.json").write_text(json.dumps({"month": "2025-11", "used": 9000}),
                                               encoding="utf-8")
    client = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert client.calls == []
    lake = status_of(tmp_repo)["lakes"]["w1"]
    assert lake["label"] == "unknown"  # thick, snow-free, but no imagery: weather only
    assert lake["thumb"] is None


def test_no_cdse_credentials_runs_weather_only(tmp_repo, mocked):
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session()) == 0
    assert status_of(tmp_repo)["lakes"]["w1"]["label"] == "unknown"


def test_lake_without_interior_gets_no_imagery(tmp_repo, mocked):
    (tmp_repo / "site/data/lakes.geojson").write_text(json.dumps({
        "type": "FeatureCollection", "features": [_feature("w1", 120.0, interior=None)]}),
        encoding="utf-8")
    cold_weather(mocked)
    client = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert client.calls == []
    assert status_of(tmp_repo)["lakes"]["w1"]["label"] == "unknown"


def test_thumbnail_written_once_per_clear_day(tmp_repo, mocked):
    cold_weather(mocked)
    first = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), first) == 0
    assert [c for c in first.calls if c[0] == "png"] == [("png", RUN - timedelta(days=1),
                                                          RUN - timedelta(days=1))]
    assert (tmp_repo / "site/data/thumbs/w1.png").read_bytes() == b"\x89PNG fake"
    assert status_of(tmp_repo)["lakes"]["w1"]["thumb"] == "thumbs/w1.png"
    second = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), second) == 0
    assert [c for c in second.calls if c[0] == "png"] == []


def test_alert_send_failure_writes_status_pings_ops_keeps_labels(tmp_repo):
    with responses_lib.RequestsMock(assert_all_requests_are_fired=False) as rsps:
        cold_weather(rsps)
        rsps.add(responses_lib.POST, ALERTS_URL, status=503)
        rsps.add(responses_lib.POST, OPS_URL, status=200)
        assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 1
        status = status_of(tmp_repo)
        assert status["stale_since"] is None
        assert status["lakes"]["w1"]["label"] == "likely_black_ice"
        assert ntfy_bodies(rsps, "ops-topic") == ["ntfy unavailable"]
        assert not (tmp_repo / "state/labels.json").exists()
    with responses_lib.RequestsMock(assert_all_requests_are_fired=False) as rsps:
        cold_weather(rsps)
        rsps.add(responses_lib.POST, ALERTS_URL, status=200)
        assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
        assert ntfy_calls(rsps, "alerts-topic") == 1  # retried the next run


def test_ntfy_session_does_not_retry():
    s = run_daily.ntfy_session()
    assert s.get_adapter("https://ntfy.sh").max_retries.total == 0


def test_ops_ping_writes_marker_when_configured(tmp_repo, mocked, tmp_path):
    marker = tmp_path / "ops_notified"
    mocked.add(responses_lib.GET, ARCHIVE_URL, status=500)
    env = {**ENV, "WILDICE_OPS_MARKER": str(marker)}
    assert run(RUN, tmp_repo, env, session(), FakeClient()) == 1
    assert marker.exists()


def test_ops_ping_no_marker_when_unset(tmp_repo, mocked, tmp_path):
    mocked.add(responses_lib.GET, ARCHIVE_URL, status=500)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 1
    assert not any(p.name == "ops_notified" for p in tmp_path.rglob("*"))


def test_failed_ops_ping_writes_no_marker(tmp_repo, tmp_path):
    marker = tmp_path / "ops_notified"
    with responses_lib.RequestsMock(assert_all_requests_are_fired=False) as rsps:
        rsps.add(responses_lib.GET, ARCHIVE_URL, status=500)
        rsps.add(responses_lib.POST, OPS_URL, status=500)
        env = {**ENV, "WILDICE_OPS_MARKER": str(marker)}
        assert run(RUN, tmp_repo, env, session(), FakeClient()) == 1
    assert not marker.exists()


def test_logs_budget_usage(tmp_repo, mocked, caplog):
    caplog.set_level(logging.INFO)
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    assert "requests used 0/9000" in caplog.text


def test_missing_alerts_topic_pings_ops_and_keeps_labels(tmp_repo, mocked):
    cold_weather(mocked)
    env = {"NTFY_TOPIC_OPS": "ops-topic"}
    assert run(RUN, tmp_repo, env, session(), FakeClient()) == 1
    assert ntfy_bodies(mocked, "ops-topic") == ["alerts topic not configured"]
    assert not (tmp_repo / "state/labels.json").exists()
    assert status_of(tmp_repo)["lakes"]["w1"]["label"] == "likely_black_ice"


def test_missing_alerts_topic_without_new_lakes_is_fine(tmp_repo, mocked):
    cold_weather(mocked, t_mean=5.0)  # open water: nothing to alert
    env = {"NTFY_TOPIC_OPS": "ops-topic"}
    assert run(RUN, tmp_repo, env, session(), FakeClient()) == 0
    assert ntfy_calls(mocked, "ops-topic") == 0


def test_other_exception_writes_stale_before_ops_ping(tmp_repo, mocked):
    _write_prev(tmp_repo, PREVIOUS)
    cold_weather(mocked)
    seen = {}
    real_ping = run_daily._ping_ops

    def spy(env, body, ntfy):
        seen["stale_at_ping"] = status_of(tmp_repo).get("stale_since")
        real_ping(env, body, ntfy)

    import unittest.mock as um
    with um.patch.object(run_daily, "_ping_ops", spy):
        with pytest.raises(RuntimeError):
            run(RUN, tmp_repo, ENV, session(), FakeClient(fail=RuntimeError("x")))
    assert seen["stale_at_ping"] == "2025-11-11"
    status = status_of(tmp_repo)
    assert status["stale_since"] == "2025-11-11" and status["lakes"] == PREVIOUS["lakes"]
    assert ntfy_bodies(mocked, "ops-topic") == ["RuntimeError"]


def test_weather_fetched_at_largest_lake_in_cell(tmp_repo, mocked):
    from urllib.parse import parse_qs, urlparse
    small = _feature("w1", 120.0)
    small["properties"].update(lat=61.02, lon=-149.53)
    big = _feature("w2", 300.0)
    big["properties"].update(lat=60.98, lon=-149.47)
    (tmp_repo / "site/data/lakes.geojson").write_text(json.dumps({
        "type": "FeatureCollection", "features": [small, big]}), encoding="utf-8")
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    wx_calls = [c for c in mocked.calls
                if c.request.url.startswith((ARCHIVE_URL, FORECAST_URL))]
    # archive + forecast, cloud at the new passes' hours, the 16-day forecast for the ice
    # forecast, the 48-hour snow forecast, then the cloud forecast for predicted passes
    assert len(wx_calls) == 6
    for c in wx_calls:
        q = parse_qs(urlparse(c.request.url).query)
        assert (q["latitude"], q["longitude"]) == (["60.98"], ["-149.47"])
    assert (tmp_repo / "state/weather/61.0_-149.5.json").exists()


def test_days_left_in_month_includes_today():
    assert run_daily.days_left_in_month(date(2025, 11, 12)) == 19
    assert run_daily.days_left_in_month(date(2025, 11, 30)) == 1
    assert run_daily.days_left_in_month(date(2025, 12, 1)) == 31
    assert run_daily.days_left_in_month(date(2028, 2, 1)) == 29


def _two_lakes(root):
    (root / "site/data/lakes.geojson").write_text(json.dumps({
        "type": "FeatureCollection",
        "features": [_feature("w1", 120.0), _feature("w2", 300.0)]}), encoding="utf-8")


def test_imagery_paced_over_rest_of_month(tmp_repo, mocked):
    _two_lakes(tmp_repo)
    (tmp_repo / "state").mkdir()
    # 57 left on Nov 12 with 19 days to go: 3 requests today -> one lake (the larger)
    (tmp_repo / "state/usage.json").write_text(
        json.dumps({"month": "2025-11", "used": 9000 - 57}), encoding="utf-8")
    cold_weather(mocked)
    client = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert len([c for c in client.calls if c[0] == "s2"]) == 1
    lakes = status_of(tmp_repo)["lakes"]
    assert lakes["w2"]["label"] == "likely_black_ice" and lakes["w1"]["label"] == "unknown"


def test_hidden_lake_not_imaged(tmp_repo, mocked):
    _two_lakes(tmp_repo)
    (tmp_repo / "prefs").mkdir()
    (tmp_repo / "prefs/1.json").write_text(json.dumps({"lake_id": "w2", "action": "hide"}),
                                           encoding="utf-8")
    cold_weather(mocked)
    client = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert len([c for c in client.calls if c[0] == "s2"]) == 1
    assert status_of(tmp_repo)["lakes"]["w1"]["label"] == "likely_black_ice"


class FailFirstLake(FakeClient):
    """The first lake imaged (the largest) fails with `exc`; the rest succeed."""

    def __init__(self, exc):
        super().__init__()
        self.exc = exc
        self.failed = False

    def s2_stats(self, geometry, start, end):
        if not self.failed:
            self.failed = True
            self.calls.append(("s2", start, end))
            raise self.exc
        return super().s2_stats(geometry, start, end)


def test_one_lake_client_error_skips_only_that_lake(tmp_repo, mocked, caplog):
    caplog.set_level(logging.INFO)
    _two_lakes(tmp_repo)  # w2 is larger, so imaged first
    cold_weather(mocked)
    client = FailFirstLake(SourceUnavailable("copernicus", "400 Client Error", status=400))
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    lakes = status_of(tmp_repo)["lakes"]
    assert lakes["w2"]["label"] == "unknown"  # no imagery for it today
    assert lakes["w1"]["label"] == "likely_black_ice"
    assert status_of(tmp_repo)["stale_since"] is None
    assert ntfy_calls(mocked, "ops-topic") == 0
    assert "w2" in caplog.text and "400" in caplog.text
    assert "400 Client Error" not in caplog.text  # id + status only


@pytest.mark.parametrize("status", [401, 403, 429, 500, None])
def test_auth_rate_limit_or_server_error_still_fails_run(tmp_repo, mocked, status):
    _write_prev(tmp_repo, PREVIOUS)
    _two_lakes(tmp_repo)
    cold_weather(mocked)
    client = FailFirstLake(SourceUnavailable("copernicus", "boom", status=status))
    assert run(RUN, tmp_repo, ENV, session(), client) == 1
    assert status_of(tmp_repo)["stale_since"] == "2025-11-11"
    assert ntfy_bodies(mocked, "ops-topic") == ["copernicus unavailable"]


# --- season S2 history (clearings older than the 14-day lookback) ---

def _season_daily(end, snow_on=None):
    """Cold days from season start to `end`; `snow_on` = {date: cm}."""
    snow_on = snow_on or {}
    days = [SEASON_START + timedelta(days=i) for i in range((end - SEASON_START).days + 1)]
    n = len(days)
    return {"latitude": 61.0, "longitude": -149.5, "daily": {
        "time": [d.isoformat() for d in days],
        "temperature_2m_min": [-8.0] * n, "temperature_2m_max": [-2.0] * n,
        "temperature_2m_mean": [-5.0] * n,
        "snowfall_sum": [snow_on.get(d, 0.0) for d in days],
        "rain_sum": [0.0] * n, "wind_gusts_10m_max": [10.0] * n}}


def _run_with_weather(root, day, client, env=ENV, snow_on=None):
    with responses_lib.RequestsMock(assert_all_requests_are_fired=False) as rsps:
        for url in (ARCHIVE_URL, FORECAST_URL):
            rsps.add(responses_lib.GET, url, json=[_season_daily(day, snow_on)], status=200)
        rsps.add(responses_lib.POST, ALERTS_URL, status=200)
        rsps.add(responses_lib.POST, OPS_URL, status=200)
        return run(day, root, env, session(), client)


def _no_december_low_sun(root, pinned="[w1]"):
    import re
    text = (root / "config.yaml").read_text(encoding="utf-8")
    text = re.sub(r'low_sun_start: "[^"]*"', 'low_sun_start: "01-20"', text)
    text = re.sub(r'low_sun_end: "[^"]*"', 'low_sun_end: "01-25"', text)
    text = text.replace("pinned: []", f"pinned: {pinned}")
    (root / "config.yaml").write_text(text, encoding="utf-8")


DEC1, DEC5, DEC20 = date(2025, 12, 1), date(2025, 12, 5), date(2025, 12, 20)
DARK_DEC5 = S2Obs(DEC5, 0.95, 0.05, 0.05, 0.02)


@pytest.mark.parametrize("dec20_client", ["none", "no_new_image"])
def test_clearing_remembered_past_lookback(tmp_repo, dec20_client):
    """Dec 1 snow 5 cm, Dec 5 dark image with cracks -> Dec 20 with no new image: still skateable."""
    _no_december_low_sun(tmp_repo)  # Dec 5 must not fall in the low-sun window
    snow = {DEC1: 5.0}
    assert _run_with_weather(tmp_repo, DEC5, FakeClient(s2=[DARK_DEC5]), snow_on=snow) == 0
    assert status_of(tmp_repo)["lakes"]["w1"]["label"] == "likely_black_ice"
    hist = json.loads((tmp_repo / "state/s2_history.json").read_text(encoding="utf-8"))
    assert hist == {"w1": {"2025-12-05": "cracked"}}

    client = None if dec20_client == "none" else FakeClient(s2=[])
    env = {k: v for k, v in ENV.items()}  # no CDSE creds: weather + history only
    assert _run_with_weather(tmp_repo, DEC20, client, env=env, snow_on=snow) == 0
    w1 = status_of(tmp_repo)["lakes"]["w1"]
    assert w1["label"] == "likely_black_ice"
    assert w1["last_clear_day"] == "2025-12-05"
    assert "cracks seen on Dec 5 image" in w1["reason"]


def test_s2_history_drops_previous_season(tmp_repo, mocked):
    cold_weather(mocked)
    (tmp_repo / "state").mkdir()
    (tmp_repo / "state/s2_history.json").write_text(json.dumps(
        {"w1": {"2025-03-01": "dark", "2025-10-20": "white"}, "w9": {"2025-02-01": "grey"}}),
        encoding="utf-8")
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    hist = json.loads((tmp_repo / "state/s2_history.json").read_text(encoding="utf-8"))
    assert hist == {"w1": {"2025-10-20": "white", "2025-11-11": "cracked"}}


def test_corrupt_s2_history_is_ignored(tmp_repo, mocked):
    cold_weather(mocked)
    (tmp_repo / "state").mkdir()
    (tmp_repo / "state/s2_history.json").write_text(
        json.dumps({"w1": {"bad-date": "dark", "2025-11-01": "purple"}, "w2": 3}),
        encoding="utf-8")
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    hist = json.loads((tmp_repo / "state/s2_history.json").read_text(encoding="utf-8"))
    assert hist == {"w1": {"2025-11-11": "cracked"}}


def test_last_checked_records_imaged_lakes_and_drops_old_season(tmp_repo, mocked):
    cold_weather(mocked)
    (tmp_repo / "state").mkdir()
    (tmp_repo / "state/last_checked.json").write_text(
        json.dumps({"w9": "2025-02-01", "w1": "2025-10-20", "bad": "not-a-date"}),
        encoding="utf-8")
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    checked = json.loads((tmp_repo / "state/last_checked.json").read_text(encoding="utf-8"))
    assert checked == {"w1": RUN.isoformat()}


def test_last_checked_untouched_without_imagery(tmp_repo, mocked):
    cold_weather(mocked)
    env = {k: v for k, v in ENV.items() if not k.startswith("CDSE")}
    assert run(RUN, tmp_repo, env, session(), None) == 0
    path = tmp_repo / "state/last_checked.json"
    assert not path.exists() or json.loads(path.read_text(encoding="utf-8")) == {}


def test_source_failure_log_says_why(tmp_repo, mocked, caplog):
    caplog.set_level(logging.ERROR)
    mocked.add(responses_lib.GET, ARCHIVE_URL, status=500)
    mocked.add(responses_lib.GET, FORECAST_URL, status=500)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 1
    line = [r.getMessage() for r in caplog.records if "data source failed" in r.getMessage()][0]
    assert "open-meteo" in line and "500" in line



def _three_lakes(root):
    (root / "site/data/lakes.geojson").write_text(json.dumps({
        "type": "FeatureCollection",
        "features": [_feature("w1", 300.0), _feature("w2", 200.0), _feature("w3", 100.0)]}),
        encoding="utf-8")


def _s2_lakes(client):
    return sum(1 for c in client.calls if c[0] == "s2")


def test_imaging_stops_at_time_limit(tmp_repo, mocked, monkeypatch, caplog):
    caplog.set_level(logging.INFO)
    cold_weather(mocked)
    _three_lakes(tmp_repo)
    ticks = iter(range(0, 10_000, 20 * 60))  # every clock read is 20 minutes later
    monkeypatch.setattr(run_daily, "_clock", lambda: next(ticks))
    client = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), client) == 0  # finishes and publishes
    assert _s2_lakes(client) == 1
    checked = json.loads((tmp_repo / "state/last_checked.json").read_text(encoding="utf-8"))
    assert list(checked) == ["w1"]  # w2, w3 go first tomorrow
    assert "time limit" in caplog.text and "2 shortlisted lakes left" in caplog.text
    assert status_of(tmp_repo)["stale_since"] is None


def test_daily_lake_cap(tmp_repo, mocked):
    cold_weather(mocked)
    _three_lakes(tmp_repo)
    cfg = tmp_repo / "config.yaml"
    cfg.write_text(cfg.read_text(encoding="utf-8").replace(
        "max_lakes_per_day: 150", "max_lakes_per_day: 2"), encoding="utf-8")
    client = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert _s2_lakes(client) == 2


def test_imaging_time_is_logged(tmp_repo, mocked, caplog):
    caplog.set_level(logging.INFO)
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    assert "imagery for w1 took" in caplog.text
    assert "imaged 1 lakes in" in caplog.text


def test_timed_out_request_skips_only_that_lake():
    from wildice.imagery import TIMED_OUT_STATUS
    from wildice.models import SourceUnavailable
    from wildice.run_daily import _lake_specific
    assert _lake_specific(SourceUnavailable("copernicus", "no answer", status=TIMED_OUT_STATUS))
    assert not _lake_specific(SourceUnavailable("copernicus", "token", status=None))


def _two_lake_repo(tmp_repo):
    far = {"type": "Polygon", "coordinates": [[[-145.51, 62.49], [-145.49, 62.49],
                                                [-145.49, 62.51], [-145.51, 62.51],
                                                [-145.51, 62.49]]]}
    (tmp_repo / "site/data/lakes.geojson").write_text(json.dumps({
        "type": "FeatureCollection",
        "features": [_feature("w1", 120.0), _feature("w2", 300.0, far)]}), encoding="utf-8")


def _stats_calls(client):
    return [c[0] for c in client.calls if c[0] in ("s2", "s1")]


def test_only_lakes_under_a_new_scene_are_imaged(tmp_repo, mocked):
    _two_lake_repo(tmp_repo)
    cold_weather(mocked)
    # the pass covers w1 (61.0 N, 149.5 W) but not w2 (62.5 N, 145.5 W)
    client = FakeClient(scenes=[Scene("s2", YESTERDAY_PASS, box(-150, 60.5, -149, 61.5))])
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert _stats_calls(client) == ["s2"]  # w1 only, photo only
    checked = json.loads((tmp_repo / "state/last_checked.json").read_text(encoding="utf-8"))
    assert list(checked) == ["w1"]


def test_no_new_scene_no_requests_and_label_kept(tmp_repo, mocked):
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    seen = json.loads((tmp_repo / "state/seen_scenes.json").read_text(encoding="utf-8"))
    assert seen == {"w1": {"ls": "2025-11-11T21:05:00+00:00", "s1": "2025-11-11T21:05:00+00:00",
                           "s2": "2025-11-11T21:05:00+00:00"}}
    again = FakeClient()  # same scenes: nothing new
    assert run(RUN + timedelta(days=1), tmp_repo, ENV, session(), again) == 0
    assert _stats_calls(again) == []
    assert status_of(tmp_repo)["lakes"]["w1"]["label"] == "likely_black_ice"


def test_saved_radar_reading_used_on_days_without_new_scene(tmp_repo, mocked):
    cold_weather(mocked)
    radar = [S1Obs(RUN - timedelta(days=1), -10.0)]
    assert run(RUN, tmp_repo, ENV, session(), FakeClient(s2=[], s1=radar)) == 0
    saved = json.loads((tmp_repo / "state/s1_history.json").read_text(encoding="utf-8"))
    assert saved == {"w1": {"2025-11-11": -10.0}}
    assert run(RUN + timedelta(days=1), tmp_repo, ENV, session(),
               FakeClient(s2=[], s1=[])) == 0
    # without the saved reading there would be no satellite data at all: low confidence
    assert status_of(tmp_repo)["lakes"]["w1"]["confidence"] == "medium"


def test_catalog_failure_publishes_weather_only_and_pings_ops(tmp_repo, mocked, caplog):
    cold_weather(mocked)
    client = FakeClient(scenes_fail=SourceUnavailable("copernicus", "503 Server Error",
                                                      status=503))
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert _stats_calls(client) == []
    assert status_of(tmp_repo)["stale_since"] is None
    assert ntfy_calls(mocked, "ops-topic") == 1
    assert "scene catalog failed" in caplog.text


@pytest.mark.parametrize("fail", [
    SourceUnavailable("copernicus", "401 Unauthorized", status=401),
    SourceUnavailable("copernicus", "token: 400 Bad Request"),
])
def test_catalog_login_failure_still_fails_run(tmp_repo, mocked, fail):
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient(scenes_fail=fail)) == 1
    assert status_of(tmp_repo)["stale_since"] == "2025-11-12"


def test_chart_series_written_per_lake(tmp_repo, mocked):
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session()) == 0
    s = json.loads((tmp_repo / "site/data/series/w1.json").read_text(encoding="utf-8"))
    assert s["day"][-1] == RUN.isoformat() and len(s["day"]) == 35
    assert {len(v) for k, v in s.items() if k not in ("passes", "timeline", "season")} == {35}
    # the season's colors so far: today's, with why
    assert s["season"][-1]["to"] == RUN.isoformat() and s["season"][-1]["why"]
    assert (tmp_repo / "state" / "label_runs.json").exists()
    assert s["passes"] == []  # no catalog without Copernicus credentials
    assert s["t_mean"][-1] == -5.0 and s["water_c"][-1] == 0.0 and s["ice_cm"][-1] > 10


def test_open_water_report_overrides_black_ice_and_alert(tmp_repo, mocked):
    (tmp_repo / "ratings").mkdir()
    (tmp_repo / "ratings/x-w1.json").write_text(json.dumps(
        {"lake_id": "w1", "day": RUN.isoformat(), "rating": "water", "note": "wide open"}),
        encoding="utf-8")
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    lake = status_of(tmp_repo)["lakes"]["w1"]
    assert lake["label"] == "open_water"
    assert lake["reason"].startswith("You reported open water on Nov 12")
    assert ntfy_calls(mocked, "alerts-topic") == 0
    series = json.loads((tmp_repo / f"site/data/series/w1.json").read_text(encoding="utf-8"))
    assert series["ice_cm"][-1] == 0.0


def test_landsat_look_saved_scored_and_thumbnailed(tmp_repo, mocked):
    cold_weather(mocked)
    day = RUN - timedelta(days=1)
    client = FakeClient(s2=[], ls=[LSObs(day, 0.95, 0.09, 0.08, 0.01, -6.0)])
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    hist = json.loads((tmp_repo / "state/ls_history.json").read_text(encoding="utf-8"))
    assert hist == {"w1": {day.isoformat(): "ice"}}
    lake = status_of(tmp_repo)["lakes"]["w1"]
    assert lake["label"] == "likely_black_ice"
    assert "Landsat image" in lake["reason"]
    assert "datasetId=CDAS_L8_L9_LOTL1" in lake["browser_url"]
    assert client.png_sensors == ["ls"]


def test_landsat_open_water_look_labels_open_water(tmp_repo, mocked):
    cold_weather(mocked)
    client = FakeClient(s2=[], ls=[LSObs(RUN - timedelta(days=1), 0.95, 0.09, 0.08, 0.01, 3.0)])
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert status_of(tmp_repo)["lakes"]["w1"]["label"] == "open_water"


def _half_black_half_grey_png():
    import io as _io
    import numpy as _np
    from PIL import Image as _Image
    a = _np.zeros((64, 64, 4), dtype=_np.uint8)
    a[8:56, 8:56, 3] = 255
    a[:, :32, :3] = int(0.03 * 2.5 * 255)
    a[:, 32:, :3] = int(0.15 * 2.5 * 255)
    buf = _io.BytesIO()
    _Image.fromarray(a, "RGBA").save(buf, format="PNG")
    return buf.getvalue()


class PatchyThumbClient(FakeClient):
    def truecolor_png(self, geometry, day, sensor="s2", width=256, height=256):
        self.calls.append(("png", day, day))
        return _half_black_half_grey_png()


def test_patchy_thumbnail_gets_shaded_copy_in_status(tmp_repo, mocked):
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), PatchyThumbClient()) == 0
    lake = status_of(tmp_repo)["lakes"]["w1"]
    assert lake["patch_thumb"] == "thumbs/w1-patch.png"
    assert (tmp_repo / "site/data/thumbs/w1-patch.png").exists()
    saved = json.loads((tmp_repo / "state/patch_thumbs.json").read_text(encoding="utf-8"))
    assert saved["w1"]["mixed"] is True and saved["w1"]["day"] == lake["last_clear_day"]
    # a rerun without a new clear day keeps it without asking for the image again
    again = PatchyThumbClient()
    assert run(RUN, tmp_repo, ENV, session(), again) == 0
    assert [c for c in again.calls if c[0] == "png"] == []
    assert status_of(tmp_repo)["lakes"]["w1"]["patch_thumb"] == "thumbs/w1-patch.png"


def test_even_thumbnail_has_no_patch(tmp_repo, mocked):
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    assert "patch_thumb" not in status_of(tmp_repo)["lakes"]["w1"]


def test_overcast_photo_scenes_cost_no_requests(tmp_repo, mocked, caplog):
    import logging
    cold_weather(mocked)
    foot = box(-153, 59, -143, 63)
    client = FakeClient(scenes=[Scene("s2", YESTERDAY_PASS, foot, 99.0),
                                Scene("ls", YESTERDAY_PASS, foot, 100.0)])
    with caplog.at_level(logging.INFO):
        assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert _stats_calls(client) == []
    assert "2 photo scenes skipped as 95%+ cloud" in caplog.text
    seen = json.loads((tmp_repo / "state/seen_scenes.json").read_text(encoding="utf-8"))
    assert seen == {}  # not marked seen: the next clear pass still counts


ICELOG_ENV = {**ENV, "ICELOG_URL": "https://ice.example", "ICELOG_TOKEN": "svc"}


def _icelog(rsps, reports=(), prefs=(), pending=(0, 0), owner_saved=()):
    rsps.add(responses_lib.GET, "https://ice.example/api/export", json={
        "reports": list(reports), "prefs": list(prefs), "owner_saved": list(owner_saved),
        "pending": {"comments": pending[0], "photos": pending[1]}})


def test_ice_log_down_run_still_succeeds(tmp_repo, mocked, caplog):
    cold_weather(mocked)
    mocked.add(responses_lib.GET, "https://ice.example/api/export", status=503)
    assert run(RUN, tmp_repo, ICELOG_ENV, session(), FakeClient()) == 0
    assert status_of(tmp_repo)["lakes"]["w1"]["label"] == "likely_black_ice"
    assert "ice log unavailable: HTTP 503" in caplog.text
    assert ntfy_calls(mocked, "ops-topic") == 0


def test_friend_d_grade_makes_lake_rough_and_no_alert(tmp_repo, mocked):
    cold_weather(mocked)
    _icelog(mocked, reports=[{"id": "r", "lake_id": "w1", "day": RUN.isoformat(),
                              "created_at": f"{RUN}T18:00:00Z", "rating": "skated", "grade": "D",
                              "note": "bumpy", "lat": None, "lon": None, "gps_source": None,
                              "role": "friend"}])
    assert run(RUN, tmp_repo, ICELOG_ENV, session(), FakeClient()) == 0
    lake = status_of(tmp_repo)["lakes"]["w1"]
    assert lake["label"] == "rough_ice"
    assert lake["reason"].startswith("Reported skateable ice on Nov 12 (D)")
    assert "bumpy" not in json.dumps(status_of(tmp_repo))
    assert ntfy_calls(mocked, "alerts-topic") == 0


def test_alert_stars_the_owners_saved_lakes_without_starring_them_publicly(tmp_repo, mocked):
    cold_weather(mocked)
    _icelog(mocked, owner_saved=["w1"], pending=(2, 1))
    assert run(RUN, tmp_repo, ICELOG_ENV, session(), FakeClient()) == 0
    body = ntfy_bodies(mocked, "alerts-topic")[0]
    assert body.endswith("\n\n2 comments, 1 photo waiting") and "★" in body
    assert status_of(tmp_repo)["lakes"]["w1"]["pinned"] is False


def test_no_ice_log_settings_no_request(tmp_repo, mocked):
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    assert not any("ice.example" in c.request.url for c in mocked.calls)


def test_measured_station_snow_overrides_weather_model(tmp_repo, mocked):
    import re as _re
    cold_weather(mocked)  # weather model: dry and cold, so the lake reads black ice
    day_after = RUN.isoformat()  # report on RUN morning = snow that fell the day before
    csv_text = ("ObservationDate,ObservationTime,EntryDateTime,StationNumber,StationName,Latitude,"
                "Longitude,TotalPrecipAmt,NewSnowDepth,NewSnowSWE,TotalSnowDepth,TotalSnowSWE,DateTimeStamp\n"
                f"{day_after}, 07:00 AM, x, AK-AB-1, Lakeside 1.0 N, 61.01, -149.5, 0.40, 6.5, NA, 6.5, NA, x\n")
    mocked.add(responses_lib.GET, _re.compile(r"https://data\.cocorahs\.org/.*"), body=csv_text)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    lake = status_of(tmp_repo)["lakes"]["w1"]
    assert lake["label"] == "snow_covered"
    assert "measured 6.5 in new snow at Lakeside 1.0 N (CoCoRaHS)" in lake["reason"]
    assert ntfy_calls(mocked, "alerts-topic") == 0


def test_station_sources_down_run_unchanged(tmp_repo, mocked, caplog):
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    assert status_of(tmp_repo)["lakes"]["w1"]["label"] == "likely_black_ice"
    assert "CoCoRaHS unavailable" in caplog.text


class _CrackedClient(FakeClient):
    def truecolor_png(self, geometry, day, sensor="s2", width=256, height=256):
        import io
        import numpy as np
        from PIL import Image
        if (width, height) == (256, 256):
            return super().truecolor_png(geometry, day, sensor, width, height)
        self.calls.append(("crack", day, day))
        a = np.full((300, 300), 0.12)
        for k in range(10, 300, 25):
            a[k:k + 2, :] = 0.3
            a[:, k:k + 1] = 0.3
        v = (a * 2.5 * 255).astype(np.uint8)
        buf = io.BytesIO()
        Image.fromarray(np.dstack([v, v, v, np.full_like(v, 255)])).save(buf, format="PNG")
        return buf.getvalue()


def test_grey_look_with_crack_network_reads_as_skateable(tmp_repo, mocked):
    cold_weather(mocked)
    client = _CrackedClient(s2=[S2Obs(RUN - timedelta(days=1), 0.95, 0.2, 0.2, 0.1)])
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    w1 = status_of(tmp_repo)["lakes"]["w1"]
    assert w1["label"] == "likely_black_ice"
    assert "cracks seen on" in w1["reason"]
    assert [c for c in client.calls if c[0] == "crack"] == [("crack", RUN - timedelta(days=1),
                                                             RUN - timedelta(days=1))]
    # the look is remembered: no second fetch on a rerun
    again = _CrackedClient(s2=[S2Obs(RUN - timedelta(days=1), 0.95, 0.2, 0.2, 0.1)])
    assert run(RUN, tmp_repo, ENV, session(), again) == 0
    assert [c for c in again.calls if c[0] == "crack"] == []


def test_status_has_explore_fields_from_reports_and_photos(tmp_repo, mocked):
    cold_weather(mocked)
    mocked.add(responses_lib.GET, "https://ice.example/api/export", json={
        "reports": [], "prefs": [], "pending": {"comments": 0, "photos": 0},
        "featured": [{"lake_id": "w1", "public_id": "old", "created_at": "2026-11-01T00:00:00Z"},
                     {"lake_id": "w1", "public_id": "new", "created_at": "2026-11-09T00:00:00Z"}]})
    assert run(RUN, tmp_repo, ICELOG_ENV, session(), FakeClient()) == 0
    w1 = status_of(tmp_repo)["lakes"]["w1"]
    assert w1["featured_photo"] == "new"
    assert w1["came_in"] == RUN.isoformat()  # in today, no earlier history
    series = json.loads((tmp_repo / "site" / "data" / "series" / "w1.json").read_text(encoding="utf-8"))
    assert series["timeline"][0]["text"] == "Cracks seen" and w1["crack_day"] == series["timeline"][0]["day"]


def test_lake_photo_saved_with_the_thumbnail_and_published(tmp_repo, mocked):
    cold_weather(mocked)
    first = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), first) == 0
    assert [c for c in first.calls if c[0] == "photo"] == [("photo", RUN - timedelta(days=1),
                                                            RUN - timedelta(days=1))]
    assert (tmp_repo / "site/data/thumbs/w1-p6.jpg").read_bytes()[:3] == b"\xff\xd8\xff"  # a JPEG
    assert not (tmp_repo / "site/data/thumbs/w1-p6.png").exists()
    assert status_of(tmp_repo)["lakes"]["w1"]["photo"] == "thumbs/w1-p6.jpg"
    second = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), second) == 0
    assert [c for c in second.calls if c[0] == "photo"] == []


def test_photo_saved_as_png_switched_to_jpeg_without_a_refetch(tmp_repo, mocked):
    """Photos from before the JPEG switch are converted once, not fetched again."""
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    thumbs = tmp_repo / "site/data/thumbs"
    (thumbs / "w1-p6.jpg").unlink()
    (thumbs / "w1-p6.png").write_bytes(_photo_png())  # as saved before the switch
    again = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), again) == 0
    assert [c for c in again.calls if c[0] == "photo"] == []
    assert (thumbs / "w1-p6.jpg").exists() and not (thumbs / "w1-p6.png").exists()
    assert status_of(tmp_repo)["lakes"]["w1"]["photo"] == "thumbs/w1-p6.jpg"


def test_unnamed_lake_gets_a_place_number_that_sticks(tmp_repo, mocked):
    cold_weather(mocked)
    geo = json.loads((tmp_repo / "site/data/lakes.geojson").read_text(encoding="utf-8"))
    geo["features"][0]["properties"]["name"] = None
    (tmp_repo / "site/data/lakes.geojson").write_text(json.dumps(geo), encoding="utf-8")
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    name = status_of(tmp_repo)["lakes"]["w1"]["name"]
    assert name.rsplit(" ", 1)[1] == "1" and "ac" not in name
    saved = json.loads((tmp_repo / "state/lake_numbers.json").read_text(encoding="utf-8"))
    assert saved == {"w1": name}


def test_summer_shoreline_fetched_once_and_kept(tmp_repo, mocked):
    cold_weather(mocked)
    first = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), first) == 0
    assert [c for c in first.calls if c[0] == "summer"] == [("summer", RUN.year - 1, RUN.year - 1)] \
        or [c for c in first.calls if c[0] == "summer"] == [("summer", RUN.year, RUN.year)]
    assert (tmp_repo / "state/shore/w1.png").exists()
    (tmp_repo / "site/data/thumbs/w1-p6.jpg").unlink()  # photo again, shoreline not again
    second = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), second) == 0
    assert [c for c in second.calls if c[0] == "summer"] == []


def test_every_lake_gets_a_photo_even_without_a_clear_day():
    """Snow-covered lakes and lakes with no clear look since freeze-up still get a photo:
    the clearest look of the past month, refreshed every 4 weeks."""
    from dataclasses import replace
    from wildice import run_daily as rd
    from wildice.models import Confidence, Label, Score
    sc = Score(lake_id="w1", label=Label.SNOW_COVERED, confidence=Confidence.MEDIUM, reason="", thickness_cm=10,
               last_clear_day=None)
    key, day, window = rd._photo_key(sc, RUN)
    assert key.startswith("recent-") and day == RUN and window == rd.RECENT_PHOTO_DAYS
    assert rd._photo_key(sc, RUN + timedelta(days=28))[0] != key
    clear = replace(sc, last_clear_day=RUN - timedelta(days=2))
    assert rd._photo_key(clear, RUN)[0] == (RUN - timedelta(days=2)).isoformat()


def test_clear_day_satellite_pictures_kept_dated(tmp_path):
    """Clear-day pictures are kept as dated JPEGs, newest six; monthly fallbacks are not."""
    import io
    from PIL import Image
    from wildice.run_daily import keep_satellite
    b = io.BytesIO()
    Image.new("RGB", (8, 8), (10, 20, 30)).save(b, "PNG")
    png = b.getvalue()
    keep_satellite(tmp_path, "w1", "recent-26426", png)
    assert not (tmp_path / "w1").exists()
    for d in range(1, 9):
        keep_satellite(tmp_path, "w1", f"2026-11-0{d}", png)
    assert sorted(f.stem for f in (tmp_path / "w1").glob("*.jpg")) == [f"2026-11-0{d}" for d in range(3, 9)]


def test_stand_in_checked_for_its_group(tmp_repo, mocked):
    """Three remote lakes together: only the biggest gets satellite requests; the others
    borrow its look and say so."""
    cold_weather(mocked)
    _three_lakes(tmp_repo)
    cfg = tmp_repo / "config.yaml"
    cfg.write_text(cfg.read_text(encoding="utf-8").replace("  radius_mi: 0 ", "  radius_mi: 3 "), encoding="utf-8")
    client = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert _s2_lakes(client) == 1
    lakes = status_of(tmp_repo)["lakes"]
    assert lakes["w2"]["via"] == {"id": "w1", "name": "Lake w1"}
    assert "satellite via Lake w1" in lakes["w3"]["reason"]
    assert "via" not in lakes["w1"]


def test_catalog_passes_logged_and_forecast(tmp_repo, mocked):
    cold_weather(mocked)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    log = json.loads((tmp_repo / "state/pass_log.json").read_text(encoding="utf-8"))
    assert set(log["w1"]) == {"s2", "s1", "ls"}
    s = json.loads((tmp_repo / "site/data/series/w1.json").read_text(encoding="utf-8"))
    nxt = YESTERDAY_PASS + timedelta(days=10)
    assert s["passes"][0][:2] == ["s2", nxt.isoformat(timespec="minutes")]
    assert [p[0] for p in s["passes"]] == ["s2", "s1", "ls"]


def test_pass_forecast_carries_cloud_for_photo_passes_only(tmp_repo, mocked, monkeypatch):
    cold_weather(mocked)
    nxt = YESTERDAY_PASS + timedelta(days=10)
    monkeypatch.setattr(run_daily, "fetch_cloud_forecast",
                        lambda cells, points, session: {c: {nxt.strftime("%Y-%m-%dT%H"): 15.0} for c in cells})
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    s = json.loads((tmp_repo / "site/data/series/w1.json").read_text(encoding="utf-8"))
    by_sensor = {p[0]: p[2] for p in s["passes"]}
    assert by_sensor == {"s2": 15.0, "s1": None, "ls": None}  # Landsat's hour has no figure; radar never
    assert status_of(tmp_repo)["pass_forecast_public"] is False


def test_no_skating_lake_not_imaged(tmp_repo, mocked):
    _two_lakes(tmp_repo)
    cfg = tmp_repo / "config.yaml"
    cfg.write_text(cfg.read_text(encoding="utf-8") + '\nno_skating:\n  w2: "Seaplane base"\n', encoding="utf-8")
    cold_weather(mocked)
    client = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert len([c for c in client.calls if c[0] == "s2"]) == 1
    lakes = status_of(tmp_repo)["lakes"]
    assert lakes["w2"]["label"] == "no_skating" and lakes["w2"]["no_skating"] == "Seaplane base"


def test_radar_off_asks_no_radar(tmp_repo, mocked):
    cfg = tmp_repo / "config.yaml"
    cfg.write_text(cfg.read_text(encoding="utf-8").replace("  radar: true\n", "  radar: false\n"), encoding="utf-8")
    cold_weather(mocked)
    client = FakeClient()
    assert run(RUN, tmp_repo, ENV, session(), client) == 0
    assert not [c for c in client.calls if c[0] == "s1"]
    assert [c for c in client.calls if c[0] == "s2"]


def test_ice_forecast_goes_to_series_status_and_log(tmp_repo, mocked):
    from wildice.forecast import ENSEMBLE_URL
    mocked.add(responses_lib.GET, ARCHIVE_URL, json=[_daily(-5.0)], status=200)
    mocked.add(responses_lib.GET, FORECAST_URL, json=[_daily(-5.0, end=RUN + timedelta(days=16))],
               status=200)
    ens = _daily(-5.0, end=RUN + timedelta(days=35))
    for key in list(ens["daily"]):
        if key != "time":
            ens["daily"][key + "_member01"] = list(ens["daily"][key])
    # 10 cm on day 3 in one member; the 16-day run has none, so the lake keeps a third of it
    ens["daily"]["snowfall_sum_member01"][RUN.toordinal() - SEASON_START.toordinal() + 3] = 10.0
    mocked.add(responses_lib.GET, ENSEMBLE_URL, json=[ens], status=200)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    status = status_of(tmp_repo)
    assert status["lakes"]["w1"]["label"] == "likely_black_ice"  # today's label is untouched
    assert status["lakes"]["w1"]["fc"] == {"bare_until": None}  # no snow in the 16-day run
    assert status["ice_forecast_public"] is False
    series = json.loads((tmp_repo / "site/data/series/w1.json").read_text(encoding="utf-8"))
    assert series["forecast"]["day"][0] == (RUN + timedelta(days=1)).isoformat()
    assert len(series["forecast"]["day"]) == 16
    assert set(series["forecast"]["label"]) == {"likely_black_ice"}
    odds = series["odds"]
    assert odds["members"] == 2 and len(odds["day"]) == 35
    assert odds["p_skate"][:4] == [1.0, 1.0, 0.5, 0.5]  # one member snows on day 3
    saved = json.loads((tmp_repo / "state/forecast_log/2025-11-12.json").read_text(encoding="utf-8"))
    assert saved["lakes"]["w1"]["t"] == "b"
    assert saved["lakes"]["w1"]["l"] == "b" * 16


def test_ice_forecast_failure_leaves_the_run_alone(tmp_repo, mocked, monkeypatch):
    cold_weather(mocked)
    monkeypatch.setattr(run_daily.fcst, "forecast_lake", lambda *a, **k: 1 / 0)
    assert run(RUN, tmp_repo, ENV, session(), FakeClient()) == 0
    status = status_of(tmp_repo)
    assert status["lakes"]["w1"]["label"] == "likely_black_ice"
    assert "fc" not in status["lakes"]["w1"]
