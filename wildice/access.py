"""Which lakes have no public access? Checks the land around each lake against the
boroughs' free parcel records and writes a list for the owner to review.

It hides nothing itself: approved lakes go in config.yaml private_lakes. Anything unclear
keeps the lake. Lakes on Native corporation land stay on the map with a permit note
(state/land_permits.json). Only ownership categories are requested, plus the corporation's
name where the record says Native corporation: never a person's name.
See docs/superpowers/specs/2026-12-21-private-lakes-design.md."""
from __future__ import annotations

import json
import logging
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import requests
from shapely import STRtree
from shapely.geometry import Point, box, mapping, shape
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union

from wildice.catalog import EXTRACT_PATH, PRIVATE_PATH, load_catalog
from wildice.config import load_config
from wildice.geo import _project, _reproject, _FROM_AK
from wildice.models import Lake
from wildice.numbering import NUMBERS_FILE
from wildice.osm_extract import USER_AGENT, download_extract, read_public_ways

log = logging.getLogger(__name__)

PRIVATE, PUBLIC, UNCLEAR, WATER = "private", "public", "unclear", "water"
NATIVE = "native"  # a Native corporation's land: private, open to people it gives a permit

MAX_ACRES = 1000     # bigger lakes always have public shore or water access
BAND_M = 25          # width of the strip of land looked at
SHORE_GAP_M = 2      # the map's shoreline and the parcels' never match exactly
WAY_M = 40           # a public road or trail this close to the shore counts
ACCESS_POINT_M = 150
GAP_WIDTH_M = 5      # a gap between parcels at least this wide may be a right-of-way
MIN_PUBLIC_M2 = 50   # less overlap than this is drawing error
TIMEOUT_S = 20
WORKERS = 4          # polite to the boroughs' servers
REVIEW_PATH = Path("state/access_review.md")
PERMITS_PATH = Path("state/land_permits.json")  # lake id -> corporations owning shore
PAGES_DIR = Path("site/data/private")  # private lakes' pages: index.json and one file a lake
PAGE_MARGIN_M = 300  # property lines are shown this far from the shore


def anchorage_owner(a: dict) -> str:
    exempt = (a.get("Exemption_Types_All") or "").upper()
    if any(k in exempt for k in ("MOA OWNED", "STATE OWNED", "FEDERALLY OWNED", "PUBLIC USE")):
        return PUBLIC
    if "NATIVE GROUPS" in exempt or "NAVITE GROUPS" in exempt:  # (their typo)
        return NATIVE
    if not exempt and a.get("Class") in (None, "", "undefined"):
        return UNCLEAR
    return PRIVATE


def matsu_owner(a: dict) -> str:
    if a.get("FTYPE") == "HYDRO":
        return WATER
    own = a.get("GENOWN")
    if own == "NATIVE CORP":
        return NATIVE
    if own in ("PRIVATE", "COOPERATIVE"):
        return PRIVATE
    if own in ("BOROUGH", "CITY", "STATE", "FEDERAL", "PUBLIC USE", "PUBLIC UNIVERSITY", "MENTAL HEALTH"):
        return PUBLIC
    return UNCLEAR


def kenai_owner(a: dict) -> str:
    own = a.get("OWN_TYPE_1")
    if own == "Native":
        return NATIVE
    if own in ("Private", "Native Allotment"):  # an allotment is one family's land
        return PRIVATE
    return PUBLIC if own in ("State", "Borough", "Municipal", "Federal") else UNCLEAR


@dataclass(frozen=True)
class Source:
    name: str
    url: str
    fields: str
    owner: Callable[[dict], str]
    bbox: tuple[float, float, float, float]  # south, west, north, east
    native_where: str  # only Native corporations' parcels...
    native_name: str   # ...and the field naming the corporation


