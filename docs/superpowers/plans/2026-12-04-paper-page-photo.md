# Field Log Page From a Photo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Photograph a filled-in lake-visit page from the printed field log and get a pre-filled Ice Log report to check and post.

**Architecture:** The lake-visit page is redesigned for machine reading (digit boxes, tick rows). On the Upload tab the phone shrinks the photo and posts it to a new worker endpoint, which asks a Cloudflare Workers AI vision model for strict JSON, cleans it and returns it (nothing stored). The phone maps that JSON into the existing report form for review; posting goes through the existing report queue with `via: "paper"`, which the worker accepts up to 10 years back.

**Tech Stack:** Python + ReportLab (field log PDF), Cloudflare Worker (JS, D1, Workers AI binding, vitest pool-workers), vanilla JS site (ES modules, `node --test`).

**Spec:** `docs/superpowers/specs/2026-12-04-paper-page-photo-design.md`

## Global Constraints

- Free plan only: Workers AI free allowance (10,000 neurons/day); no paid services.
- Paper in inches and °F; reports store cm and °C (`addMeasures` in `site/icelog.js` converts).
- Page text goes into the **public** trip report (`story`) by default; private `note` stays empty.
- The page photo is never stored (no KV, no D1).
- 20 page reads per member per rolling 24 h.
- Paper reports: up to 3653 days old (same as tracks).
- Nothing posts without the owner confirming the lake and pressing "Post trip report".
- Avoid "spot" as a label; American spelling.
- Never commit page photos or personal skating data; never print tokens.
- Node isn't installed on the owner's Mac: worker and JS tests run in CI (`.github/workflows/test.yml`); Python tests run locally with `.venv/bin/python -m pytest -q`.

## Review Focus

1. A photo that isn't a lake-visit page (a lake, a receipt): reader says `page: "unknown"`; the form opens empty with "That doesn't look like a lake-visit page", nothing invented. Test in Task 3 and Task 4.
2. Model returns prose around the JSON, or broken JSON: the worker extracts the first `{…}` block, and on failure answers 502 "Couldn't read the page"; the phone opens the empty form. Test in Task 3.
3. A date the model reads as the future, more than 10 years back, or impossible (13/40): dropped, added to `unsure`, day defaults to today and is highlighted. Test in Task 4.
4. Lake name with no catalog match (misspelt, or a marsh): no lake preselected, search box shown, Post disabled until one is picked. Test in Task 4 (`readToForm` gives `lakeChoices: []`).
5. Daily limit reached or Workers AI over its allowance: plain message, empty form still usable. Test in Task 3 (429 and 503 paths).

---

### Task 1: Lake-visit page v2 (field log)

**Files:**
- Modify: `tools/field_log.py` (`visit`, `how_to`, `reference` sections touched by the new fields; new helpers)
- Create: `tests/test_field_log.py`
- Regenerate: `docs/field-log/field-log-half-letter.pdf`, `docs/field-log/field-log-letter-2up.pdf`

**Interfaces:**
- Produces: the printed page the reader expects: marker text `LAKE VISIT · v2`; Date `MM/DD/YY` digit boxes; Time `HH:MM` boxes; Lake line labelled `Lake (print clearly)`; Air °F 3 boxes; Grade ticks `A B C D F` and `+ none −`; per-site rows Clear ice / White ice / Snow on ice as `[ ][ ].[ ]` boxes, Slush as `Yes / No` ticks per site; Water temp °F `[ ][ ].[ ]`; Snow on shore `[ ][ ].[ ]`; four corner marks (filled 0.15 in L-shapes at the page corners inside the margin).

- [ ] **Step 1: Write the failing test** in `tests/test_field_log.py`

```python
import pytest
pytest.importorskip("reportlab")
pdfium = pytest.importorskip("pypdfium2")
from tools.field_log import main  # noqa: E402

def test_visit_page_v2(tmp_path):
    assert main(["x", str(tmp_path)]) == 0
    doc = pdfium.PdfDocument(str(tmp_path / "field-log-half-letter.pdf"))
    assert len(doc) == 20
    visit = doc[3].get_textpage().get_text_range()
    for s in ("LAKE VISIT · v2", "Lake (print clearly)", "Yes", "No", "none"):
        assert s in visit
    text = " ".join(doc[i].get_textpage().get_text_range() for i in range(len(doc)))
    assert "Spot" not in text
```

