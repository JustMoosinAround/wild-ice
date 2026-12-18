# Map + Feed Home Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Explore and Map tabs with one Home screen: the map plus a feed of posts that follows the map, links posts and pins, sorts Hot/New, and lets members reply under posts.

**Architecture:** The worker gains a `replies` table and returns a reply summary with `/api/feed`. On the site, pure functions in `site/feed.js` do area filtering and Hot/New sorting (tested in node). A new `site/views/home-feed.js` renders the feed into a panel that sits beside the map (desktop) or in a drag-up sheet (phone). `site/app.js` wires map moves, pin taps and post focus to that panel.

**Tech Stack:** Plain ES modules + Leaflet (site), Cloudflare Worker + D1 + vitest (worker), `node --test` (site tests).

**Spec:** `docs/superpowers/specs/2026-12-17-map-feed-home-design.md`

## Global Constraints

- American spelling in all copy and code comments.
- No push notifications or emails for replies.
- Replies: members only (signed-in device), text 1–500 characters, no links (reuse `checkText` in `worker/src/comments.js`), at most 10 replies a day per member unless owner (same as forum `PER_DAY`).
- Hot score = (kudos + replies + 1) / (age in hours + 2)^1.5. Default sort Hot; the other is New.
- Calm-map rules stay (no new labels at city zoom).
- Never commit personal skating data (`*.local.yaml`, exports).
- Bump `CACHE` in `site/sw.js` once, in the last task.

## Review Focus

- A post whose lake has no polygon (spots `s…`, hand-drawn areas `a-…`) must still match the view: use the lake's point when there's no geometry.
- Panning to an empty area must show "Nothing posted here yet. Zoom out to see more." with a working Zoom out button, never a blank panel.
- A visitor who isn't signed in sees "Join to reply" (link to `#join`), never a reply box that fails on submit.
- Opening a lake page on desktop must not leave the feed column and the lake panel both on screen.
- A hidden lake (`status.lakes[id].hidden`) never appears in the feed or the in-now row.

---

### Task 1: Replies on the worker

**Files:**
- Create: `worker/migrations/0019_replies.sql`
- Create: `worker/src/replies.js`
- Modify: `worker/src/index.js` (routes), `worker/src/feed.js` (`getFeed`)
- Test: `worker/test/replies.test.js`

**Interfaces:**
- Produces: table `replies (id TEXT PK, target TEXT NOT NULL, friend_id TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0)`, index on `(target, hidden, created_at)`. `target` is `"report:<report id>"`, `"photo:<photo public_id>"` or `"comment:<comment id>"`.
- Produces: `GET /api/replies?target=<target>` → `{ replies: [{ id, text, created_at, name, avatar, who }] }` oldest first, max 200, hidden left out.
- Produces: `POST /api/replies` body `{ target, text }` → `{ reply: {…same shape} }`; 401 without a device, 400 bad text/target, 404 target doesn't exist, 429 over the daily limit.
- Produces: `POST /api/replies/:id/hide` (owner only) → `{ ok: true }`.
- Produces: `/api/feed` adds `replies: { "<target>": { count, first: [reply, reply] } }` for targets with replies in the last 60 days (`first` = two oldest visible).

- [ ] **Step 1: Write the failing tests** in `worker/test/replies.test.js` (use `call`, `friend`, `owner` from `./helpers.js`):
  - `"a member replies to a trip report and it shows in the feed summary"`: post a report as Pat, reply twice as Pat → `GET /api/feed` `.replies["report:<id>"]` equals `{ count: 2, first: [ {text: "first"}, {text: "second"} ] }` (toMatchObject), and `GET /api/replies?target=report:<id>` returns both, oldest first.
  - `"strangers can't reply"`: `POST /api/replies` with no token → 401.
  - `"links and empty text are refused"`: text `"see www.x.com/a"` → 400; text `"  "` → 400.
  - `"unknown targets are 404"`: `report:nope` → 404; `"bogus"` → 400.
  - `"the owner hides a reply"`: hide → it's gone from the list and the count drops to 1.
  - `"daily limit"`: an 11th reply in a day from a non-owner → 429.
