# Explore Feed Home Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the 7-row Explore home with "today" on top (counts, lakes in, lakes coming in, a report prompt) and one newest-first feed below, and turn the Upload tab into a center Report tab.

**Architecture:** Pure, DOM-free logic in `site/feed.js` (merging trip reports, featured photos and forecast posts) and `site/explore.js` (counts), tested with `node --test`. `site/views/explore-view.js` renders the new home from those; `site/app.js` wires data and the tab rename. No Worker changes: the feed merges `/api/feed` (≤50 reports, 60 days) and `/api/photos-recent` (24 featured photos) on the phone.

**Tech Stack:** Plain ES modules, no build step; Node's built-in test runner; existing CSS in `site/style.css`.

**Spec:** `docs/superpowers/specs/2026-12-04-explore-feed-design.md`

## Global Constraints

- Static site, plain ES modules, no build step, no new dependencies, free services only.
- Works at 360 px wide; touch targets ≥ 44 px; one centered column, max width 720 px on desktop.
- American spelling in all copy. Never "spot" as a label in new copy: use place, site or location.
- Never present a model guess as confirmed: forecast posts say it's the forecast's guess when no one has reported.
- Tab bar icons are SVG with `stroke="currentColor"`, never emoji. The wordmark never wraps.
- Old links keep working: `#tab=upload`, `#skateable`, `#lake=…`.
- Node may be missing locally: install it with `brew install node` (free) before running JS tests. CI runs `node --test "tests/js/*.test.mjs"`.

## Review Focus

- A quiet week: no lakes in, nothing coming in, no reports. Expect "Nothing looks in today", Coming in hidden, and a feed that says "No trip reports yet" without an empty box.
- The Worker unreachable or `WORKER_URL` empty. Expect the today block and lake sections to render from status.json, and the feed to show "Couldn't load. Try again later."
- A photo that is both featured and attached to a trip report. Expect it only in the trip card, not again as a photo post.
- A lake id in reports or photos that isn't in status.json (removed or hidden). Expect it skipped, not a crash.
- A long lake name or a 1,000+ acre figure on a 360 px phone. Expect text to wrap inside the card; no sideways scroll on the page.

---

### Task 1: Feed merge logic

**Files:**
- Create: `site/feed.js`
- Test: `tests/js/feed.test.mjs`

**Interfaces:**
- Produces:
  - `dayInAlaska(iso: string) -> "YYYY-MM-DD"` (America/Anchorage)
  - `buildFeed({ reports, photos, lakes, runDate }) -> FeedItem[]`, newest first, where `FeedItem` is one of
    - `{ kind: "trip", day, report }` (report as `/api/feed` returns it)
    - `{ kind: "photos", day, lake_id, credit, avatar, ids: string[] }` (one per credit + lake + day, ≤4 ids)
    - `{ kind: "forecast", day, lake_id, thickness_cm, unreported: boolean }`
  - `FEED_PAGE = 15`

- [ ] **Step 1: Write the failing tests**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFeed, dayInAlaska } from "../../site/feed.js";

const lakes = {
  gt: { name: "Game Trail Lake", label: "likely_black_ice", came_in: "2026-12-02", thickness_cm: 50, last_report: null },
  pm: { name: "Potter Marsh", label: "likely_black_ice", came_in: "2026-11-30", last_report: { day: "2026-12-01", rating: "skated" } },
  cl: { name: "Conners Lake", label: "snow_covered" },
  hid: { name: "Hidden", label: "likely_black_ice", came_in: "2026-12-03", hidden: true },
};
const reports = [
  { id: "r1", lake_id: "pm", day: "2026-12-01", rating: "skated", photo: "p1" },
  { id: "r2", lake_id: "gone", day: "2026-11-29", rating: "skated" },
];
const photos = [
  { public_id: "p1", lake_id: "pm", credit: "Tyler", created_at: "2026-12-01T20:00:00Z" },
  { public_id: "p2", lake_id: "cl", credit: "Tyler", created_at: "2026-11-12T22:00:00Z" },
  { public_id: "p3", lake_id: "cl", credit: "Tyler", created_at: "2026-11-12T23:00:00Z" },
  { public_id: "p4", lake_id: "gone", credit: "Tyler", created_at: "2026-11-12T23:00:00Z" },
];

