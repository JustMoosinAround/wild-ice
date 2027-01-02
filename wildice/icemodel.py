"""Ice thickness, freeze-up, snow counter and reset detection."""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import date
from copy import copy
from math import log10, sqrt

from wildice.config import Config
from wildice.models import DayWeather, IceState, ResetEvent, ResetKind, SurfaceClass


# Ice properties for Ashton's thin-ice growth formula.
_K_ICE = 2.24          # thermal conductivity of ice, W/m/K
_RHO_ICE = 917.0       # density of ice, kg/m^3
_LATENT = 334000.0     # latent heat of fusion, J/kg
_SECONDS_PER_DAY = 86400
_RHO_WATER = 1000.0    # kg/m^3

# Water temperature trails the air: each day it closes 1/lag of the gap. Fitted on
# AKTEMP lake loggers (21 fall seasons, 0.2-0.7 C error): lag ~ 17 days for a few
# hundred acres, ~ 40 for several thousand. Small lakes are shallow, so they track
# the air within days.
_LAG_A, _LAG_B = -18.0, 15.0     # lag days = A + B * log10(acres)
# With a mean depth (HydroLAKES) there is a second estimate, lag = C * depth^P, fitted
# so the 757 matched catalog lakes keep the logger-fitted lags on average (log-log fit
# against the area rule). The slower of the two wins: depth holds heat (deep small lakes
# cool slower), while area also stands for wind fetch, which keeps big lakes mixing and
# open whatever their depth. So depth can only delay freeze-up, never bring it forward.
_LAG_C, _LAG_P = 3.64, 0.64
_LAG_MIN, _LAG_MAX = 5.0, 50.0
# Above 4 C the whole lake mixes and cools slowly; below it the cold water stays on
# top, so the surface finishes cooling to 0 C about four times faster.
_MIXED_C = 4.0
_SURFACE_SPEEDUP = 4.0
_SURFACE_LAG_MIN = 2.0
# ...but only where the wind can't stir the lake: big lakes keep mixing to the bottom
# well below 4 C, so the speedup fades from full at 100 acres to none at 1,000 (Crescent
# Lake, 1,427 acres and 26 m deep, was open on Nov 22 when the full speedup had it frozen
# Nov 7).
_SPEEDUP_FULL_ACRES, _SPEEDUP_NONE_ACRES = 100.0, 1000.0


def surface_speedup(area_acres: float | None) -> float:
    """How much faster the surface cools below 4 C: 4x on small lakes, 1x on big ones."""
    if area_acres is None or area_acres <= _SPEEDUP_FULL_ACRES:
        return _SURFACE_SPEEDUP
    f = (log10(area_acres) - log10(_SPEEDUP_FULL_ACRES)) / (log10(_SPEEDUP_NONE_ACRES) - log10(_SPEEDUP_FULL_ACRES))
    return _SURFACE_SPEEDUP - (_SURFACE_SPEEDUP - 1.0) * min(1.0, f)


# Below 4 C a calm small lake's thin surface layer loses heat on cold clear nights much
# faster than the daily mean suggests, so it cools toward the night's low instead. Like
# the speedup, this fades out between 100 and 1,000 acres: big lakes keep mixing. Replaying
# 53 skated lake days (Dec 2026): Lake Lucille (Oct 30, 2022) now has skateable ice where
# the mean-only model had none; no freeze-up elsewhere moved more than 2 days. Cooling
# toward the low on every lake moved Eklutna, Grant and Portage 2-3 weeks early.
def night_weight(speedup: float) -> float:
    """How far below 4 C the water cools toward the night's low: 1 on small lakes, 0 on big."""
    return (speedup - 1.0) / (_SURFACE_SPEEDUP - 1.0)

TraceRow = tuple[date, float, float]  # day, water C, ice cm


