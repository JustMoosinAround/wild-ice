"""Once-a-day job: weather -> ice model -> imagery -> scores -> site data + alert."""
from __future__ import annotations

from dataclasses import replace

import argparse
import calendar
import json
import logging
import os
import sys
import time
from collections.abc import Mapping
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

from wildice import alert, publish, thumbpatch
from wildice.catalog import load_catalog
from wildice.config import Config, load_config
from wildice.icemodel import in_low_sun, run_ice_model
from wildice.groups import stand_ins
from wildice.imagery import PHOTO_WINDOW_DAYS, Budget, CopernicusClient, fetch_imagery, s1_baseline
from wildice.models import (
    ImageryStats, Label, Lake, S1Obs, Score, SourceUnavailable, SurfaceClass,
)
from wildice.prefs import load_prefs
from wildice.cracks import check_cracks
from wildice.explore import came_in, hazards, timeline
from wildice.numbering import apply_numbers
from wildice.photo import lake_area_px, lake_pixel, outline_from_mask, outline_photo
from wildice.hazards import (big_ice_note, lead_note, new_ice_note, ridge_note, slush_note,
                             thaw_note)
from wildice.icelog import fetch_export, merge_reports, reports_from_export
from wildice.snowobs import apply_measured, fetch_observations, latest_measured, match_station
from wildice.patches import apply_patches, texture_by_day
from wildice import forecast as fcst
from wildice.reports import apply_report, ice_run_with_report, ice_with_report, load_reports
from wildice.passes import KEEP_DAYS, PassLog, load_log, log_scenes, save_log, upcoming
from wildice.scenes import PHOTO_SENSORS, Seen, drop_cloudy, drop_cloudy_passes, load_seen, new_sensors, save_seen
from wildice.score import optical_classes, score_lake, valid_ls_classes, valid_s2_classes
from wildice.shortlist import shortlist
from wildice.weather import (
    cell_of, cell_points, fetch_cloud_forecast, fetch_pass_clouds, fetch_snow_forecast, make_session, season_start, update_cache, wet_snow,
)
from wildice.units import inches

log = logging.getLogger(__name__)

TIMEZONE = "America/Anchorage"
OPS_TITLE = "Wild ice job failed"
OPS_MARKER_ENV = "WILDICE_OPS_MARKER"  # file written after a successful ops push
# Unknown too: a dark look still waiting for confirmation is worth a picture.
THUMB_LABELS = (Label.LIKELY_BLACK_ICE, Label.FREEZING, Label.UNKNOWN)
REQUESTS_PER_LAKE = 3  # at most one S2 + one S1 + one Landsat statistics request
_clock = time.monotonic  # replaced in tests
FATAL_CLIENT_STATUS = frozenset({401, 403, 429})  # auth / rate limit: stop the run


def days_left_in_month(run_date: date) -> int:
    """Days remaining in run_date's month, today included."""
    return calendar.monthrange(run_date.year, run_date.month)[1] - run_date.day + 1


def ntfy_session() -> requests.Session:
    """Plain session: no urllib3 retries, so a 5xx after delivery can't double-push."""
    return requests.Session()


def _read_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(obj, fh, ensure_ascii=False, indent=2)
        fh.write("\n")


def _ping_ops(env: Mapping[str, str], body: str, session: requests.Session) -> None:
    topic = env.get("NTFY_TOPIC_OPS")
    if not topic:
        log.warning("ops topic not configured; not sending failure push")
        return
    try:
        alert.send_ntfy(topic, OPS_TITLE, body, None, session)
    except SourceUnavailable as exc:  # message never contains the topic
        log.error("ops push failed: %s", exc)
        return
    marker = env.get(OPS_MARKER_ENV)
    if marker:  # tells the workflow's fallback curl step ops already knows
        try:
            Path(marker).write_text("1\n", encoding="utf-8")
        except OSError as exc:
            log.warning("could not write ops marker: %s", type(exc).__name__)


def _write_stale(site_data: Path, run_date: date) -> None:
    """Keep the previous lakes; mark the page stale since the last good run."""
    prev = _read_json(site_data / "status.json")
    if isinstance(prev, dict) and isinstance(prev.get("lakes"), dict):
        since = prev.get("stale_since") or prev.get("run_date") or run_date.isoformat()
        status = {**prev, "run_date": run_date.isoformat(), "stale_since": since}
    else:
        status = publish.build_status([], {}, frozenset(), frozenset(), {}, run_date,
                                      stale_since=run_date)
    _write_json(site_data / "status.json", status)


S2History = dict[str, dict[date, SurfaceClass]]  # also used for Landsat classes


def _load_s2_history(path: Path, start: date) -> S2History:
    """Per-lake valid camera classes this season; malformed or pre-season entries dropped."""
    raw = _read_json(path)
    out: S2History = {}
    if not isinstance(raw, dict):
        return out
    for lake_id, days in raw.items():
        if not isinstance(days, dict):
            continue
        kept: dict[date, SurfaceClass] = {}
        for day, cls in days.items():
            try:
                d, c = date.fromisoformat(str(day)), SurfaceClass(cls)
            except ValueError:
                continue
            if d >= start:
                kept[d] = c
        if kept:
            out[str(lake_id)] = kept
    return out


TextureHistory = dict[str, dict[date, float]]


def _load_texture_history(path: Path, start: date) -> TextureHistory:
    """Per-lake patchiness readings this season (see patches.py)."""
    raw = _read_json(path)
    out: TextureHistory = {}
    for lake_id, days in (raw.items() if isinstance(raw, dict) else ()):
        kept = {}
        for day, v in (days.items() if isinstance(days, dict) else ()):
            try:
                d, val = date.fromisoformat(str(day)), float(v)
            except (TypeError, ValueError):
                continue
            if d >= start:
                kept[d] = val
        if kept:
            out[str(lake_id)] = kept
    return out


def _save_texture_history(path: Path, history: TextureHistory) -> None:
    _write_json(path, {k: {d.isoformat(): round(v[d], 5) for d in sorted(v)}
                       for k, v in sorted(history.items()) if v})