test("day in Alaska", () => {
  assert.equal(dayInAlaska("2026-12-02T05:00:00Z"), "2026-12-01");
});

test("feed merges, dedupes and orders newest first", () => {
  const f = buildFeed({ reports, photos, lakes, runDate: "2026-12-04" });
  assert.deepEqual(f.map((i) => [i.kind, i.day, i.lake_id ?? i.report.lake_id]), [
    ["forecast", "2026-12-02", "gt"],
    ["trip", "2026-12-01", "pm"],
    ["forecast", "2026-11-30", "pm"],
    ["photos", "2026-11-12", "cl"],
  ]);
  assert.equal(f[0].unreported, true);
  assert.equal(f[0].thickness_cm, 50);
  assert.equal(f[2].unreported, false);
  assert.deepEqual(f[3].ids, ["p2", "p3"]);
});

test("empty inputs give an empty feed", () => {
  assert.deepEqual(buildFeed({ reports: [], photos: [], lakes: {}, runDate: "2026-12-04" }), []);
  assert.deepEqual(buildFeed({ reports: null, photos: null, lakes, runDate: "2026-12-04" }).map((i) => i.kind), ["forecast", "forecast"]);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/js/feed.test.mjs`
Expected: FAIL, cannot find module `site/feed.js`.

- [ ] **Step 3: Implement `site/feed.js`**

Rules the tests pin: skip any item whose lake isn't in `lakes` or is `hidden`; drop photos whose `public_id` is some report's `photo`; group the remaining photos by `credit + lake_id + dayInAlaska(created_at)`, keeping the oldest-first ids and capping at 4; a forecast post comes from each lake labeled `likely_black_ice` or `rough_ice` with a `came_in` (use `inLakes` from `explore.js`); `unreported` is true unless `last_report` is skated or rough on or after `came_in` (reuse the same rule as `isJustIn`'s report check, so export a helper from `explore.js` if needed rather than copying it). Sort by day descending; on the same day: trip, then photos, then forecast. Header comment in the style of `explore.js` ("ES module, no DOM; tested in node").

- [ ] **Step 4: Run to verify it passes**

Run: `node --test tests/js/feed.test.mjs tests/js/explore.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add site/feed.js tests/js/feed.test.mjs site/explore.js
git commit -m "feat(explore): merge trip reports, photos and forecast posts into one feed"
```

### Task 2: Today, In now, Coming in and the report prompt

**Files:**
- Modify: `site/explore.js` (add `todayCounts`; remove `bigIce`)
- Modify: `site/views/explore-view.js` (replace the body of `renderExplore`; remove the `POPULAR` import and the `row` rails)
- Delete: `site/popular.js` (only used by the old home)
- Modify: `site/style.css` (new home styles; drop `.home-pair`, `.band` and `#explore-view > .band` rules)
- Test: `tests/js/home.test.mjs`

**Interfaces:**
- Produces: `todayCounts(lakes) -> { in: number, coming: number }`: `in` = not-hidden lakes labeled `likely_black_ice` or `rough_ice`; `coming` = `comingIn(lakes, 5).length`.
- `renderExplore(mount, opts)` keeps its opts and adds `onReport()` (opens the Report tab) and `loadFeed() -> Promise<{reports, photos}>` (used in Task 3). Drops `saved`, `here`, `locate`, `onSeason`, `renderTrips`, `loadPhotos`, `openTrips`.

- [ ] **Step 1: Write the failing test** (in `home.test.mjs`; delete the `bigIce` assertion and its import)

```js
test("today counts", () => {
  assert.deepEqual(todayCounts(lakes), { in: 1, coming: 2 });
  assert.deepEqual(todayCounts({}), { in: 0, coming: 0 });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/js/home.test.mjs`
Expected: FAIL, `todayCounts` is not exported.

- [ ] **Step 3: Implement `todayCounts` and remove `bigIce`**

- [ ] **Step 4: Run to verify it passes**

Run: `node --test "tests/js/*.test.mjs"`
Expected: all pass.

- [ ] **Step 5: Rebuild `renderExplore` top half**

Order and copy, matching `.superpowers/mockups/feed-a.html`:
1. `<section class="today">`: `h1` = phone's date as "Thursday, Dec 4" (`toLocaleDateString("en-US", {weekday:"long", month:"short", day:"numeric", timeZone:"America/Anchorage"})`); `p` = "Where the ice looks skateable in Southcentral Alaska, forecast from satellite and weather and checked by skaters."; pills: `N lake(s) in` with the `likely_black_ice` dot, `N coming in` with the `freezing` dot (omit when 0), and `Forecast ${shortDate(status.run_date)}` muted.
2. "In now" section with a `Map` link (`opts.onMap`): `ol.in-grid` of `lakeCard(d, opts, sub)` for `sortLakes(inLakes(lakes), "just_in", props, ctx)`. `sub` = "Just in · no one's been yet" (class `new`) when `isJustIn(d, runDate)`, else `evidenceLine(d, runDate).text`; then acres on a second line. Empty: `p.meta` "Nothing looks in today." and render Coming in before it.
3. "Coming in" section, only when `comingIn(lakes, 5)` is non-empty: `ol.coming-list`, each row a button opening the lake: 56×32 `outlineArt`, name, evidence line, and `~N cm` on the right.
4. `div.report-prompt`: bold "Been out on the ice?", text "A quick report, photo or GPS track tells everyone what it's really like and makes the forecast better.", and a `button.btn.primary` "Report a trip" calling `opts.onReport`.
5. "Latest" section with an empty `div.feed` mount (filled in Task 3).

CSS: `#explore-view` content max-width 720 px, centered. `.in-grid` is a grid of `minmax(200px, 1fr)` columns; under 560 px it becomes a horizontal snap row with cards at 72% width (reuse the existing `.rail` scrolling rules). Section titles keep the accent bar. Use existing tokens only.

- [ ] **Step 6: Wire it in `site/app.js` `renderTab()`**

Pass `onReport: () => showTab("report")` (the tab exists after Task 4; until then `showTab` falls back to Explore, which is fine) and remove the opts that `renderExplore` dropped.

- [ ] **Step 7: Check it in the browser**

Start the `site` preview (`.claude/launch.json`). At 375 px and at desktop width: today block, three in-now cards, coming-in list, report prompt; no sideways page scroll; no console errors. Temporarily rename a lake in the console to a 40-character name and confirm it wraps inside its card. Temporarily give `status.lakes` no in or freezing lakes and confirm "Nothing looks in today." with Coming in hidden.

- [ ] **Step 8: Commit**

```bash
git add site/explore.js site/views/explore-view.js site/style.css site/app.js tests/js/home.test.mjs
git rm site/popular.js
git commit -m "feat(explore): today block, In now, Coming in and a report prompt replace the rows"
```

### Task 3: The Latest feed

**Files:**
- Modify: `site/views/explore-view.js` (add `renderFeed(mount, items, opts)` and its three post builders)
- Modify: `site/app.js` (`loadFeed` opt)
- Modify: `site/style.css`

**Interfaces:**
- Consumes: `buildFeed`, `FEED_PAGE` (Task 1); `tripCard(r, opts)` from `trips-view.js`; `opts.loadFeed()` (Task 2).
- `opts.loadFeed` in `app.js`: `Promise.all([loadFeed(ICELOG).catch(() => null), fetch(`${WORKER_URL}/api/photos-recent`).then((r) => r.json()).then((d) => d.photos).catch(() => [])]).then(([reports, photos]) => ({ reports, photos }))`. `reports === null` means the load failed. With no `WORKER_URL`, resolve `{ reports: null, photos: [] }` without fetching.

- [ ] **Step 1: Implement the posts**

- Trip: `tripCard(report, tripOpts)` with the lake link shown (the existing `tripOpts(true)` from `app.js`, passed as `opts.trip`).
- Photos: avatar, "{credit} added N photo(s) at {lake link}", `photoDay`-style date; a 2-column grid of up to 4 square thumbnails (`opts.photoSrc(id)`), each opening the lake. A broken image removes itself.
- Forecast: chart-line SVG in place of the avatar (`<path d="M3 12h4l3-8 4 16 3-8h4"/>`, stroke accent); "{lake} looks skateable", "Forecast · {shortDate(day)}"; a dark inset with the small outline and "Est. {Math.round(thickness_cm)} cm thick." (omit when null), plus " No reports yet, so this is the forecast's best guess." when `unreported`; when `unreported`, a `linkish` button "Skated it? Be the first to report" that opens the lake (`opts.openLake`).

- [ ] **Step 2: Implement `renderFeed`**

Show "Loading…" while `opts.loadFeed()` runs. If `reports === null` and the merged feed is empty: "Couldn't load. Try again later." If the feed is empty: "No trip reports yet." Otherwise render the first `FEED_PAGE` items and a `button.btn.small` "See more" that appends the next page and hides itself at the end.

- [ ] **Step 3: Check it in the browser**

Phone and desktop: feed shows forecast posts, Tyler's trip reports (with the Potter Marsh photo once, not repeated as a photo post), photo groups; kudos still work for members; See more appears only with more than 15 items. Block the Worker (DevTools offline or a bad `WORKER_URL` locally) and confirm the error line while the top half still renders.

- [ ] **Step 4: Run all JS tests**

Run: `node --test "tests/js/*.test.mjs"`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add site/views/explore-view.js site/app.js site/style.css
git commit -m "feat(explore): one Latest feed of trip reports, photos and forecast posts"
```

### Task 4: Report tab in the center

**Files:**
- Modify: `site/index.html` (tab bar, view section)
- Modify: `site/app.js` (`TABS`, `showTab`, `renderTab`, hash routing, Strava return)
- Modify: `site/views/upload-view.js` (lake picker above the track upload)
- Modify: `site/style.css`

**Interfaces:**
- Tab id `report` replaces `upload` in `TABS` (order: explore, map, report, forum, mine). The view section keeps `id="upload-view"` to keep the diff small; relabel it `aria-label="Report a trip"`.
- `renderUpload` opts gain `lakes` (status.lakes) and `openLake(id)`.

- [ ] **Step 1: Tab bar**

Order Explore, Map, Report, Forum, My lakes. Replace the `◎ ⌖ ♡ ⇪` glyphs with SVGs (`stroke="currentColor"`, 22 px): compass, folded map, heart, from the mockup. Report is a 40 px round button (fill `--teal`, edge `--ice`, white plus) raised about 14 px above the bar, label "Report" below.

- [ ] **Step 2: Routing**

`showTab("upload")` and `#tab=upload` map to `report`; the Strava return (`#tab=upload` in `history.replaceState`) writes `#tab=report`; every `showTab("upload")` call becomes `showTab("report")`; the `sharedLink` reset checks `report`.

- [ ] **Step 3: Lake picker at the top of the Report tab**

Heading "Report a trip"; one line: "Pick the lake you skated to give a quick report or add photos, or upload a GPS track below."; a text input that lists up to 8 `searchLakes(opts.lakes, q)` hits as buttons; tapping one calls `opts.openLake(id)` (the lake page holds the report form). Then the existing track upload, unchanged. Non-members see the existing join prompt, unchanged.

- [ ] **Step 4: Check it in the browser**

Tab bar at 375 px and desktop; `#tab=upload` opens Report; picking "Potter" opens Potter Marsh; the report prompt on Explore opens Report; no console errors.

- [ ] **Step 5: Run all tests and commit**

Run: `node --test "tests/js/*.test.mjs"`, expected all pass.

```bash
git add site/index.html site/app.js site/views/upload-view.js site/style.css
git commit -m "feat: center Report tab replaces Upload, with a lake picker"
```

### Task 5: Final check

- [ ] **Step 1:** `grep -rn "popular.js\|bigIce\|home-pair\|data-tab=\"upload\"" site tests` returns nothing.
- [ ] **Step 2:** Run `node --test "tests/js/*.test.mjs"` and `pytest -q`; both pass.
- [ ] **Step 3:** Screenshot the home at 375 px and desktop width and compare with `.superpowers/mockups/feed-a.html`; send both screenshots to the owner.