def ashton_thickness_cm(fdd: float, h: float) -> float:
    """Ice thickness (cm) after `fdd` freezing degree-days (Ashton 1989, Water Resources
    Research 25(3)). Unlike Stefan's sqrt rule it accounts for the air's limited ability
    to carry heat away, so thin ice grows slowly: h = -k/H + sqrt((k/H)^2 + 2 k FDD / (rho L)).
    """
    if fdd <= 0:
        return 0.0
    a = _K_ICE / h
    b = 2 * _K_ICE * fdd * _SECONDS_PER_DAY / (_RHO_ICE * _LATENT)
    return max(0.0, (-a + sqrt(a * a + b)) * 100)


def ashton_fdd(thickness_cm: float, h: float) -> float:
    """Freezing degree-days that grow `thickness_cm` of ice (inverse of the above)."""
    if thickness_cm <= 0:
        return 0.0
    x = thickness_cm / 100
    return (x * x + 2 * x * _K_ICE / h) * _RHO_ICE * _LATENT / (2 * _K_ICE * _SECONDS_PER_DAY)


def snow_conductivity(density: float) -> float:
    """Thermal conductivity of snow, W/m/K, from its density in kg/m^3 (Sturm et al. 1997,
    Journal of Glaciology 43(143), the regression over 488 measurements)."""
    rho = density / 1000.0
    if rho < 0.156:
        return 0.023 + 0.234 * rho
    return 0.138 - 1.01 * rho + 3.233 * rho * rho


def grow_under_snow_cm(thickness_cm: float, fdd: float, h: float, snow_cm: float, snow_k: float) -> float:
    """Ice thickness (cm) after one day of `fdd` freezing degree-days under `snow_cm` of snow.
    Ashton's formula with the snow as one more layer between the ice and the air: the heat
    leaving the water passes the ice (x/k_ice), the snow (s/k_snow) and the air (1/H), so
    x grows by x^2/2 + k_ice (s/k_snow + 1/H) x = k_ice FDD / (rho L) + const.
    With no snow it is exactly `ashton_thickness_cm`, stepped one day at a time."""
    if fdd <= 0:
        return thickness_cm
    a = _K_ICE * (1.0 / h + (snow_cm / 100) / snow_k)
    b = 2 * _K_ICE * fdd * _SECONDS_PER_DAY / (_RHO_ICE * _LATENT)
    x = thickness_cm / 100
    return max(0.0, (-a + sqrt((a + x) ** 2 + b)) * 100)


def snow_ice_cm(thickness_cm: float, swe_mm: float, density: float) -> float:
    """Snow ice (cm) that forms when the snow is heavy enough to push the ice under water:
    water floods the snow until the ice floats level again, and the slush freezes
    (Leppäranta 1983). swe_mm is the snow's weight in kg/m^2."""
    excess = swe_mm - (_RHO_WATER - _RHO_ICE) * thickness_cm / 100
    if excess <= 0:
        return 0.0
    return excess / (density + _RHO_WATER - _RHO_ICE) * 100


def slush_freeze_cm(fdd: float, h: float, snow_rho: float) -> float:
    """Snow ice (cm) that one day of `fdd` freezing degree-days can freeze out of slush.
    The slush sits at 0 C; the heat leaves through the air, q = H FDD, and only the water
    between the snow grains has to freeze, a share 1 - rho_snow/rho_ice of the layer.
    The snow above doesn't slow it: flooding soaks it through. On the 151 measured
    lake-days (reference/measured), letting the dry snow above insulate the slush made the
    ice 7.3 in too thin on average; without it the ice comes out 1.9 in thin."""
    if fdd <= 0:
        return 0.0
    water = max(0.1, 1.0 - snow_rho / _RHO_ICE)
    return h * fdd * _SECONDS_PER_DAY / (water * _RHO_ICE * _LATENT) * 100


def wind_exposed(area_acres: float | None, cfg: Config) -> bool:
    """Big enough for the wind to keep skim ice from catching and to break thin ice."""
    return cfg.ice.wind_acres > 0 and area_acres is not None and area_acres >= cfg.ice.wind_acres


