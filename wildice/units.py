"""US units for text people read. The model works in cm, °C and km/h; only the words
on the map (reasons, warnings, graph markers) are converted, at the last moment."""
from __future__ import annotations


def inches(cm: float) -> str:
    """'0.8 in', '3 in', '12 in': one decimal under 10 in, none when it's whole or past 10."""
    v = cm / 2.54
    s = f"{v:.0f}" if v >= 10 else f"{v:.1f}".rstrip("0").rstrip(".")
    return f"{s} in"


def mph(kmh: float) -> str:
    return f"{kmh / 1.609344:.0f} mph"
