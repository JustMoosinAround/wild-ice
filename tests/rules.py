"""The base snow rules, for tests of the logic underneath the Dec 2026 options (each
option has its own tests). config.yaml turns the options on."""
from dataclasses import replace


def classic(cfg):
    return replace(cfg, reset=replace(cfg.reset, snow_age_days=0, wind_clear_gust_kmh=0.0, wind_clear_cm=0.0),
                   snow=replace(cfg.snow, needs_image=False, white_is_frost_days=0, fresh_look_only=False, light_fades_cm=0),
                   imagery=replace(cfg.imagery, max_scene_cloud_pct=95.0, max_pass_cloud_pct=70.0,
                                   clear_needs_figure=False, radar=True, radar_proves_bare=True, crack_min_acres=0.0))


CLASSIC_YAML = [("  fresh_look_only: true ", "  fresh_look_only: false "), ("  light_fades_cm: 10 ", "  light_fades_cm: 0 "),
                ("  radar_proves_bare: false ", "  radar_proves_bare: true "),
                ("  snow_age_days: 7 ", "  snow_age_days: 0 "), ("  wind_clear_gust_kmh: 45 ", "  wind_clear_gust_kmh: 0 "),
                ("  needs_image: true ", "  needs_image: false "), ("  white_is_frost_days: 5 ", "  white_is_frost_days: 0 "),
                # satellite before the Dec 2026 clear-sky rule: every scene, radar, any lake size for cracks
                ("  max_scene_cloud_pct: 20\n", "  max_scene_cloud_pct: 95\n"),
                ("  max_pass_cloud_pct: 20\n", "  max_pass_cloud_pct: 70\n"),
                ("  clear_needs_figure: true\n", "  clear_needs_figure: false\n"), ("  radar: false\n", "  radar: true\n"),
                ("  crack_min_acres: 100\n", "  crack_min_acres: 0\n")]


def classic_yaml(text: str) -> str:
    for a, b in CLASSIC_YAML:
        text = text.replace(a, b)
    return text
