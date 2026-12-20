# Maintained skating places

> Approved 2026-12-19 ("run with it"): add the places the Municipality of Anchorage keeps skateable, with the Muni's own status.

---

## Why

Wild Ice estimates wild ice from satellites and weather. Many skaters, beginners above all, want the city's maintained ice instead: the Cuddy oval, Westchester Lagoon, the new Centennial Park forest trail. The Muni posts the status of these places, but on its own site. Putting that status in Wild Ice lets people see at a glance what's open, without guessing from satellite data.

---

## Goals

- **Maintained places on the map:** each rink, oval, ribbon and trail the Muni maintains gets its own pin.
- **The Muni's own words:** each pin shows the Muni's status and date, for example "Excellent · Muni, Dec 18".
- **Muni data on lake pages:** maintained lakes that are already in the catalog show the Muni's status and measured depth.
- **Fast owner updates:** the owner updates everything in about 30 seconds by pasting the Muni page.

## Non-goals

- **No new grade:** no A–F grade for maintained places. A–F is the model's judgment, and the Muni's words are theirs.
- **No ice model changes:** no change to the ice model or its reset rules. Measured depths are shown but not fed into the model.
- **Anchorage only:** no towns outside the Muni yet. Eagle River and Mat-Su come later, once the owner names places.
- **No phone notifications.**

## Anti-goals

- **Getting around the block:** working around the Muni site's bot check. Its page sits behind a Cloudflare challenge, so plain downloads get a 403.
- **Passing off old status:** showing an old Muni status as if it were current.
- **A cluttered map:** at city zoom, the calm-map rules still apply.

---

## Approaches

| Approach | Trade-off | Chosen |
|---|---|---|
| **Owner pastes the Muni page** | About 30 seconds whenever the Muni posts. Free, reliable, nothing to get around. | **Yes** |
| **Daily run downloads the page** | Fully automatic, but the site blocks automated downloads. Getting around that is off the table. | No |
| **Scheduled browser task reads it** | Automated but not free, and still automation against the same challenge. | No |

A possible follow-up is to ask Parks for a feed, or to let the daily run through. Then the paste box becomes a fallback.

---

## Design

### Places

The Muni's page has two tables: **Lake Ice Status** (depth and condition) and **Outdoor Ice Rink Status** (condition only).

| Place | Where it lives | Muni row names |
|---|---|---|
| **Westchester Lagoon** | catalog lake `r2375186` | Westchester Lagoon |
| **Cheney Lake** | catalog lake `w59020753` | Cheney Lake |
| **Cuddy skating pond** | new maintained place | Cuddy Family Midtown Park - Skating Pond |
| **Cuddy skating oval** | new maintained place | Cuddy Family Midtown Park - Skating Oval |
| **Muldoon skating ribbon** | new maintained place | Chanshtnu Muldoon Park - Skating Ribbon |
| **Delaney Park rinks** | new maintained place (hockey and figure as one pin, both lines shown) | Delaney Hockey, Delaney Figure Skating |
| **Tikishla rink** | new maintained place | Tikishla - Scotty Gomez |
| **Bonnie Cusack rinks** | new maintained place, facts line only ("Maintained by Alpine Services") | Bonnie Cusack Memorial Rinks |
| **Centennial Park forest trail** | new maintained place, drawn along the loop, pilot | Centennial, Trail Skate (any row containing either) |
| **DeLong Lake, Jewel Lake** | catalog lakes `w182788865`, `w83584201` | ice-fishing rows: depth only |

- **Static file:** new maintained places live in a committed file, `site/data/maintained.geojson`. Each entry has `id` (the `a-` form that report IDs already accept), `name`, `type` (rink, oval, ribbon, trail, pond), `muni_names`, `pilot`, a default `facts` line, and a point or line geometry.
- **Catalog lakes:** these stay as they are. A small map in the same file ties their Muni row names to their catalog IDs.
- **Not in the ice model:** maintained places don't go through the catalog or the ice model.

### Status data (worker)

- **New table `muni_status`:** one row per place ID, holding `condition` (the Muni's words), `depth_in` (nullable), `muni_day` (the page's "Updated" date), `source` (`muni` or `owner`), `facts` (nullable owner override) and `updated_at`.
- **Public read:** `GET /api/muni` returns every row.
- **Owner write:** `PUT /api/owner/muni` takes the whole set of rows and replaces it. It needs the owner's key and checks lengths and dates.

### Owner paste box

- **Where it lives:** an owner-only "Muni update" page, linked from the owner tools. It has a link to the Muni page.
- **Parsing:** the owner copies the page and pastes it. The app reads both tables and their "Updated" dates in the browser, then shows a preview (place, condition, depth, date) before saving.
- **Unmatched rows:** rows that match no place are listed as "not matched", so a new Muni rink is easy to spot.
- **Centennial dropdown:** while no Muni row matches the forest trail, the preview has a dropdown (Good, Fair, Closed) to set its status by hand, saved with `source: owner`.
- **Facts lines:** each maintained place's facts line can be edited here.

### On the map

- **Pins:** maintained places get their own rink-style pin. Green for Excellent or Good, orange for Fair or Poor, gray for Closed, Establishing or no status.
- **Centennial:** the forest trail draws as a short line at closer zooms and a pin at city zoom.
- **Calm-map rules:** pins follow them. No labels at city zoom.
- **Map key:** gets one row, "Maintained by the city".

### Place pages

- **Maintained place page:** the Muni line at the top, for example "Excellent · Muni, Dec 18". Then the facts line (for example "Open 6 a.m.–11 p.m. · Lit · Free · Hot-mopped") and a "Pilot this winter" note where set. Then the usual reports, photos and feed.
- **Catalog lakes with a Muni row:** a Muni box above the model, for example "Muni: Establishing ice (closed) · 11.5 in measured · Dec 18". DeLong and Jewel show only the measured depth.
- **Skater reports:** people can post reports on maintained places, as on any place. On the forest trail, whichever is newer (owner-set status or a skater report) colors the pin, labeled "Muni" or "skater report".
- **Old updates:** a Muni status older than 3 days fades and reads "last Muni update Dec 18".

### Muni safety wording

The Muni maintains ice when it's safe for its crews, not as a promise to skaters. Each Muni line links to the Muni page and carries "Skate at your own risk". This follows the app's existing disclaimer.

---

## Left to the builder

- **Coordinates:** exact coordinates for each new place, and the forest trail's line, traced along the inner campground loop from OpenStreetMap.
- **Pin icon:** the pin icon and exact colors, within `docs/style-guide.md`.
- **Parser:** how the paste parser finds the tables, tested on the Dec 18 page text as a fixture.
- **Service worker:** bump the service worker cache.
