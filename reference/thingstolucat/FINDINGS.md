# Luc Mehl (thingstolucat.com): wild-ice and satellite notes (walled off)

Read 2026-12-10 from https://thingstolucat.com/?s=%22nordic+skate%22 and
https://thingstolucat.com/category/trip-planning/satellite-imagery/.
Paraphrased. Most numbers are one experienced skater's field judgment, not a model.
Nothing here changes the daily labels; the dated days are in `observations.yaml`.

## What lines up with the model already

- **Snow ends windows fast.** About 4 in of new snow turned Tustumena into
  snow-covered ice and open water; at Lake Clark, snow on Saturday night closed it.
  "Conditions are rarely good, and when they are good, they deteriorate quickly."
  ([Tustumena](https://thingstolucat.com/2023/03/20/tustumena/),
  [Lake Clark](https://thingstolucat.com/2023/04/04/lake-clark-skate-date/))
- **Cracks and ridges on imagery mean ice.** On Sentinel-2 (10 m) the cracks and
  ridges bounding plates told him Tustumena and Skilak had frozen solid; he guessed
  ~3 in once cracks show. Same idea as our crack-line detector
  (`reference/cracks/RESULTS.md`). ([Skilak](https://thingstolucat.com/2023/02/05/pressure-ridges-skilak/))
- **No change between days = frozen.** His "big tell" for Tustumena: daily MODIS on
  NASA Worldview showed the same patches day after day, no drifting rafts.
- **Thickness can't be seen from orbit.** He judged thickness from weather history
  (visualcrossing.com) and forecasts (windy.com), as the model does.
- **Ridges are weaker in afternoon warmth** than after a hard overnight freeze, and
  can hide open water or thin ice. Cross along the ridge until you find its end.

## New ideas worth considering (owner decides; reset rules untouched)

1. **Warm wind clears snow.** Skilak, late Jan 2023: snow covered on Jan 21, snow-free
   five days later after ~3 days of highs near 39 F (4 C) with gusts near 31 mph
   (50 km/h); a four-day trip followed (photos dated Jan 28-31). Long, narrow lakes (Lake Clark) also funnel wind that
   blows snow off. This is the same gap as reddit finding 2 (the snow counter never
   settles): a "warm + windy days" decay for the snow counter.
2. **Big, deep, windy lakes freeze late.** Tustumena (43 m deep, ~25 mi fetch) only
   froze in a clear, high-pressure spell with subzero nights (~-18 F) in early March.
   A depth/fetch delay on freeze-up for large lakes.
3. **Early growth rate.** His rough rule from Portage Glacier measurements (Mar 2023):
   ~1 in (2.5 cm) of growth per day until ~5 in, then slowing; snow cover held it back.
   A field check for the growth model, not a calibration.
4. **Crack strength (card text, not a label).** Dry cracks ~10% weaker, wet cracks
   ~50%, ~75% where wet cracks cross; cross wet cracks at right angles.
5. **Thaw signs.** Standing water on the ice means it's weakening. Fine-grained ice
   (formed in fog) weakens faster in sun than large-grained ice.

## Satellite sources he uses

([passive](https://thingstolucat.com/2019/03/11/satellite-imagery-near-realtime-sources/),
[radar](https://thingstolucat.com/2020/01/05/satellite-imagery-synthetic-aperture-radar/))

| Source | Resolution | Revisit | Notes |
|---|---|---|---|
| MODIS (NASA Worldview) | 250 m | daily | quick look; polar projection for Alaska |
| Landsat 8/9 | 30 m | 8 days | |
| Sentinel-2 (L2A) | 10 m | ~5 days | fewer winter scenes at high latitude |
| Sentinel-1 radar | 5-20 m | 6-12 days | through cloud and dark; IW mode, VV, gamma0 dB |

- Passive sensors need daylight and clear sky. Watch the acquisition date: a low
  cloud filter can quietly load an older image.
- Radar: dark = smooth, white = rough. Smooth can be ice, water or wet snow, so he
  checks weather history and Sentinel-2/Landsat before trusting it. Dark radar does
  not mean safe ice; he wants more ground truth. (Our `s1_frozen_delta_db` uses a
  change in dB rather than a single dark reading, which avoids this.)
- Not yet tried by him: change detection on the radar time series.
- Route planning: trace good-ice patches on imagery, export KML to Gaia GPS / Avenza.

## Safety notes (for copy, not the model)

- ~4 in (10 cm) of clear ice is his margin; white ice is weaker; thickness says little
  during breakup or on rivers. Test with a probe pole as you go.
- 1-10-1: 1 minute to control breathing, ~10 minutes of useful movement, ~1 hour to
  hypothermia. Ice picks, throw rope, dry clothes in a dry bag, a partner.
- Jim Creek (2020): hidden "stealth holes" on a creek section.

## Trips outside the catalog

Lake Clark (first skate most likely 2023-03-16, 5+ in), Katmai (Kulik, Battle,
Kukaklek; late Jan 2019, black ice on Kukaklek), Selawik/Kobuk and the Arctic Circle
(Nov-Dec 2019; refrozen leads about two weeks after breakup were the smoothest),
Kenai Lake (cracked-ice photos, no date).

## Satellite check (2026-12-10, `REPORT.md`)

- Skilak 2023-01-21 (snow): Landsat white (NDSI 0.66). Matches his snow-covered image.
- Skilak 2023-01-30 / 31 (skated): no clear look within a week, so nothing to compare.
  The snow-free image he describes (~Jan 26-27) didn't come through as clear here.
- Tustumena 2023-03-09 (skated, 5+ in): every look from Mar 3 to 13 reads white or
  grey (NDSI 0.80-0.95), including a Landsat look on the skate day itself. That fits
  his description: much of what he skated was snow-covered "white ice" that still
  skated. Another skated-while-not-dark case, like reddit finding 3.

## Model backtest (2026-12-10, `python -m wildice.backtest reference/thingstolucat/observations.yaml`)

Matched 2 of 4, 0 false alerts, 2 misses.

| Lake, day | Observed | Model | Reason (short) |
|---|---|---|---|
| Tustumena 2023-03-09 | skated | likely black ice (medium) | no snow since the Feb 10 thaw; white image read as frost |
| Skilak 2023-01-30 | skated | **snow covered** (medium) | 0 cm snow since Jan 27, but the last image is white (Jan 21) |
| Skilak 2023-01-31 | skated | **snow covered** (medium) | 1 cm snow since Jan 27, same Jan 21 image |
| Skilak 2023-01-21 | snow | snow covered (high) | white Jan 21 image |

The two Skilak misses are exactly idea 1 above: the warm, windy days of Jan 23-26
blew the snow off, but with no clear image afterward the model keeps the Jan 21 white
look. A "warm + windy" snow-clearing rule would be the fix to test (owner decides).
