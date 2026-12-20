"""Compare the ice model's thickness with measured thickness. Walled off.

    python -m reference.measured.compare [--since YYYY-MM-DD]

For each lake-day in observations.yaml (several holes or sites the same day are averaged
per source), replays the season's weather as the daily run sees it (archive weather, wet
snow, measured snow) and runs the ice model to that day. Weather only: thickness doesn't
use satellite looks. Prints a table and writes REPORT.md. Nothing changes in the model.
"""
from __future__ import annotations

import sys
from collections import defaultdict
from datetime import date
from pathlib import Path

from wildice.backtest import season_weather
from wildice.catalog import load_catalog
from wildice.config import load_config
from wildice.icemodel import run_ice_model
from wildice.models import SourceUnavailable
from wildice.weather import cell_points, make_session

from reference.measured.fetch import OBS, load

REPORT = Path(__file__).parent / "REPORT.md"
IN = 2.54


def cases(rows: list[dict], since: date | None) -> list[dict]:
    """One case per (lake, day, source): the mean of that day's readings."""
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for r in rows:
        day = date.fromisoformat(str(r["day"]))
        if since and day < since:
            continue
        groups[(r["lake_id"], day, r["source"])].append(r)
    out = []
    for (lake_id, day, source), rs in sorted(groups.items(), key=lambda kv: (kv[0][1], kv[0][0])):
        snow = [r["snow_cm"] for r in rs if "snow_cm" in r]
        out.append({"lake_id": lake_id, "day": day, "source": source,
                    "measured_cm": sum(r["thickness_cm"] for r in rs) / len(rs),
                    "snow_cm": sum(snow) / len(snow) if snow else None})
    return out


def stats(diffs: list[float]) -> str:
    if not diffs:
        return "n=0"
    bias = sum(diffs) / len(diffs)
    mae = sum(abs(d) for d in diffs) / len(diffs)
    return f"n={len(diffs)}, model minus measured: mean {bias / IN:+.1f} in, typical miss {mae / IN:.1f} in"


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    since = date.fromisoformat(args[args.index("--since") + 1]) if "--since" in args else None
    root = Path.cwd()
    cfg = load_config(root / "config.yaml")
    lake_list = load_catalog(root / "site" / "data" / "lakes.geojson")
    lakes = {l.id: l for l in lake_list}
    points = cell_points(lake_list)
    session = make_session()
    snow_cache: dict = {}
    lines = ["| day | lake | source | measured | model | model − measured | snow on ice |",
             "|---|---|---|---|---|---|---|"]
    by_source: dict[str, list[float]] = defaultdict(list)
    skipped = []
    for c in cases(load(OBS), since):
        lake = lakes.get(c["lake_id"])
        if lake is None:
            skipped.append(f"{c['lake_id']} {c['day']}: not in the catalog")
            continue
        try:
            wx = season_weather(lake, c["day"], cfg, session, points, snow_cache)
        except SourceUnavailable as exc:
            skipped.append(f"{lake.name or lake.id} {c['day']}: {exc}")
            continue
        ice = run_ice_model(wx, cfg, area_acres=lake.area_acres, depth_m=lake.depth_m)
        diff = ice.thickness_cm - c["measured_cm"]
        by_source[c["source"]].append(diff)
        snow = f"{c['snow_cm'] / IN:.0f} in" if c["snow_cm"] is not None else ""
        lines.append(f"| {c['day']} | {lake.name or lake.id} | {c['source']} | {c['measured_cm'] / IN:.1f} in "
                     f"| {ice.thickness_cm / IN:.1f} in | {diff / IN:+.1f} in | {snow} |")
    summary = ["## Summary", "", f"- **All:** {stats([d for v in by_source.values() for d in v])}"]
    summary += [f"- **{s}:** {stats(v)}" for s, v in sorted(by_source.items())]
    if skipped:
        summary += ["", "Skipped:", ""] + [f"- {s}" for s in skipped]
    text = "\n".join(["# Measured ice vs. the ice model", "",
                      "> Written by `python -m reference.measured.compare`. Weather-only replay; nothing in the model changed.",
                      "", *summary, "", "---", "", "## Each lake-day", "", *lines, ""])
    REPORT.write_text(text, encoding="utf-8", newline="\n")
    print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
