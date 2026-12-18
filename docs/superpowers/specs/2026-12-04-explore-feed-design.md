> Superseded on 2026-12-17 by the map + feed home: docs/superpowers/specs/2026-12-17-map-feed-home-design.md

# Explore home: today's ice on top, one feed below

Status: approved layout (mockup A), 2026-12-04. Replaces the "Explore (home)" section of
`2026-11-22-explore-app-design.md`.

## Intent

Wild Ice forecasts when lakes will be skateable, and skaters' reports, photos and tracks
check and improve that forecast. The home page should do two jobs and nothing else:

1. Answer "where should I skate?" at a glance.
2. Show what everyone has been up to, and make adding to it the obvious next step.

The current home has 7 rows of identical cards (In now, Coming in, Popular places, Trip
reports, Latest photos, Your lakes, Big ice to watch). The same lake repeats across rows,
most cards are open water or unknown, and nothing says what the site is or asks for a
report. The owner's concern: too much going on, which gets in the way of using and
contributing, and it doesn't look polished.

## Goals

- One look tells you what's in, what's coming in and how fresh the forecast is.
- A first-time visitor can tell what the site is from one line.
- Contributing is prominent: a Report button in the tab bar and a prompt on the page.
- Community activity reads as one newest-first feed.
- Polished on phone (360 px and up) and desktop.

## Non-goals

- A "skateable in ~N days" date for coming-in lakes. The model gives thickness only today;
  that's separate model work.
- Changing the ice model or its labels.
- New Worker endpoints unless the feed truly needs one (see "Left to the builder").

## Anti-goals

- Lakes repeating across sections.
- Rows of open-water or unknown lakes on the home page.
- Burying evidence age, or presenting a model guess as if a skater confirmed it.
- Extra phone notifications.

## Approaches considered

- **A. Today on top, feed below (chosen).** A short status block, the lakes that are in,
  the lakes coming in, a contribute prompt, then one feed. Answers both jobs; cuts 7 rows
  to 2 sections.
- B. Feed only. Everything is a post, including "came in". Simplest and most social, but
  "where can I skate now" means scrolling, and a quiet week looks empty.
- C. Forecast board. A ranked table of lakes. Precise but spreadsheet-like; no room for
  the community.

## Design

Mockup: `.superpowers/mockups/feed-a.html` (local, not committed).

### Layout, top to bottom

One centered column, max width about 720 px on desktop.

1. **Today.** The date as the page title; one line: "Where the ice looks skateable in
   Southcentral Alaska, forecast from satellite and weather and checked by skaters."
   Pills: `3 lakes in` (skateable color dot), `3 coming in` (freezing color dot), and
   when the forecast was updated.
2. **In now** (with a Map link). Large cards for lakes labeled in (`inLakes`, sorted as
   today with `sortLakes(..., "just_in")`). Grid on desktop; a swipeable row (about 72%
   card width, snap) on phones. Card: lead picture (`leadPicture` rule), name, status
   dot and text, one evidence line, acres. Just in with no skated report since:
   "Just in · no one's been yet" in the good color.
   Empty: "Nothing looks in today" and Coming in moves up.
3. **Coming in.** A compact list (not cards): small outline, name, evidence line, and
   thickness estimate on the right (`~4 cm`). Uses `comingIn(lakes)`, capped at about 5.
   Hidden when empty.
4. **Contribute prompt.** "Been out on the ice? A quick report, photo or GPS track tells
   everyone what it's really like and makes the forecast better." + `Report a trip`
   button (opens the Report tab). Non-members see the same box; the tab shows the join
   prompt, as Upload does today.
5. **Latest.** One newest-first feed mixing:
   - **Trip reports**: as today's `tripCard` (who, lake link, day, rating/grade tags,
     story, photo, kudos).
   - **Photos**: photos not already shown in a trip report, grouped per person, lake
     and day ("Tyler added 2 photos at Conners Lake", up to 2-4 thumbnails).
   - **Forecast posts**: when a lake comes in ("Game Trail Lake looks skateable ·
     Forecast · Dec 2"), with a small outline, the thickness estimate, and plain words
     that it's the model's guess when no one has reported. If no skated report since it
     came in: "Skated it? Be the first to report". Visually distinct from people's posts
     (a chart-line icon instead of an avatar).
   Shows a first page (about 15 items) with "See more" at the bottom.

### Removed from the home page

Popular places, Big ice to watch, Your lakes and the separate Latest photos row.
Saved lakes already live in My lakes; the Map covers browsing. `popular.js` and
`bigIce` stay if anything else uses them; otherwise remove.

### Tab bar

Explore, Map, **Report** (center, raised round + button), Forum, My lakes. Report
replaces Upload: it holds the existing track upload, and is where the contribute prompt
and "be the first to report" links go. Old `#tab=upload` links keep working.

### Look

Existing style tokens (`docs/style-tokens.css`): dark surfaces, 14 px card radius,
section titles with the accent bar, SVG tab icons (no emoji icons in the tab bar).
The wordmark never wraps.

## Constraints

Static site, plain ES modules, no build step; Worker + D1 on the free plan. Friends'
notes stay non-public as today. Tests stay in the existing suites (`tests/js/*.test.mjs`
for logic, kept DOM-free where possible).

## Left to the builder

- Where forecast posts come from: `came_in` per lake gives "looks skateable" posts for
  lakes in now; older ones from `history` if cheap. Keep it to status data already
  published.
- Merging the feed client-side from the trip-report load, `/api/photos-recent` and
  status data, versus one Worker endpoint. Prefer client-side if the two loads are
  enough for a first page.
- "Updated" time: use what status.json carries (`run_date` today); show a time only if
  one is published.
- What the Report tab shows first when you arrive without a track (a lake picker plus
  the usual report form is the intent; reuse the lake page's form).
- Exact feed paging, loading and error states, and how "came in" handles a one-day dip.

## Calls made without asking (owner to check)

- Report replaces the Upload tab and sits in the center of the tab bar.
- Coming in is capped at about 5 lakes and shown as a list, not cards.
- Photos already in a trip report don't appear again as photo posts.
- Forecast posts only for lakes coming in (not for lakes going out or snowing over).
