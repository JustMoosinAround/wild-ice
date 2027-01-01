# Wind on big lakes and slow-freezing slush

> Written by `python -m reference.wind.replay compare`. Walled off: nothing in the daily run reads this.

Versions: **Dec 29** = before PR #11; **#11** = slush freezes at the day's rate, wind on big lakes (lakes of 1,000+ acres: no catch in gusts of 60+ km/h, ice under 12 cm breaks up in gusts of 80+ km/h); **now** = #11 plus part of near-freezing rain as snow (share 0.8 - 0.3 x mean C) and 1.35 days of water lag per meter of depth on big lakes.

---

## What people saw

| day | lake | seen | Dec 29 | #11 | now |
|---|---|---|---|---|---|
| 2027-01-01 | Portage Lake | open | 22 in | none | none |
| 2024-01-18 | Portage Lake | skated | 63 in | 7 in | 7 in |
| 2024-01-25 | Skilak Lake | skated | 14 in | 13 in | 13 in |
| 2024-01-29 | Skilak Lake | skated | 14 in | 14 in | 14 in |
| 2025-02-15 | Skilak Lake | skated | 15 in | 14 in | 15 in |
| 2025-01-01 | Eklutna Lake | skated | 5 in | 5 in | 5 in |
| 2025-01-04 | Eklutna Lake | skated | 6 in | 6 in | 8 in |
| 2025-12-16 | Grant Lake | skated | 14 in | 14 in | 12 in |
| 2025-12-19 | Grant Lake | skated | 17 in | 17 in | 15 in |
| 2025-01-17 | Hidden Lake | skated | 6 in | 4 in | 4 in |
| 2024-11-21 | Lower Trail Lake | skated | 7 in | 7 in | 7 in |
| 2026-03-14 | Kenai Lake | skated | 37 in | 37 in | 35 in |
| 2025-11-14 | Byers Lake | skated | 3 in | 3 in | 3 in |
| 2025-11-10 | Kashwitna Lake | skated | 3 in | 3 in | 3 in |

## Measured ice on lakes of 800+ acres

| day | lake | measured | Dec 29 | #11 | now |
|---|---|---|---|---|---|
| 2019-12-12 | Big Lake | 17.3 in | 21.7 in | 21.7 in | 21.7 in |
| 2020-11-30 | Big Lake | 22.6 in | 16.7 in | 16.7 in | 16.7 in |
| 2020-12-29 | Big Lake | 26.9 in | 19.8 in | 19.8 in | 19.8 in |
| 2021-01-29 | Big Lake | 28.3 in | 23.1 in | 23.1 in | 23.1 in |
| 2021-02-26 | Big Lake | 31.0 in | 27.5 in | 27.5 in | 27.5 in |
| 2021-03-25 | Big Lake | 32.2 in | 30.4 in | 30.4 in | 30.4 in |
| 2021-11-04 | Big Lake | 5.5 in | 0.0 in | 0.0 in | 0.0 in |
| 2021-12-02 | Red Shirt Lake | 11.0 in | 14.2 in | 14.2 in | 14.2 in |
| 2021-12-04 | Portage Lake | 3.0 in | 21.2 in | 20.7 in | 3.1 in |
| 2022-03-22 | Big Lake | 39.4 in | 30.3 in | 29.9 in | 29.9 in |
| 2022-04-15 | Big Lake | 51.2 in | 31.3 in | 30.9 in | 30.9 in |
| 2024-12-30 | Birch Lake | 14.0 in | 13.4 in | 10.9 in | 10.9 in |
| 2025-01-03 | r4436387 | 15.0 in | 8.3 in | 7.9 in | 7.9 in |
| 2025-02-05 | Birch Lake | 20.0 in | 17.5 in | 14.8 in | 14.8 in |
| 2025-02-28 | Birch Lake | 26.0 in | 19.1 in | 16.4 in | 16.4 in |
| 2025-03-20 | Healy Lake | 33.9 in | 15.0 in | 14.0 in | 14.0 in |
| 2025-03-21 | Harding Lake | 29.9 in | 19.9 in | 19.2 in | 19.2 in |
| 2025-04-01 | Birch Lake | 30.0 in | 20.5 in | 17.8 in | 17.8 in |
| 2025-04-09 | Nunavakanukakslak Lake | 35.0 in | 26.3 in | 25.9 in | 25.9 in |
| 2025-12-01 | Birch Lake | 11.0 in | 6.9 in | 6.9 in | 6.9 in |
| 2025-12-31 | Birch Lake | 19.0 in | 13.4 in | 12.3 in | 12.3 in |
| 2026-02-03 | Birch Lake | 22.0 in | 18.1 in | 16.4 in | 16.4 in |
| 2026-03-02 | Birch Lake | 27.0 in | 25.9 in | 23.6 in | 23.6 in |
| 2026-04-01 | Birch Lake | 30.0 in | 28.0 in | 25.6 in | 25.6 in |
| 2026-11-02 | Birch Lake | 1.0 in | 0.0 in | 0.0 in | 0.0 in |
| 2026-12-01 | Birch Lake | 13.0 in | 6.3 in | 5.8 in | 5.8 in |