_ANC = "https://services2.arcgis.com/Ce3DhLRthdwbHlfF/arcgis/rest/services"
_MSB = "https://maps.matsugov.us/map/rest/services/OpenData"
_KPB = "https://services.arcgis.com/ba4DH9pIcqkXJVfl/arcgis/rest/services"
SOURCES = (
    Source("Anchorage", f"{_ANC}/PropertyInformation_Hosted/FeatureServer/0", "Exemption_Types_All,Class",
           anchorage_owner, (60.7, -150.5, 61.5, -148.4),
           "Exemption_Types_All LIKE '%NATIVE GROUPS%' OR Exemption_Types_All LIKE '%NAVITE GROUPS%'", "Owner_Name"),
    Source("Mat-Su", f"{_MSB}/Cadastral_Parcels/MapServer/0", "GENOWN,FTYPE",
           matsu_owner, (60.9, -153.1, 63.6, -146.3), "GENOWN='NATIVE CORP'", "OWNER_1"),
    Source("Kenai", f"{_KPB}/Redacted_Parcels_view/FeatureServer/0", "OWN_TYPE_1",
           kenai_owner, (58.9, -154.8, 61.1, -148.5), "OWN_TYPE_1='Native'", "OWNER"),
)
# A second opinion on lakes the borough calls private: BLM's statewide land map.
BLM_URL = "https://gis.blm.gov/akarcgis/rest/services/lands/BLM_AK_Administered_Lands_SMA/MapServer/0"
BLM_PUBLIC_SHARE = 0.05  # public land on more of the band than this: they disagree
ACCESS_POINTS_URL = f"{_MSB}/Recreational_WaterbodyAccess/MapServer/0"


def query(session: requests.Session, url: str, tries: int = 3, **params) -> list[dict]:
    """Every matching feature as GeoJSON. Raises if the server won't answer."""
    out: list[dict] = []
    while True:
        data = {"f": "geojson", "outSR": 4326, "returnGeometry": "true", "resultOffset": len(out), **params}
        for attempt in range(tries):
            try:
                resp = session.post(url + "/query", data=data, timeout=TIMEOUT_S)
                resp.raise_for_status()
                body = resp.json()
                if "error" in body or "features" not in body:
                    raise ValueError(str(body.get("error"))[:200])
                break
            except (requests.RequestException, ValueError):
                if attempt == tries - 1:
                    raise
                time.sleep(1 + attempt)
        out += body["features"]
        more = body.get("exceededTransferLimit") or (body.get("properties") or {}).get("exceededTransferLimit")
        if not more or not body["features"]:
            return out


def native_owners(session: requests.Session, interior_m: BaseGeometry, shore_buffer_m: float) -> list[str]:
    """The Native corporations with land in the band around a lake, most shore first."""
    shore = interior_m.buffer(shore_buffer_m)
    band = shore.buffer(SHORE_GAP_M + BAND_M).difference(shore.buffer(SHORE_GAP_M))
    here = box(*_reproject(band, _FROM_AK).bounds)
    found: Counter = Counter()
    for src in SOURCES:
        south, west, north, east = src.bbox
        if not here.intersects(box(west, south, east, north)):
            continue
        for f in query(session, src.url, where=src.native_where, outFields=src.native_name, **_around(band)):
            name = (f["properties"].get(src.native_name) or "").strip().upper()
            if name and f.get("geometry"):
                found[name] += _project(shape(f["geometry"])).buffer(0).intersection(band).area
    return [name for name, area in found.most_common() if area >= MIN_PUBLIC_M2]


def fetch_parcels(session: requests.Session, lake: Lake, shore_buffer_m: float, margin_m: float = BAND_M + 10) -> list[tuple[BaseGeometry, str]]:
    """(shape in meters, owner kind) for the parcels around a lake, from every borough there."""
    area = _project(shape(lake.interior)).buffer(shore_buffer_m + margin_m)
    here = box(*_reproject(area, _FROM_AK).bounds)
    parcels = []
    for src in SOURCES:
        south, west, north, east = src.bbox
        if not here.intersects(box(west, south, east, north)):
            continue
        for f in query(session, src.url, outFields=src.fields, **_around(area)):
            if f.get("geometry"):
                parcels.append((_project(shape(f["geometry"])).buffer(0), src.owner(f["properties"])))
    return parcels


