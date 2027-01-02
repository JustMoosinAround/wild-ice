"""Load and validate config.yaml."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

import yaml


class ConfigError(Exception):
    pass


@dataclass(frozen=True)
class RegionCfg:
    bbox: tuple[float, float, float, float]
    # More boxes with the region's own road and trail rules (a highway corridor north of it)
    more: tuple[tuple[float, float, float, float], ...] = ()


@dataclass(frozen=True)
class FocusAreaCfg:
    """An area whose popular lakes are too small or too far up a trail for `filters`
    (config focus_areas): there, a named lake of min_acres or more within max_miles of a
    road or trail is kept, and stays on its own (never averaged into a cluster)."""
    name: str
    bbox: tuple[float, float, float, float]  # south, west, north, east
    min_acres: float
    max_miles: float

    def holds(self, lat: float, lon: float) -> bool:
        s, w, n, e = self.bbox
        return s <= lat <= n and w <= lon <= e


@dataclass(frozen=True)
class FiltersCfg:
    min_area_acres: float
    max_road_miles: float
    max_trail_miles: float
    min_area_acres_at_road: float


@dataclass(frozen=True)
class IceCfg:
    ashton_h: float
    skate_cm: float
    open_cm: float
    water_start_c: float
    # Snow on the ice slows growth: it insulates the ice from the cold air. The snow on
    # the ice is built from each day's snowfall once the lake has caught (see icemodel.py).
    snow_insulation: bool = False
    snow_keep: float = 1.0             # share of the snowfall that stays on the ice (wind blows the rest off)
    snow_new_density: float = 140.0    # kg/m^3, fresh snow
    snow_max_density: float = 300.0    # kg/m^3, wind-packed snow on a lake
    snow_settle_days: float = 30.0     # days to close most of the gap to max density
    snow_melt_mm_per_cdd: float = 3.0  # snow water lost per thaw degree-day C
    # Heavy snow pushes thin ice under water: the slush that floods it freezes to snow ice.
    snow_ice: bool = False
    # ...but only as fast as the cold reaches it through the snow above (False: all at once,
    # the Dec 29, 2026 model). Until it has frozen, the ice under the slush can't grow.
    snow_ice_rate: bool = False
    # Wind on big lakes (Jan 2027, Portage Lake open in a gale while the model had 21 in).
    # On a lake of at least wind_acres, skim ice can't catch on a day gusting to
    # wind_catch_gust_kmh, and ice thinner than wind_break_cm breaks up (open water again)
    # in gusts of wind_break_gust_kmh. 0 acres turns it off.
    wind_acres: float = 0.0
    wind_catch_gust_kmh: float = 0.0
    wind_break_cm: float = 0.0
    wind_break_gust_kmh: float = 0.0
    # A lake the wind mixes to the bottom (wind_acres or more) cools its whole depth before
    # it can freeze: at least this many days of water lag per meter of mean depth (0: off).
    mixed_lag_days_per_m: float = 0.0


@dataclass(frozen=True)
class SnowCfg:
    cover_cm: float
    wet_snow_max_c: float      # "rain" on a day with a mean at or below this fell as wet snow
    wet_snow_cm_per_mm: float  # cm of wet snow per mm of that water
    # Share of that "rain" that fell as snow, by the day's mean t: share_0c - share_per_c * t,
    # at most share_max (defaults: all of it, the Nov 2026 rule).
    wet_snow_share_0c: float = 1.0
    wet_snow_share_per_c: float = 0.0
    wet_snow_share_max: float = 1.0
    # Modelled snow with no clear image since it fell: "unknown", not "snow covered".
    needs_image: bool = False
    # A white image with no snowfall in the N days before it is frost (hoarfrost, frost
    # flowers) on bare ice, not snow (0: white always means snow). Owner's videos, Dec 2026.
    white_is_frost_days: int = 0
    # Bare ice needs proof newer than the last real snowfall: no more than cover_cm since the
    # ice froze, thawed and refroze, or looked bare on a satellite image.
    fresh_look_only: bool = False
    # ...except light snow: up to light_fades_cm since then stops counting once no more than
    # cover_cm of it fell in the last light_fades_days (0: snow never fades).
    light_fades_cm: float = 0.0
    light_fades_days: int = 0
    # New snow forecast in the next 48 hours that flags a lake on Explore (owner: 2 in).
    warn_cm: float = 5.0


@dataclass(frozen=True)
class ResetCfg:
    rain_mm: float
    thaw_days: int
    wind_gust_kmh: float
    light_snow_cm: float
    # Snow on the ice counts only if it fell in the last N days (0: since the last reset).
    snow_age_days: int = 0
    # A gust this strong clears snow up to wind_clear_cm (0: wind never clears snow).
    wind_clear_gust_kmh: float = 0.0
    wind_clear_cm: float = 0.0
    # Does that wind also prove the ice bare (fresh_look_only)?
    wind_proves_bare: bool = False


@dataclass(frozen=True)
class ImageryCfg:
    min_valid_fraction: float
    fresh_days: int
    shore_buffer_m: float
    snow_ndsi: float
    snow_brightness: float
    dark_brightness: float
    s1_frozen_delta_db: float
    lookback_days: int
    monthly_request_budget: int
    max_lakes_per_day: int
    max_minutes_per_run: float
    max_scene_cloud_pct: float  # skip photo scenes this cloudy (whole-scene figure)
    max_pass_cloud_pct: float  # ...and passes the weather model had this cloudy over the lake
    patchy_texture: float  # S2Obs.texture at or above this: grey ice with black patches
    patch_days: int        # how long a patch seen on a clear image is remembered
    crack_min_frac: float    # share of the lake in thin white lines that means bare ice
    crack_res_m: float       # resolution of the crack check image
    crack_max_px: int        # ...capped at this many pixels on the long side
    crack_checks_per_run: int  # most crack-check images per daily run
    low_sun_start: str  # MM-DD
    low_sun_end: str  # MM-DD, may wrap the new year
    ls_snow_brightness: float  # Landsat's own thresholds (top-of-atmosphere reflectance)
    ls_dark_brightness: float
    ls_open_water_c: float  # a dark Landsat look at or above this is open water
    ls_ice_c: float         # ...at or below this is ice; between the two it can't tell
    radar: bool = True              # ask Sentinel-1 radar at all
    radar_proves_bare: bool = True  # frozen on radar alone counts as bare ice
    clear_needs_figure: bool = False  # a photo pass needs a cloud figure under max_pass_cloud_pct
    crack_min_acres: float = 0.0    # no crack check on smaller lakes (shore and shadow noise)


@dataclass(frozen=True)
class RidgesCfg:
    min_span_mi: float      # lakes at least this long can grow pressure ridges
    warmup_c: float         # daily-mean rise after a cold spell that triggers a warning
    window_days: int        # how recent the warm-up or thaw must be
    thaw_gust_kmh: float    # a thaw day this windy may open old ridges
    points_index: float     # shoreline development index for "many points and bays"
    big_ice_mi: float       # lakes this long are "big ice": leads, open areas, moving sheets
    lead_min_span_mi: float  # wind can split sheets about this long into leads
    lead_gust_kmh: float    # gusts that open leads (~30 mph in the lakeice.org account)
    lead_max_cm: float      # ice at or under this is thin enough to split (unless thawed)


@dataclass(frozen=True)
class ThawCfg:
    """lakeice.org "Thawed Ice": Ashton/Bilello thaw-loss rates and thaw stages."""
    loss_cm_per_cdd: float       # average thickness loss per thaw degree-day (C)
    slow_cm_per_cdd: float       # low winter sun: Bilello's slowest rate
    fast_cm_per_cdd: float       # warm wind, or a shallow pond in the sun: the fastest
    windy_gust_kmh: float        # a thaw day this windy melts at the fast rate
    shallow_m: float             # mean depth under this: sun warms the water under the ice
    recover_days: int            # this many cold days in a row and the ice has recovered
    lookback_days: int           # how far back to add up the thaw
    weak_cdd: float              # thaw degree-days since recovery that weaken the ice
    rotten_cdd: float            # ...that can rot it (candled ice) whatever the thickness
    new_ice_days: int            # ice younger than this: thin spots and skinned holes
    slush_ratio: float           # snow deeper than this share of the ice floods it


@dataclass(frozen=True)
class IcelogCfg:
    good_grade_min: str  # this grade or better = good skating (may alert); below = rough
    max_gps_m: float     # a friend's GPS farther than this from the lake = wrong lake


@dataclass(frozen=True)
class SnowobsCfg:
    max_km: float      # a lake uses the nearest station this close
    max_dz_m: float    # ...whose height is within this of the lake's
    lowland_m: float   # without both heights, match only when the known one is this low
    note_days: int     # name measured snow from the last this-many days in the reason


@dataclass(frozen=True)
class WeatherCfg:
    batch_pause_s: float


@dataclass(frozen=True)
class SiteCfg:
    base_url: str
    pass_forecast_public: bool = False  # next-pass forecast on lake pages for everyone, not just the owner
    ice_forecast_public: bool = False  # forward ice forecast on lake pages for everyone, not just the owner


@dataclass(frozen=True)
class ForecastCfg:
    """Forward forecasts (wildice/forecast.py): the ice model run on forecast weather."""
    enabled: bool = False
    days: int = 16                  # deterministic forecast length (Open-Meteo: at most 16)
    ensemble: bool = False
    ensemble_model: str = "gfs05"   # Open-Meteo ensemble model (GEFS 0.5: 31 members, 35 days)
    ensemble_days: int = 35
    ensemble_deg: float = 1.0       # one ensemble point per grid square this size...
    ensemble_max_points: int = 30   # ...at most this many (the free plan's call allowance)
    ensemble_max_km: float = 150.0  # lakes farther than this from every point get no odds
    log_days: int = 40              # keep this many days of the forecast log (state/forecast_log)


@dataclass(frozen=True)
class Config:
    region: RegionCfg
    filters: FiltersCfg
    ice: IceCfg
    snow: SnowCfg
    reset: ResetCfg
    imagery: ImageryCfg
    ridges: RidgesCfg
    thaw: ThawCfg
    icelog: IcelogCfg
    snowobs: SnowobsCfg
    weather: WeatherCfg
    site: SiteCfg
    season_start: str
    pinned: tuple[str, ...]
    hidden: tuple[str, ...]
    no_skating: dict = field(default_factory=dict)  # lake id -> why skating isn't allowed
    private_lakes: tuple[str, ...] = ()  # no public access (owner-approved): off the map, with a page only
    public_lakes: tuple[str, ...] = ()   # always shown, whatever wildice/access.py finds
    land_permits: tuple[dict, ...] = ()  # Native corporations: ({match, name, url, permit}, ...)
    skate_areas: tuple[str, ...] = ()
    include_lakes: tuple[str, ...] = ()  # lake names kept whatever their size or road distance
    extra_lakes: tuple[str, ...] = ()  # OSM lake ids kept outside the region (well-measured lakes)
    focus_areas: tuple[FocusAreaCfg, ...] = ()  # areas with their own rules for named lakes (Hatcher Pass)
    # Outside the region, statewide (None: region only): bbox, then lakes kept there:
    # min_acres anywhere, town_acres within town_miles of a community.
    statewide_bbox: tuple[float, float, float, float] | None = None
    statewide_min_acres: float = 0.0
    statewide_town_acres: float = 0.0
    statewide_town_miles: float = 0.0
    # Small, hard-to-reach lakes in clusters are tracked as one averaged area (config
    # lake_areas): under max_acres, over min_road_mi from a road (or no road data), each
    # within link_mi of another, at least min_lakes of them. min_lakes 0: off.
    area_max_acres: float = 0.0
    area_min_road_mi: float = 0.0
    area_link_mi: float = 0.0
    area_min_lakes: int = 0
    # Stand-in groups (wildice/groups.py): radius in miles, largest member in acres,
    # nearest road in miles. Radius 0: every lake gets its own check.
    # Named rivers and sloughs skated as a long strip: ({name, id, width_m}, ...)
    river_areas: tuple[dict, ...] = ()
    stand_in_radius_mi: float = 0.0
    stand_in_max_acres: float = 0.0
    stand_in_min_road_mi: float = 0.0
    forecast: ForecastCfg = field(default_factory=ForecastCfg)


def _get(d: dict, key: str, path: str = ""):
    full = f"{path}.{key}" if path else key
    if not isinstance(d, dict) or key not in d:
        raise ConfigError(f"missing config key: {full}")
    return d[key]


def _mmdd(value) -> str:
    text = str(value)
    try:
        month, day = (int(x) for x in text.split("-"))
        date(2000, month, day)  # leap year: accepts 02-29
    except (TypeError, ValueError):
        raise ConfigError(f"expected MM-DD, got {text!r}") from None
    return text


def _section(raw: dict, name: str, cls, casts: dict, optional: dict | None = None):
    sec = _get(raw, name)
    if not isinstance(sec, dict):
        raise ConfigError(f"config key must be a mapping: {name}")
    out = {k: cast(_get(sec, k, name)) for k, cast in casts.items()}
    out.update({k: cast(sec[k]) for k, cast in (optional or {}).items() if k in sec})
    return cls(**out)


def load_config(path: Path) -> Config:
    raw = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ConfigError("config is empty or not a mapping")

    missing = [k for k in ("region", "filters", "ice", "snow", "reset", "imagery", "ridges", "thaw", "icelog", "snowobs", "weather", "site",
                           "season_start", "pinned", "hidden") if k not in raw]
    if missing:
        raise ConfigError(f"missing config key(s): {', '.join(missing)}")

    region = _get(raw, "region")
    bbox = _get(region, "bbox", "region")
    if not isinstance(bbox, (list, tuple)) or len(bbox) != 4:
        raise ConfigError("region.bbox must have 4 numbers")

    return Config(
        region=RegionCfg(bbox=tuple(float(x) for x in bbox),
                         more=tuple(tuple(float(x) for x in b) for b in (region.get("more") or []))),
        filters=_section(raw, "filters", FiltersCfg,
                         dict(min_area_acres=float, max_road_miles=float, max_trail_miles=float,
                              min_area_acres_at_road=float)),
        ice=_section(raw, "ice", IceCfg, dict(ashton_h=float, skate_cm=float, open_cm=float,
                                                         water_start_c=float),
                     dict(snow_insulation=bool, snow_keep=float, snow_new_density=float,
                          snow_max_density=float, snow_settle_days=float,
                          snow_melt_mm_per_cdd=float, snow_ice=bool, snow_ice_rate=bool,
                          wind_acres=float, wind_catch_gust_kmh=float, wind_break_cm=float,
                          wind_break_gust_kmh=float, mixed_lag_days_per_m=float)),
        snow=_section(raw, "snow", SnowCfg, dict(cover_cm=float, wet_snow_max_c=float,
                                                 wet_snow_cm_per_mm=float), dict(needs_image=bool, white_is_frost_days=int, warn_cm=float,
                                                                                      wet_snow_share_0c=float, wet_snow_share_per_c=float,
                                                                                      wet_snow_share_max=float,
                                                                                      fresh_look_only=bool, light_fades_cm=float,
                                                                                      light_fades_days=int)),
        reset=_section(raw, "reset", ResetCfg,
                       dict(rain_mm=float, thaw_days=int, wind_gust_kmh=float, light_snow_cm=float),
                       dict(snow_age_days=int, wind_clear_gust_kmh=float, wind_clear_cm=float,
                            wind_proves_bare=bool)),
        imagery=_section(raw, "imagery", ImageryCfg, dict(
            min_valid_fraction=float, fresh_days=int, shore_buffer_m=float,
            snow_ndsi=float, snow_brightness=float, dark_brightness=float,
            s1_frozen_delta_db=float, lookback_days=int, monthly_request_budget=int,
            max_lakes_per_day=int, max_minutes_per_run=float, max_scene_cloud_pct=float, max_pass_cloud_pct=float, patchy_texture=float, patch_days=int,
            crack_min_frac=float, crack_res_m=float, crack_max_px=int, crack_checks_per_run=int,
            low_sun_start=_mmdd, low_sun_end=_mmdd,
            ls_snow_brightness=float, ls_dark_brightness=float, ls_open_water_c=float, ls_ice_c=float),
            dict(radar=bool, radar_proves_bare=bool, clear_needs_figure=bool, crack_min_acres=float)),
        ridges=_section(raw, "ridges", RidgesCfg, dict(
            min_span_mi=float, warmup_c=float, window_days=int, thaw_gust_kmh=float,
            points_index=float, big_ice_mi=float, lead_min_span_mi=float,
            lead_gust_kmh=float, lead_max_cm=float)),
        thaw=_section(raw, "thaw", ThawCfg, dict(
            loss_cm_per_cdd=float, slow_cm_per_cdd=float, fast_cm_per_cdd=float,
            windy_gust_kmh=float, shallow_m=float, recover_days=int, lookback_days=int,
            weak_cdd=float, rotten_cdd=float, new_ice_days=int, slush_ratio=float)),
        snowobs=_section(raw, "snowobs", SnowobsCfg, dict(
            max_km=float, max_dz_m=float, lowland_m=float, note_days=int)),
        icelog=_section(raw, "icelog", IcelogCfg, dict(good_grade_min=str, max_gps_m=float)),
        weather=_section(raw, "weather", WeatherCfg, dict(batch_pause_s=float)),
        site=_section(raw, "site", SiteCfg, dict(base_url=str),
                      dict(pass_forecast_public=bool, ice_forecast_public=bool)),
        season_start=str(_get(raw, "season_start")),
        pinned=tuple(str(x) for x in (_get(raw, "pinned") or [])),
        skate_areas=tuple(str(x) for x in (raw.get("skate_areas") or [])),
        include_lakes=tuple(str(x) for x in (raw.get("include_lakes") or [])),
        extra_lakes=tuple(str(x) for x in (raw.get("extra_lakes") or [])),
        focus_areas=tuple(_focus_area(a) for a in (raw.get("focus_areas") or [])),
        statewide_bbox=(tuple(float(x) for x in raw["statewide"]["bbox"]) if raw.get("statewide") else None),
        statewide_min_acres=float((raw.get("statewide") or {}).get("min_acres", 0)),
        statewide_town_acres=float((raw.get("statewide") or {}).get("town_acres", 0)),
        statewide_town_miles=float((raw.get("statewide") or {}).get("town_miles", 0)),
        area_max_acres=float((raw.get("lake_areas") or {}).get("max_acres", 0)),
        area_min_road_mi=float((raw.get("lake_areas") or {}).get("min_road_mi", 0)),
        area_link_mi=float((raw.get("lake_areas") or {}).get("link_mi", 0)),
        area_min_lakes=int((raw.get("lake_areas") or {}).get("min_lakes", 0)),
        hidden=tuple(str(x) for x in (_get(raw, "hidden") or [])),
        no_skating={str(k): str(v) for k, v in (raw.get("no_skating") or {}).items()},
        private_lakes=tuple(str(x) for x in (raw.get("private_lakes") or [])),
        public_lakes=tuple(str(x) for x in (raw.get("public_lakes") or [])),
        land_permits=tuple({"match": str(p["match"]).upper(), "name": str(p["name"]), "url": str(p["url"]),
                            "permit": bool(p.get("permit"))} for p in (raw.get("land_permits") or [])),
        river_areas=tuple({"name": str(r["name"]), "id": str(r["id"]), "width_m": float(r.get("width_m", 60))}
                          for r in (raw.get("river_areas") or [])),
        stand_in_radius_mi=float((raw.get("stand_ins") or {}).get("radius_mi", 0)),
        stand_in_max_acres=float((raw.get("stand_ins") or {}).get("max_acres", 0)),
        stand_in_min_road_mi=float((raw.get("stand_ins") or {}).get("min_road_mi", 0)),
        forecast=_forecast(raw.get("forecast")),
    )


def _focus_area(sec) -> FocusAreaCfg:
    if not isinstance(sec, dict):
        raise ConfigError("each focus_areas entry must be a mapping")
    bbox = _get(sec, "bbox", "focus_areas")
    if not isinstance(bbox, (list, tuple)) or len(bbox) != 4:
        raise ConfigError("focus_areas bbox must have 4 numbers")
    return FocusAreaCfg(name=str(_get(sec, "name", "focus_areas")), bbox=tuple(float(x) for x in bbox),
                        min_acres=float(_get(sec, "min_acres", "focus_areas")),
                        max_miles=float(_get(sec, "max_miles", "focus_areas")))


def _forecast(sec) -> ForecastCfg:
    if sec is None:
        return ForecastCfg()
    if not isinstance(sec, dict):
        raise ConfigError("config key must be a mapping: forecast")
    casts = dict(enabled=bool, days=int, ensemble=bool, ensemble_model=str, ensemble_days=int,
                 ensemble_deg=float, ensemble_max_points=int, ensemble_max_km=float, log_days=int)
    unknown = sorted(set(sec) - set(casts))
    if unknown:
        raise ConfigError(f"unknown forecast key(s): {', '.join(unknown)}")
    cfg = ForecastCfg(**{k: cast(sec[k]) for k, cast in casts.items() if k in sec})
    if not 1 <= cfg.days <= 16:
        raise ConfigError("forecast.days must be 1 to 16")
    if not 1 <= cfg.ensemble_days <= 35:
        raise ConfigError("forecast.ensemble_days must be 1 to 35")
    return cfg