## First catch each season, and the ice at its end

| lake | season | Dec 29 | #11 | now |
|---|---|---|---|---|
| Portage Lake | 2021-22 | Nov 20; 131 in on Mar 31 | Nov 20; 67 in on Mar 31 | Nov 25, 3 breakups; 30 in on Mar 31 |
| Portage Lake | 2022-23 | Dec 04; 119 in on Mar 31 | Dec 04; 95 in on Mar 31 | Dec 13; 56 in on Mar 31 |
| Portage Lake | 2023-24 | Dec 13; 105 in on Mar 31 | Dec 13, 3 breakups; 42 in on Mar 31 | Dec 25, 1 breakup; 31 in on Mar 31 |
| Portage Lake | 2024-25 | Nov 22, 2 breakups; 14 in on Mar 31 | Nov 22, 3 breakups; 6 in on Mar 31 | Nov 29, 3 breakups; 2 in on Mar 31 |
| Portage Lake | 2025-26 | Dec 09; 56 in on Mar 31 | Dec 09; 55 in on Mar 31 | Dec 12; 37 in on Mar 31 |
| Portage Lake | 2026-27 | Dec 19; 22 in on Jan 01 | Dec 19, 2 breakups; none on Jan 01 | Dec 28, 1 breakup; none on Jan 01 |
| Skilak Lake | 2021-22 | Nov 25; 32 in on Mar 31 | Nov 25; 31 in on Mar 31 | Nov 25; 25 in on Mar 31 |
| Skilak Lake | 2022-23 | Dec 08; 37 in on Mar 31 | Dec 08; 37 in on Mar 31 | Dec 08; 37 in on Mar 31 |
| Skilak Lake | 2023-24 | Dec 14; 20 in on Mar 31 | Dec 14; 19 in on Mar 31 | Dec 14; 18 in on Mar 31 |
| Skilak Lake | 2024-25 | Dec 01, 1 breakup; 13 in on Mar 31 | Dec 01, 1 breakup; 11 in on Mar 31 | Dec 01, 1 breakup; 12 in on Mar 31 |
| Skilak Lake | 2025-26 | Dec 12; 36 in on Mar 31 | Dec 12; 35 in on Mar 31 | Dec 12; 32 in on Mar 31 |
| Skilak Lake | 2026-27 | Dec 21; 7 in on Jan 01 | Dec 21; 7 in on Jan 01 | Dec 21; 7 in on Jan 01 |
| Kenai Lake | 2021-22 | Nov 23; 35 in on Mar 31 | Nov 23; 34 in on Mar 31 | Nov 23; 34 in on Mar 31 |
| Kenai Lake | 2022-23 | Dec 07; 44 in on Mar 31 | Dec 07; 35 in on Mar 31 | Dec 07; 35 in on Mar 31 |
| Kenai Lake | 2023-24 | Dec 14; 34 in on Mar 31 | Dec 14; 33 in on Mar 31 | Dec 14; 32 in on Mar 31 |
| Kenai Lake | 2024-25 | Dec 01, 2 breakups; 16 in on Mar 31 | Dec 01, 2 breakups; 15 in on Mar 31 | Dec 01, 2 breakups; 15 in on Mar 31 |
| Kenai Lake | 2025-26 | Dec 12; 38 in on Mar 31 | Dec 12; 38 in on Mar 31 | Dec 12; 36 in on Mar 31 |
| Kenai Lake | 2026-27 | Dec 20; 14 in on Jan 01 | Dec 20; 12 in on Jan 01 | Dec 20; 12 in on Jan 01 |
| Tustumena Lake | 2021-22 | Nov 23; 27 in on Mar 31 | Nov 23; 27 in on Mar 31 | Nov 23; 27 in on Mar 31 |
| Tustumena Lake | 2022-23 | Dec 09; 35 in on Mar 31 | Dec 09; 29 in on Mar 31 | Dec 09; 29 in on Mar 31 |
| Tustumena Lake | 2023-24 | Dec 21; 23 in on Mar 31 | Dec 21; 22 in on Mar 31 | Dec 21; 21 in on Mar 31 |
| Tustumena Lake | 2024-25 | Jan 03; 26 in on Mar 31 | Jan 03; 25 in on Mar 31 | Jan 03; 17 in on Mar 31 |
| Tustumena Lake | 2025-26 | Dec 19; 34 in on Mar 31 | Dec 19; 34 in on Mar 31 | Dec 19; 29 in on Mar 31 |
| Tustumena Lake | 2026-27 | Dec 30; 2 in on Jan 01 | Dec 30; 2 in on Jan 01 | Dec 30; 2 in on Jan 01 |
| Eklutna Lake | 2021-22 | Nov 20; 59 in on Mar 31 | Nov 20; 52 in on Mar 31 | Nov 20; 51 in on Mar 31 |
| Eklutna Lake | 2022-23 | Dec 01; 59 in on Mar 31 | Dec 01; 58 in on Mar 31 | Dec 01; 57 in on Mar 31 |
| Eklutna Lake | 2023-24 | Dec 10; 37 in on Mar 31 | Dec 12; 33 in on Mar 31 | Dec 12; 32 in on Mar 31 |
| Eklutna Lake | 2024-25 | Dec 20; 10 in on Mar 31 | Dec 20; 9 in on Mar 31 | Dec 28; 5 in on Mar 31 |
| Eklutna Lake | 2025-26 | Dec 11; 48 in on Mar 31 | Dec 11; 47 in on Mar 31 | Dec 11; 41 in on Mar 31 |
| Eklutna Lake | 2026-27 | Dec 15; 10 in on Jan 01 | Dec 15; 9 in on Jan 01 | Dec 15; 9 in on Jan 01 |
| Grant Lake | 2021-22 | Nov 17; 82 in on Mar 31 | Nov 17; 69 in on Mar 31 | Nov 21; 62 in on Mar 31 |
| Grant Lake | 2022-23 | Nov 28; 89 in on Mar 31 | Nov 28; 70 in on Mar 31 | Dec 02; 68 in on Mar 31 |
| Grant Lake | 2023-24 | Dec 07; 70 in on Mar 31 | Dec 07, 1 breakup; 58 in on Mar 31 | Dec 12; 57 in on Mar 31 |
| Grant Lake | 2024-25 | Nov 19, 2 breakups; 33 in on Mar 31 | Nov 19, 4 breakups; 21 in on Mar 31 | Nov 28, 3 breakups; 13 in on Mar 31 |
| Grant Lake | 2025-26 | Dec 08; 44 in on Mar 31 | Dec 08; 43 in on Mar 31 | Dec 10; 38 in on Mar 31 |
| Grant Lake | 2026-27 | Dec 10; 45 in on Jan 01 | Dec 10, 1 breakup; 23 in on Jan 01 | Dec 19; 18 in on Jan 01 |
| Cooper Lake | 2021-22 | Nov 16; 44 in on Mar 31 | Nov 16; 42 in on Mar 31 | Nov 19; 44 in on Mar 31 |
| Cooper Lake | 2022-23 | Nov 19; 53 in on Mar 31 | Nov 19; 49 in on Mar 31 | Nov 27; 50 in on Mar 31 |
| Cooper Lake | 2023-24 | Nov 20; 65 in on Mar 31 | Nov 20; 63 in on Mar 31 | Dec 04; 52 in on Mar 31 |
| Cooper Lake | 2024-25 | Nov 18; 32 in on Mar 31 | Nov 18; 32 in on Mar 31 | Nov 23; 28 in on Mar 31 |
| Cooper Lake | 2025-26 | Nov 25; 51 in on Mar 31 | Nov 25; 51 in on Mar 31 | Dec 07; 44 in on Mar 31 |
| Cooper Lake | 2026-27 | Nov 30; 24 in on Jan 01 | Nov 30; 23 in on Jan 01 | Dec 09; 16 in on Jan 01 |
| Upper Trail Lake | 2021-22 | Nov 17; 37 in on Mar 31 | Nov 17; 36 in on Mar 31 | Nov 17; 36 in on Mar 31 |
| Upper Trail Lake | 2022-23 | Nov 28; 37 in on Mar 31 | Nov 28; 31 in on Mar 31 | Nov 29; 30 in on Mar 31 |
| Upper Trail Lake | 2023-24 | Dec 07; 51 in on Mar 31 | Dec 07; 49 in on Mar 31 | Dec 07; 43 in on Mar 31 |
| Upper Trail Lake | 2024-25 | Nov 19, 1 breakup; 19 in on Mar 31 | Nov 19, 1 breakup; 18 in on Mar 31 | Nov 20, 2 breakups; 15 in on Mar 31 |
| Upper Trail Lake | 2025-26 | Dec 07; 39 in on Mar 31 | Dec 07; 39 in on Mar 31 | Dec 07; 35 in on Mar 31 |
| Upper Trail Lake | 2026-27 | Dec 05; 16 in on Jan 01 | Dec 05, 1 breakup; 12 in on Jan 01 | Dec 09, 1 breakup; 12 in on Jan 01 |
| Hidden Lake | 2021-22 | Nov 17; 24 in on Mar 31 | Nov 17; 23 in on Mar 31 | Nov 17; 17 in on Mar 31 |
| Hidden Lake | 2022-23 | Nov 28; 38 in on Mar 31 | Nov 28; 34 in on Mar 31 | Nov 28; 33 in on Mar 31 |
| Hidden Lake | 2023-24 | Dec 04; 23 in on Mar 31 | Dec 04; 21 in on Mar 31 | Dec 04; 17 in on Mar 31 |
| Hidden Lake | 2024-25 | Nov 22, 1 breakup; 2 in on Mar 31 | Nov 22, 2 breakups; 5 in on Mar 31 | Nov 22, 2 breakups; 4 in on Mar 31 |
| Hidden Lake | 2025-26 | Dec 08; 29 in on Mar 31 | Dec 08; 29 in on Mar 31 | Dec 08; 29 in on Mar 31 |
| Hidden Lake | 2026-27 | Dec 15; 11 in on Jan 01 | Dec 15; 10 in on Jan 01 | Dec 15; 10 in on Jan 01 |
| Crescent Lake | 2021-22 | Nov 12; 85 in on Mar 31 | Nov 12; 75 in on Mar 31 | Nov 12; 69 in on Mar 31 |
| Crescent Lake | 2022-23 | Nov 25; 49 in on Mar 31 | Nov 27; 46 in on Mar 31 | Nov 27; 45 in on Mar 31 |
| Crescent Lake | 2023-24 | Nov 19; 83 in on Mar 31 | Nov 19; 75 in on Mar 31 | Nov 19; 65 in on Mar 31 |
| Crescent Lake | 2024-25 | Nov 17; 52 in on Mar 31 | Nov 17; 51 in on Mar 31 | Nov 17; 29 in on Mar 31 |
| Crescent Lake | 2025-26 | Nov 22; 38 in on Mar 31 | Nov 22; 38 in on Mar 31 | Nov 22; 34 in on Mar 31 |
| Crescent Lake | 2026-27 | Nov 28; 27 in on Jan 01 | Nov 28; 27 in on Jan 01 | Nov 28; 27 in on Jan 01 |
| Big Lake | 2021-22 | Nov 08; 31 in on Mar 31 | Nov 08; 30 in on Mar 31 | Nov 08; 30 in on Mar 31 |
| Big Lake | 2022-23 | Oct 29; 26 in on Mar 31 | Oct 29; 25 in on Mar 31 | Oct 29; 25 in on Mar 31 |
| Big Lake | 2023-24 | Oct 28; 27 in on Mar 31 | Oct 28; 26 in on Mar 31 | Oct 28; 26 in on Mar 31 |
| Big Lake | 2024-25 | Oct 26; 29 in on Mar 31 | Oct 26; 28 in on Mar 31 | Oct 26; 28 in on Mar 31 |
| Big Lake | 2025-26 | Nov 07; 28 in on Mar 31 | Nov 07; 27 in on Mar 31 | Nov 07; 27 in on Mar 31 |
| Big Lake | 2026-27 | Oct 27; 13 in on Jan 01 | Oct 27; 12 in on Jan 01 | Oct 27; 12 in on Jan 01 |
| Big Lake | 2021-22 | Nov 17; 32 in on Mar 31 | Nov 17; 31 in on Mar 31 | Nov 17; 31 in on Mar 31 |
| Big Lake | 2022-23 | Nov 21; 28 in on Mar 31 | Nov 21; 27 in on Mar 31 | Nov 21; 27 in on Mar 31 |
| Big Lake | 2023-24 | Nov 19; 31 in on Mar 31 | Nov 19; 30 in on Mar 31 | Nov 19; 29 in on Mar 31 |
| Big Lake | 2024-25 | Nov 19; 19 in on Mar 31 | Nov 19; 18 in on Mar 31 | Nov 19; 18 in on Mar 31 |
| Big Lake | 2025-26 | Nov 22; 30 in on Mar 31 | Nov 22; 30 in on Mar 31 | Nov 22; 30 in on Mar 31 |
| Big Lake | 2026-27 | Nov 27; 12 in on Jan 01 | Nov 27; 11 in on Jan 01 | Nov 27; 11 in on Jan 01 |
| Lake Louise | 2021-22 | Nov 12; 42 in on Mar 31 | Nov 12; 41 in on Mar 31 | Nov 12; 41 in on Mar 31 |
| Lake Louise | 2022-23 | Nov 05; 29 in on Mar 31 | Nov 05; 27 in on Mar 31 | Nov 05; 27 in on Mar 31 |
| Lake Louise | 2023-24 | Nov 15; 27 in on Mar 31 | Nov 15; 24 in on Mar 31 | Nov 15; 24 in on Mar 31 |
| Lake Louise | 2024-25 | Nov 12; 25 in on Mar 31 | Nov 12; 24 in on Mar 31 | Nov 12; 24 in on Mar 31 |
| Lake Louise | 2025-26 | Nov 15; 26 in on Mar 31 | Nov 15; 24 in on Mar 31 | Nov 15; 24 in on Mar 31 |
| Lake Louise | 2026-27 | Nov 18; 11 in on Jan 01 | Nov 20; 15 in on Jan 01 | Nov 20; 15 in on Jan 01 |
| Iliamna Lake | 2021-22 | Nov 26; 38 in on Mar 31 | Nov 26; 38 in on Mar 31 | Nov 26; 27 in on Mar 31 |
| Iliamna Lake | 2022-23 | Feb 07; 19 in on Mar 31 | Feb 07; 16 in on Mar 31 | Feb 07; 15 in on Mar 31 |
| Iliamna Lake | 2023-24 | Dec 28; 27 in on Mar 31 | Dec 28, 2 breakups; 24 in on Mar 31 | Dec 28, 2 breakups; 22 in on Mar 31 |
| Iliamna Lake | 2024-25 | Feb 05, 2 breakups; 6 in on Mar 31 | Feb 05, 3 breakups; 6 in on Mar 31 | Feb 05, 3 breakups; 6 in on Mar 31 |
| Iliamna Lake | 2025-26 | Dec 21; 27 in on Mar 31 | Dec 21; 26 in on Mar 31 | Dec 21; 26 in on Mar 31 |
| Iliamna Lake | 2026-27 | Dec 31; 4 in on Jan 01 | Dec 31; 4 in on Jan 01 | Dec 31; 4 in on Jan 01 |

