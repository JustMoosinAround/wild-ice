# Tester feedback and design decisions (Dec 14, 2026)

Feedback from a tester on the mockups (onboarding, map, place detail, report form), plus the owner's decisions. Nothing here is built yet.

## Decided

### Ice grades: A–F
- Replace Good / Fair / Thin-unsafe with the A–F scale on reports, the place header, map pins and cards.
- A–F already covers unsafe ice (F = unskateable). No separate thin-ice warning.
- Hazards (cracks, pressure ridges, open water, thin spots) get their own **hazard flag**, shown alongside the grade.
- Tap any grade letter to open a sheet explaining all five grades.
- Also keep the chart somewhere permanent for newcomers (onboarding, help, or Explore).

| Grade | Meaning |
|---|---|
| A | Smooth, clear, dark. Generally flawless ice. |
| B | Some texture, some hazards like cracks or variable thickness. Generally still very good skating. |
| C | Prominent texture and more hazards. Beginners can find this challenging; experienced skaters make it look easy. |
| D | You're glad you brought your poles: more poling than skating. |
| F | Literally unskateable. |

### Report form
- Default: grade, photo, note, plus one or two quick fields (e.g. thickness).
- Everything else (surface type, skate type, GPS track, etc.) sits behind an **Advanced** toggle. Pros can leave it on.

### Map
- Starts calm: fewer labels, the grade letter on each pin instead of a count, no clusters at city zoom.
- More detail appears as you zoom in, plus an advanced layer.
- Keep a normal multi-color base map so terrain, roads and water stay readable. Use the ice-photo teal only for accents (pins, highlights).
- It's a technical app: it shouldn't intimidate beginners, but it mustn't feel "dumb and fluffy" to advanced skaters.

### Overall
- "Less is more" on main screens; full detail one tap deeper.
- Explore tab: each suggested place gets a short, plain reason, e.g. "Graded A this morning · plowed loop · 10 min away".
- Place detail: forecast and key stats (grade, thickness, surface) at the top.

### Style references
- **AllTrails:** clean place cards, simple stats, browse-by-list, friendly map.
- **MagmaSync** (volcano tracker, https://mwm.ai/apps/magmasync-volcano-tracker/6761513082): status + forecast window + alert level together on one home screen; countdown-style forecast; plain-language status explanations; a built-in "how to read this" guide on charts; short plain-English summaries of long official messages.
