"""Replay past days for lakes the owner remembers and check the app's labels."""
from __future__ import annotations

import logging
import os
import sys
from dataclasses import dataclass
from datetime import date
from pathlib import Path

import yaml

from wildice.catalog import load_catalog
from wildice.config import load_config
from wildice.cracks import check_cracks
from wildice.icemodel import run_ice_model
from wildice.imagery import CopernicusClient, fetch_imagery, s1_baseline
from wildice.models import Confidence, Label, SourceUnavailable
from wildice.prefs import load_prefs
from wildice.score import optical_classes, score_lake, valid_ls_classes, valid_s2_classes
from wildice.shortlist import shortlist
from wildice.snowobs import apply_measured, fetch_observations, match_station
from wildice.weather import (
    cell_of, cell_points, fetch_daily, make_session, season_start, wet_snow,
)

log = logging.getLogger(__name__)

EXPECTED = {
    "skated": {Label.LIKELY_BLACK_ICE},
    "snow": {Label.SNOW_COVERED},
    "water": {Label.OPEN_WATER, Label.FREEZING},
    "rough": {Label.FREEZING, Label.UNKNOWN, Label.SNOW_COVERED},
}
NOT_SHORTLISTED = "daily run would not have imaged it (too little ice, hidden or too narrow)"


@dataclass
class Row:
    lake_id: str
    day: date
    observed: str
    predicted: Label
    confidence: Confidence
    reason: str
    match: bool
    error: str | None = None
    note: str | None = None


def _error_row(lake_id, day, observed, msg: str) -> Row:
    return Row(lake_id, day, observed, Label.UNKNOWN, Confidence.LOW, "", False, error=msg)


def _as_date(value) -> date:
    return value if isinstance(value, date) else date.fromisoformat(str(value))


class _NoBudget:
    """Backtests are run by hand: no monthly request cap."""
    def remaining(self) -> int:
        return 10**9

    def record(self, n: int = 1) -> None:
        pass


def season_weather(lake, day: date, cfg, session, points, snow_cache: dict) -> list:
    """The lake's weather from season start to `day`, as the daily run sees it: archive
    weather, wet snow, then measured snow from the nearest station (one fetch per season,
    kept in `snow_cache`)."""
    cell = cell_of(lake.lat, lake.lon)
    wx = fetch_daily([cell], season_start(day, cfg), day, session, archive=True, points=points)[cell]
    wx = wet_snow([d for d in wx if d.day <= day], cfg.snow.wet_snow_max_c, cfg.snow.wet_snow_cm_per_mm)
    season = season_start(day, cfg)
    if season not in snow_cache:
        snow_cache[season] = fetch_observations(session, season, day, cfg)
    stations, measured = snow_cache[season]
    st = match_station(lake, stations, cfg)
    return apply_measured(wx, measured.get(st.id, {})) if st else wx


