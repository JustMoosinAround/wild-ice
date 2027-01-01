"""Shared data models."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from enum import StrEnum


class Label(StrEnum):
    OPEN_WATER = "open_water"
    FREEZING = "freezing"
    LIKELY_BLACK_ICE = "likely_black_ice"
    SNOW_COVERED = "snow_covered"
    ROUGH_ICE = "rough_ice"  # someone skated it but graded the ice D+ or worse
    UNKNOWN = "unknown"


class Confidence(StrEnum):
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class SurfaceClass(StrEnum):
    WHITE = "white"
    DARK = "dark"
    GREY = "grey"
    WATER = "water"  # dark and above freezing on Landsat's thermal band
    ICE = "ice"  # dark and below freezing on Landsat's thermal band: ice, not open water
    CRACKED = "cracked"  # bare ice: a network of white crack/ridge lines (wildice/cracks.py)


class ResetKind(StrEnum):
    FREEZE_UP = "freeze_up"
    CONFIRMED = "confirmed"
    LIKELY = "likely"
    POSSIBLE = "possible"


@dataclass(frozen=True)
class Lake:
    id: str
    name: str | None
    area_acres: float
    road_mi: float | None
    trail_mi: float | None
    lat: float
    lon: float
    interior: dict | None  # GeoJSON geometry, EPSG:4326
    warning: str | None
    depth_m: float | None = None  # mean depth (HydroLAKES estimate), when matched
    elev_m: float | None = None   # surface elevation (HydroLAKES), when matched
    kind: str | None = None       # "marsh" for a named wetland skated as one area (config skate_areas)


@dataclass(frozen=True)
class DayWeather:
    day: date
    t_min: float
    t_max: float
    t_mean: float
    snowfall_cm: float
    rain_mm: float
    gust_kmh: float


@dataclass(frozen=True)
class ResetEvent:
    day: date
    kind: ResetKind


@dataclass(frozen=True)
class IceState:
    cum_fdd: float
    thickness_cm: float
    freeze_up: date | None
    last_reset: ResetEvent | None
    snow_since_reset_cm: float
    last_snow_day: date | None
    possible_resets: tuple[ResetEvent, ...]
    water_c: float = 0.0  # estimated surface water temperature (0 under ice)
    # Snow since the ice was last known bare: froze, thawed and refroze, or looked bare from
    # space. Unlike snow_since_reset_cm, time and (by default) wind don't clear it.
    snow_since_bare_cm: float = 0.0
    last_bare: ResetEvent | None = None
    recent_snow_cm: float = 0.0  # ...the part of it from the last snow.light_fades_days
    # Modelled depth of the snow lying on the ice (settled, melted, packed), which slows
    # ice growth when ice.snow_insulation is on. Unlike the counters above it keeps all winter.
    snow_on_ice_cm: float = 0.0


@dataclass(frozen=True)
class S2Obs:
    day: date
    valid_fraction: float
    b03: float
    b04: float
    b11: float
    # p95 - p75 green reflectance over the lake: high when grey (older) ice sits next to
    # black patches (open water or newer ice). None when the API gave no percentiles.
    texture: float | None = None


@dataclass(frozen=True)
class LSObs:
    """Landsat 8-9 look: top-of-atmosphere reflectance and thermal surface temperature."""
    day: date
    valid_fraction: float
    b03: float  # green
    b04: float  # red
    b06: float  # shortwave infrared (1.6 um)
    temp_c: float  # band 10 brightness temperature


@dataclass(frozen=True)
class S1Obs:
    day: date
    vv_db: float


@dataclass(frozen=True)
class ImageryStats:
    s2: tuple[S2Obs, ...]
    s1: tuple[S1Obs, ...]
    s1_baseline_db: float | None
    ls: tuple[LSObs, ...] = ()


@dataclass(frozen=True)
class Score:
    lake_id: str
    label: Label
    confidence: Confidence
    reason: str
    thickness_cm: float
    last_clear_day: date | None
    last_clear_sensor: str = "s2"  # which camera gave last_clear_day: "s2" or "ls"
    # Why the lake has its color, in plain sentences for the lake page (tap the color chip)
    why: tuple[str, ...] = ()


class SourceUnavailable(Exception):
    """An external data source failed after retries.

    `status` is the HTTP status code when the failure was an HTTP error response.
    """

    def __init__(self, source: str, detail: str = "", status: int | None = None) -> None:
        super().__init__(f"{source} unavailable" + (f": {detail}" if detail else ""))
        self.source = source
        self.status = status
