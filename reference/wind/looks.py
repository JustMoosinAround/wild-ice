"""Clear satellite looks at the big lakes in reference/wind/cases.yaml, for checking when
the model has them open or frozen. Walled off: nothing in the daily run reads this.

    CDSE_CLIENT_ID=... CDSE_CLIENT_SECRET=... python -m reference.wind.looks

For each lake and season (Oct 15 to the season's end in cases.yaml), asks Copernicus for
every clear Sentinel-2 and Landsat look and classifies it the way the daily run does.
Landsat's thermal band tells open water (dark, above freezing) from ice; a white lake is
snow on ice. Writes looks.json here: {"lake|season end": [[day, sensor, class, temp C]]}.
"""
from __future__ import annotations

import json
import os
from datetime import date
from pathlib import Path

import yaml

from wildice.catalog import load_catalog
from wildice.config import load_config
from wildice.imagery import CopernicusClient
from wildice.score import classify_ls, classify_s2
from wildice.weather import make_session

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent


def main() -> int:
    cfg = load_config(ROOT / "config.yaml")
    lakes = {l.id: l for l in load_catalog(ROOT / "site" / "data" / "lakes.geojson")}
    doc = yaml.safe_load((HERE / "cases.yaml").read_text(encoding="utf-8"))
    client = CopernicusClient(os.environ["CDSE_CLIENT_ID"], os.environ["CDSE_CLIENT_SECRET"], make_session())
    out: dict[str, list] = {}
    for lid in doc["seasons"]["lakes"]:
        lake = lakes[lid]
        for end in doc["seasons"]["ends"]:
            end = end if isinstance(end, date) else date.fromisoformat(str(end))
            start = date(end.year - 1, 10, 15)
            rows = []
            try:
                for obs in client.s2_stats(lake.interior, start, end):
                    cls = classify_s2(obs, cfg)
                    if cls is not None:
                        rows.append([obs.day.isoformat(), "s2", str(cls), None])
                for obs in client.ls_stats(lake.interior, start, end):
                    cls = classify_ls(obs, cfg)
                    if cls is not None:
                        rows.append([obs.day.isoformat(), "ls", str(cls), obs.temp_c])
            except Exception as exc:  # one lake's failure shouldn't lose the rest
                print(f"{lake.name} {end}: {exc}")
            out[f"{lid}|{end}"] = sorted(rows)
            print(f"{lake.name} {end}: {len(rows)} clear looks")
    (HERE / "looks.json").write_text(json.dumps(out, indent=0), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