def _around(geom_m: BaseGeometry) -> dict:
    """Query parameters for whatever touches the box around a shape in meters."""
    return dict(geometry=",".join(str(x) for x in _reproject(geom_m, _FROM_AK).bounds),
                geometryType="esriGeometryEnvelope", inSR=4326, spatialRel="esriSpatialRelIntersects")


def blm_public_share(session: requests.Session, interior_m: BaseGeometry, shore_buffer_m: float) -> float:
    """How much of the band around the lake BLM maps as public land (0 to 1)."""
    shore = interior_m.buffer(shore_buffer_m)
    band = shore.buffer(SHORE_GAP_M + BAND_M).difference(shore.buffer(SHORE_GAP_M))
    total = 0.0
    for f in query(session, BLM_URL, outFields="AGENCY_NAME", **_around(band)):
        agency = f["properties"].get("AGENCY_NAME") or ""
        if f.get("geometry") and agency not in ("", "Private", "Undetermined") and "Native" not in agency:
            total += _project(shape(f["geometry"])).buffer(0).intersection(band).area
    return total / band.area


def judge(interior_m: BaseGeometry, parcels: list[tuple[BaseGeometry, str]], ways_m: list[BaseGeometry],
          points_m: list[BaseGeometry], shore_buffer_m: float) -> tuple[str, str]:
    """(private | native | public | unclear, why). Everything is in meters. `interior_m` is the
    catalog outline, which sits shore_buffer_m inside the real shore."""
    shore = interior_m.buffer(shore_buffer_m)
    if any(p.distance(shore) <= ACCESS_POINT_M for p in points_m):
        return PUBLIC, "listed public access"
    if any(w.distance(shore) <= WAY_M for w in ways_m):
        return PUBLIC, "public road or trail at the shore"
    if not parcels:
        return UNCLEAR, "no parcel records"
    inner, outer = shore.buffer(SHORE_GAP_M), shore.buffer(SHORE_GAP_M + BAND_M)
    by_kind = {k: unary_union([g for g, kind in parcels if kind == k]) for k in (PRIVATE, NATIVE, PUBLIC, UNCLEAR, WATER)}
    band = outer.difference(inner).difference(by_kind[WATER])
    if band.intersection(by_kind[PUBLIC]).area >= MIN_PUBLIC_M2:
        return PUBLIC, "public land at the shore"
    if band.intersection(by_kind[UNCLEAR]).area >= MIN_PUBLIC_M2:
        return UNCLEAR, "a parcel's owner isn't recorded"
    # A gap in private land from the water's edge right through the band: maybe a right-of-way.
    # Opening it (shrink, then grow) drops slivers where parcels are drawn a little apart.
    half = GAP_WIDTH_M / 2
    gaps = band.difference(by_kind[PRIVATE].union(by_kind[NATIVE])).buffer(-half).buffer(half)
    for gap in getattr(gaps, "geoms", [gaps]):
        if not gap.is_empty and gap.distance(inner) < 1 and gap.distance(outer.boundary) < 1:
            return UNCLEAR, "a gap between parcels may be a right-of-way"
    if band.intersection(by_kind[NATIVE]).area >= MIN_PUBLIC_M2:
        return NATIVE, "Native corporation land: ask the corporation"
    return PRIVATE, "private land all around"


def checkable(lake: Lake) -> bool:
    if lake.kind is not None or lake.interior is None or lake.area_acres > MAX_ACRES:
        return False
    return any(s <= lake.lat <= n and w <= lake.lon <= e for s, w, n, e in (src.bbox for src in SOURCES))


