from tests.rules import classic_yaml
from datetime import date, timedelta
from pathlib import Path

import pytest
import requests

from wildice import backtest
from wildice.backtest import Row, run_backtest, summarize
from wildice.models import Confidence, DayWeather, Label, S2Obs, SourceUnavailable

REPO = Path(__file__).resolve().parent.parent
DAY = date(2025, 12, 3)
START = date(2025, 10, 1)
POLY = {"type": "Polygon", "coordinates": [[[-149.51, 60.99], [-149.49, 60.99],
                                             [-149.49, 61.01], [-149.51, 61.01],
                                             [-149.51, 60.99]]]}


class FakeClient:
    def __init__(self, s2=None, fail=None):
        self.s2 = s2 or []
        self.fail = fail
        self.calls = []

    def s2_stats(self, geometry, start, end):
        self.calls.append(("s2", start, end))
        if self.fail:
            raise self.fail
        return list(self.s2)

    def truecolor_png(self, geometry, day, sensor="s2", width=256, height=256, bounds=None):
        return b""  # no crack network

    def s1_stats(self, geometry, start, end):
        self.calls.append(("s1", start, end))
        return []

    def ls_stats(self, geometry, start, end):
        self.calls.append(("ls", start, end))
        return []


def _days(end, t_mean=-8.0, snow_last=0.0):
    out = []
    d = START
    while d <= end:
        out.append(DayWeather(d, t_mean - 3, t_mean + 3, t_mean,
                              snow_last if d == end else 0.0, 0.0, 10.0))
        d += timedelta(days=1)
    return out


@pytest.fixture
def root(tmp_path):
    import json
    import shutil
    (tmp_path / "config.yaml").write_text(classic_yaml((REPO / "config.yaml").read_text(encoding="utf-8")), encoding="utf-8")
    data = tmp_path / "site" / "data"
    data.mkdir(parents=True)
    feat = {"type": "Feature", "geometry": POLY,
            "properties": {"id": "w1", "name": "Lake", "area_acres": 120.0, "road_mi": 0.5,
                           "trail_mi": None, "lat": 61.0, "lon": -149.5, "warning": None}}
    (data / "lakes.geojson").write_text(json.dumps(
        {"type": "FeatureCollection", "features": [feat]}), encoding="utf-8")
    return tmp_path


@pytest.fixture
def fake_weather(monkeypatch):
    state = {"snow": 0.0, "t_mean": -8.0, "calls": []}

    def fetch(cells, start, end, session, archive, points=None, **kw):
        state["calls"].append((start, end, archive))
        state["points"] = points
        return {c: _days(end, t_mean=state["t_mean"], snow_last=state["snow"]) for c in cells}

    monkeypatch.setattr(backtest, "fetch_daily", fetch)
    # no measured snow unless a test sets state["stations"]/["measured"] (never the network)
    monkeypatch.setattr(backtest, "fetch_observations",
                        lambda *a, **k: (state.get("stations", []), state.get("measured", {})))
    return state


def _obs(root, observed, day=DAY, lake="w1"):
    p = root / "backtest.yaml"
    p.write_text(f"observations:\n  - lake_id: {lake}\n    day: {day.isoformat()}\n"
                 f"    observed: {observed}\n", encoding="utf-8")
    return p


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


class _CrackClient(FakeClient):
    """The dark look shows a crack network, so it's confirmed ice."""
    def truecolor_png(self, geometry, day, sensor="s2", width=256, height=256, bounds=None):
        return _cracked_png()


def _dark():
    return _CrackClient(s2=[S2Obs(DAY - timedelta(days=1), 0.95, 0.05, 0.05, 0.02)])


def test_dark_look_without_cracks_is_unknown(root, fake_weather):
    rows = run_backtest(_obs(root, "skated"), root, requests.Session(),
                        FakeClient(s2=[S2Obs(DAY - timedelta(days=1), 0.95, 0.05, 0.05, 0.02)]))
    assert rows[0].predicted is Label.UNKNOWN


def test_skated_day_matches(root, fake_weather):
    rows = run_backtest(_obs(root, "skated"), root, requests.Session(), _dark())
    assert rows[0].predicted is Label.LIKELY_BLACK_ICE
    assert rows[0].match is True
    assert fake_weather["calls"][0] == (START, DAY, True)


def test_snow_day_matches(root, fake_weather):
    fake_weather["snow"] = 5.0
    rows = run_backtest(_obs(root, "snow"), root, requests.Session(), None)
    assert rows[0].predicted is Label.SNOW_COVERED
    assert rows[0].match is True


def test_unknown_lake_is_error_line(root, fake_weather):
    rows = run_backtest(_obs(root, "skated", lake="w999"), root, requests.Session(), None)
    assert rows[0].match is False
    assert "w999" in summarize(rows)
    assert "error" in summarize(rows).lower()


def test_imagery_failure_is_error_line(root, fake_weather):
    client = FakeClient(fail=SourceUnavailable("copernicus"))
    rows = run_backtest(_obs(root, "skated"), root, requests.Session(), client)
    assert "error" in summarize(rows).lower()


def _row(observed, predicted):
    return Row("w1", DAY, observed, predicted, Confidence.HIGH, "r",
               predicted in backtest.EXPECTED[observed])


def test_false_alert_counted():
    rows = [_row("snow", Label.LIKELY_BLACK_ICE), _row("skated", Label.LIKELY_BLACK_ICE)]
    out = summarize(rows)
    assert "false alerts: 1" in out
    assert "matched 1/2" in out


def test_miss_counted():
    rows = [_row("skated", Label.UNKNOWN)]
    assert "misses: 1" in summarize(rows)