def _save_s2_history(path: Path, history: S2History) -> None:
    _write_json(path, {lake_id: {d.isoformat(): str(days[d]) for d in sorted(days)}
                       for lake_id, days in sorted(history.items()) if days})


S1History = dict[str, dict[date, float]]


def _load_s1_history(path: Path, start: date) -> S1History:
    """Per-lake radar readings (VV dB) this season, kept for days with no new pass."""
    raw = _read_json(path)
    out: S1History = {}
    if not isinstance(raw, dict):
        return out
    for lake_id, days in raw.items():
        if not isinstance(days, dict):
            continue
        kept: dict[date, float] = {}
        for day, db in days.items():
            try:
                d, v = date.fromisoformat(str(day)), float(db)
            except (TypeError, ValueError):
                continue
            if d >= start:
                kept[d] = v
        if kept:
            out[str(lake_id)] = kept
    return out


def _save_s1_history(path: Path, history: S1History) -> None:
    _write_json(path, {lake_id: {d.isoformat(): days[d] for d in sorted(days)}
                       for lake_id, days in sorted(history.items()) if days})


def _is_login_failure(exc: SourceUnavailable) -> bool:
    return exc.status in FATAL_CLIENT_STATUS or "token:" in str(exc)


def _load_last_checked(path: Path, start: date) -> dict[str, date]:
    """When each lake last got a satellite request this season."""
    raw = _read_json(path)
    out: dict[str, date] = {}
    if isinstance(raw, dict):
        for lake_id, day in raw.items():
            try:
                d = date.fromisoformat(str(day))
            except ValueError:
                continue
            if d >= start:
                out[str(lake_id)] = d
    return out


def _save_last_checked(path: Path, checked: dict[str, date]) -> None:
    _write_json(path, {k: checked[k].isoformat() for k in sorted(checked)})


def _make_client(env: Mapping[str, str], session: requests.Session,
                 budget: Budget) -> CopernicusClient | None:
    cid, secret = env.get("CDSE_CLIENT_ID"), env.get("CDSE_CLIENT_SECRET")
    if not cid or not secret:
        log.warning("Copernicus credentials not set; labels from weather only")
        return None
    return CopernicusClient(cid, secret, session, budget=budget)


def _new_scenes(client, lake_list: list[Lake], seen: Seen, run_date: date, cfg: Config,
                env: Mapping[str, str], ntfy: requests.Session,
                session: requests.Session | None = None, pass_log: PassLog | None = None) -> Seen:
    """Lakes under a scene newer than their last request; {} if the catalog is down.
    Every scene, cloudy or not, goes in `pass_log` for the next-pass forecast."""
    start = run_date - timedelta(days=cfg.imagery.lookback_days)
    try:
        area = cfg.statewide_bbox or cfg.region.bbox
        scenes = client.scenes(area, start, run_date)
        # Lakes outside that (config extra_lakes): a small box around each.
        s, w, n, e = area
        for lake in lake_list:
            if lake.id in cfg.extra_lakes and not (s <= lake.lat <= n and w <= lake.lon <= e):
                scenes += client.scenes((lake.lat - 0.05, lake.lon - 0.1, lake.lat + 0.05, lake.lon + 0.1),
                                        start, run_date)
        # A scene that covers both comes back twice: keep one.
        scenes = list({(sc.sensor, sc.time, sc.footprint.bounds): sc for sc in scenes}.values())
    except SourceUnavailable as exc:
        if _is_login_failure(exc):
            raise
        log.error("scene catalog failed: %s; satellite skipped today", exc)
        _ping_ops(env, "copernicus catalog unavailable; weather-only labels today", ntfy)
        return {}
    if pass_log is not None:
        log_scenes(pass_log, lake_list, scenes)
    scenes, cloudy = drop_cloudy(scenes, cfg.imagery.max_scene_cloud_pct)
    wanted = new_sensors(lake_list, scenes, seen)
    if not cfg.imagery.radar:
        # Radar off (config): photos only, and only through a clear sky.
        wanted = {k: v for k, v in ((k, {s: t for s, t in v.items() if s != "s1"}) for k, v in wanted.items()) if v}
    log.info("scene catalog: %d scenes kept, %d photo scenes skipped as %.0f%%+ cloud, "
             "%d lakes with something new", len(scenes), cloudy,
             cfg.imagery.max_scene_cloud_pct, len(wanted))
    if session is not None and wanted:
        # Was the sky over each lake clear when the new pass came? (weather model, free)
        by_id = {l.id: l for l in lake_list}
        lakes_wanted = [by_id[i] for i in wanted if i in by_id]
        try:
            clouds = fetch_pass_clouds(sorted({cell_of(l.lat, l.lon) for l in lakes_wanted}),
                                       cell_points(lakes_wanted), session)
        except SourceUnavailable as exc:
            if cfg.imagery.clear_needs_figure:
                log.warning("pass cloud check failed (%s); no clear sky confirmed, no photos today", exc)
                return {k: v for k, v in ((k, {s: t for s, t in v.items() if s not in PHOTO_SENSORS})
                                          for k, v in wanted.items()) if v}
            log.warning("pass cloud check failed (%s); taking every new pass today", exc)
            return wanted
        before = len(wanted)
        wanted, dropped = drop_cloudy_passes(wanted, {l.id: cell_of(l.lat, l.lon) for l in lakes_wanted},
                                             clouds, cfg.imagery.max_pass_cloud_pct,
                                             cfg.imagery.clear_needs_figure)
        log.info("pass clouds: %d photo passes skipped as %.0f%%+ cloud over the lake; "
                 "%d of %d lakes still have something new", dropped, cfg.imagery.max_pass_cloud_pct,
                 len(wanted), before)
    return wanted


def _snow_forecast(lake_list: list[Lake], session: requests.Session) -> dict:
    """New snow (cm) forecast over the next 48 hours per weather cell, for the "Snow
    coming" warning. Empty when the weather service is down: no warnings, nothing else lost."""
    try:
        return fetch_snow_forecast(sorted({cell_of(l.lat, l.lon) for l in lake_list}), cell_points(lake_list),
                                   session, datetime.now(timezone.utc))
    except Exception as exc:  # the warning is extra; never fail the run over it
        log.warning("snow forecast failed (%s); no snow warnings today", exc)
        return {}


