# Forward forecast on past seasons

> Written by `python -m reference.forecast.hindcast`. The ice model carried forward on past ECMWF IFS forecast runs, against the same model on the weather that happened. Nothing in the daily run reads this.

- **Lakes:** 30 with measured ice
- **Issue days:** 101, every 5 days from 2024-03-15 to 2026-12-05, October to mid-April
- **Lake-days scored:** 36660

---

## Thickness by lead day

Typical miss (mean absolute difference) against the model run on the weather that happened. "No forecast" holds today's thickness flat.

| Lead day | Forecast | No forecast | Forecast bias |
|---|---|---|---|
| **1** | 0.05 in | 0.30 in | -0.00 in |
| **2** | 0.09 in | 0.59 in | -0.01 in |
| **3** | 0.15 in | 0.87 in | +0.01 in |
| **4** | 0.20 in | 1.16 in | +0.02 in |
| **5** | 0.27 in | 1.43 in | +0.02 in |
| **6** | 0.36 in | 1.71 in | +0.05 in |
| **7** | 0.45 in | 1.98 in | +0.10 in |
| **8** | 0.56 in | 2.24 in | +0.15 in |
| **9** | 0.69 in | 2.53 in | +0.22 in |
| **10** | 0.84 in | 2.81 in | +0.31 in |
| **11** | 0.97 in | 3.07 in | +0.37 in |
| **12** | 1.12 in | 3.34 in | +0.45 in |
| **13** | 1.27 in | 3.61 in | +0.51 in |

---

## Surface class by lead day

Weather-only classes (thin, snow, bare, thaw) against the same rules on the weather that happened. "No forecast" keeps the issue day's class. "Changes" counts lake-days whose class changed from the issue day, and how many of those the forecast called.

| Lead day | Forecast right | No forecast right | Changes caught |
|---|---|---|---|
| **1** | 99% | 97% | 57 of 75 |
| **2** | 98% | 96% | 75 of 114 |
| **3** | 98% | 95% | 108 of 152 |
| **4** | 97% | 93% | 119 of 189 |
| **5** | 97% | 92% | 165 of 232 |
| **6** | 95% | 91% | 177 of 251 |
| **7** | 95% | 90% | 196 of 291 |
| **8** | 94% | 89% | 228 of 321 |
| **9** | 95% | 88% | 254 of 347 |
| **10** | 94% | 86% | 267 of 382 |
| **11** | 94% | 86% | 284 of 394 |
| **12** | 94% | 85% | 298 of 417 |
| **13** | 93% | 84% | 320 of 444 |

---

## Events

For issue days that start open or bare, the first day the class changes on the weather that happened, and how far off the forecast's day was (within the 15 days).

| Event | Cases | Same day | Within 1 day | Within 2 days | Missed |
|---|---|---|---|---|---|
| **Freeze-up (open to ice)** | 240 | 87 | 153 | 186 | 17 |
| **Bare ice ends (snow)** | 168 | 37 | 78 | 96 | 24 |
| **Bare ice ends (thaw)** | 62 | 41 | 46 | 46 | 16 |

---

## Against measured ice

Measured days that fell inside a forecast. The model's own thick bias (see reference/measured/FINDINGS.md) shows in both columns.

- **Forecast minus measured:** mean +14.6 in, typical miss 16.5 in (n=202)
- **Model on actual weather minus measured:** mean +14.5 in, typical miss 16.5 in
- **No forecast minus measured:** mean +12.5 in, typical miss 15.2 in
