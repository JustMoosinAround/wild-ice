"""Score past forecasts once their days have passed.

    python -m wildice.forecast_verify [--days N]

Reads state/forecast_log/<issue day>.json (written by the daily run) and the nowcast
labels the daily run published later (site/data/history/<day>.json), and prints, by
lead day:

- how often the 16-day run's label class matched the later nowcast, next to how often
  "nothing changes" (today's label carried forward) did;
- the ensemble's Brier score for "skateable" (bare or new ice) against the later
  nowcast saying likely black ice, next to that same carry-forward guess.

The nowcast is the yardstick because it's what the app shows each day; it isn't ground
truth (it says "unknown" until a satellite look), so read these as agreement scores.
Nothing here changes the model or the daily run.
"""
from __future__ import annotations

import json
import sys
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

# Label letters (wildice/forecast.CODE) grouped into what a skater would act on.
CLASS = {"o": "thin", "f": "thin", "s": "snow", "b": "bare", "n": "bare", "r": "other",
         "u": "other", "t": "other"}
NOWCAST = {"open_water": "o", "freezing": "f", "likely_black_ice": "b", "snow_covered": "s",
           "rough_ice": "r", "unknown": "u"}


def _p(ch: str) -> float:
    return 1.0 if ch == "A" else int(ch) / 10


def score(logs: dict[date, dict], nowcast: dict[date, dict]) -> dict[int, dict]:
    """Per lead day: n, label-class hits for the forecast and for carry-forward, and
    ensemble and carry-forward Brier sums for "skateable"."""
    out: dict[int, dict] = defaultdict(lambda: defaultdict(float))
    for issued, lakes in logs.items():
        for lake_id, row in lakes.items():
            today = row.get("t", "?")
            labels = row.get("l", "")
            probs = row.get("p", "")
            for lead in range(1, max(len(labels), len(probs)) + 1):
                later = nowcast.get(issued + timedelta(days=lead), {}).get(lake_id)
                if later is None:
                    continue
                seen = NOWCAST.get(later, "?")
                s = out[lead]
                if lead <= len(labels):
                    s["n"] += 1
                    s["hit"] += CLASS.get(labels[lead - 1]) == CLASS.get(seen)
                    s["keep"] += CLASS.get(today) == CLASS.get(seen)
                    if CLASS.get(today) != CLASS.get(seen):  # the nowcast changed class
                        s["changed"] += 1
                        s["changed_hit"] += CLASS.get(labels[lead - 1]) == CLASS.get(seen)
                if lead <= len(probs):
                    y = 1.0 if seen == "b" else 0.0
                    s["n_p"] += 1
                    s["brier"] += (_p(probs[lead - 1]) - y) ** 2
                    s["brier_keep"] += ((1.0 if today == "b" else 0.0) - y) ** 2
    return out


def report(scores: dict[int, dict]) -> str:
    rows = ["| Lead day | Lake-days | Forecast class right | Carry-forward right | Changes caught | "
            "Odds Brier | Carry-forward Brier |",
            "|---|---|---|---|---|---|---|"]
    for lead in sorted(scores):
        s = scores[lead]
        n, n_p = s["n"], s["n_p"]
        right = f"{s['hit'] / n:.0%}" if n else "-"
        keep = f"{s['keep'] / n:.0%}" if n else "-"
        caught = f"{int(s['changed_hit'])} of {int(s['changed'])}" if s["changed"] else "-"
        brier = f"{s['brier'] / n_p:.3f}" if n_p else "-"
        bkeep = f"{s['brier_keep'] / n_p:.3f}" if n_p else "-"
        rows.append(f"| **{lead}** | {int(max(n, n_p))} | {right} | {keep} | {caught} | {brier} | {bkeep} |")
    return "\n".join(rows)


def load(root: Path, days: int | None) -> tuple[dict[date, dict], dict[date, dict]]:
    logs, nowcast = {}, {}
    for f in sorted((root / "state" / "forecast_log").glob("*.json")):
        try:
            logs[date.fromisoformat(f.stem)] = json.loads(f.read_text(encoding="utf-8"))["lakes"]
        except (ValueError, KeyError):
            continue
    if days and logs:
        cut = max(logs) - timedelta(days=days)
        logs = {k: v for k, v in logs.items() if k >= cut}
    for f in (root / "site" / "data" / "history").glob("*.json"):
        try:
            nowcast[date.fromisoformat(f.stem)] = json.loads(f.read_text(encoding="utf-8"))
        except ValueError:
            continue
    return logs, nowcast


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    days = int(args[args.index("--days") + 1]) if "--days" in args else None
    logs, nowcast = load(Path.cwd(), days)
    if not logs:
        print("No forecasts logged yet (state/forecast_log/).")
        return 0
    print(f"Forecasts issued {min(logs)} to {max(logs)}, scored against the later nowcast.\n")
    print(report(score(logs, nowcast)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
