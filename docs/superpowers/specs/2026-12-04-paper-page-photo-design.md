# Field log page from a photo

Owner request, Dec 4 2026: photograph a filled-in lake-visit page from the printed field
log (`tools/field_log.py`) and have the Ice Log report filled in automatically.

## Intent

The owner writes observations on paper at the lake (cold hands, no phone fiddling) and
wants them in the Ice Log without retyping. Typing is the friction that would stop the
field log from being used; the measurements are what the forecast model needs
(see `wildice/reports.py`, field measurements, Dec 2026).

Mainly one page at a time, right after a trip. Older pages (a stack from last month or
last season) should work too, one at a time.

## Goals

- Photograph one lake-visit page; the app fills in the report: lake, day, condition,
  grade, freeze-up stage, surface, clear ice, white ice, snow on the ice, water
  temperature, and the written notes as the trip report.
- The owner checks and corrects everything before it posts. Nothing posts without that.
- Reports made from a paper page may be up to 10 years old (same as GPS tracks).
- The page is redesigned so a machine reads it reliably (owner asked for this).
- Free: stays on the worker's free plan.

## Non-goals (for now)

- Several pages in one go. One at a time first; batch later if it earns its keep.
- Reading the sketch, the freeze-up watch, paired-lakes or index pages.
- Keeping the page photo. It is read and thrown away; it is not a lake photo.

## Anti-goals

- A misread number posted silently into the data.
- A paid service, or anything that needs the owner's money or card.
- The report form breaking or blocking when the reader is down: you can always fill it
  in by hand.

## Constraints

- Worker is "free plan only" (`worker/wrangler.toml`). Workers AI's free allowance is
  10,000 neurons a day; a page is roughly 1,500 image tokens in and ~300 out, around
  25 neurons, so hundreds of pages a day fit.
- Paper uses inches and °F; reports store cm and °C (`site/icelog.js` `addMeasures`).
- Report rules live in `worker/src/reports.js` (`validateReport`): 14-day age limit
  today, 10 years for tracks.
- Lake ids and names live in the site's catalog; the worker has no lake list. Lake
  matching happens on the phone (`site/search.js` `searchLakes`).
- Avoid "spot" as a label (owner preference).
- Node isn't installed on the owner's Mac: worker and JS tests run in CI.

## Approaches

1. **Cloudflare Workers AI on the existing worker (picked).** Free, fits the free-plan
   worker; weaker on messy handwriting, so the page is redesigned around tick boxes
   and digit boxes, and every field is checked before posting.
2. Claude through the worker: best handwriting reading, about a cent a page and a paid
   API key. Kept as the fallback if (1) misreads too much; it's a small swap in one
   worker function.
3. On-phone text recognition: free and private, but unreliable on handwritten digits
   and needs a squared-up photo. Dropped.

## Design

### The page (form v2)

Redesign the lake-visit page in `tools/field_log.py` for reading, keeping its sections:

- **Date** as digit boxes: `[M][M] / [D][D] / [Y][Y]`. Time as `[H][H] : [M][M]`.
- **Lake** on its own full-width line with "print clearly" in the label.
- **Numbers in digit boxes:** air °F (3 boxes: sign or digit, digit, digit), water °F
  (2 boxes, one decimal box), clear ice, white ice and snow in inches (`[ ][ ].[ ]`)
  in the site table, snow on shore the same.
- **Grade** as ticks: one row `A B C D F`, one row `+  (none)  −`.
- **Condition, freeze-up, wind, surface** stay tick boxes (surface keeps its icons and
  words).
- **Slush** as ticks: Yes / No per site.
- A small printed marker, "LAKE VISIT · v2", and four corner marks, so the reader (and
  the owner) can tell the page and its edges apart.
- Notes, sketch and "Entered in the Ice Log" stay.

The reference and how-to pages update to match (writing digits in boxes, one per box).

### In the app

On the **Upload** tab, under the track upload, a second card: **"Photo of a field log
page."** Take or choose a photo.

