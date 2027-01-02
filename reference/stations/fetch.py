"""Airport weather station history around the lakes, for checking the weather the model
runs on. Walled off: nothing in the daily run reads this folder.

    python -m reference.stations.fetch        # needs the Iowa Environmental Mesonet and Open-Meteo

For each station: every METAR since Oct 1, 2021 from the Iowa Environmental Mesonet
(free, no key: https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?help), summed
into Alaska days (mean/min/max temperature, peak gust, precipitation, and how many
reports had rain, snow or a mix), next to Open-Meteo's day at the same spot as the daily
run fetches it. Writes stations.json.gz here.
"""
from __future__ import annotations

import csv
import gzip
import io
import json
import time
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path

from wildice.weather import fetch_daily, make_session

HERE = Path(__file__).resolve().parent
OUT = HERE / "stations.json.gz"
START = date(2021, 10, 1)
IEM = "https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py"
# ICAO: name. Portage Glacier first; the rest spread across Southcentral, coast and inland.
STATIONS = {
    "PATO": "Portage Glacier", "PAWR": "Whittier", "PAWD": "Seward", "PANC": "Anchorage",
    "PAMR": "Merrill Field", "PAAQ": "Palmer", "PAEN": "Kenai", "PASX": "Soldotna",
    "PAHO": "Homer", "PAVD": "Valdez", "PACV": "Cordova", "PATK": "Talkeetna",
    "PAGK": "Gulkana", "PAFA": "Fairbanks",
}
RAIN = ("RA", "DZ")
SNOW = ("SN", "SG", "PL", "GS")


def _f(x: str) -> float | None:
    try:
        return float(x)
    except ValueError:
        return None


def metar_days(session, station: str, end: date) -> tuple[dict, tuple[float, float] | None]:
    params = [("station", station), ("data", "tmpf"), ("data", "sknt"), ("data", "gust"),
              ("data", "peak_wind_gust"), ("data", "wxcodes"), ("data", "p01i"),
              ("year1", START.year), ("month1", START.month), ("day1", START.day),
              ("year2", end.year), ("month2", end.month), ("day2", end.day),
              ("tz", "America/Anchorage"), ("format", "onlycomma"), ("latlon", "yes"),
              ("missing", "empty"), ("trace", "0.0001"), ("report_type", "3"), ("report_type", "4")]
    r = session.get(IEM, params=params, timeout=300)
    r.raise_for_status()
    days: dict[str, dict] = defaultdict(lambda: {"t": [], "gust": 0.0, "rain": 0, "snow": 0, "mix": 0,
                                                 "n": 0, "precip_in": defaultdict(float)})
    where = None
    for row in csv.DictReader(io.StringIO(r.text)):
        when = datetime.strptime(row["valid"], "%Y-%m-%d %H:%M")
        d = days[when.date().isoformat()]
        where = where or (_f(row["lat"]), _f(row["lon"]))
        d["n"] += 1
        if (t := _f(row["tmpf"])) is not None:
            d["t"].append((t - 32) / 1.8)
        for key in ("gust", "peak_wind_gust", "sknt"):
            if (v := _f(row.get(key, ""))) is not None:
                d["gust"] = max(d["gust"], v * 1.852)
        wx = row["wxcodes"] or ""
        rain, snow = any(c in wx for c in RAIN), any(c in wx for c in SNOW)
        if rain and snow:
            d["mix"] += 1
        elif rain:
            d["rain"] += 1
        elif snow:
            d["snow"] += 1
        # p01i: precipitation since the top of the hour; keep the largest per hour
        if (p := _f(row["p01i"])) is not None:
            hour = when.strftime("%H")
            d["precip_in"][hour] = max(d["precip_in"][hour], p)
    out = {}
    for day, d in days.items():
        t = d["t"]
        out[day] = {"t_mean": round(sum(t) / len(t), 1) if t else None,
                    "t_min": round(min(t), 1) if t else None, "t_max": round(max(t), 1) if t else None,
                    "gust_kmh": round(d["gust"], 0), "precip_mm": round(sum(d["precip_in"].values()) * 25.4, 1),
                    "rain": d["rain"], "snow": d["snow"], "mix": d["mix"], "reports": d["n"]}
    return out, where


def main() -> int:
    session = make_session()
    session.headers["User-Agent"] = "wild-ice-reference"
    end = date.today()
    saved = {}
    for icao, name in STATIONS.items():
        try:
            days, where = metar_days(session, icao, end)
        except Exception as exc:
            print(f"{icao}: {exc}")
            continue
        model = {}
        if where and where[0] is not None:
            cell = (round(where[0], 1), round(where[1], 1))
            pts = {cell: where}
            for a, b in ((START, date(2023, 12, 31)), (date(2024, 1, 1), end)):
                for d in fetch_daily([cell], a, b, session, archive=True, points=pts)[cell]:
                    model[d.day.isoformat()] = [d.t_min, d.t_max, d.t_mean, d.snowfall_cm, d.rain_mm, d.gust_kmh]
            for d in fetch_daily([cell], end - timedelta(days=14), end, session, archive=False, points=pts)[cell]:
                model[d.day.isoformat()] = [d.t_min, d.t_max, d.t_mean, d.snowfall_cm, d.rain_mm, d.gust_kmh]
        saved[icao] = {"name": name, "where": where, "metar": days, "open_meteo": model}
        print(f"{icao} {name}: {len(days)} METAR days, {len(model)} Open-Meteo days")
        time.sleep(5)  # be gentle with the free services
    with gzip.open(OUT, "wt", encoding="utf-8") as f:
        json.dump(saved, f, separators=(",", ":"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
