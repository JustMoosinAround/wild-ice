# Measured ice and station data

> Public sources that measure lake ice, water temperature and wind near our lakes, what we use from each, and what the first comparison with the ice model shows.

Checked 2026-12-20. Ice readings are collected into `observations.yaml` by `python -m reference.measured.fetch` (daily, `measured-ice` workflow). Nothing in the daily run reads them.

---

## Ice thickness sources

These are collected now. All three are free and need no key.

| Source | What it measures | Lakes we can match | History |
|---|---|---|---|
| **NWS ice thickness map** | Drilled thickness, sometimes snow on the ice, from NWS staff and volunteers | 20 in our area, plus 5 added lakes near Fairbanks | Back to 2019 in the files, statewide |
| **Alaska DOT Lake Hood** | 2–4 drill holes at 8 spots on Lakes Hood and Spenard | Lake Hood | Latest round only, so history builds daily |
| **Muni ice status** | Measured depth at maintained lakes | Westchester, Cheney, DeLong, Jewel | Latest only, already in the app's `/api/muni` |

- **NWS:** [weather.gov/aprfc/IceThickness](https://www.weather.gov/aprfc/IceThickness). The page reads `it_extra.json`, `it_waterYr_<year>.json` and `it_<year>.json` from `/source/aprfc/`. Values are inches.
- **DOT:** [Lake Hood ice conditions](https://dot.alaska.gov/anc/business-lake-hood-ice-conditions.shtml). It rejects plain script user agents, so the fetcher sends a browser one.
- **Muni:** the [ice and trail status page](https://www.muni.org/Departments/parks/Pages/IceTrailStatus.aspx), as pasted on the owner's Muni page.

> **Note:** The DOT tests from the boathouse dock until the ice is 6 in, and grooms only at 12 in everywhere with no overflow. Its NOTAMs close the lake for under 6 in or for soft ice or overflow.

---

## First comparison

The model runs thick, and the colder the winter, the worse it gets. Over 138 lake-days since 2019 it says 14 in more ice than was measured on average (`REPORT.md`). Freeze-up timing and the first few inches match well.

- **First ice (Oct–Nov):** within about 1 in on most lakes, Fairbanks and Anchorage alike.
- **Fairbanks lakes, mid-winter:** about double the measured ice. Smith Lake measured 18–25 in in February most years; the model said 46–58 in. Snow on the ice was 7–19 in on those days.
- **Anchorage and Mat-Su:** 7–21 in too thick in winter 2021–22; within 2–4 in early in recent winters (Lake Spenard and Cottonwood, Dec 2025; Lake Hood, Dec 2026); 6–9 in too thin on Spenard and Cottonwood in mid-winter 2025.
- **Spring:** 10–14 in too thick on Anchorage lakes in late March and April. The model does not melt ice from the top fast enough.
- **This week:** the Muni lakes measured 10.5–12 in on Dec 18. The model said 14–17 in.

The pattern points at snow: the gap opens once snow sits on the ice and grows all winter. The model likely lets ice keep growing under snow at close to bare-ice rates.

> **Important:** These are findings, not changes. The ice model and its reset rules are untouched. Any fix (snow insulation, spring melt) needs the owner's OK first.

---

## Snow insulation

Added Dec 30, 2026 on the owner's OK. The model now keeps the snow lying on the ice and grows the ice under it more slowly. Reset rules are untouched.

- **Snow on the ice:** each day's snowfall once the lake has caught, landing at 140 kg/m³ and packing toward 300 kg/m³ over about a month. Thaws melt it before the ice.
- **Growth:** Ashton's formula with the snow as one more layer, its conductivity from its density (Sturm et al. 1997). With no snow it is exactly the old growth.
- **Snow ice:** snow heavy enough to push the ice under water floods it, and the slush freezes onto the ice. Without this, Anchorage lakes after the Nov 2026 storms came out at 2 in against 10–12 in measured.

| Lake-days | Before | After |
|---|---|---|
| **All (151)** | +14.3 in, typical miss 15.4 in | -1.0 in, typical miss 4.5 in |
| **Fairbanks lakes (86)** | +19.3 in, typical miss 19.6 in | -1.0 in, typical miss 2.9 in |
| **Southcentral (65)** | +7.5 in, typical miss 9.7 in | -0.9 in, typical miss 6.6 in |

Worse than before: Shirley Lake in Feb 2022 (record snow, the model kept 29 in of snow where 5 in was measured, so too much snow ice), Delong, Sand and Taku in Jan 2021, Portage in Dec 2021, Healy in Mar 2025, Cottonwood from Dec 2025 to Feb 2026 (now 7–16 in too thin), and Cheney Lake on Dec 18, 2026 (23 in against 11 in measured; the Muni plows it).

> **Tip:** `python -m reference.measured.compare --weather reference/measured/weather.json` replays the same weather offline, so a change to the snow settings can be checked in seconds.

---

## Lakes added outside our area

Five lakes near Fairbanks have the longest NWS records outside our map area. They are in `config.yaml` as `extra_lakes`, so the catalog keeps them whatever their size or road access, and the daily run checks satellite passes over them.

| Lake | OSM id | NWS readings |
|---|---|---|
| **Smith Lake** (UAF) | w60710149 | 38, seven winters since 2020, most with snow depth |
| **Birch Lake** | r11208732 | Monthly this season and last |
| **Chena Lake** | r8713695 | Seven, three winters |
| **Olnes Pond** | r7371131 | Six, two winters |
| **Big Trail Lake** | w908519289 | Five, two winters, with snow depth |

Left out: Jan Lake at Tok (no outline in OpenStreetMap), Lake Minchumina (site check failed), the Dog Pits (an unnamed gravel-pit pond), and bush sites like Kotzebue and Arctic Village.

> **Note:** Each added lake uses some of the monthly satellite allowance. Remove a line from `extra_lakes` to drop it.

---

## Water temperature

No public sensor measures lake water temperature in our area right now.

- **USGS:** 21 live water temperature gauges in our area, all on rivers ([waterdata.usgs.gov](https://waterdata.usgs.gov)). Big Lake has old USGS sampling sites, but no live data.
- **River outlets as a lake proxy:** a gauge just below a lake shows when the lake has given up its heat. The Kenai River at Cooper Landing (outflow of Kenai Lake) read 3.2 °C on Dec 20, so Kenai Lake is still open. This could time freeze-up on big lakes like Kenai, Skilak and Tustumena.
- **AKTEMP and AKOATS (UAA):** a statewide database of stream and lake temperature loggers, mostly summer fish studies ([AKTEMP news](https://uaa.alaska.edu/news/archive/2023/05/freshwater-temperature-database.cshtml), [AKOATS](https://accs.uaa.alaska.edu/aquatic-ecology/akoats)). Worth a look for past freeze-up dates, not live use.

---

## Wind and other station data

Our wind comes from the Open-Meteo weather model. Measured wind is free.

- **Airport stations (ASOS/AWOS):** 29 in our area, including Lake Hood (PALH), Merrill Field, Anchorage International, Wasilla, Palmer, Willow, Talkeetna, Soldotna and Portage Glacier. They report wind speed, direction, gusts and temperature every 5–60 minutes.
- **Iowa Environmental Mesonet:** free bulk history of those stations, no key ([download service](https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?help)). Lake Hood wind for Dec 18 came back in one call.
- **Use:** the model's wind reset (gusts that break or clear ice) could use measured gusts near a station instead of the model's. Lake Hood and Lake Spenard sit right next to PALH.

> **Tip:** A next step would be a backtest that swaps in measured gusts for lakes within a few miles of a station, to see if the wind resets get better. It changes nothing in the daily run until the owner decides.

---

## Other sources checked

- **ALISON (UAF):** the Alaska Lake Ice and Snow Observatory Network, run by schools. The best-known site is Horseshoe Lake in Denali ([NPS article](https://www.nps.gov/articles/denali-alison-project.htm)). No public live data found.
- **ADF&G:** does not measure ice; points people to the Muni and the NWS map.
- **FAA NOTAMs:** report runway and lake surface condition and closures, not thickness. A Lake Hood closure for overflow or soft ice would be a hazard signal for that lake only.
- **Research data:** an Alaska lake and river ice thickness compilation since 1962 ([Arp et al. 2020](https://tc.copernicus.org/articles/14/3595/2020/)), mostly North Slope and Interior lakes.