def run_backtest(obs_path: Path, root: Path, session, client, items: list[dict] | None = None,
                 variants: dict | None = None):
    """Replay each observation; `items` (from the ice log) replaces the yaml file.
    With `variants` ({name: Config}), each case's weather and imagery are fetched once
    and scored under every variant: returns {name: [Row]} instead of [Row]."""
    root = Path(root)
    cfg = load_config(root / "config.yaml")
    lake_list = load_catalog(root / "site" / "data" / "lakes.geojson")
    lakes = {lake.id: lake for lake in lake_list}
    points = cell_points(lake_list)  # same request point per cell as the daily job
    pinned, hidden = load_prefs(cfg, root / "prefs")
    if items is None:
        doc = yaml.safe_load(Path(obs_path).read_text(encoding="utf-8")) or {}
        items = doc.get("observations") or []
    by_variant: dict[str, list[Row]] = {}
    snow_cache: dict = {}
    for item in items:
        lake_id, observed = str(item.get("lake_id")), str(item.get("observed"))
        try:
            day = _as_date(item.get("day"))
        except ValueError:
            for name in (variants or {"": cfg}):
                by_variant.setdefault(name, []).append(_error_row(lake_id, item.get("day"), observed,
                                                                  f"bad day {item.get('day')!r}"))
            continue
        lake = lakes.get(lake_id)
        if lake is None:
            for name in (variants or {"": cfg}):
                by_variant.setdefault(name, []).append(_error_row(lake_id, day, observed, "unknown lake_id"))
            continue
        if observed not in EXPECTED:
            for name in (variants or {"": cfg}):
                by_variant.setdefault(name, []).append(_error_row(lake_id, day, observed, f"unknown observed {observed!r}"))
            continue
        try:
            wx = season_weather(lake, day, cfg, session, points, snow_cache)
            ice = run_ice_model(wx, cfg, area_acres=lake.area_acres, depth_m=lake.depth_m)
            imaged = shortlist([lake], {lake.id: ice}, pinned, cfg, remaining_requests=2,
                               hidden=hidden)
            note = None if imaged else NOT_SHORTLISTED
            img = None
            if client is not None and lake.interior is not None:
                base = (s1_baseline(client, lake, ice.freeze_up)
                        if ice.freeze_up is not None else None)
                img = fetch_imagery(client, lake, day, cfg, base)
                # as in the daily run: a dark look counts as ice only with a crack network
                hist = {lake.id: valid_s2_classes(img, cfg)}
                check_cracks(client, {lake.id: lake}, {lake.id: img}, {lake.id: ice}, hist, {},
                             cfg, _NoBudget())
            else:
                hist = None
        except SourceUnavailable as exc:
            for name in (variants or {"": cfg}):
                by_variant.setdefault(name, []).append(_error_row(lake_id, day, observed, str(exc)))
            continue
        for name, vcfg in (variants or {"": cfg}).items():
            if hist is not None:
                vice = run_ice_model(wx, vcfg, optical_classes(hist[lake.id], valid_ls_classes(img, vcfg)),
                                     lake.area_acres, depth_m=lake.depth_m)
                sc = score_lake(lake, vice, img, day, vcfg, s2_history=hist[lake.id])
            else:
                vice = run_ice_model(wx, vcfg, area_acres=lake.area_acres, depth_m=lake.depth_m)
                sc = score_lake(lake, vice, img, day, vcfg)
            by_variant.setdefault(name, []).append(Row(lake_id, day, observed, sc.label, sc.confidence,
                                                       sc.reason, sc.label in EXPECTED[observed], note=note))
    return by_variant if variants else by_variant.get("", [])


def summarize(rows: list[Row]) -> str:
    ok = [r for r in rows if r.error is None]
    lines = [f"{'lake':<10} {'day':<10} {'observed':<8} {'predicted':<17} {'conf':<6} ok  reason"]
    for r in rows:
        if r.error is not None:
            lines.append(f"{r.lake_id:<10} {r.day!s:<10} {r.observed:<8} ERROR: {r.error}")
        else:
            lines.append(f"{r.lake_id:<10} {r.day!s:<10} {r.observed:<8} {r.predicted.value:<17} "
                         f"{r.confidence.value:<6} {'yes' if r.match else 'NO ':<3} {r.reason}"
                         + (f"  [note: {r.note}]" if r.note else ""))
    false_alerts = sum(r.predicted is Label.LIKELY_BLACK_ICE and r.observed != "skated"
                       for r in ok)
    misses = sum(r.observed == "skated" and r.predicted is not Label.LIKELY_BLACK_ICE
                 for r in ok)
    lines.append("")
    lines.append(f"matched {sum(r.match for r in ok)}/{len(ok)}")
    lines.append(f"false alerts: {false_alerts}")
    lines.append(f"misses: {misses}")
    if len(ok) != len(rows):
        lines.append(f"errors: {len(rows) - len(ok)}")
    return "\n".join(lines)


ICELOG_SINCE = date(2020, 8, 1)


def icelog_items(reports: list[dict], lakes: dict) -> list[dict]:
    """Observations from members' trip reports: one per lake and day (the first rating
    wins), lakes only (marshes and rivers have no satellite check to test)."""
    out, seen = [], set()
    for r in reports:
        lake_id, day, rating = str(r.get("lake_id")), str(r.get("day")), str(r.get("rating"))
        lake = lakes.get(lake_id)
        if rating not in EXPECTED or lake is None or lake.kind is not None or (lake_id, day) in seen:
            continue
        seen.add((lake_id, day))
        out.append({"lake_id": lake_id, "day": day, "observed": rating})
    return out


