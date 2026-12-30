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
| **1** | 0.03 in | 0.18 in | -0.00 in |
| **2** | 0.11 in | 0.39 in | -0.03 in |
| **3** | 0.21 in | 0.61 in | -0.05 in |
| **4** | 0.27 in | 0.79 in | -0.05 in |
| **5** | 0.35 in | 0.96 in | -0.07 in |
| **6** | 0.45 in | 1.14 in | -0.08 in |
| **7** | 0.59 in | 1.35 in | -0.09 in |
| **8** | 0.72 in | 1.57 in | -0.12 in |
| **9** | 0.84 in | 1.75 in | -0.11 in |
| **10** | 0.95 in | 1.93 in | -0.11 in |
| **11** | 1.07 in | 2.12 in | -0.11 in |
| **12** | 1.24 in | 2.33 in | -0.12 in |
| **13** | 1.37 in | 2.58 in | -0.15 in |

---

## Surface class by lead day

Weather-only classes (thin, snow, bare, thaw) against the same rules on the weather that happened. "No forecast" keeps the issue day's class. "Changes" counts lake-days whose class changed from the issue day, and how many of those the forecast called.

| Lead day | Forecast right | No forecast right | Changes caught |
|---|---|---|---|
| **1** | 99% | 98% | 53 of 69 |
| **2** | 98% | 96% | 73 of 110 |
| **3** | 98% | 94% | 112 of 160 |
| **4** | 97% | 94% | 118 of 184 |
| **5** | 97% | 92% | 170 of 229 |
| **6** | 96% | 91% | 175 of 251 |
| **7** | 95% | 90% | 198 of 293 |
| **8** | 95% | 88% | 222 of 333 |
| **9** | 95% | 88% | 245 of 344 |
| **10** | 94% | 87% | 262 of 378 |
| **11** | 94% | 86% | 276 of 396 |
| **12** | 93% | 85% | 285 of 426 |
| **13** | 92% | 84% | 307 of 464 |

---

## Events

For issue days that start open or bare, the first day the class changes on the weather that happened, and how far off the forecast's day was (within the 15 days).

| Event | Cases | Same day | Within 1 day | Within 2 days | Missed |
|---|---|---|---|---|---|
| **Freeze-up (open to ice)** | 259 | 86 | 147 | 172 | 49 |
| **Bare ice ends (snow)** | 172 | 36 | 81 | 101 | 26 |
| **Bare ice ends (thaw)** | 62 | 40 | 46 | 46 | 16 |

---

## Against measured ice

Measured days that fell inside a forecast. The model's own thick bias (see reference/measured/FINDINGS.md) shows in both columns.

- **Forecast minus measured:** mean -0.9 in, typical miss 5.2 in (n=206)
- **Model on actual weather minus measured:** mean -0.9 in, typical miss 5.3 in
- **No forecast minus measured:** mean -2.1 in, typical miss 5.1 in
