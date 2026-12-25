"""Scoring logged forecasts against the later nowcast (wildice/forecast_verify.py)."""
from datetime import date

from wildice import forecast_verify as fv


def test_score_counts_hits_changes_and_brier():
    issued = date(2026, 12, 1)
    logs = {issued: {"w1": {"t": "b", "l": "bs", "p": "A2"},
                     "w2": {"t": "o", "l": "fn", "p": "05"}}}
    nowcast = {date(2026, 12, 2): {"w1": "likely_black_ice", "w2": "freezing"},
               date(2026, 12, 3): {"w1": "snow_covered", "w2": "unknown"}}
    s = fv.score(logs, nowcast)
    assert s[1]["n"] == 2 and s[1]["hit"] == 2 and s[1]["keep"] == 2
    # day 2: w1 forecast snow (right; carry-forward said bare), w2 forecast new ice (the
    # nowcast says unknown until a look: a miss for both)
    assert s[2]["hit"] == 1 and s[2]["keep"] == 0
    assert s[2]["changed"] == 2 and s[2]["changed_hit"] == 1
    assert round(s[2]["brier"], 2) == round(0.2 ** 2 + 0.5 ** 2, 2)
    assert s[2]["brier_keep"] == 1.0
    table = fv.report(s)
    assert "| **2** | 2 | 50% | 0% | 1 of 2 |" in table


def test_main_with_no_log(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    assert fv.main([]) == 0
    assert "No forecasts logged yet" in capsys.readouterr().out