(If `tools` isn't importable, add an empty `tools/__init__.py`.)

- [ ] **Step 2: Run it:** `.venv/bin/python -m pytest -q tests/test_field_log.py` → FAIL (marker text missing).
- [ ] **Step 3: Implement** helpers `digits(c, x, y, n, decimal_at=None, size=11) -> float` (draws `n` boxes `size` pt square, a printed `.` before box `decimal_at`, returns the x after) and `corner_marks(c)`; rebuild `visit()` with the Interfaces layout. Shrink the sketch box to fit (stay ≥ 1.3 in tall). `how_to()` gains one line under Ice thickness: "Write one digit per box; tenths after the dot." Keep page count 20.
- [ ] **Step 4: Run** the test → PASS; regenerate with `.venv/bin/python tools/field_log.py`; render page 4 (`pypdfium2`, scale 2) and look at it: boxes aligned, nothing overlapping, footer clear.
- [ ] **Step 5: Commit** `git add tools/field_log.py tests/test_field_log.py docs/field-log && git commit -m "docs(field log): lake-visit page v2, made for photo reading"`

### Task 2: Worker accepts paper reports up to 10 years back

**Files:**
- Modify: `worker/src/reports.js` (`validateReport`, `exportReports`)
- Test: `worker/test/reports.test.js`

**Interfaces:**
- Produces: report body `via: "paper"` is valid; with it, `day` may be up to 3653 days old. Export rows gain `via`.

- [ ] **Step 1: Write the failing tests** in `reports.test.js`

```js
it("paper reports may be up to 10 years old", async () => {
  const fk = await friend(await owner());
  const post = (b) => call("POST", "/api/reports", { body: report(b), token: fk });
  const daysAgo = (n) => new Date(Date.now() - n * 86400e3).toISOString().slice(0, 10);
  expect((await post({ via: "paper", day: daysAgo(400) })).status).toBe(200);
  expect((await post({ day: daysAgo(400) })).status).toBe(400);           // still 14 days without paper
  expect((await post({ via: "paper", day: daysAgo(3700) })).status).toBe(400);
  expect((await post({ via: "fax" })).status).toBe(400);
  expect((await exported()).map((r) => r.via)).toContain("paper");
});
```

- [ ] **Step 2:** CI only (no Node locally): push the branch or run `cd worker && npx vitest run test/reports.test.js` where Node exists → FAIL.
- [ ] **Step 3: Implement:** `via` allowed values `null | "strava" | "paper"`; the 14-day rule skips when `trackMinutes !== null || via === "paper"`; the 3653-day message becomes "Reports must be from the last 10 years"; add `r.via` to the `exportReports` SELECT. Strava keeps its no-track rule.
- [ ] **Step 4:** tests PASS.
- [ ] **Step 5: Commit** `feat(worker): paper reports up to 10 years back`.

### Task 3: Worker reads a page photo

**Files:**
- Create: `worker/src/readpage.js`, `worker/migrations/0016_page_reads.sql`, `worker/test/readpage.test.js`
- Modify: `worker/wrangler.toml` (add `[ai]\nbinding = "AI"`), `worker/src/index.js` (route), `worker/vitest.config.mjs` only if the pool refuses the AI binding (then drop it for tests; tests never call real AI)

**Interfaces:**
- Consumes: `requireDevice(env, request)` (`auth.js`), `decodePhoto(b64)` (`reports.js`), `HttpError`, `json`, `readJson`, `now` (`http.js`).
- Produces:
  - `POST /api/read-page`, body `{photo: <base64 JPEG>, model?: string}` → 200 `{read: Read}`; 400 bad photo; 401; 429 `"That's 20 pages today, try again tomorrow"`; 502 `"Couldn't read the page"` (unparseable answer); 503 `"The page reader is busy, try again later"` (AI threw).
  - `export const MODELS = ["@cf/meta/llama-3.2-11b-vision-instruct", "@cf/meta/llama-4-scout-17b-16e-instruct"]`; default `MODELS[0]`; a body `model` is honored only for the owner and only if in `MODELS`.
  - `export function cleanRead(raw: object) -> Read` (pure).
  - `export async function readPage(env, request) -> Response`.
  - `Read` = the spec's JSON shape exactly (`page, date, time, lake, condition, grade, stage, wind, air_f, surface, sites[≤3], average, water_f, shore_snow_in, rough_cause, since_last, notes, unsure`).
- Migration 0016: `CREATE TABLE page_reads (friend_id TEXT NOT NULL, created_at TEXT NOT NULL); CREATE INDEX page_reads_friend ON page_reads (friend_id, created_at);` One row per successful or failed model call (counts toward the limit; stores no image or result).

- [ ] **Step 1: Write the failing tests** in `readpage.test.js`. Call `readPage` directly with `{ ...env, AI: fake }` (import `env` from `cloudflare:test`) and a `Request` carrying `Authorization: Bearer <friend key>`; fake `AI.run` returns `{ response: <string> }`.

```js
const GOOD = { page: "lake_visit_v2", date: "2026-12-01", time: "14:30", lake: "Mirror Lake",
  condition: "skated", grade: "B+", stage: "full", wind: 1, air_f: 18, surface: ["glassy", "bogus"],
  sites: [{ clear_in: 4.5, white_in: 1, snow_in: 0.5, slush: false }], average: { clear_in: 4.5, white_in: 1, snow_in: 0.5 },
  water_f: null, shore_snow_in: 2, rough_cause: "", since_last: "", notes: "Glassy by the island", unsure: [] };

it("cleanRead keeps good fields and drops bad ones into unsure", () => {
  const r = cleanRead({ ...GOOD, grade: "E", stage: "slushy", air_f: 400,
    sites: [{ clear_in: 999, white_in: 1, snow_in: 0.5, slush: "maybe" }] });
  expect(r.grade).toBeNull(); expect(r.stage).toBeNull(); expect(r.air_f).toBeNull();
  expect(r.sites[0].clear_in).toBeNull(); expect(r.sites[0].slush).toBeNull();
  expect(r.surface).toEqual(["glassy"]);
  expect(r.unsure).toEqual(expect.arrayContaining(["grade", "stage", "air_f", "sites.0.clear_in", "sites.0.slush"]));
});
it("reads JSON wrapped in prose", ...)            // AI answers "Here you go:\n```json\n{…}\n```" → 200, read.lake === "Mirror Lake"
it("not a lake-visit page passes through", ...)    // page: "unknown" → 200, read.page === "unknown"
it("junk answer → 502", ...)                        // response "I can't help" → 502
it("AI throws → 503", ...)
it("needs a device key → 401", ...)
it("21st read in a day → 429", ...)                 // insert 20 page_reads rows for the friend first
it("model override: owner only, allowlisted", ...)  // friend's model ignored (fake sees MODELS[0]); owner's MODELS[1] used; unknown model ignored
it("stores nothing but the count", ...)             // after a read: page_reads has 1 row; PHOTOS KV list is empty
```

Ranges for `cleanRead` (inches and °F, inclusive): `clear_in`, `white_in` 0–60; `snow_in`, `shore_snow_in` 0–120; `air_f` −60–70; `water_f` 30–86; `wind` 0–3 integer; `date` ISO `YYYY-MM-DD` (validity of the day itself is the phone's job); `time` `HH:MM`; strings trimmed and cut to 1000 chars (`notes`), 200 (others); `surface` filtered to `glassy bumpy ridges cracks frost slush refrozen chewed snow`; `condition` to `skated rough snow water`; `stage` to `open edges partial full`; `grade` to the 15 `GRADES`; `page` to `lake_visit_v2 | unknown`.

- [ ] **Step 2:** run in CI → FAIL.
- [ ] **Step 3: Implement** `readpage.js`. The prompt is a constant: describe the v2 page section by section, list every field with its allowed values, say "Answer with one JSON object only, no other text. Use null for anything blank or unreadable and list such fields in unsure." Call `env.AI.run(model, { messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: "data:image/jpeg;base64," + b64 } }] }], max_tokens: 900 })`; if the model rejects that shape, use the `{ prompt, image: [...bytes] }` form its docs show (pick whichever the chosen model accepts; keep one code path per model in a small map). Extract the first balanced `{…}` from `response`, `JSON.parse`, `cleanRead`. Count the call in `page_reads` before calling AI. Add the route `["POST", /^\/api\/read-page$/, readPage]` in `index.js`.
- [ ] **Step 4:** tests PASS in CI.
- [ ] **Step 5: Commit** `feat(worker): read a field log page photo with Workers AI`.

### Task 4: Phone turns a read into a report form

**Files:**
- Create: `site/paperpage.js`, `tests/js/paperpage.test.mjs`
- Modify: `site/icelog.js` (new `readPage`; `makeReport` passes `via: "paper"` through — already supported by the `via` field)

**Interfaces:**
- Consumes: `searchLakes(lakes, query, limit)` (`site/search.js`), `STAGES`, `GRADES` (`site/icelog.js`).
- Produces:
  - `readPage(photo: {jpegBase64}, { fetch, storage, base }) -> Promise<{ok: true, read: Read} | {ok: false, error: string}>` in `icelog.js` (errors: worker's message, or "No connection, try again").
  - `readToForm(read: Read | null, lakes: Record<id,{name,area_acres}>, today: "YYYY-MM-DD") -> PageForm` in `paperpage.js`:
    `PageForm = { lakeChoices: [{id, name}] (≤4, best first), lakeQuery: string, day: string, rating: string|null, grade: string|null, measures: {stage, ice_in, white_in, snow_in, water_f}, story: string, unsure: Set<string>, notPage: boolean }`.
  - `averageSites(sites, key) -> number|null` (mean of non-null values, one decimal; uses `average[key]` first when present).
  - `buildStory(read) -> string`.

- [ ] **Step 1: Write the failing tests** in `paperpage.test.mjs` (`node:test`):

```js
const LAKES = { w1: { name: "Mirror Lake", area_acres: 65 }, w2: { name: "Mirror Lake", area_acres: 51 }, w3: { name: "Eagle Lake", area_acres: 18 } };
test("readToForm maps a good read", () => {
  const f = readToForm(GOOD, LAKES, "2026-12-04");          // GOOD as in Task 3 but surface: ["glassy"] (as cleanRead leaves it)
  assert.deepEqual(f.lakeChoices.map((c) => c.id), ["w1", "w2"]);
  assert.equal(f.day, "2026-12-01"); assert.equal(f.rating, "skated"); assert.equal(f.grade, "B+");
  assert.deepEqual(f.measures, { stage: "full", ice_in: 4.5, white_in: 1, snow_in: 0.5, water_f: null });
});
test("averages sites when Average is blank", () => {
  assert.equal(averageSites([{ clear_in: 4 }, { clear_in: 5 }, { clear_in: null }], "clear_in"), 4.5);
});
test("grade only with skated or rough", () => { assert.equal(readToForm({ ...GOOD, condition: "water" }, LAKES, "2026-12-04").grade, null); });
test("bad or future or too-old dates fall back to today, marked unsure", () => {
  for (const date of ["2026-13-40", "2027-01-01", "2010-01-01", null]) {
    const f = readToForm({ ...GOOD, date }, LAKES, "2026-12-04");
    assert.equal(f.day, "2026-12-04"); assert.ok(f.unsure.has("date"));
  }
});
test("no lake match gives no choices", () => { assert.deepEqual(readToForm({ ...GOOD, lake: "Zzz Pond" }, LAKES, "2026-12-04").lakeChoices, []); });
test("not a lake-visit page", () => { assert.ok(readToForm({ ...GOOD, page: "unknown" }, LAKES, "2026-12-04").notPage); });
test("null read (failed) gives an empty form for today", () => {
  const f = readToForm(null, LAKES, "2026-12-04"); assert.equal(f.day, "2026-12-04"); assert.equal(f.rating, null);
});
test("buildStory joins the rest in order", () => {
  assert.equal(buildStory({ ...GOOD, rough_cause: "wind ridges", since_last: "thaw Tuesday" }),
    "Surface: glassy. Wind 1, air 18°F. Snow on shore 2 in. Rough because: wind ridges. Since last visit: thaw Tuesday. Glassy by the island");
});
```

Story order (fixed copy): `Surface: <words joined ", ">.` · `Wind <n>, air <f>°F.` · `Snow on shore <n> in.` · `Rough because: <text>.` · `Since last visit: <text>.` · `<notes>`; parts with no value are skipped; joined by single spaces; cut to 1000 chars. Lake choices: `searchLakes(lakes, read.lake, 4)`; if empty, retry with the name minus a trailing " lake"/" pond"; still empty → `[]`.

- [ ] **Step 2:** `node --test tests/js/paperpage.test.mjs` in CI → FAIL.
- [ ] **Step 3: Implement** `paperpage.js` and `readPage` (POST `/api/read-page` with the device key, same `call` helper as `addSpot`).
- [ ] **Step 4:** tests PASS in CI.
- [ ] **Step 5: Commit** `feat(site): turn a page read into a report form`.

### Task 5: Upload tab card and review form

**Files:**
- Modify: `site/views/upload-view.js` (new `pageCard(opts)` rendered under the track section), `site/app.js` (pass `lakes`, `readPage`, `prepPhoto`, `queue`, `today` into `renderUpload`), `site/style.css`, `site/sw.js` (bump cache to `wildice-shell-v29`)

**Interfaces:**
- Consumes: `readPage`, `prepPhoto`, `makeReport`, `queueReport` (`icelog.js`), `readToForm` (`paperpage.js`), `GRADES`, `STAGES`.
- Produces: UI only.

Card: heading "Photo of a field log page", line "Snap a filled-in lake-visit page; check it, then post.", button "Take or choose a photo" (`<input type=file accept="image/*" capture="environment">`). Flow: "Reading the page…" → review form; on `{ok:false}` show the error in one line and the same form from `readToForm(null, …)`; if `notPage`, "That doesn't look like a lake-visit page" above the empty form.

Review form, top to bottom: the photo (tap toggles full width); Lake (choices as chips, the first selected; a search input under them using `searchLakes`; required); Day (`<input type=date>`, max today, min today − 3653 days); Condition chips (Skateable / Rough ice / Snow on ice / Open water, as `REPORT`); Grade chips (only for Skateable / Rough); the measurements box (reuse the look of `measuresBox` in `app.js`: move it to a shared helper if both use it); trip report textarea pre-filled with `story`; "Post trip report". Fields in `unsure` get the class `unsure` (amber left border, `var(--warn)` or a new token). Post: `queue(makeReport({ lakeId, rating, grade, story, day, measures, via: "paper" }))`, then "Posted. Photo another page?" with the button again. Post stays disabled until a lake and a condition are chosen.

- [ ] **Step 1:** Implement the card and form.
- [ ] **Step 2: Browser check** (preview `site`, with a throwaway copy of `index.html` that stubs `fetch` for `workers.dev`: `/api/read-page` returns `{read: GOOD}`, everything else 503; delete the copy after). Check: card shows; a chosen image reaches the review form with Mirror Lake chips, B+ selected, 4.5 / 1 / 0.5 in the boxes, story text; Post disabled until lake picked; posting queues a report with `via: "paper"`, `ice_cm: 11.4`, `stage: "full"` (read `localStorage["wildice.icelog.queue"]`); stub returning 429 shows the message and an empty form. Clear localStorage after.
- [ ] **Step 3:** `.venv/bin/python -m pytest -q` still passes (no Python change expected).
- [ ] **Step 4: Commit** `feat(site): photograph a field log page into a trip report`.

### Task 6: Deploy and pick the model on real pages

**Files:**
- Create: `tools/try_read_page.py` (owner-run; reads JPEGs from a folder, posts each to `/api/read-page` once per entry in `MODELS`, prints field-by-field results side by side; device key from env `WILDICE_DEVICE_KEY`, never printed; worker URL from `site/config.js`)
- Modify: `worker/src/readpage.js` (`MODELS` order: winner first), `.gitignore` (`page-photos/`)

- [ ] **Step 1: Deploy** (owner, where Node is available): `cd worker && npx wrangler d1 migrations apply wild-ice --remote` (applies 0015 and 0016), then `npx wrangler deploy`. If Llama 3.2 Vision is used, send its one-time license call (`{"prompt": "agree"}`) as its docs say.
- [ ] **Step 2:** Owner fills in 3–5 printed v2 pages (one messy on purpose), photographs them into `page-photos/` (gitignored).
- [ ] **Step 3:** `WILDICE_DEVICE_KEY=… .venv/bin/python tools/try_read_page.py page-photos` → table of fields × models; count wrong fields per model against the paper.
- [ ] **Step 4:** Put the model with fewer wrong fields first in `MODELS`; if both get more than 3 fields wrong per page on average, note it in the spec as the trigger to try Claude (approach 2) and stop.
- [ ] **Step 5: Commit** `chore(worker): pick the page-reading model` and deploy again.