def check_lakes(lakes: list[Lake], ways: list[BaseGeometry], session: requests.Session,
                shore_buffer_m: float) -> dict[str, tuple[str, str]]:
    """Lake id -> (verdict, why). A lake whose records can't be read is unclear."""
    ways_m = [_project(w) for w in ways]
    tree = STRtree(ways_m)
    points = [_project(shape(f["geometry"])) for f in query(session, ACCESS_POINTS_URL, where="Public_Access='Yes'",
                                                             outFields="OBJECTID") if f.get("geometry")]

    def one(lake: Lake) -> tuple[str, str]:
        interior_m = _project(shape(lake.interior))
        near = [ways_m[i] for i in tree.query(interior_m.buffer(shore_buffer_m + WAY_M))]
        verdict = judge(interior_m, [], near, points, shore_buffer_m)
        if verdict[0] == PUBLIC:
            return verdict  # settled without asking the borough
        try:
            verdict = judge(interior_m, fetch_parcels(session, lake, shore_buffer_m), near, points, shore_buffer_m)
            if verdict[0] in (PRIVATE, NATIVE) and blm_public_share(session, interior_m, shore_buffer_m) > BLM_PUBLIC_SHARE:
                return UNCLEAR, "BLM maps public land at the shore"
            return verdict
        except (requests.RequestException, ValueError) as e:
            log.warning("%s: parcel records unavailable: %s", lake.id, e)
            return UNCLEAR, "parcel records unavailable"

    todo = [l for l in lakes if checkable(l)]
    with ThreadPoolExecutor(WORKERS) as pool:
        return dict(zip((l.id for l in todo), pool.map(one, todo)))


def permit_lakes(lakes: list[Lake], verdicts: dict[str, tuple[str, str]], session: requests.Session,
                 shore_buffer_m: float, before: dict[str, list[str]]) -> dict[str, list[str]]:
    """Lake id -> the Native corporations to ask. A failed lookup keeps last time's answer."""
    out = {}
    for lake in lakes:
        if verdicts.get(lake.id, ("",))[0] != NATIVE:
            continue
        try:
            out[lake.id] = native_owners(session, _project(shape(lake.interior)), shore_buffer_m)
        except (requests.RequestException, ValueError) as e:
            log.warning("%s: corporation lookup failed: %s", lake.id, e)
            out[lake.id] = before.get(lake.id, [])
    return out


def _lonlat(geom_m: BaseGeometry) -> dict:
    """GeoJSON with ~1 m coordinates."""
    def rounded(c):
        return [rounded(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 5), round(c[1], 5)]
    g = mapping(_reproject(geom_m.simplify(1), _FROM_AK))
    return {"type": g["type"], "coordinates": rounded(g["coordinates"])}


