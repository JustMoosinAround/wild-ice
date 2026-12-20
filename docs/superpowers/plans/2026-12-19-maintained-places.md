# Maintained skating places implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the places the Muni maintains (rinks, oval, ribbon, Centennial Park forest trail, maintained lakes) with the Muni's own status, updated by the owner pasting the Muni page.

**Architecture:** The new places live in a committed static file (`site/data/maintained.geojson`). The Muni status lives in one worker table, which the owner replaces from an owner-only paste page. A pure module (`site/muni.js`) parses the pasted text, matches rows to places, and decides tone and staleness. `app.js` adds the places as map features and renders their pages and the Muni box on lake pages.

**Tech Stack:** Cloudflare Worker + D1 (vitest), vanilla JS site with Leaflet (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-19-maintained-places-design.md`

## Global constraints

- **Muni wording:** show the Muni's condition words verbatim. Maintained places never get an A–F grade.
- **Stale status:** a Muni status older than **3 days** fades and reads "last Muni update <Mon D>".
- **Required links:** every Muni line links to `https://www.muni.org/departments/parks_and_recreation/winter_maintenance.php` and says "Skate at your own risk".
- **No automated fetch:** nothing fetches muni.org automatically.
- **No notifications:** no phone notifications.
- **Ice model:** no change to the ice model or reset rules.
- **Place IDs:** new places use `a-` IDs (they match `PLACE_ID` in `worker/src/http.js`, so reports work).
- **Spelling:** American spelling.

## Review focus

- **Repasted page with an older date:** repasting an older page (an earlier "Updated" date) must not overwrite newer saved rows. Pinned in Task 1.
- **Messy paste:** a paste with extra whitespace, zero-width spaces, a rink phone-number line, or tab-separated rows on one line must parse the same. Pinned in Task 2.
- **Unknown rows:** a Muni row matching no place is reported as unmatched, never silently dropped or attached to the wrong place. Pinned in Task 2.
- **No status yet:** a place with no status row shows gray "No Muni update yet", not an error. Pinned in Task 2 (`muniTone(null)`).
- **Forest trail tie:** on the forest trail, a skater report and an owner status on the same day resolve to the skater report. Pinned in Task 2.

---

### Task 1: Worker storage for Muni status

**Files:**
- Create: `worker/migrations/0020_muni_status.sql`
- Create: `worker/src/muni.js`
- Modify: `worker/src/index.js` (routes)
- Test: `worker/test/muni.test.js`

**Interfaces:**
- Produces: `GET /api/muni` returns `{ rows: [{ place_id, condition, depth_in, muni_day, source, facts, updated_at }] }`.
- Produces: `PUT /api/owner/muni` (owner key) takes the body `{ rows: [{ place_id, condition, depth_in?, muni_day, source, facts? }] }` and returns `{ saved: n, kept: m }`.

Table `muni_status`:

| Column | Definition |
|---|---|
| `place_id` | `TEXT PRIMARY KEY` |
| `condition` | `TEXT` |
| `depth_in` | `REAL` |
| `muni_day` | `TEXT NOT NULL` (YYYY-MM-DD) |
| `source` | `TEXT NOT NULL CHECK (source IN ('muni','owner'))` |
| `facts` | `TEXT` |
| `updated_at` | `TEXT NOT NULL` |

Validation:

| Field | Rule |
|---|---|
| `place_id` | must match `PLACE_ID` |
| `condition` | up to 80 characters, no links (reuse the `LINK` pattern from `spots.js`) |
| `depth_in` | 0 to 100, or null |
| `muni_day` | a real date, not more than 1 day in the future |
| `facts` | up to 120 characters |
| `rows` | at most 40 |

A row whose stored `muni_day` is newer than the incoming one is kept and counted in `kept`.

- [ ] **Step 1: Write the failing test** `worker/test/muni.test.js`

  - **Permissions:** a member's PUT returns 403. No token returns 401.
  - **Save and read:** the owner PUTs Westchester (`r2375186`, "Establishing Ice (Closed)", 11.5, "2026-12-18", "muni") and the oval (`a-cuddy-oval`, "Excellent", null, "2026-12-18", "muni"). The result is `{ saved: 2, kept: 0 }`. `GET /api/muni` returns both rows with those values.
  - **Older paste:** PUT `r2375186` again with `muni_day` "2026-12-10". The result is `{ saved: 0, kept: 1 }` and the row still reads 11.5 from "2026-12-18".
  - **Bad input:** each of a bad `place_id` ("x!"), a 200-character condition, a condition with "https://x.co/", `depth_in` 500 and `muni_day` "2026-13-40" returns 400.
- [ ] **Step 2: Run it and check it fails.** Run `cd worker && npx vitest run test/muni.test.js`. Expected: FAIL (404 on the routes).
- [ ] **Step 3: Implement.** Write the migration, then `getMuni(env)` and `putMuni(env, request)` in `worker/src/muni.js`, following `owner.js` (`requireOwner`, `readJson`, `HttpError`, `json`, `now`). Add the routes `["GET", /^\/api\/muni$/, getMuni]` and `["PUT", /^\/api\/owner\/muni$/, putMuni]` in `index.js`. Upsert with `ON CONFLICT (place_id) DO UPDATE ... WHERE excluded.muni_day >= muni_status.muni_day`, and count `kept` from rows that didn't change.
- [ ] **Step 4: Run the worker suite and check it passes.** Run `cd worker && npx vitest run`. Expected: all pass.
- [ ] **Step 5: Commit.** Run `git add worker/migrations/0020_muni_status.sql worker/src/muni.js worker/src/index.js worker/test/muni.test.js`, then `git commit -m "feat(worker): store Muni status for maintained places"`.

---

### Task 2: Muni parsing and status rules (pure module)

**Files:**
- Create: `site/muni.js`
- Test: `tests/js/muni.test.mjs` (uses `tests/fixtures/muni-2026-12-18.txt`, already saved)

**Interfaces:**
- Produces: `parseMuniPage(text: string) -> { lakeDay: "YYYY-MM-DD"|null, rinkDay: "YYYY-MM-DD"|null, rows: [{ table: "lake"|"fishing"|"rink", name, depthIn: number|null, condition }] }`
- Produces: `matchRows(parsed, places) -> { matched: [{ place_id, name, condition, depth_in, muni_day }], unmatched: [name] }`. Here `places` is `[{ id, muni_names: [string] }]`. A row matches a place when the row name, lowercased, contains any of its `muni_names`, also lowercased. When two rows match the same place (Delaney), both conditions are joined with " · " in that place's `condition`.
- Produces: `muniTone(condition: string|null) -> "open"|"fair"|"closed"|"none"`. The rules:

  | Condition | Tone |
  |---|---|
  | contains Excellent or Good | `open` |
  | contains Fair or Poor | `fair` |
  | contains Closed or Establishing | `closed` |
  | null, N/A or anything else | `none` |

  When the words are mixed, the best one wins (Delaney "Good · Closed…" is `open`).
- Produces: `isStale(muniDay: string, today: string, days = 3) -> boolean` (true when more than 3 days old).
- Produces: `newestStatus(muniRow|null, lastReport|null) -> { from: "muni"|"report"|null, day, text }`. The report wins ties.

- [ ] **Step 1: Write the failing tests** in `tests/js/muni.test.mjs`

  - **`parseMuniPage` on the fixture:** `lakeDay` and `rinkDay` are both "2026-12-18".
    - **Westchester:** `{ table: "lake", name: "Westchester Lagoon", depthIn: 11.5, condition: "Establishing Ice (Closed)" }`.
    - **Jewel:** `{ table: "fishing", name: "Jewel Lake", depthIn: 12, condition: "N/A" }`.
    - **Bonnie Cusack:** `{ table: "rink", condition: "Maintained by Alpine Services 907-277-2050" }`.
    - **Oval:** "Excellent".
    - **Count:** 11 rows in all.
    - **Trailing section:** "Trail Grooming Status" is not a row.
  - **Same text with tabs:** the fixture with each row on one tab-separated line ("Cheney Lake\t11 in\tEstablishing Ice (Closed)") parses to the same rows.
  - **Junk paste:** with no "Updated" line, `lakeDay` is null and `rows` is empty for junk text ("hello").
  - **`matchRows`:** with places `[{id:"a-cuddy-oval", muni_names:["skating oval"]}, {id:"a-delaney", muni_names:["delaney"]}]`, it gives the oval "Excellent". Delaney gets `"Good · Closed - Ice is being established"`. "Tikishla - Scotty Gomez" lands in `unmatched`.
  - **`muniTone`:** "Excellent" gives open, "Fair" gives fair, "Establishing Ice (Closed)" gives closed, "N/A" gives none, null gives none, and "Good · Closed - Ice is being established" gives open.
  - **`isStale`:** ("2026-12-18", "2026-12-21") gives false, and ("2026-12-18", "2026-12-22") gives true.
  - **`newestStatus`:** an owner row on 12-20 against a report on 12-21 gives `report`. On the same day, `report` wins. A row only gives `muni`. Neither gives `from: null`.
- [ ] **Step 2: Run them and check they fail.** Run `node --test tests/js/muni.test.mjs`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `site/muni.js`.** Parsing approach:
  1. Strip `\u200b`, split on newlines and tabs, trim, and drop empty cells.
  2. Find sections by the headings "Lake Ice Status", "Outdoor Ice Rink Status" and "Trail Grooming Status" (end). Within the lake section, "Ice Skating" and "Ice Fishing" switch `table`. The first "Updated: M/D/YYYY" after each heading gives the day.
  3. Skip header cells (Lake, Rink, Ice Depth, Ice Condition) and prose cells that end in "." (the notices).
  4. Lake rows are name, depth matching `/^(\d+(?:\.\d+)?)\s*in$/`, then condition.
  5. Rink rows are name, then condition. A following cell that looks like a phone number (`/^\d{3}-\d{3}-\d{4}$/`) is appended to the condition with a space.
- [ ] **Step 4: Run them and check they pass.** Run `node --test "tests/js/*.test.mjs"`. Expected: all pass.
- [ ] **Step 5: Commit.** Run `git add site/muni.js tests/js/muni.test.mjs tests/fixtures/muni-2026-12-18.txt`, then `git commit -m "feat(site): parse the Muni ice status page"`.

---

### Task 3: Maintained places data

**Files:**
- Create: `site/data/maintained.geojson`
- Test: `tests/js/maintained.test.mjs`

**Interfaces:**
- Produces: a FeatureCollection. Each place feature has the properties `{ id, name, type: "rink"|"oval"|"ribbon"|"trail"|"pond", muni_names: [..], facts: string, pilot: boolean }` and a Point geometry. The trail has a LineString.
- Produces: the top-level property `lake_links: { "<catalog lake id>": [muni_names] }`.

Places:

| ID | Name | Type | `muni_names` |
|---|---|---|---|
| `a-cuddy-pond` | Cuddy skating pond | pond | "skating pond" |
| `a-cuddy-oval` | Cuddy skating oval | oval | "skating oval" |
| `a-muldoon-ribbon` | Muldoon skating ribbon | ribbon | "skating ribbon" |
| `a-delaney-rinks` | Delaney Park rinks | rink | "delaney" |
| `a-tikishla-rink` | Tikishla rink | rink | "tikishla" |
| `a-bonnie-cusack-rinks` | Bonnie Cusack rinks | rink | "bonnie cusack" |
| `a-centennial-forest-trail` | Centennial Park forest trail | trail | "centennial", "trail skate" |

- **Forest trail extras:** `pilot: true` and `facts` "Open 6 a.m.–11 p.m. · Lit · Free · Hot-mopped".
- **Lake links:**

  | Lake ID | `muni_names` |
  |---|---|
  | `r2375186` | "westchester" |
  | `w59020753` | "cheney" |
  | `w182788865` | "delong" |
  | `w83584201` | "jewel lake" |

- **Coordinates:** take each place's point from OpenStreetMap (the park or rink feature). Trace the trail's line along the inner loop road of Centennial Park Campground (about 0.25 mi). Put the OSM source in a `source` property, as `areas.geojson` does.

- [ ] **Step 1: Write the failing test.** Every feature ID matches `/^a-[a-z0-9-]{1,40}$/`. Every feature has at least one `muni_names` entry. Every point is inside the Anchorage bbox `[61.0, -150.1, 61.35, -149.6]`. The trail is a LineString between 300 and 600 m long. Running `matchRows(parseMuniPage(fixture), places + lake_links)` leaves `unmatched` empty.
- [ ] **Step 2: Run it and check it fails.** Run `node --test tests/js/maintained.test.mjs`. Expected: FAIL (file missing).
- [ ] **Step 3: Write the file.**
- [ ] **Step 4: Run it and check it passes.** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit.** Commit with `feat(data): maintained skating places`.

---

### Task 4: Places on the map and their pages

**Files:**
- Modify: `site/icelog.js` (add `loadMuni({ fetch, base })` returning `rows`, beside `loadSpots`)
- Modify: `site/app.js`
- Modify: `site/style.css`
- Test: `tests/js/home.test.mjs` or a new `tests/js/maintained-view.test.mjs` for any new pure helper

**Interfaces:**
- Consumes: Task 1 `GET /api/muni`, Task 2 `muniTone`, `isStale` and `newestStatus`, and Task 3's file.
- Produces: `status.lakes[id]` entries for maintained places, shaped `{ name, maintained: true, type, facts, pilot, muni: row|null, last_report, label: "unknown", hidden: false, history: [], hazards: [] }`. `status.lakes[lakeId].muni` is set for linked catalog lakes.

- [ ] **Step 1: Write the failing test** for `muniLine(row, today) -> { text, tone, stale }` (export it from `site/muni.js`):
  - **Current row:** `{condition:"Excellent", muni_day:"2026-12-18", source:"muni"}` on 12-19 gives `"Excellent · Muni, Dec 18"`, tone open, not stale.
  - **Stale row:** the same row on 12-23 gives `"last Muni update Dec 18"`, stale.
  - **With depth:** a row with `depth_in` 11.5 gives `"Establishing Ice (Closed) · 11.5 in measured · Muni, Dec 18"`.
  - **Depth only:** a fishing row ("N/A", 12) gives `"12 in measured · Muni, Dec 18"`.
  - **Owner status:** an owner-source row says "set by owner" in place of "Muni".
  - **No row:** null gives `"No Muni update yet"`, tone none.
- [ ] **Step 2: Run it and check it fails.**
- [ ] **Step 3: Implement `muniLine` in `site/muni.js`, then wire it into `app.js`.**
  - **Loading:** at startup (beside `loadSpots`, about line 2546), fetch `data/maintained.geojson` and `loadMuni`. Neither is required: catch and carry on. Add the places as features with `maintained: true`. The trail is a polyline at zoom 14 and up, and a pin below that.
  - **Pins:** a rink-style marker colored by `muniTone`, or by the forest trail's `newestStatus`. Green `#16a34a` for open, `#e07a3f` for fair, `#9ca3af` for closed and none. Faded (opacity 0.5) when stale. No labels at city zoom (calm-map rules in `calmmap.js`).
  - **Map key:** add one row, "Maintained by the city", to `KEY`.
  - **Page:** a new `renderMaintained(id, d)` modeled on `renderSpot` (`app.js:1118`). In order: the Muni line (linked to the Muni page), "Skate at your own risk", the facts line, "Pilot this winter" if `pilot`, then the existing reports, photos and feed sections.
  - **Lake pages:** in `renderPanel` (`app.js:1592`), when `d.muni` is set, a Muni box above the model text shows `muniLine`.
- [ ] **Step 4: Run all JS tests, then check the browser preview.** Run `node --test "tests/js/*.test.mjs"`. Then open the preview and confirm the oval pin is green, Westchester's page shows the Muni box, and there are no console errors.
- [ ] **Step 5: Commit.** Commit with `feat(map): maintained places with Muni status`.

---

### Task 5: Owner "Muni update" page

**Files:**
- Modify: `site/app.js` (owner tools)
- Modify: `site/icelog.js` (add `saveMuni(rows, ICELOG)` calling `ownerCall("/api/owner/muni", { method: "PUT", body: { rows } })`)
- Modify: `site/sw.js` (bump `CACHE` to `wildice-shell-v55`, and add `muni.js` and `data/maintained.geojson` to the shell list if one exists)

**Interfaces:**
- Consumes: `parseMuniPage`, `matchRows` and `muniLine` (Task 2 and Task 4), and `saveMuni`.

- [ ] **Step 1: Build the page.** Add a "Muni update" button where the other owner tools live (next to the review link, `app.js` about line 2340, `isOwner()` only). It opens `openPage("Muni update", …)` with:
  - **Source link:** a link to the Muni page.
  - **Paste area:** a textarea, "Paste the whole Muni page here".
  - **Preview:** a live preview list (place, `muniLine` text), then "Not matched: …" when any row is unmatched.
  - **Forest trail:** when the forest trail has no matched row, a status dropdown (Good, Fair, Closed) saved as `source: "owner"` with today's date.
  - **Facts:** an editable facts field per maintained place, prefilled from the saved facts or the file's default.
  - **Save:** a Save button that calls `saveMuni` and shows "Saved N, kept M newer".
- [ ] **Step 2: Verify in the preview** as owner. Paste the fixture text. The preview shows 10 matched places (Delaney's two rows combined) and nothing unmatched. Save, reload, and confirm the oval page reads "Excellent · Muni, Dec 18". Check that no console errors appear.
- [ ] **Step 3: Run all tests.** Run `node --test "tests/js/*.test.mjs"` and `cd worker && npx vitest run`. Expected: all pass.
- [ ] **Step 4: Commit.** Commit with `feat(owner): Muni update paste page`, then `chore(sw): bump cache for maintained places`.

---

## Rollout note

The worker migration deploys through `.github/workflows/deploy-worker.yml` on push. The owner then pastes the current Muni page once to fill the table.