def _pass_forecast_clouds(lake_list: list[Lake], passes: dict, session: requests.Session) -> dict:
    """Forecast cloud cover for the cells of lakes with a photo pass coming; {} if the
    weather service is down (the passes still show, without a cloud figure)."""
    lakes = [l for l in lake_list if any(s in PHOTO_SENSORS for s, _ in passes.get(l.id, []))]
    if not lakes:
        return {}
    try:
        return fetch_cloud_forecast(sorted({cell_of(l.lat, l.lon) for l in lakes}), cell_points(lakes), session)
    except SourceUnavailable as exc:
        log.warning("pass cloud forecast failed (%s); passes shown without clouds", exc)
        return {}


def _forecasts(lake_list: list[Lake], lake_wx: Mapping[str, list], scores: Mapping[str, Score],
               s2_history: Mapping, ls_history: Mapping, reports: Mapping, first: frozenset[str],
               skip: frozenset[str], run_date: date, cfg: Config,
               session: requests.Session) -> dict[str, fcst.LakeForecast]:
    """Forward forecasts (wildice/forecast.py) per lake: the ice model carried on from
    today on the 16-day forecast, and on the ensemble for odds. {} for any lake the
    weather service left out; never fails the run (the forecast is extra)."""
    fc_cfg = cfg.forecast
    if not fc_cfg.enabled:
        return {}
    lakes = [l for l in lake_list if l.id in scores and l.id not in skip
             and l.kind not in ("marsh", "river")]
    if not lakes:
        return {}
    points = cell_points(lakes)
    try:
        det = fcst.prepare_weather(fcst.fetch_forecast(
            list(points), points, run_date, session, fc_cfg.days, cfg.weather.batch_pause_s), cfg)
    except SourceUnavailable as exc:
        log.warning("weather forecast failed (%s); no ice forecast today", exc)
        return {}
    ens_points: dict = {}
    members: list = []
    if fc_cfg.ensemble:
        ens_points = fcst.ensemble_points(lakes, fc_cfg.ensemble_deg, fc_cfg.ensemble_max_points, first)
        try:
            members = fcst.fetch_ensemble(list(ens_points.values()), run_date, session,
                                          fc_cfg.ensemble_model, fc_cfg.ensemble_days,
                                          cfg.weather.batch_pause_s)
            members = [[fcst.prepare_weather({0: m}, cfg)[0] for m in point] for point in members]
        except SourceUnavailable as exc:
            log.warning("ensemble forecast failed (%s); no odds today", exc)
            ens_points, members = {}, []
    by_key = dict(zip(ens_points, members))
    shifted: dict[tuple, list] = {}  # (point, cell) -> members moved to that cell
    out: dict[str, fcst.LakeForecast] = {}
    for lake in lakes:
        cell = cell_of(lake.lat, lake.lon)
        days = det.get(cell, [])
        key = fcst.nearest_point(lake, ens_points, fc_cfg.ensemble_max_km) if ens_points else None
        mem: list = []
        if key is not None and by_key.get(key):
            if (key, cell) not in shifted:
                shifted[(key, cell)] = fcst.downscale(by_key[key], days)
            mem = shifted[(key, cell)]
        if not days and not mem:
            continue
        hist = optical_classes(s2_history.get(lake.id), ls_history.get(lake.id))
        run = ice_run_with_report(lake_wx[lake.id], cfg, hist, lake.area_acres,
                                  reports.get(lake.id), lake.depth_m)
        out[lake.id] = fcst.forecast_lake(run, scores[lake.id].label.value, lake_wx[lake.id],
                                          days, mem, lake, cfg)
    log.info("ice forecast for %d lake(s), %d with ensemble odds (%d point(s))", len(out),
             sum(1 for f in out.values() if f.ens), len(by_key))
    return out


def _fc_series(fc: fcst.LakeForecast | None) -> dict:
    if fc is None:
        return {}
    out = {}
    if fc.det:
        out["forecast"] = fcst.det_series(fc.det, fc.det_weather)
    if fc.ens:
        out["odds"] = fc.ens
    return out


def _pick(ranked: list[str], wanted: Seen, allowance: int) -> list[str]:
    """Best-ranked lakes with a new scene, until today's request allowance is used."""
    ids: list[str] = []
    cost = 0
    for lake_id in ranked:
        if lake_id not in wanted:
            continue
        n = len(wanted[lake_id])
        if cost + n > allowance:
            break
        ids.append(lake_id)
        cost += n
    return ids


def _with_saved_radar(img: ImageryStats | None, saved: dict[date, float],
                      window_start: date, run_date: date, ice, lake_id: str,
                      baselines: dict) -> ImageryStats | None:
    """Today's numbers, plus radar readings from earlier passes still in the window."""
    s1 = {o.day: o for o in (img.s1 if img else ())}
    for day, db in saved.items():
        if window_start <= day <= run_date and day not in s1:
            s1[day] = S1Obs(day, db)
    if img is None and not s1:
        return None
    key = f"{lake_id}:{ice.freeze_up.isoformat()}" if ice.freeze_up else None
    baseline = img.s1_baseline_db if img else (baselines.get(key) if key else None)
    return ImageryStats(s2=img.s2 if img else (),
                        s1=tuple(s1[d] for d in sorted(s1)),
                        s1_baseline_db=baseline)


