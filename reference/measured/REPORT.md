# Measured ice vs. the ice model

> Written by `python -m reference.measured.compare`. Weather-only replay of the ice model as it is in config.yaml.

## Summary

- **All:** n=151, model minus measured: mean -1.0 in, typical miss 4.5 in
- **dot:** n=1, model minus measured: mean -0.6 in, typical miss 0.6 in
- **muni:** n=4, model minus measured: mean +5.1 in, typical miss 5.1 in
- **nws:** n=146, model minus measured: mean -1.1 in, typical miss 4.5 in

---

## Each lake-day

| day | lake | source | measured | model | model − measured | snow on ice | model snow |
|---|---|---|---|---|---|---|---|
| 2019-10-16 | Smith Lake | nws | 2.8 in | 2.1 in | -0.7 in | 0 in | 0 in |
| 2019-10-16 | Big Trail Lake | nws | 2.9 in | 2.4 in | -0.6 in | 0 in | 0 in |
| 2019-10-18 | Smith Lake | nws | 3.3 in | 2.4 in | -0.9 in | 0 in | 0 in |
| 2019-10-26 | Big Trail Lake | nws | 3.5 in | 3.0 in | -0.5 in | 0 in | 1 in |
| 2019-10-30 | Smith Lake | nws | 4.7 in | 0.2 in | -4.4 in | 0 in | 1 in |
| 2019-11-12 | Smith Lake | nws | 10.2 in | 5.8 in | -4.4 in | 1 in | 3 in |
| 2019-11-22 | Smith Lake | nws | 10.4 in | 9.2 in | -1.2 in | 4 in | 4 in |
| 2019-12-12 | Big Lake | nws | 17.3 in | 21.7 in | +4.4 in | 10 in | 5 in |
| 2019-12-17 | Smith Lake | nws | 11.9 in | 13.2 in | +1.3 in | 8 in | 5 in |
| 2020-01-12 | Smith Lake | nws | 14.8 in | 17.5 in | +2.7 in | 11 in | 6 in |
| 2020-02-17 | Smith Lake | nws | 17.8 in | 22.8 in | +5.0 in | 15 in | 8 in |
| 2020-03-13 | Smith Lake | nws | 22.8 in | 25.5 in | +2.7 in | 14 in | 9 in |
| 2020-03-31 | Smith Lake | nws | 23.2 in | 29.1 in | +5.9 in | 16 in | 11 in |
| 2020-10-18 | Smith Lake | nws | 5.4 in | 4.0 in | -1.4 in | 0 in | 0 in |
| 2020-10-19 | Smith Lake | nws | 5.5 in | 4.5 in | -1.1 in | 1 in | 1 in |
| 2020-11-12 | Smith Lake | nws | 9.7 in | 11.2 in | +1.5 in | 13 in | 5 in |
| 2020-11-30 | Big Lake | nws | 22.6 in | 16.7 in | -5.9 in | 4 in | 3 in |
| 2020-12-08 | Smith Lake | nws | 15.1 in | 13.6 in | -1.5 in | 4 in | 5 in |
| 2020-12-29 | Big Lake | nws | 26.9 in | 19.8 in | -7.1 in | 9 in | 5 in |
| 2021-01-09 | Sand Lake | nws | 17.0 in | 32.0 in | +15.0 in |  | 12 in |
| 2021-01-09 | Delong Lake | nws | 15.2 in | 32.0 in | +16.8 in |  | 12 in |
| 2021-01-09 | Taku Lake | nws | 15.6 in | 31.0 in | +15.4 in |  | 12 in |
| 2021-01-09 | Smith Lake | nws | 19.6 in | 17.3 in | -2.3 in | 7 in | 5 in |
| 2021-01-29 | Big Lake | nws | 28.3 in | 23.1 in | -5.2 in | 10 in | 6 in |
| 2021-02-08 | Smith Lake | nws | 23.5 in | 20.5 in | -3.0 in | 12 in | 7 in |
| 2021-02-26 | Big Lake | nws | 31.0 in | 27.5 in | -3.5 in | 10 in | 6 in |
| 2021-02-26 | Smith Lake | nws | 24.9 in | 22.8 in | -2.1 in | 16 in | 9 in |
| 2021-03-25 | Big Lake | nws | 32.2 in | 30.4 in | -1.8 in | 11 in | 7 in |
| 2021-04-09 | Smith Lake | nws | 28.2 in | 32.7 in | +4.5 in | 27 in | 13 in |
| 2021-10-01 | Smith Lake | nws | 0.4 in | 0.0 in | -0.4 in | 0 in | 0 in |
| 2021-10-29 | Smith Lake | nws | 4.7 in | 3.3 in | -1.3 in | 1 in | 0 in |
| 2021-11-04 | Big Lake | nws | 5.5 in | 0.0 in | -5.5 in | 3 in | 0 in |
| 2021-11-12 | Smith Lake | nws | 6.8 in | 3.3 in | -3.5 in | 4 in | 1 in |
| 2021-11-30 | w461630526 | nws | 14.4 in | 8.8 in | -5.6 in | 4 in | 6 in |
| 2021-12-01 | Westchester Lagoon | nws | 10.0 in | 8.4 in | -1.6 in |  | 5 in |
| 2021-12-01 | Lower Fire Lake | nws | 10.5 in | 8.0 in | -2.5 in |  | 6 in |
| 2021-12-01 | Delong Lake | nws | 11.5 in | 6.8 in | -4.7 in |  | 5 in |
| 2021-12-01 | Beach Lake | nws | 9.0 in | 8.7 in | -0.3 in |  | 6 in |
| 2021-12-01 | Edmonds Lake | nws | 7.0 in | 8.0 in | +1.0 in |  | 6 in |
| 2021-12-01 | Mirror Lake | nws | 14.0 in | 8.0 in | -6.0 in |  | 6 in |
| 2021-12-01 | Cheney Lake | nws | 9.0 in | 9.0 in | +0.0 in |  | 6 in |
| 2021-12-01 | Goose Lake | nws | 10.0 in | 9.0 in | -1.0 in |  | 6 in |
| 2021-12-01 | Jewel Lake | nws | 11.5 in | 6.9 in | -4.6 in |  | 5 in |
| 2021-12-02 | Red Shirt Lake | nws | 11.0 in | 14.2 in | +3.2 in | 8 in | 3 in |
| 2021-12-02 | North Rolly Lake | nws | 11.0 in | 12.3 in | +1.3 in | 8 in | 5 in |
| 2021-12-03 | Byers Lake | nws | 7.0 in | 9.8 in | +2.8 in | 5 in | 4 in |
| 2021-12-04 | Portage Lake | nws | 3.0 in | 21.2 in | +18.2 in | 4 in | 11 in |
| 2021-12-07 | Smith Lake | nws | 12.6 in | 9.3 in | -3.3 in | 7 in | 3 in |
| 2021-12-31 | w461630526 | nws | 17.4 in | 17.1 in | -0.3 in | 12 in | 8 in |
| 2022-01-30 | w461630526 | nws | 20.4 in | 25.9 in | +5.5 in | 14 in | 12 in |
| 2022-02-14 | Smith Lake | nws | 25.7 in | 31.8 in | +6.1 in | 19 in | 11 in |
| 2022-02-21 | Shirley Lake | nws | 34.2 in | 67.5 in | +33.3 in | 5 in | 29 in |
| 2022-03-01 | w461630526 | nws | 30.2 in | 36.7 in | +6.5 in | 6 in | 15 in |
| 2022-03-22 | Big Lake | nws | 39.4 in | 30.3 in | -9.2 in | 44 in | 9 in |
| 2022-03-31 | w461630526 | nws | 32.3 in | 42.8 in | +10.5 in | 5 in | 15 in |
| 2022-04-15 | Big Lake | nws | 51.2 in | 31.3 in | -19.9 in | 20 in | 9 in |
| 2022-05-01 | w461630526 | nws | 25.1 in | 41.9 in | +16.8 in | 0 in | 0 in |
| 2022-11-01 | Smith Lake | nws | 6.2 in | 4.0 in | -2.2 in | 2 in | 1 in |
| 2022-11-10 | Big Trail Lake | nws | 11.4 in | 5.3 in | -6.1 in | 0 in | 2 in |
| 2022-11-26 | Smith Lake | nws | 11.8 in | 6.9 in | -5.0 in | 6 in | 3 in |
| 2023-01-03 | Smith Lake | nws | 17.9 in | 15.1 in | -2.8 in | 6 in | 5 in |
| 2023-01-03 | Big Trail Lake | nws | 18.5 in | 15.3 in | -3.2 in | 0 in | 5 in |
| 2023-02-06 | Big Trail Lake | nws | 22.0 in | 21.3 in | -0.7 in | 0 in | 8 in |
| 2023-03-27 | r8713695 | nws | 32.0 in | 30.5 in | -1.5 in |  | 10 in |
| 2023-10-05 | Smith Lake | nws | 0.4 in | 0.5 in | +0.1 in | 0 in | 0 in |
| 2023-10-26 | Smith Lake | nws | 5.0 in | 4.1 in | -0.9 in |  | 2 in |
| 2023-12-01 | Smith Lake | nws | 11.2 in | 8.1 in | -3.1 in | 6 in | 3 in |
| 2024-01-02 | Smith Lake | nws | 13.6 in | 14.7 in | +1.1 in |  | 6 in |
| 2024-01-29 | Smith Lake | nws | 17.1 in | 18.8 in | +1.7 in |  | 7 in |
| 2024-03-30 | r8713695 | nws | 28.7 in | 22.6 in | -6.1 in |  | 4 in |
| 2024-12-18 | Lake Spenard | nws | 14.0 in | 14.7 in | +0.7 in |  | 1 in |
| 2024-12-27 | Lake Spenard | nws | 17.0 in | 15.2 in | -1.9 in |  | 3 in |
| 2024-12-30 | Birch Lake | nws | 14.0 in | 13.4 in | -0.7 in |  | 5 in |
| 2024-12-30 | Olnes Pond | nws | 14.0 in | 19.4 in | +5.4 in |  | 7 in |
| 2024-12-30 | r8713695 | nws | 15.0 in | 18.2 in | +3.2 in |  | 7 in |
| 2024-12-30 | Smith Lake | nws | 16.0 in | 19.6 in | +3.6 in |  | 7 in |
| 2025-01-02 | Lake Spenard | nws | 18.0 in | 15.6 in | -2.4 in |  | 2 in |
| 2025-01-03 | r4436387 | nws | 15.0 in | 8.3 in | -6.7 in |  | 3 in |
| 2025-01-29 | Cottonwood Lake | nws | 18.0 in | 24.2 in | +6.2 in |  | 10 in |
| 2025-01-31 | Lake Spenard | nws | 20.0 in | 14.5 in | -5.5 in |  | 2 in |
| 2025-02-05 | Birch Lake | nws | 20.0 in | 17.5 in | -2.5 in |  | 3 in |
| 2025-02-05 | Olnes Pond | nws | 16.0 in | 21.7 in | +5.7 in |  | 5 in |
| 2025-02-05 | r8713695 | nws | 32.0 in | 20.4 in | -11.6 in |  | 6 in |
| 2025-02-06 | Smith Lake | nws | 18.0 in | 21.9 in | +3.9 in |  | 8 in |
| 2025-02-08 | Lake Spenard | nws | 22.0 in | 15.4 in | -6.6 in |  | 1 in |
| 2025-02-14 | Lake Spenard | nws | 25.0 in | 16.1 in | -8.9 in |  | 1 in |
| 2025-02-27 | Cottonwood Lake | nws | 25.0 in | 24.7 in | -0.3 in |  | 8 in |
| 2025-02-28 | Birch Lake | nws | 26.0 in | 19.1 in | -6.9 in |  | 4 in |
| 2025-02-28 | Olnes Pond | nws | 20.0 in | 23.2 in | +3.2 in |  | 5 in |
| 2025-02-28 | r8713695 | nws | 30.0 in | 21.6 in | -8.4 in |  | 7 in |
| 2025-02-28 | Smith Lake | nws | 22.0 in | 23.1 in | +1.1 in |  | 7 in |
| 2025-03-05 | Lake Spenard | nws | 25.0 in | 15.5 in | -9.5 in |  | 1 in |
| 2025-03-20 | Healy Lake | nws | 33.9 in | 15.0 in | -18.9 in |  | 5 in |
| 2025-03-21 | Harding Lake | nws | 29.9 in | 19.9 in | -10.0 in | 4 in | 4 in |
| 2025-04-01 | Birch Lake | nws | 30.0 in | 20.5 in | -9.5 in |  | 9 in |
| 2025-04-01 | Olnes Pond | nws | 23.0 in | 24.5 in | +1.5 in |  | 8 in |
| 2025-04-01 | r8713695 | nws | 35.0 in | 22.8 in | -12.2 in |  | 10 in |
| 2025-04-01 | Cottonwood Lake | nws | 19.0 in | 17.2 in | -1.8 in |  | 0 in |
| 2025-04-02 | Smith Lake | nws | 23.0 in | 24.2 in | +1.2 in |  | 12 in |
| 2025-04-09 | Nunavakanukakslak Lake | nws | 35.0 in | 26.3 in | -8.7 in |  | 10 in |
| 2025-10-31 | Olnes Pond | nws | 1.0 in | 1.8 in | +0.8 in |  | 1 in |
| 2025-10-31 | r8713695 | nws | 3.0 in | 3.2 in | +0.2 in |  | 1 in |
| 2025-10-31 | Smith Lake | nws | 3.0 in | 4.0 in | +1.0 in |  | 1 in |
| 2025-11-20 | Lake Spenard | nws | 5.0 in | 3.9 in | -1.1 in |  | 3 in |
| 2025-11-27 | Lake Spenard | nws | 7.0 in | 5.3 in | -1.7 in |  | 4 in |
| 2025-12-01 | Birch Lake | nws | 11.0 in | 6.9 in | -4.0 in |  | 2 in |
| 2025-12-01 | Olnes Pond | nws | 10.0 in | 7.3 in | -2.7 in |  | 3 in |
| 2025-12-01 | r8713695 | nws | 11.0 in | 7.7 in | -3.2 in |  | 3 in |
| 2025-12-01 | Cottonwood Lake | nws | 13.0 in | 5.8 in | -7.2 in |  | 1 in |
| 2025-12-02 | Smith Lake | nws | 11.0 in | 8.3 in | -2.7 in |  | 4 in |
| 2025-12-10 | Lake Spenard | nws | 12.0 in | 8.0 in | -4.0 in |  | 3 in |
| 2025-12-18 | Lake Spenard | nws | 14.0 in | 8.5 in | -5.5 in |  | 3 in |
| 2025-12-30 | Cottonwood Lake | nws | 25.0 in | 9.3 in | -15.7 in |  | 3 in |
| 2025-12-31 | Birch Lake | nws | 19.0 in | 13.4 in | -5.7 in |  | 5 in |
| 2025-12-31 | r8713695 | nws | 16.0 in | 14.7 in | -1.3 in |  | 5 in |
| 2026-01-01 | Olnes Pond | nws | 15.0 in | 14.5 in | -0.5 in |  | 5 in |
| 2026-01-01 | Smith Lake | nws | 16.0 in | 15.3 in | -0.6 in |  | 5 in |
| 2026-01-03 | Lake Spenard | nws | 22.0 in | 10.6 in | -11.4 in |  | 4 in |
| 2026-01-30 | Cottonwood Lake | nws | 32.0 in | 21.3 in | -10.7 in |  | 9 in |
| 2026-02-03 | Birch Lake | nws | 22.0 in | 18.1 in | -3.9 in |  | 6 in |
| 2026-02-03 | Olnes Pond | nws | 17.0 in | 20.3 in | +3.3 in |  | 8 in |
| 2026-02-03 | r8713695 | nws | 19.0 in | 20.0 in | +1.0 in |  | 7 in |
| 2026-02-04 | Smith Lake | nws | 22.0 in | 21.3 in | -0.7 in |  | 8 in |
| 2026-02-27 | Cottonwood Lake | nws | 34.0 in | 22.8 in | -11.2 in |  | 9 in |
| 2026-03-02 | Birch Lake | nws | 27.0 in | 25.9 in | -1.1 in |  | 10 in |
| 2026-03-02 | Olnes Pond | nws | 26.0 in | 29.2 in | +3.2 in |  | 12 in |
| 2026-03-02 | r8713695 | nws | 29.0 in | 29.0 in | +0.0 in |  | 12 in |
| 2026-03-03 | Smith Lake | nws | 32.0 in | 30.0 in | -2.0 in |  | 12 in |
| 2026-03-20 | Lake Spenard | nws | 29.0 in | 29.7 in | +0.7 in |  | 10 in |
| 2026-03-20 | Smith Lake | nws | 28.0 in | 31.4 in | +3.4 in |  | 10 in |
| 2026-04-01 | Birch Lake | nws | 30.0 in | 28.0 in | -2.0 in |  | 9 in |
| 2026-04-01 | Olnes Pond | nws | 27.0 in | 31.1 in | +4.1 in |  | 9 in |
| 2026-04-01 | r8713695 | nws | 32.0 in | 31.1 in | -0.9 in |  | 9 in |
| 2026-04-02 | Cottonwood Lake | nws | 31.0 in | 25.9 in | -5.1 in |  | 8 in |
| 2026-04-02 | Smith Lake | nws | 30.0 in | 31.9 in | +1.9 in |  | 10 in |
| 2026-04-30 | Cottonwood Lake | nws | 11.0 in | 19.2 in | +8.3 in |  | 1 in |
| 2026-11-02 | Birch Lake | nws | 1.0 in | 0.0 in | -1.0 in |  | 0 in |
| 2026-11-02 | Olnes Pond | nws | 6.0 in | 4.6 in | -1.4 in |  | 0 in |
| 2026-11-02 | r8713695 | nws | 5.0 in | 3.1 in | -1.9 in |  | 0 in |
| 2026-11-03 | Smith Lake | nws | 6.0 in | 5.9 in | -0.1 in |  | 0 in |
| 2026-12-01 | Birch Lake | nws | 13.0 in | 6.3 in | -6.7 in |  | 1 in |
| 2026-12-01 | Olnes Pond | nws | 13.0 in | 10.7 in | -2.3 in |  | 2 in |
| 2026-12-01 | r8713695 | nws | 15.0 in | 10.3 in | -4.7 in |  | 2 in |
| 2026-12-01 | Cottonwood Lake | nws | 10.0 in | 7.0 in | -3.0 in |  | 4 in |
| 2026-12-02 | Smith Lake | nws | 15.0 in | 11.7 in | -3.3 in |  | 2 in |
| 2026-12-10 | Lake Hood | dot | 9.5 in | 8.9 in | -0.6 in |  | 4 in |
| 2026-12-10 | Lake Spenard | nws | 9.0 in | 8.9 in | -0.1 in |  | 4 in |
| 2026-12-18 | Westchester Lagoon | muni | 11.5 in | 17.8 in | +6.3 in |  | 9 in |
| 2026-12-18 | Delong Lake | muni | 10.5 in | 12.1 in | +1.6 in |  | 6 in |
| 2026-12-18 | Cheney Lake | muni | 11.0 in | 23.4 in | +12.4 in |  | 12 in |
| 2026-12-18 | Jewel Lake | muni | 12.0 in | 12.1 in | +0.1 in |  | 6 in |
