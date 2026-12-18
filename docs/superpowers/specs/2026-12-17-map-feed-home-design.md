# Map + feed home (Facebook/Reddit feel, tied to the map)

Approved 2026-12-17 ("lets give it a shot").

## Why

The app opens on the map, but everything skaters post (trip reports, photos, videos,
lake comments) lives on a separate Explore tab, so people browsing the map never see
it. The owner wants a home screen that feels like Facebook or Reddit — a scrolling feed
people engage with — and is tied to the map, so the community and the ice conditions
are one place and people keep coming back.

## Goals

- One home screen: the map and a feed of posts side by side (desktop) or map with a
  drag-up feed sheet (phone).
- The feed follows the map: it shows posts from lakes in view.
- Posts and pins are linked both ways.
- Posts feel social: big media, kudos as upvotes, replies under each post.

## Non-goals

- No change to the ice model, grades or forecast.
- The forum stays its own tab; it isn't folded into the feed beyond what's there now.
- No push notifications for replies (owner wants phone notifications kept to a minimum).

## Anti-goals

- A cluttered map. The calm-map rules from tester feedback stay (fewer labels at city
  zoom, detail as you zoom).
- A feed that buries what people post under forecast items (the bug fixed on 2026-12-17).

## Approaches considered

1. **Merge Explore and Map into one home (chosen).** Map plus feed panel/sheet; the feed
   filters to the map view. Most tied to the map, one place to look. Costs the most:
   new layout, map↔feed wiring, replies on the worker.
2. **Keep tabs, add a feed layer to the map.** Post bubbles on pins, Explore unchanged.
   Cheaper, but the feed and the map stay apart and posts are hard to read on pins.
3. **Keep Explore, add a mini-map to it.** Feed first, a small map that filters. Least
   work, but the map isn't the home, which the owner already chose (commit 1a84336f).

## Design

### Layout

```
Desktop (≥ 900px)                          Phone
┌───────────────────┬──────────────┐      ┌──────────────┐
│                   │ What's the    │      │     map      │
│       map         │ ice like? [+] │      │  ● ●   ●     │
│   ●B    ●A        │ Hot · New     │      ├──── ═══ ─────┤ ← drag handle
│        ●C         │ post…         │      │ post         │
└───────────────────┴──────────────┘      └──────────────┘
```

- Desktop: the feed is a right-hand column (about 420px) beside the map, always open.
  The lake page still opens as the existing side panel; while it's open it takes the
  feed column's place.
- Phone: the feed is a bottom sheet with three stops: peek (handle + "N posts in this
  area"), half, full. Opens at peek.
- Tabs become: **Home** (map + feed), Report (+), Forum, My lakes. The Explore and Map
  tabs go away; old `#tab=explore` / `#tab=map` links open Home.

### Feed follows the map

- After the map stops moving, the feed shows posts whose lake is in the visible area
  (a little padding). Header: "Posts in this area · N". When nothing's in view:
  "Nothing posted here yet. Zoom out to see more." plus a Zoom out button.
- Zoomed out to the whole region, it's every post.
- At the top of the feed, a compact row of lakes **in now** within the view (the cards
  from Explore, as a sideways swipe), so the forecast is still one glance away.

### Posts and pins are linked

- Hovering (desktop) or scrolling a post into the middle (phone) highlights its lake's
  pin.
- Tapping a pin narrows the feed to that lake: a header with the lake name, its grade,
  a **Follow** button (the existing My lakes heart) and "Back to this area". This is
  the lake's "subreddit".
- Tapping a lake name in a post does the same and pans the map to it.

### Sorting

- **Hot** (default): newer and more liked first. Score = (kudos + replies + 1) /
  (age in hours + 2)^1.5, the familiar Reddit/Hacker News shape.
- **New**: newest first.

### Posts

- Kinds: trip report, photo post, lake comment (as built 2026-12-17). Forum card stays.
- Media full width. Kudos (👏) act as the upvote.
- **Replies** under trip reports, photo posts and lake comments: the first two show,
  then "View all N replies". A one-line reply box under each post.
- Post box at the top of the feed: "What's the ice like at…?" opens the Report tab.

### Replies (worker)

- New table for replies to a feed post (target kind + id, member, text, time, hidden).
- Members only (signed-in, like the forum), same text rules as comments (no links,
  500 characters), same daily limit idea as the forum. The owner can hide a reply.
- `/api/feed` returns each post's reply count and its first two replies; a separate
  call loads the rest and posts a reply.
- Strangers can't reply (they'd need Turnstile and review); they see "Join to reply".

## Left to the builder

- Exact sheet heights, column width, breakpoints, and the highlight style of a pin.
- How the feed matches posts to the view (lake centers from the loaded GeoJSON is fine).
- Whether "in now" cards reuse `lakeCard` or a slimmer version.
- Migration number and table names.