def _imagery(client, lakes: dict[str, Lake], ids: list[str], ice0: dict, run_date: date,
             cfg: Config, budget: Budget, baselines: dict,
             checked: dict[str, date], wanted: Seen, seen: Seen) -> dict[str, ImageryStats]:
    """Request numbers for `ids`, asking each lake only for the sensors in `wanted`."""
    out: dict[str, ImageryStats] = {}
    limit_s = cfg.imagery.max_minutes_per_run * 60
    started = _clock()
    for done, lake_id in enumerate(ids):
        if _clock() - started > limit_s:
            # Stop so the run can save and publish; unchecked lakes go first tomorrow.
            log.info("imagery time limit reached; %d shortlisted lakes left for tomorrow",
                     len(ids) - done)
            break
        lake = lakes[lake_id]
        freeze_up = ice0[lake_id].freeze_up
        sensors = set(wanted[lake_id])
        key = f"{lake_id}:{freeze_up.isoformat()}" if freeze_up else None
        need_baseline = "s1" in sensors and key is not None and key not in baselines
        if budget.remaining() < len(sensors) + int(need_baseline):
            log.info("request budget exhausted; %d shortlisted lakes skipped",
                     len(ids) - done)
            break
        checked[lake_id] = run_date  # attempted, even if a lake-specific error follows
        # Attempted counts as seen: a lake that errors waits for the next new scene.
        seen.setdefault(lake_id, {}).update(wanted[lake_id])
        t0 = _clock()
        try:
            if need_baseline:
                baselines[key] = s1_baseline(client, lake, freeze_up)
            out[lake_id] = fetch_imagery(client, lake, run_date, cfg,
                                         baselines.get(key) if key else None, sensors)
        except SourceUnavailable as exc:
            if not _lake_specific(exc):
                raise
            log.warning("imagery for %s skipped: HTTP %s", lake_id, exc.status)
        log.info("imagery for %s took %.0f s (%.0f acres)", lake_id, _clock() - t0,
                 lake.area_acres)
    if ids:
        log.info("imaged %d lakes in %.1f min", len(checked_today(checked, run_date)),
                 (_clock() - started) / 60)
    return out


def checked_today(checked: dict[str, date], run_date: date) -> list[str]:
    return [k for k, v in checked.items() if v == run_date]


def _lake_specific(exc: SourceUnavailable) -> bool:
    """A 4xx about this lake's request (bad geometry etc.), not auth or rate limiting."""
    return (exc.status is not None and 400 <= exc.status < 500
            and exc.status not in FATAL_CLIENT_STATUS)


def _note_patch(lake_id: str, day: date, png: bytes, thumbs_dir: Path,
                patches: dict) -> None:
    """Record the thumbnail's grey/black zones; keep a shaded copy when it is patchy."""
    patch_path = thumbs_dir / f"{lake_id}-patch.png"
    try:
        info = thumbpatch.analyze(png)
        if info and info["mixed"]:
            patch_path.write_bytes(thumbpatch.overlay(png))
        elif patch_path.exists():
            patch_path.unlink()
    except (OSError, ValueError) as exc:  # cosmetic: keep the run going
        log.warning("patch check for %s failed: %s", lake_id, exc)
        return
    patches[lake_id] = {"day": day.isoformat(), **(info or {"mixed": False})}


def _thumbnails(client, lakes: dict[str, Lake], scores: dict[str, Score], prev: dict | None,
                thumbs_dir: Path, budget: Budget, patches: dict, run_date: date | None = None) -> None:
    prev_lakes = prev.get("lakes", {}) if isinstance(prev, dict) else {}
    for lake_id, sc in scores.items():
        lake = lakes[lake_id]
        if sc.label not in THUMB_LABELS or sc.last_clear_day is None or lake.interior is None:
            continue
        path = thumbs_dir / f"{lake_id}.png"
        prev_day = (prev_lakes.get(lake_id) or {}).get("last_clear_day")
        if prev_day == sc.last_clear_day.isoformat() and path.exists():
            if (patches.get(lake_id) or {}).get("day") != prev_day:  # saved before patches
                _note_patch(lake_id, sc.last_clear_day, path.read_bytes(), thumbs_dir, patches)
            continue
        if budget.remaining() < 1:
            log.info("request budget exhausted; skipping thumbnails")
            return
        try:
            png = client.truecolor_png(lake.interior, sc.last_clear_day, sc.last_clear_sensor)
        except SourceUnavailable as exc:  # cosmetic: keep the run going
            log.warning("thumbnail for %s failed: %s", lake_id, exc)
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(png)
        _note_patch(lake_id, sc.last_clear_day, png, thumbs_dir, patches)
    _photos(client, lakes, scores, prev_lakes, thumbs_dir, budget, run_date)


def _outlined(client, lake: Lake, png: bytes, shore_dir: Path, day: date, budget: Budget) -> bytes:
    """The photo with the lake's shoreline: traced from its summer water (fetched once,
    kept in state/shore/), or the catalog outline when that shows no water there."""
    mask_path = shore_dir / f"{lake.id}.png"
    if not mask_path.exists() and budget.remaining() > 0:
        summer = day.year if day.month >= 9 else day.year - 1
        try:
            mask_path.parent.mkdir(parents=True, exist_ok=True)
            mask_path.write_bytes(client.summer_water_png(lake.interior, summer))
        except SourceUnavailable as exc:
            log.warning("summer shoreline for %s failed: %s", lake.id, exc)
    try:
        if mask_path.exists():
            from PIL import Image
            import io as _io
            w, h = Image.open(_io.BytesIO(png)).size
            out = outline_from_mask(png, mask_path.read_bytes(), lake_pixel(lake.interior, w, h),
                                    lake_area_px(lake.interior, w, h))
            if out is not None:
                return out
        return outline_photo(png, lake.interior)
    except (OSError, ValueError) as exc:  # not an image: keep it as it came
        log.warning("outline for %s failed: %s", lake.id, exc)
        return png


PHOTO_BACKFILL = 150  # lakes without a photo yet that get one per run (the p2 switch refetches all)
# Lake photos are saved as JPEG: about a tenth of the PNG size. As PNGs the 960 or so photos
# made the published site 750 MB, and GitHub Pages often timed out deploying it.
PHOTO_JPEG_QUALITY = 85


def _save_photo(path: Path, png: bytes) -> bool:
    """Save a lake photo (PNG bytes from the source) as a JPEG at path."""
    try:
        from PIL import Image
        import io as _io
        im = Image.open(_io.BytesIO(png)).convert("RGB")
    except (OSError, ValueError) as exc:  # not an image: skip it, keep the run going
        log.warning("photo %s not saved: %s", path.name, exc)
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, "JPEG", quality=PHOTO_JPEG_QUALITY, optimize=True, progressive=True)
    return True


def _photos_to_jpeg(thumbs_dir: Path) -> None:
    """One-time switch: turn lake photos saved as PNG (<lake>-p6.png) into JPEGs."""
    for old in sorted(thumbs_dir.glob("*-p6.png")):
        new = old.with_suffix(".jpg")
        if new.exists() or _save_photo(new, old.read_bytes()):
            old.unlink()


