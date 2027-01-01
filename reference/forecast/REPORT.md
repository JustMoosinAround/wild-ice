# Forward forecast on past seasons

> Written by `python -m reference.forecast.hindcast`. The ice model carried forward on past ECMWF IFS forecast runs, against the same model on the weather that happened. Nothing in the daily run reads this.

- **Lakes:** 30 with measured ice
- **Issue days:** 102, every 5 days from 2024-03-15 to 2026-12-10, October to mid-April
- **Lake-days scored:** 37050

---

## Thickness by lead day

Typical miss (mean absolute difference) against the model run on the weather that happened. "No forecast" holds today's thickness flat.

| Lead day | Forecast | No forecast | Forecast bias |
|---|---|---|---|
| **1** | 0.02 in | 0.17 in | +0.00 in |
| **2** | 0.05 in | 0.33 in | -0.00 in |
| **3** | 0.12 in | 0.54 in | -0.01 in |
| **4** | 0.22 in | 0.74 in | -0.03 in |
| **5** | 0.26 in | 0.90 in | -0.01 in |
| **6** | 0.33 in | 1.06 in | -0.00 in |
| **7** | 0.42 in | 1.23 in | +0.03 in |
| **8** | 0.55 in | 1.44 in | +0.00 in |
| **9** | 0.70 in | 1.65 in | -0.00 in |
| **10** | 0.81 in | 1.81 in | +0.04 in |
| **11** | 0.92 in | 1.99 in | +0.04 in |
| **12** | 1.00 in | 2.16 in | +0.06 in |
| **13** | 1.15 in | 2.38 in | +0.04 in |

---

## Surface class by lead day

Weather-only classes (thin, snow, bare, thaw) against the same rules on the weather that happened. "No forecast" keeps the issue day's class. "Changes" counts lake-days whose class changed from the issue day, and how many of those the forecast called.

| Lead day | Forecast right | No forecast right | Changes caught |
|---|---|---|---|
| **1** | 99% | 97% | 65 of 88 |
| **2** | 98% | 95% | 93 of 133 |
| **3** | 98% | 94% | 130 of 181 |
| **4** | 96% | 92% | 141 of 221 |
| **5** | 97% | 91% | 200 of 252 |
| **6** | 95% | 90% | 203 of 292 |
| **7** | 95% | 89% | 224 of 324 |
| **8** | 94% | 87% | 250 of 363 |
| **9** | 94% | 86% | 266 of 388 |
| **10** | 93% | 85% | 289 of 415 |
| **11** | 93% | 84% | 306 of 444 |
| **12** | 93% | 84% | 321 of 464 |
| **13** | 92% | 82% | 348 of 502 |

---

## Events

For issue days that start open or bare, the first day the class changes on the weather that happened, and how far off the forecast's day was (within the 15 days).

| Event | Cases | Same day | Within 1 day | Within 2 days | Missed |
|---|---|---|---|---|---|
| **Freeze-up (open to ice)** | 255 | 85 | 160 | 187 | 28 |
| **Bare ice ends (snow)** | 189 | 46 | 97 | 111 | 27 |
| **Bare ice ends (thaw)** | 67 | 45 | 51 | 51 | 16 |

---

## Against measured ice

Measured days that fell inside a forecast. The model's own thick bias (see reference/measured/FINDINGS.md) shows in both columns.

- **Forecast minus measured:** mean -1.7 in, typical miss 5.5 in (n=206)
- **Model on actual weather minus measured:** mean -1.7 in, typical miss 5.6 in
- **No forecast minus measured:** mean -3.0 in, typical miss 5.4 in