def thaw_loss_cm(d: DayWeather, cfg: Config, depth_m: float | None = None) -> float:
    """Ice lost on a thaw day (lakeice.org "Thawed Ice", Ashton's decay method on
    Bilello's Canada/Alaska data): an average 0.69 cm per thaw degree-day C, the fastest
    rate in warm wind or in a shallow pond the sun can warm, the slowest in low sun."""
    t = cfg.thaw
    if d.gust_kmh >= t.windy_gust_kmh:
        rate = t.fast_cm_per_cdd
    elif in_low_sun(d.day, cfg):
        rate = t.slow_cm_per_cdd
    elif depth_m is not None and depth_m < t.shallow_m:
        rate = t.fast_cm_per_cdd
    else:
        rate = t.loss_cm_per_cdd
    return rate * d.t_mean


def water_lag_days(area_acres: float, depth_m: float | None = None) -> float:
    """Days the lake's water takes to close most of the gap to the air temperature."""
    lag = _LAG_A + _LAG_B * log10(max(area_acres, 1.0))
    if depth_m is not None and depth_m > 0:
        lag = max(lag, _LAG_C * depth_m ** _LAG_P)
    return min(_LAG_MAX, max(_LAG_MIN, lag))


def _mmdd(text: str) -> tuple[int, int]:
    month, day = (int(x) for x in text.split("-"))
    return month, day


def in_low_sun(day: date, cfg: Config) -> bool:
    """True if `day` falls in the configured low-sun window (inclusive; may wrap the year)."""
    start, end = _mmdd(cfg.imagery.low_sun_start), _mmdd(cfg.imagery.low_sun_end)
    md = (day.month, day.day)
    if start <= end:
        return start <= md <= end
    return md >= start or md <= end