def test_weather_fetched_at_largest_lake_point(root, fake_weather):
    import json
    data = root / "site" / "data" / "lakes.geojson"
    fc = json.loads(data.read_text(encoding="utf-8"))
    big = json.loads(json.dumps(fc["features"][0]))
    big["properties"].update(id="w2", area_acres=500.0, lat=60.98, lon=-149.47)
    fc["features"].append(big)
    data.write_text(json.dumps(fc), encoding="utf-8")
    rows = run_backtest(_obs(root, "snow"), root, requests.Session(), None)
    assert rows[0].error is None
    assert fake_weather["points"][(61.0, -149.5)] == (60.98, -149.47)


def test_note_when_daily_shortlist_would_skip(root, fake_weather):
    fake_weather["t_mean"] = 3.0  # never froze -> too little ice to qualify for imaging
    rows = run_backtest(_obs(root, "water"), root, requests.Session(), _dark())
    assert rows[0].note is not None and "not have imaged" in rows[0].note
    line = [ln for ln in summarize(rows).splitlines() if ln.startswith("w1")][0]
    assert rows[0].note in line


def test_no_note_for_snowed_over_lake(root, fake_weather):
    fake_weather["snow"] = 5.0  # snowed over, but still in the satellite rotation
    rows = run_backtest(_obs(root, "snow"), root, requests.Session(), _dark())
    assert rows[0].note is None


def test_no_note_when_shortlisted(root, fake_weather):
    rows = run_backtest(_obs(root, "skated"), root, requests.Session(), _dark())
    assert rows[0].note is None
    assert "note" not in summarize(rows)



def test_measured_station_snow_used_in_backtest(root, fake_weather):
    from wildice.snowobs import Station
    fake_weather["stations"] = [Station("s", "Near", 61.0, -149.5, None, "CoCoRaHS")]
    fake_weather["measured"] = {"s": {DAY - timedelta(days=1): 15.0}}
    rows = run_backtest(_obs(root, "skated"), root, requests.Session(), _dark())
    assert rows[0].predicted is Label.SNOW_COVERED


def test_icelog_items_one_per_lake_and_day_lakes_only():
    from wildice.backtest import icelog_items
    from wildice.models import Lake
    sq = {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]]}
    lk = lambda i, kind=None: Lake(id=i, name=i, area_acres=10, road_mi=0, trail_mi=None, lat=61, lon=-150,
                                   interior=sq, warning=None, kind=kind)
    lakes = {"w1": lk("w1"), "a-m": lk("a-m", "marsh")}
    reps = [{"lake_id": "w1", "day": "2025-01-02", "rating": "skated"},
            {"lake_id": "w1", "day": "2025-01-02", "rating": "rough"},   # same day: first wins
            {"lake_id": "a-m", "day": "2025-01-02", "rating": "skated"},  # marsh: no satellite check
            {"lake_id": "w9", "day": "2025-01-02", "rating": "skated"},   # not in the catalog
            {"lake_id": "w1", "day": "2025-01-05", "rating": "snow"}]
    assert icelog_items(reps, lakes) == [{"lake_id": "w1", "day": "2025-01-02", "observed": "skated"},
                                         {"lake_id": "w1", "day": "2025-01-05", "observed": "snow"}]


def test_aggregate_names_no_lake_or_day():
    from datetime import date
    from wildice.backtest import Row, aggregate
    from wildice.models import Confidence, Label
    rows = [Row("w123", date(2025, 1, 2), "skated", Label.SNOW_COVERED, Confidence.LOW, "r", False),
            Row("w456", date(2025, 1, 3), "skated", Label.LIKELY_BLACK_ICE, Confidence.HIGH, "r", True)]
    out = aggregate(rows)
    assert "skated  1/2 matched" in out and "misses: 1" in out
    assert "w123" not in out and "2025-01-02" not in out


def test_variants_compare_the_live_rules_with_the_fix():
    from wildice.backtest import snow_variants
    from wildice.config import load_config
    v = snow_variants(load_config(REPO / "config.yaml"))
    old, new = v["before the fix"], v["fix"]
    assert not old.snow.fresh_look_only and old.imagery.radar_proves_bare
    assert new.snow.fresh_look_only and not new.imagery.radar_proves_bare and not new.reset.wind_proves_bare
    assert v["fix, but wind counts as clearing"].reset.wind_proves_bare
    assert v["fix, but radar counts"].imagery.radar_proves_bare
    assert new.snow.light_fades_cm > 0 and v["fix, but no snow fades"].snow.light_fades_cm == 0


@pytest.mark.parametrize("args, posts", [(["--icelog", "--variants"], 0), (["--icelog"], 1)])
def test_a_trial_comparison_leaves_the_review_page_alone(root, monkeypatch, capsys, args, posts):
    from types import SimpleNamespace
    from wildice import icelog
    row = Row("w1", DAY, "skated", Label.UNKNOWN, Confidence.LOW, "r", False)
    posted = []
    monkeypatch.chdir(root)
    for k in ("CDSE_CLIENT_ID", "CDSE_CLIENT_SECRET"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("ICELOG_URL", "http://example.test")
    monkeypatch.setenv("ICELOG_TOKEN", "x")
    monkeypatch.setattr(icelog, "fetch_export", lambda *a: SimpleNamespace(reports=[]))
    monkeypatch.setattr(backtest, "run_backtest",
                        lambda *a, variants=None, **k: {n: [row] for n in variants} if variants else [row])
    monkeypatch.setattr(backtest, "post_results", lambda *a: posted.append(a))
    assert backtest.main(args) == 0
    assert len(posted) == posts
    assert "w1" not in capsys.readouterr().out