- [ ] **Step 2: Run** `cd worker && npx vitest run test/replies.test.js` — Expected: FAIL (route 404s).
- [ ] **Step 3: Implement** the migration, `listReplies(env, request)`, `postReply(env, request)`, `hideReply(env, request, id)`, `replySummary(env)` in `worker/src/replies.js`, the three routes in `index.js`, and `replies: await replySummary(env)` in `getFeed`. Target check: `report:` → `reports.id`; `photo:` → `photos.public_id` with status `featured`; `comment:` → `comments.id` with status `published`.
- [ ] **Step 4: Run** `cd worker && npx vitest run` — Expected: all pass.
- [ ] **Step 5: Commit** `feat(worker): replies under feed posts`.

### Task 2: Feed filtering and sorting (pure)

**Files:**
- Modify: `site/feed.js`
- Test: `tests/js/feed.test.mjs`

**Interfaces:**
- Consumes: feed items from `buildFeed` (kinds `trip`, `photos`, `comment`).
- Produces: `targetOf(item) -> string` (`"report:"+report.id`, `"photo:"+ids[0]`, `"comment:"+comment.id`).
- Produces: `hotScore(item, replyCount, nowMs) -> number` per Global Constraints; age from `report.created_at`, `comment.created_at`, or the photo day at noon Alaska time; kudos from `report.kudos` (0 otherwise).
- Produces: `sortFeed(items, mode: "hot"|"new", replies: object, nowMs) -> items` (new = existing order).
- Produces: `inArea(items, bounds: {west, south, east, north}, pointOf: (lakeId) => [lon, lat] | null) -> items` (an item with no point is left out).
- Produces: `lakeIdOf(item) -> string`.

- [ ] **Step 1: Write failing tests**: `targetOf` for each kind; `hotScore` — a 1-hour-old report with 5 kudos outranks a 48-hour-old one with 20; `sortFeed(…, "new")` keeps input order; `inArea` keeps an item inside, drops one outside, drops one whose `pointOf` is null.
- [ ] **Step 2: Run** `node --test tests/js/feed.test.mjs` — Expected: FAIL (not exported).
- [ ] **Step 3: Implement** the five functions in `site/feed.js`.
- [ ] **Step 4: Run** `node --test tests/js/` — Expected: all pass.
- [ ] **Step 5: Commit** `feat(feed): area filter and hot/new sort`.

### Task 3: Home layout (map + panel/sheet, tabs)

**Files:**
- Modify: `site/index.html`, `site/app.js` (`TABS`, `showTab`, hash routing), `site/style.css`

**Interfaces:**
- Produces: `<aside id="feed-panel" class="feed-panel" aria-label="Posts">` with children `<div class="sheet-handle">` and `<div id="feed-body">`, inside `#views` after `#map`.
- Produces: `TABS = ["home", "report", "forum", "mine"]`; `"explore"` and `"map"` map to `"home"` in `showTab`. Tab bar: Home (compass icon from Explore), Report, Forum, My lakes.
- Produces: `body[data-sheet="peek"|"half"|"full"]` on phones (< 900px); peek ≈ 96px, half ≈ 50vh, full = up to the header. Dragging the handle or tapping it cycles stops.
- Desktop (≥ 900px): `#views` is a row: map flexes, `#feed-panel` is 420px wide. When `body.side-open`, `#feed-panel` is hidden (Review Focus line 4) and the lake panel uses its place.

- [ ] **Step 1: Implement** the markup, tab changes and CSS; `map.invalidateSize()` after layout changes and sheet stops.
- [ ] **Step 2: Run** `node --test tests/js/` (home.test.mjs covers routing helpers) — Expected: pass; fix any test that pins the old tab names.
- [ ] **Step 3: Check in the browser** (`preview_start` name `site`): desktop shows map + empty panel side by side; at 375×812 the sheet peeks and drags to half and full; `#tab=explore` opens Home.
- [ ] **Step 4: Commit** `feat: one Home screen, map with a feed panel`.

### Task 4: The feed view

**Files:**
- Create: `site/views/home-feed.js`
- Modify: `site/views/explore-view.js` (export `lakeCard`, `photosPost`, `commentPost`, `forumCard`, `reportNudge`; drop `renderExplore`/`renderFeed` and the photo strip), `site/app.js`, `site/style.css`
- Remove: the `#explore-view` section and its CSS

