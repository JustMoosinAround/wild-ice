"""Build and write the status JSON the map reads."""
from __future__ import annotations

from collections.abc import Mapping

import copy
import json
from datetime import date, timedelta
from pathlib import Path

from wildice.icemodel import TraceRow
from wildice.models import Confidence, DayWeather, Label, Lake, Score

DISCLAIMER = "Rough estimate only. Check the ice yourself."
SERIES_DAYS = 35  # days of weather and model output behind each lake's chart


def display_name(lake: Lake) -> str:
    return lake.name or f"Unnamed lake ({lake.area_acres:.0f} ac)"


BROWSER_DATASETS = {"s2": "S2_L2A_CDAS", "ls": "CDAS_L8_L9_LOTL1"}


def browser_url(lat: float, lon: float, day: date | None, sensor: str = "s2") -> str:
    url = (f"https://browser.dataspace.copernicus.eu/?zoom=14&lat={lat}&lng={lon}"
           f"&themeId=DEFAULT-THEME&datasetId={BROWSER_DATASETS[sensor]}"
           "&layerId=1_TRUE_COLOR")
    if day is not None:
        url += (f"&dateMode=SINGLE&fromTime={day.isoformat()}T00:00:00.000Z"
                f"&toTime={day.isoformat()}T23:59:59.999Z")
    return url


def _photo_box(lake: Lake):
    if lake.interior is None:
        return None
    from wildice.imagery import photo_bbox
    try:
        return [round(v, 6) for v in photo_bbox(lake.interior)[0]]
    except (ValueError, TypeError):
        return None


def land_permits(owners: Mapping[str, list[str]], known: tuple[dict, ...]) -> dict[str, list[dict]]:
    """Lake id -> [{name, url, permit}] for lakes on Native corporation land. `owners` is
    state/land_permits.json; `known` config land_permits. One not in config has no link."""
    out: dict[str, list[dict]] = {}
    for lake_id, names in owners.items():
        entries: list[dict] = []
        for raw in names:
            hit = next((k for k in known if raw.upper().startswith(k["match"])), None)
            entry = ({"name": hit["name"], "url": hit["url"], "permit": hit["permit"]} if hit
                     else {"name": raw.title(), "url": None, "permit": False})
            if entry not in entries:
                entries.append(entry)
        if entries:
            out[lake_id] = entries
    return out


def build_status(lakes: list[Lake], scores: dict[str, Score], pinned: frozenset[str],
                 hidden: frozenset[str], history: dict[str, list[dict]], run_date: date,
                 stale_since: date | None, explore: Mapping[str, dict] | None = None,
                 no_skating: Mapping[str, str] | None = None) -> dict:
    out: dict[str, dict] = {}
    explore = explore or {}
    no_skating = no_skating or {}
    for lake in lakes:
        sc = scores.get(lake.id)
        label = sc.label if sc else Label.UNKNOWN
        out[lake.id] = {
            "name": display_name(lake),
            "label": str(label),
            "confidence": str(sc.confidence if sc else Confidence.LOW),
            "reason": sc.reason if sc else "no data",
            "why": list(sc.why) if sc else ["No data for this lake today."],
            "thickness_cm": round(sc.thickness_cm) if sc else None,
            "last_clear_day": sc.last_clear_day.isoformat() if sc and sc.last_clear_day else None,
            "browser_url": browser_url(lake.lat, lake.lon, sc.last_clear_day if sc else None,
                                       sc.last_clear_sensor if sc else "s2"),
            "thumb": f"thumbs/{lake.id}.png",
            "pinned": lake.id in pinned,
            "hidden": lake.id in hidden,
            "warning": lake.warning,
            "kind": lake.kind,
            # lon/lat box the satellite pictures cover (the app draws the outline on top)
            "photo_box": _photo_box(lake),
            "history": list(history.get(lake.id, [])),
            "came_in": explore.get(lake.id, {}).get("came_in"),
            "last_report": explore.get(lake.id, {}).get("last_report"),
            "featured_photo": explore.get(lake.id, {}).get("featured_photo"),
            "timeline": list(explore.get(lake.id, {}).get("timeline", [])),
            "hazards": list(explore.get(lake.id, {}).get("hazards", [])),
        }
        if lake.id in no_skating:
            # Off-limits (a seaplane base): no forecast, just why.
            out[lake.id].update(label="no_skating", reason=no_skating[lake.id], no_skating=no_skating[lake.id],
                                why=[no_skating[lake.id]], thickness_cm=None, hazards=[])
    return {
        "run_date": run_date.isoformat(),
        "stale_since": stale_since.isoformat() if stale_since else None,
        "disclaimer": DISCLAIMER,
        "lakes": out,
    }