1. The phone shrinks the photo (existing `prepPhoto`, 1600 px JPEG, metadata stripped)
   and sends it to the worker: `POST /api/read-page` (member's device key, like reports).
2. The worker asks the vision model for strict JSON (schema below), checks and cleans
   it, and returns it. It stores nothing.
3. The phone opens a review form: the photo on top (tap to zoom), then every field,
   pre-filled. Fields the model left empty or marked unsure are highlighted. The lake
   is matched by name with `searchLakes`: best match selected, the next few one tap
   away, and a search box if none is right. The lake must be confirmed.
4. "Post trip report" goes through the existing `makeReport` / queue with
   `via: "paper"` and the page's day.

If the read fails (worker or model down, over the daily allowance, unreadable photo),
say so in one line and open the same review form empty, so the owner types it.

### What the model returns

```json
{
  "page": "lake_visit_v2",          // or "unknown": not a lake-visit page
  "date": "2026-12-04", "time": "14:30",
  "lake": "Mirror Lake",
  "condition": "skated|rough|snow|water|null",
  "grade": "B+|null",
  "stage": "open|edges|partial|full|null",
  "wind": 0, "air_f": 18,
  "surface": ["glassy", "cracks"],
  "sites": [{"clear_in": 4.5, "white_in": 1.0, "snow_in": 0.5, "slush": false}, ...],
  "average": {"clear_in": 4.5, "white_in": 1.0, "snow_in": 0.5},
  "water_f": null, "shore_snow_in": 2,
  "rough_cause": "", "since_last": "", "notes": "",
  "unsure": ["grade", "sites.1.clear_in"]
}
```

The worker range-checks numbers (same ranges as `MEASURES`), drops values that fail,
and adds them to `unsure`. If "Average" is blank, the phone averages the sites that
have a value.

Mapping into the report: condition → rating; grade only for skated / rough; stage;
average clear/white/snow → `ice_in`/`white_in`/`snow_in`; water → `water_f`. The trip
report text is built from the rest: surface words, wind, air temp, snow on shore, what
made it rough, since last visit, notes. The owner can edit it. **It goes in the public
trip report by default** (owner's decision, Dec 4 2026); the private note stays empty
unless the owner types one.

### Worker

- `wrangler.toml`: an `[ai]` binding `AI` (free plan).
- `worker/src/readpage.js`: `POST /api/read-page`. Device auth; photo ≤ 1.5 MB JPEG
  (reuse `decodePhoto`); limit 20 reads per member per day; `env.AI.run(model, ...)`;
  parse and clean the JSON; 503 with a plain message on any model failure.
- Model: a Workers AI vision model, as a constant. Candidates: Llama 3.2 11B Vision
  (needs a one-time license "agree" call) and Llama 4 Scout. Pick by trying both on
  real filled pages (below).
- `validateReport`: `via` may be `"paper"`; paper reports may be up to 3653 days old.
  The export already carries everything the daily run needs; add `via` to the export so
  backtests can tell paper reports apart.

### Testing

- Worker: `read-page` with a fake `AI` binding (good JSON, junk text, a throw,
  out-of-range numbers, not a lake-visit page); auth and daily limit; the paper age
  rule in `reports.test.js`.
- Phone: mapping from model JSON to the report (`tests/js`), averaging, trip report
  text, lake match.
- Real pages: the owner fills in 3–5 printed v2 pages (one messy on purpose) and
  photographs them; run each through both candidate models, count wrong fields, pick
  the model. Keep the photos out of the repo (personal skating data).

## The builder's calls (marked as such)

- **Who can use it:** everyone with an Ice Log account, 20 reads a day each. Free
  allowance covers it; owner can restrict later.
- **Where:** Upload tab, a second card under the track upload.
- **Digit-box layout details** and how much the sketch box shrinks to fit them.
- **Prompt wording** and JSON cleanup details.
- **Notes ordering** in the built trip report text.
