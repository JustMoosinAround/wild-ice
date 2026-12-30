# Ice forecast

> How Wild Ice carries the ice model past today on the weather forecast, what it shows, and how it gets checked.

---

## What it does

The daily run already replays each lake's season to today. The forecast keeps stepping the same model on forecast weather, so it needs no new physics. It never changes today's label, alerts or the reset rules.

- **16-day run:** Open-Meteo's forecast, one run per lake. Gives the dates a lake page leads with.
- **Odds to 35 days:** NOAA's GEFS ensemble, 31 members, one run per member. Each output becomes a share of members.
- **Lake page:** an "Ice forecast (experimental)" section under the satellite passes, shown to the owner only until `site.ice_forecast_public` is on.

---

## What it predicts

| Output | When it shows | How |
|---|---|---|
| **Ice forms** | Open water today | First day the ice reaches `ice.open_cm` |
| **2 in of ice** | Thinner than `ice.skate_cm` today | First day the ice reaches `ice.skate_cm` |
| **Bare ice lasts until** | Likely black ice today | Last day before more than `snow.cover_cm` of new snow, or a thaw |
| **Thaw-weakened** | Any frozen lake | First day past `thaw.weak_cdd` thaw degree-days |
| **Thaw, then a freeze** | Snow covered today, with no more than `snow.light_fades_cm` of snow lying on the ice | The model's refreeze reset: light snow may crust or clear |
| **Chance of skateable ice** | Within 150 km of an ensemble point | Share of members bare, or with new ice and no snow on it |

> **Note:** On lakes past the size or depth the water lag was fitted on (its 50-day cap: about 35,000 acres, or very deep lakes such as Kenai Lake), freeze-up dates show as a rough guess. Such lakes freeze in patches over weeks, which the model can't show.

> **Important:** A forecast can't see the surface. It starts from today's label and changes it only on modelled events: thin ice, new snow or a thaw. Only a satellite look or a report shows bare ice.

---

## Forecast label rules

Each forecast day, for each run, the first rule that matches wins.

1. Open water: thinner than `ice.open_cm`.
2. Freezing: thinner than `ice.skate_cm`.
3. Ice that was open or thin earlier in the forecast: snow covered after more than `snow.cover_cm` since it formed, thaw-weakened after a thaw, otherwise new ice. On a very big lake, unknown instead of new ice.
4. Snow covered: snow covered today, or more than `snow.cover_cm` of new snow since today.
5. Thaw-weakened: past `thaw.weak_cdd`.
6. Otherwise today's label carries forward.

---

## Settings

All of these are in `config.yaml` under `forecast:` and `site:`.

- **`forecast.enabled`:** turns the whole forecast on or off.
- **`forecast.days`:** length of the 16-day run (1 to 16).
- **`forecast.ensemble_max_points`:** ensemble points per day, 30 by default, to stay well inside the free plan's 10,000 calls a day.
- **`site.ice_forecast_public`:** `false` shows the section to the owner only.

> **Tip:** Each lake moves its nearest ensemble point's members onto its own forecast cell. Temperatures and gusts shift by the mean difference, and snow and rain scale by the ratio of totals.

---

## How it gets checked

Two checks, because only one can look backward.

- **Past seasons:** `python -m reference.forecast.hindcast` reruns the 16-day forecast on ECMWF runs archived since March 2024, against the same model on the weather that happened. The `forecast-hindcast` workflow writes `reference/forecast/REPORT.md`.
- **Going forward:** the daily run logs each day's forecast to `state/forecast_log/`. Once the days pass, `python -m wildice.forecast_verify` scores it against the nowcast by lead day, next to "nothing changes".

```bash
# Score the logged forecasts from the last 30 days
python -m wildice.forecast_verify --days 30
```

> **Note:** No archive of past ensemble runs is public, so the odds can only be scored going forward.