class IceRun:
    """The ice model as a day-by-day stepper, so a season can be replayed to today once
    and then carried forward on forecast weather (wildice/forecast.py): copy the run
    with `fork()` and keep stepping. `run_ice_model` is this run over a list of days.

    With `area_acres`, ice cannot start until the lake's water has cooled to 0 C (see
    `water_lag_days`); without it the water is taken as already at 0 C.
    """

    def __init__(self, cfg: Config, s2_classes: Mapping[date, SurfaceClass] | None = None,
                 area_acres: float | None = None, depth_m: float | None = None) -> None:
        self.cfg = cfg
        self.area_acres = area_acres
        self.depth_m = depth_m
        self.s2_classes = s2_classes or {}
        self.cum = 0.0
        self.lag = water_lag_days(area_acres, depth_m) if area_acres is not None else None
        self.water = cfg.ice.water_start_c if self.lag is not None else 0.0
        self.thickness = 0.0
        self.freeze_up: date | None = None
        self.last_reset: ResetEvent | None = None
        self.snow_cm = 0.0
        self.snow_log: list[tuple[date, float]] = []  # (day, cm) since the last reset, for snow_age_days
        self.since_bare: list[tuple[date, float]] = []  # snow since last_bare: only proof of bare ice clears it
        self.last_bare: ResetEvent | None = None
        # The snow lying on the ice, for insulation: its water (kg/m^2) and density (kg/m^3).
        self.swe = 0.0
        self.snow_rho = cfg.ice.snow_new_density
        # Flooded snow not yet frozen (cm of snow ice it will make): see slush_freeze_cm.
        self.slush_cm = 0.0
        self.windy = wind_exposed(area_acres, cfg)
        if self.windy and self.lag is not None and depth_m and cfg.ice.mixed_lag_days_per_m > 0:
            # the wind mixes it to the bottom: the whole depth has to cool, not just the top
            self.lag = min(_LAG_MAX, max(self.lag, cfg.ice.mixed_lag_days_per_m * depth_m))
        self.last_snow_day: date | None = None
        self.possible: list[ResetEvent] = []
        self.seen_white = False
        self.warm_days = 0  # length of the current consecutive warm (t_mean > 0) run
        self.warm_rain = 0.0  # total rain over the current warm run
        self.prev_warm_days = 0  # the run that ended on the previous day
        self.prev_warm_rain = 0.0
        self.last_day: date | None = None
        # What the last step did, for forecasts: the reset it made, if any.
        self.reset_today: ResetEvent | None = None

    def fork(self) -> "IceRun":
        """An independent copy to step on from here (the satellite looks are shared)."""
        new = copy(self)
        new.snow_log = list(self.snow_log)
        new.since_bare = list(self.since_bare)
        new.possible = list(self.possible)
        return new

    def step(self, d: DayWeather, trace: list[TraceRow] | None = None) -> None:
        cfg, r = self.cfg, self.cfg.reset
        area_acres, depth_m, lag = self.area_acres, self.depth_m, self.lag
        self.reset_today = None
        # track warm runs (independent of frozen state). A day just above freezing that
        # snowed (at least cover_cm) is a snow day, not a thaw.
        thaw_day = d.t_mean > 0 and d.snowfall_cm < cfg.snow.cover_cm
        if thaw_day:
            self.warm_days += 1
            self.warm_rain += d.rain_mm
            self.prev_warm_days, self.prev_warm_rain = 0, 0.0
        else:
            self.prev_warm_days, self.prev_warm_rain = self.warm_days, self.warm_rain
            self.warm_days, self.warm_rain = 0, 0.0

        # 1. water temperature, thickness / freeze-up
        cum, water = self.cum, self.water
        if cum > 0 or lag is None:
            # ice (or no water model): water held at 0 C. Ice melts on a thaw day at the
            # decay rate, which is faster than Ashton growth run backwards; a warm day
            # that snowed spends its heat on the snow.
            if cum > 0 and thaw_day:
                loss = thaw_loss_cm(d, cfg, depth_m)
                if self.swe > 0:
                    # the thaw melts the snow on the ice first; only the heat left over
                    # reaches the ice (with insulation on: snow that slows growth also shields)
                    can_melt = cfg.ice.snow_melt_mm_per_cdd * d.t_mean
                    melted = min(self.swe, can_melt)
                    self.swe -= melted
                    if cfg.ice.snow_insulation:
                        loss *= 1.0 - melted / can_melt
                left = ashton_thickness_cm(cum, cfg.ice.ashton_h) - loss
                cum = ashton_fdd(left, cfg.ice.ashton_h)
            elif (cum > 0 and d.t_mean < 0 and (self.swe > 0 or self.slush_cm > 0)
                  and cfg.ice.snow_insulation):
                ice = ashton_thickness_cm(cum, cfg.ice.ashton_h)
                if self.slush_cm > 0:
                    # the cold goes into freezing the slush first; the ice under it waits
                    froze = min(self.slush_cm, slush_freeze_cm(-d.t_mean, cfg.ice.ashton_h,
                                                               self.snow_rho))
                    self.slush_cm -= froze
                    ice += froze
                else:
                    # under snow: grow the ice one day with the snow as an extra layer, then
                    # carry it as the degree-days that would grow that much bare ice
                    ice = grow_under_snow_cm(ice, -d.t_mean, cfg.ice.ashton_h, self.snow_depth_cm,
                                             snow_conductivity(self.snow_rho))
                if cfg.ice.snow_ice and self.swe > 0:
                    flooded = snow_ice_cm(ice + self.slush_cm, self.swe, self.snow_rho)
                    if flooded > 0:
                        self.swe = max(0.0, self.swe - self.snow_rho * flooded / 100)
                        if cfg.ice.snow_ice_rate:
                            self.slush_cm += flooded
                        else:
                            ice += flooded
                cum = ashton_fdd(ice, cfg.ice.ashton_h)
            elif d.t_mean < 0 or cum <= 0:
                cum = max(0.0, cum - d.t_mean)
            water = 0.0
        else:
            if water > _MIXED_C:
                step, target = lag, d.t_mean
            else:
                speedup = surface_speedup(area_acres)
                step = max(_SURFACE_LAG_MIN, lag / speedup)
                target = d.t_mean + night_weight(speedup) * (d.t_min - d.t_mean)
            water = max(0.0, water + (target - water) / step)
            if water == 0.0:
                cum = max(0.0, -d.t_mean)  # cooled to 0 C today: ice can start
        if self.windy and cum > 0:
            # Wind on a big lake: skim ice can't catch in a gale, and ice that went into the
            # day thin breaks up and mixes back into the water (at 0 C, ready to catch on the
            # next calm cold day).
            caught = self.freeze_up is not None
            if ((not caught and d.gust_kmh >= cfg.ice.wind_catch_gust_kmh)
                    or (caught and self.thickness < cfg.ice.wind_break_cm
                        and d.gust_kmh >= cfg.ice.wind_break_gust_kmh)):
                cum, water = 0.0, 0.0
        self.cum, self.water = cum, water
        thickness = self.thickness = ashton_thickness_cm(cum, cfg.ice.ashton_h)
        # The lake "catches" once the ice reaches open_cm; before that, snow lands in
        # open water or on skim ice and melts, so nothing is tracked yet. It stays caught
        # until the ice is gone entirely.
        was_caught = self.freeze_up is not None
        frozen = thickness > 0 and (was_caught or thickness >= cfg.ice.open_cm)
        just_froze = frozen and not was_caught
        if just_froze:
            self.freeze_up = d.day
            self.last_reset = self.last_bare = ResetEvent(d.day, ResetKind.FREEZE_UP)
            self.since_bare = []
            self.snow_cm = 0.0
            self.snow_log = []
            self.possible = []
            self.seen_white = False
            self.swe, self.snow_rho = 0.0, cfg.ice.snow_new_density
            self.slush_cm = 0.0
        elif not frozen and was_caught:
            # full melt: back to open water, nothing left to track
            self.freeze_up = None
            self.last_reset = self.last_bare = None
            self.snow_cm = 0.0
            self.since_bare = []
            self.snow_log = []
            self.possible = []
            self.seen_white = False
            self.swe, self.snow_rho = 0.0, cfg.ice.snow_new_density
            self.slush_cm = 0.0
        elif not frozen:
            self.swe = 0.0  # skim ice or open water: snow melts in it
            self.slush_cm = 0.0

        if frozen:
            # 2. resets, strongest evidence first
            surface = self.s2_classes.get(d.day)
            if surface == SurfaceClass.WHITE:
                self.seen_white = True
            reset_kind: ResetKind | None = None
            by_wind = False
            # low sun makes snow look dark, so a dark image then proves nothing
            # A crack network can't be faked by low sun the way a dark snow cover can.
            # Owner: a dark image alone can be open water. Only cracks or a below-freezing
            # Landsat surface show the snow has gone and ice is bare.
            bare = surface in (SurfaceClass.CRACKED, SurfaceClass.ICE)
            if bare and (
                self.snow_cm > cfg.snow.cover_cm
                or self.seen_white
                or (self.last_reset is not None and self.last_reset.kind == ResetKind.LIKELY)
            ):
                reset_kind = ResetKind.CONFIRMED
            elif (
                not just_froze
                and d.t_mean <= 0
                and self.prev_warm_days > 0
                and (self.prev_warm_days >= r.thaw_days or self.prev_warm_rain >= r.rain_mm)
            ):
                reset_kind = ResetKind.LIKELY
            elif (r.wind_clear_gust_kmh > 0 and d.gust_kmh >= r.wind_clear_gust_kmh
                  and 0 < self.snow_cm <= r.wind_clear_cm):
                # strong wind blows light snow off the ice (owner-approved, Dec 2026)
                reset_kind = ResetKind.LIKELY
                by_wind = True
            if reset_kind is not None:
                self.last_reset = self.reset_today = ResetEvent(d.day, reset_kind)
                self.snow_cm = 0.0
                self.snow_log = []
                self.possible = []
                self.seen_white = False
            elif d.gust_kmh >= r.wind_gust_kmh and 0 < self.snow_cm <= r.light_snow_cm:
                self.possible.append(ResetEvent(d.day, ResetKind.POSSIBLE))

            if bare:
                self.since_bare, self.last_bare = [], ResetEvent(d.day, ResetKind.CONFIRMED)
                self.swe = 0.0  # seen bare from space: no snow left on it
            elif reset_kind is not None and (not by_wind or r.wind_proves_bare):
                self.since_bare, self.last_bare = [], self.last_reset

            # 3. snow counters
            if d.snowfall_cm > 0:
                self.snow_cm += d.snowfall_cm
                self.since_bare.append((d.day, d.snowfall_cm))
                self.snow_log.append((d.day, d.snowfall_cm))
                self.last_snow_day = d.day
            if r.snow_age_days > 0:
                # older snow has blown off, packed down or gone: only recent snow counts
                self.snow_log = [(dd, cm) for dd, cm in self.snow_log
                                 if (d.day - dd).days < r.snow_age_days]
                self.snow_cm = sum(cm for _, cm in self.snow_log)
            self._snow_pack(d, thaw_day)

        self.last_day = d.day
        if trace is not None:
            trace.append((d.day, water, thickness))

    def _snow_pack(self, d: DayWeather, thaw_day: bool) -> None:
        """The snow lying on the ice: new snow lands light and packs down toward the
        density of wind-packed lake snow. Thaw days melt it (see `step`)."""
        ic = self.cfg.ice
        if self.swe > 0:
            self.snow_rho += (ic.snow_max_density - self.snow_rho) / max(1.0, ic.snow_settle_days)
        if d.snowfall_cm > 0:
            new = d.snowfall_cm * ic.snow_keep * ic.snow_new_density / 100
            depth_m = self.swe / self.snow_rho + new / ic.snow_new_density
            self.swe += new
            self.snow_rho = self.swe / depth_m
        if self.swe <= 0:
            self.swe, self.snow_rho = 0.0, ic.snow_new_density

    @property
    def snow_depth_cm(self) -> float:
        return self.swe / self.snow_rho * 100 if self.swe > 0 else 0.0

    @property
    def snow_since_bare_cm(self) -> float:
        return sum(cm for _, cm in self.since_bare)

    def state(self) -> IceState:
        cfg = self.cfg
        return IceState(
            cum_fdd=self.cum,
            thickness_cm=self.thickness,
            freeze_up=self.freeze_up,
            last_reset=self.last_reset,
            snow_since_reset_cm=self.snow_cm,
            last_snow_day=self.last_snow_day,
            possible_resets=tuple(self.possible),
            water_c=self.water,
            snow_since_bare_cm=sum(cm for _, cm in self.since_bare),
            last_bare=self.last_bare,
            recent_snow_cm=sum(cm for dd, cm in self.since_bare
                               if (self.last_day - dd).days < cfg.snow.light_fades_days),
            snow_on_ice_cm=self.snow_depth_cm,
        )


def run_ice_model(
    days: Sequence[DayWeather],
    cfg: Config,
    s2_classes: Mapping[date, SurfaceClass] | None = None,
    area_acres: float | None = None,
    trace: list[TraceRow] | None = None,
    depth_m: float | None = None,
) -> IceState:
    """Run the model day by day over a season-to-date, ascending list of days.

    With `area_acres`, ice cannot start until the lake's water has cooled to 0 C (see
    `water_lag_days`); without it the water is taken as already at 0 C. Each day's
    water temperature and ice thickness are appended to `trace` if given.
    """
    return ice_run(days, cfg, s2_classes, area_acres, trace, depth_m).state()


def ice_run(
    days: Sequence[DayWeather],
    cfg: Config,
    s2_classes: Mapping[date, SurfaceClass] | None = None,
    area_acres: float | None = None,
    trace: list[TraceRow] | None = None,
    depth_m: float | None = None,
) -> IceRun:
    """`run_ice_model`, returning the run itself so it can be stepped on."""
    run = IceRun(cfg, s2_classes, area_acres, depth_m)
    for d in days:
        run.step(d, trace)
    return run