MARSH_REPORT_DAYS = 14
_MARSH_LABEL = {"skated": Label.LIKELY_BLACK_ICE, "rough": Label.ROUGH_ICE,
                "snow": Label.SNOW_COVERED, "water": Label.OPEN_WATER}


def marsh_score(sc: Score, rep, run_date: date) -> Score:
    """A marsh (skate area): the lake ice model and satellite don't fit a marsh, so its
    label is the newest skater report of the last two weeks, or unknown."""
    if rep is not None and (run_date - rep.day).days <= MARSH_REPORT_DAYS and rep.rating in _MARSH_LABEL:
        label = _MARSH_LABEL[rep.rating]
        if rep.rating == "skated" and rep.grade and rep.grade[0] in "DF":
            label = Label.ROUGH_ICE
        why = f"marsh: skater report {rep.day:%b} {rep.day.day}"
        said = (f"The newest skater report, {rep.day:%b} {rep.day.day}, sets the color: a marsh has"
                " no ice model or satellite reading.")
    else:
        label, why = Label.UNKNOWN, "marsh: no skater report in the last two weeks (no ice model for marshes)"
        said = "No skater report in the last two weeks, and a marsh has no ice model or satellite reading."
    return replace(sc, label=label, reason=why, why=(said,))


RECENT_PHOTO_DAYS = 30  # lakes with no clear day since freeze-up: clearest look in the last month
RECENT_PHOTO_REFRESH_DAYS = 28  # ...refetched every 4 weeks, to spare the request budget


def _photo_key(sc: Score, run_date: date | None) -> tuple[str, date, int] | None:
    """(what the photo shows, day, window): the lake's clear day, or, without one, the
    clearest look of the past month, refreshed every 4 weeks."""
    if sc.last_clear_day is not None:
        return sc.last_clear_day.isoformat(), sc.last_clear_day, PHOTO_WINDOW_DAYS
    if run_date is None:
        return None
    period = run_date.toordinal() // RECENT_PHOTO_REFRESH_DAYS  # same key for 4 weeks
    return f"recent-{period}", run_date, RECENT_PHOTO_DAYS


SAT_KEEP = 6  # dated clear-day satellite pictures kept per lake (site/data/sat/<lake>/<day>.jpg)


def keep_satellite(sat_dir: Path, lake_id: str, key: str, png: bytes) -> None:
    """Keep a dated JPEG of a lake's clear-day satellite picture, newest SAT_KEEP only.
    Pictures from the 'clearest look this month' fallback are not good imagery: skipped."""
    if key.startswith("recent"):
        return
    out = sat_dir / lake_id / f"{key}.jpg"
    if out.exists():
        return
    try:
        from PIL import Image
        import io as _io
        im = Image.open(_io.BytesIO(png)).convert("RGB")
    except (OSError, ValueError):
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out, "JPEG", quality=78, optimize=True)
    for old in sorted(out.parent.glob("*.jpg"))[:-SAT_KEEP]:
        old.unlink()


def _photos(client, lakes: dict[str, Lake], scores: dict[str, Score], prev_lakes: dict,
            thumbs_dir: Path, budget: Budget, run_date: date | None = None) -> None:
    """The uncut photo of every lake (what people see on cards and lake pages): fetched
    when its clear day changes, every 4 weeks for lakes without one; not for open water."""
    keys_path = thumbs_dir.parent.parent.parent / "state" / "photo_keys.json"
    _photos_to_jpeg(thumbs_dir)  # before the checks below, so old photos aren't fetched again
    try:
        keys = json.loads(keys_path.read_text(encoding="utf-8"))
        keys = keys if isinstance(keys, dict) else {}
    except (OSError, ValueError):
        keys = {}
    backfill = 0
    try:
        for lake_id, sc in scores.items():
            lake = lakes[lake_id]
            pk = _photo_key(sc, run_date)
            # Open water gets a picture of each clear pass too (people judge the ice from it),
            # but not the monthly cloudy fallback: that's most lakes before freeze-up.
            if lake.interior is None or pk is None or (sc.label == Label.OPEN_WATER and sc.last_clear_day is None):
                continue
            key, day, window = pk
            path = thumbs_dir / f"{lake_id}-p6.jpg"  # p6: summer shoreline, checked against the mapped size
            prev_day = (prev_lakes.get(lake_id) or {}).get("last_clear_day")
            if path.exists() and (keys.get(lake_id) == key or (lake_id not in keys and prev_day == key)):
                keys[lake_id] = key
                keep_satellite(thumbs_dir.parent / "sat", lake_id, key, path.read_bytes())  # backfill
                continue
            if not path.exists():
                backfill += 1
                if backfill > PHOTO_BACKFILL:
                    continue
            if budget.remaining() < 1:
                return
            try:
                png = client.lake_photo_png(lake.interior, day, sc.last_clear_sensor, window_days=window)
            except SourceUnavailable as exc:  # cosmetic: keep the run going
                log.warning("photo for %s failed: %s", lake_id, exc)
                return
            png = _outlined(client, lake, png, keys_path.parent / "shore", day, budget)
            if not _save_photo(path, png):
                continue
            keys[lake_id] = key
            keep_satellite(thumbs_dir.parent / "sat", lake_id, key, png)
    finally:
        keys_path.parent.mkdir(parents=True, exist_ok=True)
        keys_path.write_text(json.dumps(keys, indent=0, sort_keys=True) + "\n", encoding="utf-8")