**Interfaces:**
- Consumes: Task 2 functions; Task 3 `#feed-body`; `/api/feed` `replies` (Task 1) via `loadFeed` (now returns `{reports, comments, replies}`).
- Produces: `renderHome(mount, opts) -> { setArea(bounds), setLake(id | null), focus(lakeId) }` where `opts` = the old explore opts plus `pointOf(lakeId)`, `onZoomOut()`, `onFollow(id)`, `isFollowed(id)`, `onFocusPost(lakeId | null)`, `replies: { list(target), post(target, text) }`, `canReply: boolean`.
- Feed order top to bottom: post box ("What's the ice like at…?" → `opts.onReport`), header ("Posts in this area · N" or lake header: name, grade chip, Follow heart, "Back to this area"), Hot · New toggle, in-now row (lakes in view that are in, sideways, max 10), posts (forum card after the 2nd, report nudge after the 5th), See more.
- Empty area copy (exact): "Nothing posted here yet. Zoom out to see more." + button "Zoom out".

- [ ] **Step 1: Implement** `renderHome`; `setArea` re-filters with `inArea` and re-sorts with `sortFeed` without refetching.
- [ ] **Step 2: Check in the browser** with live feed data stubbed as on 2026-12-17 (the worker blocks localhost; override `window.fetch` for `/api/feed`, `/api/photos-recent`, `/api/forum?`): posts render, Hot/New reorders, empty area copy shows.
- [ ] **Step 3: Commit** `feat(home): feed that follows the map`.

### Task 5: Map ↔ feed wiring

**Files:**
- Modify: `site/app.js`, `site/style.css`

**Interfaces:**
- Consumes: `renderHome` handle (Task 4), `layers` (`id -> {group, feature}`).
- `map.on("moveend")` → `home.setArea(map.getBounds() padded 0.1)`; zoomed out past the region → all posts.
- Pin/shape tap on Home → `home.setLake(id)` (the lake page still opens from the lake header's name, and from the popup's existing "Open" action).
- A lake name tapped inside a post → `home.setLake(id)` and the map pans to that lake (`zoomTo(id)`).
- Hidden lakes stay out: `buildFeed` already drops them; the in-now row uses `inLakes`, which already skips `hidden` (Review Focus line 5).
- `onFocusPost(lakeId)` → add class `pin-hot` to that lake's layer (thicker outline, accent color), remove from the previous; desktop on `mouseenter`, phone via `IntersectionObserver` on the post nearest the middle of the sheet.
- `pointOf(id)` = center of the layer's bounds, else `[lon, lat]` from `status.lakes[id]` (Review Focus line 1).

- [ ] **Step 1: Implement** the wiring.
- [ ] **Step 2: Check in the browser**: pan → count changes; tap a pin → lake header with Follow; hover a post → its pin highlights; open a lake page on desktop → feed panel hides, closes → it comes back.
- [ ] **Step 3: Commit** `feat(home): posts and pins linked`.

### Task 6: Replies in the app

**Files:**
- Modify: `site/icelog.js`, `site/views/home-feed.js`, `site/views/trips-view.js` (`tripCard` takes an optional `footer` node), `site/style.css`
- Test: `tests/js/icelog.test.mjs`

**Interfaces:**
- Produces: `replies.list(o, target) -> Promise<reply[] | null>`, `replies.post(o, target, text) -> Promise<{reply} | {error}>` in `site/icelog.js`, calling the Task 1 routes with the device token.
- Under each post: up to two replies (`first` from the summary), "View all N replies" (loads `list`), then a one-line input + Send for members, or "Join to reply" linking `#join` (Review Focus line 3). A sent reply appends at once; on error, show the worker's message under the input.

- [ ] **Step 1: Write failing tests** in `tests/js/icelog.test.mjs` for `replies.list` and `replies.post` with a fake `fetch` (URL, method, body, Authorization header).
- [ ] **Step 2: Run** `node --test tests/js/icelog.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** the client calls and the reply UI.
- [ ] **Step 4: Run** `node --test tests/js/` — Expected: pass.
- [ ] **Step 5: Commit** `feat(home): replies under posts`.

### Task 7: Finish

**Files:**
- Modify: `site/sw.js` (bump `CACHE`), `docs/superpowers/specs/2026-12-04-explore-feed-design.md` (one line at the top: superseded by the map + feed home)

- [ ] **Step 1: Run** `node --test tests/js/` and `cd worker && npx vitest run` — Expected: all pass.
- [ ] **Step 2: Check in the browser** at desktop and 375×812: whole flow, screenshot each.
- [ ] **Step 3: Commit** `chore: home screen cleanup`.
- [ ] **Step 4: Note for the owner**: deploy order is migration `0019` → worker → site.
