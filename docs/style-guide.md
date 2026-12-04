# Style guide

The design language from Wild Ice, written so another app (SkyFire) can use it. It describes a dark, map-first app with a few rules applied everywhere.
The color values are Wild Ice's. For SkyFire, swap in your own palette and keep the same tokens and their roles. Everything else carries over as is.

The drop-in CSS is in `style-tokens.css`, next to this file.

---

## 1. Principles

1. **One design language.** Every heading, button, card and sheet uses the same few styles. A new screen should need no new CSS beyond its layout.
2. **Edges you can see.** On a dark app, dark-on-dark melts together. Every floating thing gets a visible 1px edge and a drop shadow.
3. **Map first, Google Maps style.** Detail pages sit over the map. Closing one closes just that page, and you're still on the map where you were.
4. **Say less.** Show the fact (a date, a number, a name), not a sentence explaining it. "Mar 2026" beats "Best available image — may be cloudy".
5. **What and when, everywhere.** Anything showing data says what it is and how old it is (for example, "Satellite · Nov 28" or "Trip report · 2 days ago").
6. **Mobile and desktop are both first-class.** Phones get full-screen pages and bottom sheets. Wide screens get a docked side panel over the live map.

---

## 2. Color tokens

| Token | Wild Ice | Role |
|---|---|---|
| `--bg` | `#04090c` | Page background |
| `--surface` | `#0a1519` | Cards, sheets, alternating home bands |
| `--surface2` | `#10222a` | Buttons, hover rows, image placeholders |
| `--float` | `#0c1a1f` | Floating panels over the map |
| `--bar` | `#071116` | Header bar |
| `--fg` | `#e3f1f5` | Main text |
| `--muted` | `#8aa4ae` | Meta text, captions, dates |
| `--line` | `#284451` | Quiet dividers |
| `--edge` | `#3b5a66` | **The** border: cards, panels, inputs, dividers |
| `--accent` | `#6cc3da` | Links, focus, selected state, heading bars |
| `--primary` | `#1d6f84` | Primary / "on" buttons (Wild Ice calls it `--teal`) |
| `--primary-edge` | `#4fa9c0` | Primary button border |
| `--good` | `#6ad8b0` | Positive status |
| `--warn-bg` / `--warn-fg` | `#33270b` / `#f2c46b` | Warnings, banners |
| `--bad-bg` / `--bad-fg` | `#3a1416` | `#f3a9a9` | Errors |

**Rules**
- Text is `--fg` or `--muted`. Use nothing else for text, except links (`--accent`) and status colors.
- Every border uses `--edge`. `--line` is only for the quietest dividers.
- Use one accent. Section-specific colors appear only in the small heading bar (see §4).
- Write `color`, not `colour`, in names, copy and comments.

---

## 3. Type

- **Body:** `system-ui, sans-serif`, 16px / 1.4. Inputs are always 16px, so iOS doesn't zoom.
- **Brand wordmark:** Montserrat 500, uppercase, letter-spacing `.32em`, 17px, next to the app icon (30px, radius 7px).

| Level | Size / weight | Use |
|---|---|---|
| Page title | 24 / 700, letter-spacing −.01em | Top of each tab and each full page |
| Section heading | 18 / 700 with accent bar | Every section inside a page |
| Small heading | 13 / 600, muted, uppercase, letter-spacing .05em | Groups inside sheets ("Map", "Overlays") |
| Body | 16 / 400 | |
| Meta | 14 (12–13 in dense lists) / `--muted` | Dates, counts, captions, who and when |

---

## 4. Section headings with the accent bar

This is the most recognizable element. Every section heading has a 4×16px rounded bar before it.

```css
.section-title { display: flex; align-items: center; gap: 10px; font-size: 18px; font-weight: 700; margin: 22px 0 10px; }
.section-title::before { content: ""; width: 4px; height: 16px; border-radius: 2px; background: var(--accent); flex: none; }
```

Home-page rows may tint the bar to mean something. For example, Wild Ice uses cyan with a yellow ring for "In now" and purple for "Coming in". Keep it to the bar; never tint the text.

---

## 5. Shapes

| Thing | Radius |
|---|---|
| Cards, sheets, panels, mini-maps | `--r-card: 14px` (docked panel 16px) |
| Buttons, inputs, selects, photos inside cards | `--r-ctl: 10px` |
| Chips, tags, badges, filter pills | `999px` (pill) |
| Card photo on top of a card | `14px 14px 0 0` |

---

## 6. Elevation and edges

There are two shadows, and each has one job.

```css
--shadow-card:  0 2px 6px rgba(0,0,0,.35), 0 8px 20px rgba(0,0,0,.25);
--shadow-float: 0 0 0 1px rgba(0,0,0,.6), 0 4px 10px rgba(0,0,0,.55), 0 18px 44px rgba(0,0,0,.7);
```

- **Card shadow:** cards, trip reports, forum lists, stats, featured photos, mini-maps.
- **Float shadow:** anything over the map or over content, such as the docked page, map sheets, the map key, zoom controls, pop-up sheets and toasts. Float surfaces use the `--float` background.
- **Header and tab bar:** an `--edge` border plus `0 ±4px 14px rgba(0,0,0,.45)` toward the content.
- Everything gets `border: 1px solid var(--edge)`.