def snow_variants(cfg) -> dict:
    """The current settings and the three snow changes the owner asked to try (Dec 2026)."""
    from dataclasses import replace
    age = replace(cfg, reset=replace(cfg.reset, snow_age_days=7))
    wind = replace(cfg, reset=replace(cfg.reset, wind_clear_gust_kmh=45, wind_clear_cm=10))
    image = replace(cfg, snow=replace(cfg.snow, needs_image=True))
    allc = replace(cfg, reset=replace(cfg.reset, snow_age_days=7, wind_clear_gust_kmh=45, wind_clear_cm=10),
                   snow=replace(cfg.snow, needs_image=True))
    frost = replace(cfg, snow=replace(cfg.snow, white_is_frost_days=5))
    all4 = replace(allc, snow=replace(allc.snow, white_is_frost_days=5))
    return {"current": cfg, "snow ages out (7 d)": age, "wind clears snow (45 km/h, <=10 cm)": wind,
            "snow needs an image": image, "white is frost (no snow 5 d before)": frost,
            "all three": allc, "all four": all4}


def aggregate(rows: list[Row]) -> str:
    """Totals only: safe for a public job log (no lakes or days)."""
    ok = [r for r in rows if r.error is None]
    lines = [f"cases: {len(rows)} (errors {len(rows) - len(ok)})"]
    for obs in EXPECTED:
        sub = [r for r in ok if r.observed == obs]
        if sub:
            lines.append(f"  {obs:<7} {sum(r.match for r in sub)}/{len(sub)} matched")
    lines.append(f"false alerts: {sum(r.predicted is Label.LIKELY_BLACK_ICE and r.observed != 'skated' for r in ok)}")
    lines.append(f"misses: {sum(r.observed == 'skated' and r.predicted is not Label.LIKELY_BLACK_ICE for r in ok)}")
    from collections import Counter
    said = Counter(r.predicted.value for r in ok if r.observed == "skated")
    lines.append("on skated days the app said: " + ", ".join(f"{k} {v}" for k, v in said.most_common()))
    return "\n".join(lines)


def case_keys(rows) -> set:
    return {(str(r["lake_id"]), str(r["day"]), str(r["observed"])) for r in rows}


def last_cases(base: str, token: str, session) -> set:
    """The lake-days the last run scored (empty if none or unreadable)."""
    try:
        resp = session.get(f"{base.rstrip('/')}/api/calibration",
                           headers={"Authorization": f"Bearer {token}"}, timeout=60)
        resp.raise_for_status()
        return case_keys(resp.json().get("rows") or [])
    except Exception:
        return set()


def post_results(rows: list[Row], base: str, token: str, session) -> None:
    """Per-trip results go to the worker (owner-only), never to the log."""
    body = {"run_at": date.today().isoformat(), "rows": [
        {"lake_id": r.lake_id, "day": str(r.day), "observed": r.observed,
         "predicted": r.predicted.value if r.error is None else None, "match": r.match,
         "reason": r.reason, "note": r.note, "error": r.error} for r in rows]}
    resp = session.post(f"{base.rstrip('/')}/api/calibration", json=body,
                        headers={"Authorization": f"Bearer {token}"}, timeout=60)
    resp.raise_for_status()


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    session = make_session()
    cid, secret = os.environ.get("CDSE_CLIENT_ID"), os.environ.get("CDSE_CLIENT_SECRET")
    client = CopernicusClient(cid, secret, session) if cid and secret else None
    print("imagery: " + ("Copernicus" if client else "none (CDSE env not set; weather only)"))
    if args and args[0] == "--icelog":
        # Members' trip reports as known days. Private: totals here, details to the worker.
        from wildice.icelog import fetch_export
        base, token = os.environ["ICELOG_URL"], os.environ["ICELOG_TOKEN"]
        export = fetch_export(base, token, ICELOG_SINCE, session)
        if export is None:
            print("ice log unavailable")
            return 1
        lakes = {l.id: l for l in load_catalog(Path("site/data/lakes.geojson"))}
        items = icelog_items(export.reports, lakes)
        if "--if-new" in args and case_keys(items) <= last_cases(base, token, session):
            print(f"no new trip days ({len(items)} known); skipped")
            return 0
        if "--variants" in args:
            # Each change on its own and all together, on the same weather and imagery.
            res = run_backtest(Path("-"), Path.cwd(), session, client, items=items,
                               variants=snow_variants(load_config(Path("config.yaml"))))
            for name, vrows in res.items():
                print(f"\n== {name} ==")
                print(aggregate(vrows))
            rows = res["all four"]
        else:
            rows = run_backtest(Path("-"), Path.cwd(), session, client, items=items)
            print(aggregate(rows))
        post_results(rows, base, token, session)
        print("per-trip results: on the Review page")
        return 0
    obs = Path(args[0]) if args else Path("backtest.yaml")
    print(summarize(run_backtest(obs, Path.cwd(), session, client)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