## Portage Lake day by day

| day | mean C | gust km/h | snow cm | rain mm | Dec 29 | #11 | now |
|---|---|---|---|---|---|---|---|
| 2026-11-23 | -4.9 | 28 | 0.0 | 0.0 | none | none | none |
| 2026-11-24 | -6.5 | 22 | 0.0 | 0.0 | none | none | none |
| 2026-11-25 | -5.5 | 13 | 0.0 | 0.0 | none | none | none |
| 2026-11-26 | -1.5 | 24 | 1.2 | 0.1 | none | none | none |
| 2026-11-27 | +2.7 | 59 | 0.0 | 24.3 | none | none | none |
| 2026-11-28 | -5.5 | 30 | 0.8 | 0.2 | none | none | none |
| 2026-11-29 | -5.2 | 17 | 0.0 | 0.0 | none | none | none |
| 2026-11-30 | -0.8 | 50 | 11.5 | 0.0 | none | none | none |
| 2026-12-01 | +1.1 | 73 | 9.6 | 19.4 | none | none | none |
| 2026-12-02 | -1.0 | 46 | 2.2 | 0.1 | none | none | none |
| 2026-12-03 | +2.1 | 100 | 4.3 | 38.5 | none | none | none |
| 2026-12-04 | -0.2 | 28 | 2.9 | 0.5 | none | none | none |
| 2026-12-05 | -2.2 | 22 | 0.0 | 0.0 | none | none | none |
| 2026-12-06 | -0.9 | 69 | 6.0 | 1.2 | none | none | none |
| 2026-12-07 | +2.6 | 89 | 0.4 | 36.5 | none | none | none |
| 2026-12-08 | +2.0 | 37 | 1.3 | 9.8 | none | none | none |
| 2026-12-09 | -1.6 | 23 | 1.3 | 0.1 | none | none | none |
| 2026-12-10 | -11.7 | 26 | 0.1 | 0.0 | none | none | none |
| 2026-12-11 | -1.1 | 102 | 15.6 | 2.2 | none | none | none |
| 2026-12-12 | +2.5 | 112 | 1.3 | 45.9 | none | none | none |
| 2026-12-13 | +0.2 | 35 | 7.5 | 1.3 | none | none | none |
| 2026-12-14 | -4.9 | 53 | 1.8 | 0.0 | none | none | none |
| 2026-12-15 | -10.9 | 42 | 2.0 | 0.0 | none | none | none |
| 2026-12-16 | -4.7 | 66 | 15.2 | 0.7 | none | none | none |
| 2026-12-17 | +2.2 | 77 | 2.4 | 26.8 | none | none | none |
| 2026-12-18 | -1.3 | 40 | 4.9 | 0.8 | none | none | none |
| 2026-12-19 | -7.9 | 24 | 0.2 | 0.0 | 1 in | 1 in | none |
| 2026-12-20 | -15.7 | 20 | 0.0 | 0.0 | 3 in | 3 in | none |
| 2026-12-21 | -11.6 | 85 | 2.8 | 0.2 | 4 in | none | none |
| 2026-12-22 | +1.1 | 102 | 16.3 | 30.5 | 4 in | none | none |
| 2026-12-23 | +0.6 | 46 | 16.2 | 10.3 | 4 in | none | none |
| 2026-12-24 | -0.3 | 35 | 6.6 | 0.1 | 17 in | none | none |
| 2026-12-25 | -2.5 | 41 | 6.0 | 0.0 | 18 in | 1 in | none |
| 2026-12-26 | -2.2 | 27 | 3.0 | 0.0 | 20 in | 1 in | none |
| 2026-12-27 | -9.7 | 21 | 0.0 | 0.0 | 20 in | 1 in | none |
| 2026-12-28 | -11.8 | 18 | 0.0 | 0.0 | 20 in | 1 in | 2 in |
| 2026-12-29 | -10.8 | 17 | 0.6 | 0.0 | 20 in | 2 in | 4 in |
| 2026-12-30 | -7.6 | 17 | 7.0 | 0.0 | 21 in | 2 in | 4 in |
| 2026-12-31 | -5.0 | 38 | 3.2 | 0.0 | 22 in | 2 in | 4 in |
| 2027-01-01 | +1.9 | 91 | 5.0 | 26.7 | 22 in | none | none |

## Clear satellite looks (Nov to Mar)

Landsat dark and above freezing = open water; white, or dark and below freezing = ice. Early-season Landsat 'ice' on deep lakes may be cold open water.

| | Dec 29 | #11 | now |
|---|---|---|---|
| **agree** | 932 | 932 | 927 |
| **model has ice, satellite sees open water** | 0 | 0 | 0 |
| **model has open water, satellite sees ice** | 67 | 67 | 72 |