def load_history(history_dir: Path, run_date: date, days: int = 14) -> dict[str, list[dict]]:
    history_dir = Path(history_dir)
    result: dict[str, list[dict]] = {}
    if not history_dir.is_dir():
        return result
    start = run_date - timedelta(days=days - 1)
    files = []
    for f in history_dir.glob("*.json"):
        try:
            d = date.fromisoformat(f.stem)
        except ValueError:
            continue
        if start <= d <= run_date:
            files.append((d, f))
    for d, f in sorted(files):
        try:
            labels = json.loads(f.read_text(encoding="utf-8"))
        except ValueError:
            continue
        for lake_id, label in labels.items():
            result.setdefault(lake_id, []).append({"day": d.isoformat(), "label": label})
    return result


def _write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(obj, fh, ensure_ascii=False, indent=2)
        fh.write("\n")


def _photo_when(key) -> str | None:
    """'2026-11-22' for a clear day; '2026-11' for a 'recent-<period>' monthly look."""
    if not isinstance(key, str):
        return None
    if key.startswith("recent-"):
        try:
            return date.fromordinal(int(key[7:]) * 28).isoformat()[:7]
        except ValueError:
            return None
    return key[:10]


def write_outputs(status: dict, site_data: Path, run_date: date) -> None:
    site_data = Path(site_data)
    out = copy.deepcopy(status)
    try:
        keys = json.loads((site_data.parent.parent / "state" / "photo_keys.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        keys = {}
    keys = keys if isinstance(keys, dict) else {}
    for lake_id, entry in out["lakes"].items():
        entry["thumb"] = (f"thumbs/{lake_id}.png"
                          if (site_data / "thumbs" / f"{lake_id}.png").exists() else None)
        # newest photo version first (p3: closer, outlined), p2 until it's refetched
        # (p6 is a JPEG since Dec 2026; a .png is an older save)
        entry["photo"] = next((f"thumbs/{lake_id}-{v}" for v in ("p6.jpg", "p6.png", "p5.png", "p4.png",
                                                                 "p3.png", "p2.png")
                               if (site_data / "thumbs" / f"{lake_id}-{v}").exists()), None)
        # when the picture is from: its clear day, or for the monthly clearest look, its month
        entry["photo_when"] = _photo_when(keys.get(lake_id)) if entry["photo"] else None
        # dated clear-day satellite pictures, newest first (site/data/sat/<lake>/<day>.jpg)
        sat = site_data / "sat" / lake_id
        entry["sat"] = sorted((f.stem for f in sat.glob("*.jpg")), reverse=True) if sat.is_dir() else []
        # Light startup file (slow connections): the label history isn't read by the app, and
        # the timeline goes to the lake's own series file (write_series), read when it's opened.
        # Only the newest crack sighting stays, for the lake cards.
        entry.pop("history", None)
        entry.pop("why", None)  # in the lake's series file (season), read when it's opened
        timeline = entry.pop("timeline", None) or []
        entry["crack_day"] = next((e["day"] for e in timeline if e.get("kind") == "image"
                                   and e.get("text") in ("Cracks seen", "Crack network seen")), None)
    _write_json(site_data / "status.json", out)
    _write_json(site_data / "history" / f"{run_date.isoformat()}.json",
                {k: v["label"] for k, v in out["lakes"].items()})


def season_start(run_date: date) -> date:
    """Aug 1 of the skating season `run_date` is in (as the app's shortDate)."""
    return date(run_date.year if run_date.month >= 8 else run_date.year - 1, 8, 1)


# A lake's colors through the season, as runs of days with the same color:
# [from, to, label, why], why being the reasons on the run's last day (empty for days
# filled from the history files, which keep only the label). Kept in state/label_runs.json.
LabelRun = list


def runs_from_history(history_dir: Path, run_date: date) -> dict[str, list[LabelRun]]:
    """This season's runs rebuilt from the daily label files (site/data/history), which go
    back to Oct 27, 2026; their reasons weren't kept, so those runs have none."""
    start = season_start(run_date)
    runs: dict[str, list[LabelRun]] = {}
    for d, labels in _history_files(history_dir, start, run_date):
        for lake_id, label in labels.items():
            _extend(runs.setdefault(lake_id, []), d, label, [])
    return runs


def _history_files(history_dir: Path, start: date, end: date):
    files = []
    for f in Path(history_dir).glob("*.json"):
        try:
            d = date.fromisoformat(f.stem)
        except ValueError:
            continue
        if start <= d <= end:
            files.append((d, f))
    for d, f in sorted(files):
        try:
            labels = json.loads(f.read_text(encoding="utf-8"))
        except ValueError:
            continue
        if isinstance(labels, dict):
            yield d, labels


def _extend(lake_runs: list[LabelRun], d: date, label: str, why: list[str]) -> None:
    day = d.isoformat()
    if lake_runs and lake_runs[-1][2] == label:
        lake_runs[-1][1], lake_runs[-1][3] = day, why
    else:
        lake_runs.append([day, day, label, why])


def update_label_runs(runs: Mapping[str, list[LabelRun]], lakes: Mapping[str, dict],
                      run_date: date) -> dict[str, list[LabelRun]]:
    """Add today's label and why for each lake. A same-day rerun replaces today's entry;
    runs from before this season drop off."""
    start, today = season_start(run_date).isoformat(), run_date.isoformat()
    yesterday = (run_date - timedelta(days=1)).isoformat()
    out: dict[str, list[LabelRun]] = {}
    for lake_id, entry in lakes.items():
        kept = []
        for r in runs.get(lake_id, []):
            if r[1] < start or r[0] >= today:
                continue
            kept.append([r[0], min(r[1], yesterday), r[2], list(r[3])])
        _extend(kept, run_date, entry["label"], list(entry.get("why") or []))
        out[lake_id] = kept
    return out


def load_label_runs(path: Path, history_dir: Path, run_date: date) -> dict[str, list[LabelRun]]:
    """The saved runs; the first time, rebuilt from the daily history files."""
    try:
        runs = json.loads(Path(path).read_text(encoding="utf-8"))
        if isinstance(runs, dict):
            return runs
    except (OSError, ValueError):
        pass
    return runs_from_history(history_dir, run_date - timedelta(days=1))


def save_label_runs(path: Path, runs: Mapping[str, list[LabelRun]]) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(dict(sorted(runs.items())), fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")


def season_series(lake_runs: list[LabelRun]) -> list[dict]:
    """A lake's runs for its series file: [{from, to, label, why}], oldest first."""
    return [{"from": r[0], "to": r[1], "label": r[2], "why": r[3]} for r in lake_runs]


def lake_series(weather: list[DayWeather], trace: list[TraceRow],
                days: int = SERIES_DAYS) -> dict:
    """The last `days` of a lake's weather plus the model's water and ice estimates."""
    model = {day: (water, ice) for day, water, ice in trace}
    rows = [w for w in weather if w.day in model][-days:]
    return {
        "day": [w.day.isoformat() for w in rows],
        "t_min": [round(w.t_min, 1) for w in rows],
        "t_max": [round(w.t_max, 1) for w in rows],
        "t_mean": [round(w.t_mean, 1) for w in rows],
        "snow_cm": [round(w.snowfall_cm, 1) for w in rows],
        "water_c": [round(model[w.day][0], 1) for w in rows],
        "ice_cm": [round(model[w.day][1], 1) for w in rows],
    }


def write_series(site_data: Path, series: dict[str, dict]) -> None:
    """One small file per lake, fetched by the map only when that lake is opened."""
    out = Path(site_data) / "series"
    out.mkdir(parents=True, exist_ok=True)
    for lake_id, data in series.items():
        with open(out / f"{lake_id}.json", "w", encoding="utf-8", newline="\n") as fh:
            json.dump(data, fh, separators=(",", ":"))
            fh.write("\n")