def write_pages(lakes: list[Lake], names: dict[str, str], session: requests.Session, shore_buffer_m: float,
                out: Path) -> None:
    """The private lakes' pages: shoreline and property lines, with only the kind of owner.
    A lake whose records can't be read keeps the file it has."""
    out.mkdir(parents=True, exist_ok=True)

    def one(lake: Lake) -> None:
        path = out / f"{lake.id}.json"
        try:
            parcels = fetch_parcels(session, lake, shore_buffer_m, PAGE_MARGIN_M)
        except (requests.RequestException, ValueError) as e:
            log.warning("%s: property lines unavailable: %s", lake.id, e)
            if path.exists():
                return
            parcels = []
        rows, seen = [], set()
        for geom, kind in parcels:
            if kind == WATER or geom.is_empty or geom.geom_type not in ("Polygon", "MultiPolygon"):
                continue
            row = [kind, _lonlat(geom)]
            key = json.dumps(row[1])
            if key not in seen:  # condos and leases repeat their lot
                seen.add(key)
                rows.append(row)
        shore = _lonlat(_project(shape(lake.interior)).buffer(shore_buffer_m))
        path.write_text(json.dumps({"shore": shore, "parcels": rows}, separators=(",", ":")),
                        encoding="utf-8", newline="\n")

    with ThreadPoolExecutor(WORKERS) as pool:
        list(pool.map(one, lakes))
    index = [{"id": l.id, "name": names.get(l.id) or l.name or "Unnamed lake", "acres": round(l.area_acres),
              "lat": round(l.lat, 5), "lon": round(l.lon, 5)} for l in sorted(lakes, key=lambda l: l.id)]
    (out / "index.json").write_text(json.dumps(index, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    for old in out.glob("*.json"):  # lakes no longer private
        if old.stem != "index" and old.stem not in {l.id for l in lakes}:
            old.unlink()


def private_lakes(ids: tuple[str, ...], *catalogs: list[Lake]) -> list[Lake]:
    """The approved private lakes, from the first catalog that has each one."""
    found: dict[str, Lake] = {}
    for lake in (l for c in catalogs for l in c):
        if lake.id in ids and lake.interior is not None:
            found.setdefault(lake.id, lake)
    for missing in sorted(set(ids) - set(found)):
        log.warning("private lake %s has no outline: no page", missing)
    return list(found.values())


def review_text(lakes: list[Lake], verdicts: dict[str, tuple[str, str]], names: dict[str, str],
                reported: set[str], settled: set[str]) -> str:
    """The owner's review list: lakes the check would hide and nobody has decided on yet."""
    rows = sorted((l for l in lakes if verdicts.get(l.id, ("",))[0] == PRIVATE and l.id not in settled),
                  key=lambda l: (l.id not in reported, names.get(l.id) or l.name or "~", l.id))
    out = ["# Lakes with no public access found", "",
           "> Lakes to review: private land surrounds them and no public way to the shore was found.", "",
           "Nothing here is hidden yet. Add a lake to `private_lakes` in `config.yaml` to hide it, "
           "or to `public_lakes` to keep it and drop it from this list.", "",
           "| # | Lake | Acres | Trip reports | Map | Id |", "|---|---|---|---|---|---|"]
    for i, l in enumerate(rows, 1):
        name = (names.get(l.id) or l.name or "Unnamed").replace("|", "/")
        out.append(f"| {i} | **{name}** | {l.area_acres:.0f} | {'Yes' if l.id in reported else ''} "
                   f"| [View {name}](https://www.google.com/maps/@{l.lat:.5f},{l.lon:.5f},1500m/data=!3m1!1e3) | `{l.id}` |")
    if not rows:
        out.append("| | None | | | | |")
    return "\n".join(out) + "\n"


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    cfg = load_config(Path("config.yaml"))
    lakes = load_catalog(Path("site/data/lakes.geojson"))
    session = requests.Session()
    session.headers["User-Agent"] = USER_AGENT
    ways = read_public_ways(download_extract(EXTRACT_PATH, session), tuple(s.bbox for s in SOURCES))
    verdicts = check_lakes(lakes, ways, session, cfg.imagery.shore_buffer_m)
    status_path = Path("site/data/status.json")
    status = json.loads(status_path.read_text(encoding="utf-8"))["lakes"] if status_path.exists() else {}
    # Unnamed lakes keep the "Place N" names they had on the map.
    numbers_path = Path("state") / NUMBERS_FILE
    names = json.loads(numbers_path.read_text(encoding="utf-8")) if numbers_path.exists() else {}
    apart = load_catalog(PRIVATE_PATH) if PRIVATE_PATH.exists() else []
    write_pages(private_lakes(cfg.private_lakes, lakes, apart), names, session, cfg.imagery.shore_buffer_m, PAGES_DIR)
    text = review_text(lakes, verdicts, {i: d.get("name") for i, d in status.items()},
                       {i for i, d in status.items() if d.get("last_report") or d.get("featured_photo")},
                       set(cfg.private_lakes) | set(cfg.public_lakes))
    before = json.loads(PERMITS_PATH.read_text(encoding="utf-8")) if PERMITS_PATH.exists() else {}
    permits = permit_lakes(lakes, verdicts, session, cfg.imagery.shore_buffer_m, before)
    PERMITS_PATH.parent.mkdir(parents=True, exist_ok=True)
    PERMITS_PATH.write_text(json.dumps(permits, indent=1, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    REVIEW_PATH.parent.mkdir(parents=True, exist_ok=True)
    REVIEW_PATH.write_text(text, encoding="utf-8", newline="\n")
    for (verdict, why), n in Counter(verdicts.values()).most_common():
        print(f"{n:5} {verdict}: {why}")


if __name__ == "__main__":
    main()