---

## 7. Buttons and links

Use only three kinds.

| Kind | Look |
|---|---|
| **Secondary** (default) | `--surface2` background, `--edge` border, `--fg` text, weight 500, min-height 48px (40px for `.small`). Hover turns the border `--accent`. |
| **Primary / on** | `--primary` background, `--primary-edge` border, white text, small shadow. One per screen. |
| **Link** | `--accent` text with underline offset 3px. Outbound links end in ` ↗` (e.g. "Directions ↗", "Copernicus ↗"). |

- Touch targets are at least 44px (48px for main actions).
- Focus is a 2px `--accent` outline with a 1px offset, on every input and button.
- Chips and filters are pills. The "on" state is filled with `--primary` (filters) or inverted with `--fg` as the background (sort chips).
- Name a link after its destination ("Copernicus ↗"), not after what it shows ("Satellite view").

---

## 8. Layout patterns

**Header bar:** wordmark on the left, search in the middle (320px on wide screens, full width on phones), account on the right. It gets a soft shadow onto the content.

**Bottom tab bar:** 4–5 tabs, each with a monochrome icon above the label. Icons must take the text color (`currentColor`), so never use color emoji. Use a text glyph (◎ ⌖ ♡ ⇪) or a stroke SVG at 1.8 width.

**Home rows:**
- Each section is a row with a section heading and a horizontal rail of cards; rails become grids on wide screens.
- Sections are separated by an `--edge` top border.
- Every other section is a full-bleed `--surface` "band"; cards inside a band switch to `--bg` so they still stand out.
- On desktop (900px and up), two short rows can sit side by side with a vertical divider.

**Cards:**
- 16:9 photo on top. Set `object-position: 50% 30%` so tall photos keep heads in frame.
- Below the photo: a title, then one meta line saying what and when.

**Detail pages (the lake page pattern):**
- **Phone:** a full-screen page with a close X in the top right, 44px.
- **Desktop (900px and up):** docked on the left over the live map, 460px wide, 12px from the edges, radius 16px, with the float shadow. Shift the map controls right (to 484px) so they stay clickable. Hide the page's own mini-map, because the real map is right there.
- **Lead image:** the newest real photo, else the newest clear satellite image, else an outline drawing. Caption it with the date only.
- **Close:** closes the page and leaves the map as it was. It does not go back to the previous tab.

**Bottom sheets (phones):** top radius 14px, at most 70vh, `--float` background, float shadow.

**Reading tabs on wide screens:** center with padding, not a child `max-width`, so headings and cards line up. Use 1100px for card grids and 760px for forms.

---

## 9. Map

- **Base maps** are free and keyless: Dark (OSM inverted with `invert(1) hue-rotate(180deg) brightness(.85) contrast(.9) saturate(.6)`), Streets (OSM), Satellite (Esri World Imagery), Topo (OpenTopoMap) and USGS Topo.
- **Overlays** are computed in the browser from free AWS Terrarium elevation tiles:
  - Slope angle (avalanche bands from 27° up)
  - Sun & shade (with a time slider)
  - Hillshade
  - Weather radar (RainViewer)
  - Heatmap
- **Layers sheet:**
  - Base maps are a 3-column grid of buttons, each showing a real tile of that map (not a flat color swatch). The selected one gets an accent border plus a 1px accent ring.
  - Overlays are a checkbox list with the name only. Don't add explanatory notes.
  - Group labels use the small heading style.
- **Map tool buttons:** a 34px square stack with `--edge` dividers. Active means accent-colored. A count badge is a 16px accent pill.
- **Map key:** a collapsible `<details>` with the float style.
- Save the layer choice in `localStorage`. Fall back to the default if a saved id no longer exists.

---

## 10. Forum (Mountain Project style)

- **Index:** sections (categories) with a one-line description, then the topic list.
- **Topic rows:** title, then author, replies, votes and last activity in meta text, with `--edge` dividers between rows.
- **Thread:** posts with the author, their join date, and how long ago they posted. There's Quote (shown as a blockquote), Vote and Flag. Owner tools are small pill buttons.
- **Post page:** "New topic" is the primary button. Detail pages can show related topics (for example, "Topics about this lake").

---

## 11. Writing

- Short and plain. Cut the second sentence.
- Dates instead of explanations ("Mar 2026", not "best available, may be cloudy").
- Relative time for recent things ("2 days ago"), dates for older ones.
- American spelling.
- Names link to the person's page wherever they appear.
- Buttons are verbs ("Log a trip") or destinations ("Directions ↗").

---

## 12. Tech notes

- Plain ES modules, no framework; a PWA with a versioned service worker cache. Bump the cache name on every visible change.
- Respect safe areas: `env(safe-area-inset-*)` on the header, tab bar and sheets.
- Breakpoints: 700px (search inline, grids) and 900px (docked side panel, two-column home rows, centered columns).
- `[hidden] { display: none !important; }`, so components with a `display` of their own still hide.