def _explore(scores: dict[str, Score], explore_in: dict[str, tuple], history: dict,
             export, run_date: date) -> dict[str, dict]:
    """Per-lake Explore fields: when it came in, last report, newest featured photo,
    and the what-we-know timeline."""
    featured: dict[str, dict] = {}
    for p in (export.featured if export else []):
        cur = featured.get(p.get("lake_id"))
        if cur is None or str(p.get("created_at")) > str(cur.get("created_at")):
            featured[p.get("lake_id")] = p
    out = {}
    for lake_id, sc in scores.items():
        rep, classes, snow_ev, reset, hz = explore_in.get(lake_id, (None, {}, None, None, []))
        out[lake_id] = {
            "came_in": (lambda d: d.isoformat() if d else None)(
                came_in(history.get(lake_id, []), str(sc.label), run_date)),
            "last_report": ({"day": rep.day.isoformat(), "rating": rep.rating, "grade": rep.grade}
                            if rep else None),
            "featured_photo": (featured.get(lake_id) or {}).get("public_id"),
            "featured_day": (str((featured.get(lake_id) or {}).get("created_at") or "")[:10] or None),
            "timeline": timeline(rep, classes or {}, snow_ev, reset),
            "hazards": hz,
        }
    return out


def _run(run_date: date, root: Path, env: Mapping[str, str], session: requests.Session,
         client, ntfy: requests.Session) -> int:
    root = Path(root)
    site_data = root / "site" / "data"
    state = root / "state"
    cfg = load_config(root / "config.yaml")
    # Unnamed lakes get "Place N" names (wildice/numbering.py), saved so they never change.
    lake_list = apply_numbers(load_catalog(site_data / "lakes.geojson"), state / "lake_numbers.json")
    lake_list = [lake for lake in lake_list if lake.id not in cfg.private_lakes]
    lakes = {lake.id: lake for lake in lake_list}
    reports = load_reports(root / "ratings", run_date, season_start(run_date, cfg))
    # Ice Log (friends' and owner's reports, pins, review count) from the worker, if set up.
    export = None
    if env.get("ICELOG_URL") and env.get("ICELOG_TOKEN"):
        export = fetch_export(env["ICELOG_URL"], env["ICELOG_TOKEN"],
                              season_start(run_date, cfg), session)
    if export is not None:
        logged = reports_from_export(export.reports, lakes, run_date,
                                     season_start(run_date, cfg), cfg)
        reports = merge_reports(reports, logged)
        log.info("ice log: %d report(s) on %d lake(s), %d comment(s) and %d photo(s) waiting",
                 len(export.reports), len(logged), export.pending_comments,
                 export.pending_photos)
    pinned, hidden = load_prefs(cfg, root / "prefs", export.prefs if export else (),
                                export.owner_saved if export else ())
    # No satellite checks or alerts for lakes where skating isn't allowed.
    skip = hidden | frozenset(cfg.no_skating)
    pending = (export.pending_comments, export.pending_photos) if export else (0, 0)
    # Remote lakes near each other share one satellite check (wildice/groups.py).
    keep = frozenset(pinned) | frozenset(reports) | frozenset(
        l.id for l in lake_list if l.name in cfg.include_lakes)
    stand_in = stand_ins(lake_list, cfg.stand_in_radius_mi, cfg.stand_in_max_acres,
                         cfg.stand_in_min_road_mi, keep)
    if stand_in:
        log.info("stand-ins: %d lake(s) borrow the satellite look of %d", len(stand_in),
                 len(set(stand_in.values())))
    budget = Budget(state / "usage.json", cfg.imagery.monthly_request_budget,
                    today=lambda: run_date)
    baselines_path = state / "baselines.json"
    baselines = _read_json(baselines_path)
    baselines = baselines if isinstance(baselines, dict) else {}
    prev_status = _read_json(site_data / "status.json")
    s2_history_path = state / "s2_history.json"
    s2_history = _load_s2_history(s2_history_path, season_start(run_date, cfg))
    ls_history_path = state / "ls_history.json"
    ls_history = _load_s2_history(ls_history_path, season_start(run_date, cfg))
    texture_path = state / "texture_history.json"
    texture_history = _load_texture_history(texture_path, season_start(run_date, cfg))
    patches_path = state / "patch_thumbs.json"
    patches = _read_json(patches_path)
    patches = patches if isinstance(patches, dict) else {}
    last_checked_path = state / "last_checked.json"
    last_checked = _load_last_checked(last_checked_path, season_start(run_date, cfg))
    seen_path = state / "seen_scenes.json"
    seen = load_seen(seen_path, season_start(run_date, cfg))
    pass_log_path = state / "pass_log.json"
    pass_since = run_date - timedelta(days=KEEP_DAYS)
    pass_log = load_log(pass_log_path, pass_since)
    s1_history_path = state / "s1_history.json"
    s1_history = _load_s1_history(s1_history_path, season_start(run_date, cfg))

    try:
        wx = update_cache(state / "weather", cell_points(lake_list), run_date, cfg, session)
        wx = {c: wet_snow(days, cfg.snow.wet_snow_max_c, cfg.snow.wet_snow_cm_per_mm)
              for c, days in wx.items()}
        # Measured new snow (SNOTEL, CoCoRaHS) replaces the weather model's where a lake
        # has a station close enough; every later step reads lake_wx.
        stations, measured = fetch_observations(session, season_start(run_date, cfg), run_date, cfg)
        station_of = {lake.id: match_station(lake, stations, cfg) for lake in lake_list}
        lake_wx = {}
        for lake in lake_list:
            days = wx[cell_of(lake.lat, lake.lon)]
            st = station_of[lake.id]
            lake_wx[lake.id] = apply_measured(days, measured.get(st.id, {})) if st else days
        log.info("snow stations: %d, used by %d lake(s)", len(stations),
                 sum(1 for v in station_of.values() if v))
        # earlier clearings this season count before today's imagery is in
        traces: dict[str, list] = {lake.id: [] for lake in lake_list}
        ice0 = {lake.id: ice_with_report(lake_wx[lake.id], cfg,
                                         optical_classes(s2_history.get(lake.id),
                                                         ls_history.get(lake.id)),
                                         lake.area_acres,
                                         reports.get(lake.id), traces[lake.id],
                                         lake.depth_m)
                for lake in lake_list}

        if client is None:
            client = _make_client(env, session, budget)
        # spread what is left of the monthly budget evenly over the rest of the month
        allowance = min(budget.remaining() // days_left_in_month(run_date),
                        cfg.imagery.max_lakes_per_day * REQUESTS_PER_LAKE)
        own_check = [l for l in lake_list if l.id not in stand_in]
        ranked = (shortlist(own_check, ice0, pinned, cfg,
                            remaining_requests=REQUESTS_PER_LAKE * len(own_check),
                            hidden=skip, last_checked=last_checked)
                  if client is not None and allowance > 0 else [])
        # no lake worth a request today: don't spend one on the catalog either
        wanted = (_new_scenes(client, lake_list, seen, run_date, cfg, env, ntfy, session, pass_log)
                  if ranked else {})
        save_log(pass_log_path, pass_log, pass_since)
        ids = _pick(ranked, wanted, allowance)
        imagery = _imagery(client, lakes, ids, ice0, run_date, cfg, budget, baselines,
                           last_checked, wanted, seen)
        _save_last_checked(last_checked_path, last_checked)
        save_seen(seen_path, seen)
        for lake_id, img in imagery.items():
            for obs in img.s1:
                s1_history.setdefault(lake_id, {})[obs.day] = obs.vv_db
        _save_s1_history(s1_history_path, s1_history)
        for lake_id, img in imagery.items():
            today = valid_s2_classes(img, cfg)
            if today:
                s2_history[lake_id] = {**s2_history.get(lake_id, {}), **today}
        # Crack network (thin white lines) on today's look = bare ice, even if grey.
        crack_path = state / "crack_checks.json"
        crack_checks = _read_json(crack_path)
        crack_checks = ({k: v for k, v in crack_checks.items() if isinstance(v, dict)}
                        if isinstance(crack_checks, dict) else {})
        start = season_start(run_date, cfg).isoformat()
        crack_checks = {k: {d: f for d, f in v.items() if d >= start}
                        for k, v in crack_checks.items()}
        if client is not None:
            cracked = check_cracks(client, lakes, imagery, ice0, s2_history, crack_checks,
                                   cfg, budget)
            if cracked:
                log.info("crack network on %d lake(s)", len(cracked))
        _write_json(crack_path, crack_checks)
        _save_s2_history(s2_history_path, s2_history)
        for lake_id, img in imagery.items():
            today = valid_ls_classes(img, cfg)
            if today:
                ls_history[lake_id] = {**ls_history.get(lake_id, {}), **today}
        _save_s2_history(ls_history_path, ls_history)

        scores: dict[str, Score] = {}
        explore_in: dict[str, tuple] = {}
        window_start = run_date - timedelta(days=cfg.imagery.lookback_days)
        for lake in lake_list:
            # A stand-in member scores with its stand-in's satellite look but keeps its
            # own ice model (ice0: the borrowed look never feeds the model).
            src = stand_in.get(lake.id, lake.id)
            hist = optical_classes(s2_history.get(src), ls_history.get(src))
            rep = reports.get(lake.id)
            ice = (ice_with_report(lake_wx[lake.id], cfg, hist, lake.area_acres,
                                   rep, depth_m=lake.depth_m)
                   if lake.id in imagery else ice0[lake.id])
            img = _with_saved_radar(imagery.get(src), s1_history.get(src, {}),
                                    window_start, run_date, ice, src, baselines)
            sc = score_lake(lake, ice, img, run_date, cfg, s2_history=s2_history.get(src),
                            ls_history=ls_history.get(src))
            if src != lake.id:
                sc = replace(sc, reason=f"{sc.reason}; satellite via {publish.display_name(lakes[src])}")
            days = lake_wx[lake.id]
            tex = (texture_by_day(texture_history.get(lake.id), imagery.get(lake.id), cfg)
                   if src == lake.id else {})
            if tex:
                texture_history[lake.id] = tex
            # a crack network brightens the same percentiles as grey-and-black patches
            cracked_days = {d for d, c in s2_history.get(lake.id, {}).items()
                            if c is SurfaceClass.CRACKED}
            sc = apply_patches(sc, {d: v for d, v in tex.items() if d not in cracked_days},
                               days, run_date, cfg)
            sc = apply_report(sc, rep, ice, hist, run_date, cfg)
            st = station_of[lake.id]
            hit = latest_measured(measured.get(st.id, {}), run_date, cfg.snowobs.note_days) if st else None
            snow_note = (f"measured {inches(hit[1])} new snow at {st.name} ({st.source}), "
                         f"{hit[0]:%b} {hit[0].day}") if hit else None
            kinds = [("thaw", thaw_note(lake, days, ice, run_date, cfg)),
                     ("new_ice", new_ice_note(ice, run_date, cfg)), ("slush", slush_note(ice, cfg)),
                     ("lead", lead_note(lake, days, ice, run_date, cfg)),
                     ("ridge", ridge_note(lake, days, ice, run_date, cfg)),
                     ("big_ice", big_ice_note(lake, days, ice, run_date, cfg))]
            notes = [n for n in (snow_note, *(t for _, t in kinds)) if n]
            scores[lake.id] = (replace(sc, reason="; ".join([sc.reason, *notes]))
                               if notes else sc)
            snow_ev = (hit[0], hit[1], st.name) if hit else None
            explore_in[lake.id] = (rep, hist, snow_ev, ice.last_reset, hazards(kinds))
            if lake.kind in ("marsh", "river"):
                scores[lake.id] = marsh_score(scores[lake.id], rep, run_date)
        _save_texture_history(texture_path, texture_history)

        if client is not None:
            # stand-in members get no satellite pictures of their own (their outline shows)
            _thumbnails(client, lakes, {k: v for k, v in scores.items() if k not in stand_in},
                        prev_status, site_data / "thumbs", budget,
                        patches, run_date)
        _write_json(patches_path, patches)
    except SourceUnavailable as exc:
        # The detail names the source and the error (status, URL, OAuth reason); it never
        # contains secrets: credentials travel in request bodies, and ntfy errors are
        # reduced to type and status before they get here.
        log.error("data source failed: %s", exc)
        _write_stale(site_data, run_date)
        _ping_ops(env, f"{exc.source} unavailable", ntfy)
        return 1
    finally:
        log.info("imagery requests used %d/%d this month", budget.used, budget.limit)
        budget.save()
        _write_json(baselines_path, baselines)

    # Load before writing, and drop today's entry, so a same-day rerun matches the first run.
    history = {k: [h for h in v if h["day"] != run_date.isoformat()]
               for k, v in publish.load_history(site_data / "history", run_date).items()}
    # Watched lakes are the owner's own (My lakes): nothing is starred publicly.
    status = publish.build_status(lake_list, scores, frozenset(), hidden, history, run_date,
                                  stale_since=None,
                                  explore=_explore(scores, explore_in, history, export, run_date),
                                  no_skating=cfg.no_skating)
    for member, lead in stand_in.items():
        if member in status["lakes"] and lead in status["lakes"]:
            status["lakes"][member]["via"] = {"id": lead, "name": status["lakes"][lead]["name"]}
    for lake_id, entry in status["lakes"].items():
        p = patches.get(lake_id) or {}
        if p.get("mixed") and p.get("day") == entry.get("last_clear_day"):
            entry["patch_thumb"] = f"thumbs/{lake_id}-patch.png"
            entry["patch_low_sun"] = in_low_sun(date.fromisoformat(p["day"]), cfg)
    permits_path = state / "land_permits.json"  # written monthly by wildice/access.py
    if permits_path.exists():
        owners = json.loads(permits_path.read_text(encoding="utf-8"))
        for lake_id, entries in publish.land_permits(owners, cfg.land_permits).items():
            if lake_id in status["lakes"]:
                status["lakes"][lake_id]["land_permits"] = entries
    status["pass_forecast_public"] = cfg.site.pass_forecast_public
    _photos_to_jpeg(site_data / "thumbs")
    status["snow_warn_cm"] = cfg.snow.warn_cm
    snow_soon = _snow_forecast(lake_list, session)
    for lake in lake_list:
        cm = snow_soon.get(cell_of(lake.lat, lake.lon))
        if lake.id in status["lakes"] and cm is not None:
            status["lakes"][lake.id]["snow_48h_cm"] = cm
    try:
        forecasts = _forecasts(lake_list, lake_wx, scores, s2_history, ls_history, reports,
                               frozenset(pinned) | frozenset(reports), skip, run_date, cfg, session)
    except Exception as exc:  # the forecast is extra; never fail the run over it
        log.warning("ice forecast failed (%s: %s); none today", type(exc).__name__, exc)
        forecasts = {}
    for lake_id, fc in forecasts.items():
        if fc.summary and lake_id in status["lakes"]:
            status["lakes"][lake_id]["fc"] = fc.summary
    status["ice_forecast_public"] = cfg.site.ice_forecast_public
    if forecasts:
        fcst.save_log(state / "forecast_log", run_date,
                      {k: fcst.log_entry(v) for k, v in forecasts.items()},
                      {k: v.label.value for k, v in scores.items()}, cfg.forecast.log_days)
    publish.write_outputs(status, site_data, run_date)
    # The season's colors, with why, for the lake page's color chip (state/label_runs.json)
    runs_path = state / "label_runs.json"
    label_runs = publish.update_label_runs(
        publish.load_label_runs(runs_path, site_data / "history", run_date), status["lakes"], run_date)
    publish.save_label_runs(runs_path, label_runs)
    day_start = datetime.combine(run_date, datetime.min.time(), tzinfo=timezone.utc)
    passes = {lake.id: upcoming(pass_log.get(lake.id), day_start) for lake in lake_list}
    clouds = _pass_forecast_clouds(lake_list, passes, session)
    publish.write_series(site_data, {
        lake.id: {**publish.lake_series(lake_wx[lake.id], traces[lake.id]),
                  "timeline": status["lakes"].get(lake.id, {}).get("timeline", []),
                  "passes": [[s, t.isoformat(timespec="minutes"),
                              clouds.get(cell_of(lake.lat, lake.lon), {}).get(t.strftime("%Y-%m-%dT%H"))
                              if s in PHOTO_SENSORS else None]
                             for s, t in passes[lake.id]],
                  "season": publish.season_series(label_runs.get(lake.id, [])),
                  **_fc_series(forecasts.get(lake.id))}
        for lake in lake_list})
    log.info("wrote status for %d lakes (%d with imagery)", len(scores), len(imagery))

    labels_path = state / "labels.json"
    new = alert.newly_black_ice(scores, alert.load_labels(labels_path), lakes, pinned, skip)
    if new:
        topic = env.get("NTFY_TOPIC_ALERTS")
        if not topic:
            log.error("alerts topic not configured; %d alert(s) not sent", len(new))
            _ping_ops(env, "alerts topic not configured", ntfy)
            return 1  # labels not saved: the alert goes out once the secret is set
        title, body, click = alert.format_alert(new, lakes, scores, pinned, cfg.site.base_url,
                                                pending)
        try:
            alert.send_ntfy(topic, title, body, click, ntfy)
        except SourceUnavailable as exc:
            log.error("alert push failed: %s", exc)
            _ping_ops(env, f"{exc.source} unavailable", ntfy)
            return 1  # labels not saved: tomorrow's run retries the alert
        log.info("alert sent for %d lake(s)", len(new))
    alert.save_labels(labels_path, scores)
    return 0


def run(run_date: date, root: Path, env: Mapping[str, str], session: requests.Session,
        client: CopernicusClient | None = None) -> int:
    """Run the daily job; return the process exit code.

    `session` carries weather (and Copernicus, when the client is built here) traffic;
    ntfy pushes always go through a non-retrying session (see `ntfy_session`).
    """
    ntfy = ntfy_session()
    try:
        return _run(run_date, root, env, session, client, ntfy)
    except Exception as exc:
        try:  # keep the map honest: the last good labels, marked stale
            _write_stale(Path(root) / "site" / "data", run_date)
        except Exception as stale_exc:  # never mask the original failure
            log.error("could not write stale status: %s", type(stale_exc).__name__)
        _ping_ops(env, type(exc).__name__, ntfy)
        raise


def today_local() -> date:
    return datetime.now(ZoneInfo(TIMEZONE)).date()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m wildice.run_daily")
    parser.add_argument("--date", type=date.fromisoformat, default=None,
                        help="run date YYYY-MM-DD (default: today in America/Anchorage)")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    run_date = args.date or today_local()
    return run(run_date, Path.cwd(), os.environ, make_session())


if __name__ == "__main__":
    sys.exit(main())
