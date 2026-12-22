// Glossary page content: what the app's colors, badges, warnings and graph mean.
// Plain data so a test can check every chip and badge has an entry. An item's example
// is how it shows in the app: a lake color, a badge, a warning chip or a graph marker.

export const GLOSSARY = [
  {
    title: "Lake colors",
    items: [
      { term: "Likely skateable", text: "2+ in of ice, little snow, and something confirms bare ice.", color: "likely_black_ice" },
      { term: "Skateable, rough", text: "Skated recently, graded D or worse.", color: "rough_ice" },
      { term: "Freezing", text: "Ice forming, under 2 in.", color: "freezing" },
      { term: "Unknown", text: "Probably thick enough, but nothing confirms it.", color: "unknown" },
      { term: "Snow covered", text: "Snow on the ice.", color: "snow_covered" },
      { term: "Open water", text: "No ice yet.", color: "open_water" },
    ],
  },
  {
    title: "Badges",
    items: [
      { term: "Just in", text: "Came in within 3 days. First tracks may be open.", badge: "Just in" },
      { term: "Grade", text: "Latest skater grade, A+ to F-.", badge: "Grade B+" },
      { term: "New to you", text: "You haven't skated it.", badge: "New to you" },
      { term: "Approach", text: "Straight-line distance from the road.", badge: "Approach ~1.2 mi" },
    ],
  },
  {
    title: "Warnings",
    items: [
      { term: "New ice", text: "Froze this week. Expect thin spots.", warning: true },
      { term: "Thaw-weakened", text: "Recent warm days. Weaker than it looks.", warning: true },
      { term: "Rotten ice risk", text: "Long thaw. Can fail at any thickness.", warning: true },
      { term: "Slush", text: "Heavy snow may have flooded the ice.", warning: true },
      { term: "Big ice", text: "Over 3 miles: leads and open areas.", warning: true },
      { term: "Lead risk", text: "Strong wind can open water fast.", warning: true },
      { term: "Pressure ridges", text: "Warm-up after cold: ridges, maybe open.", warning: true },
    ],
  },
  {
    title: "The graph",
    items: [
      { term: "Air and water", text: "Daily air temperature and estimated water temperature." },
      { term: "Ice and snowfall", text: "Estimated ice thickness and new snow." },
      { term: "Markers", text: "Satellite images, reports and freeze-ups. Tap a day." },
    ],
  },
  {
    title: "Terms",
    items: [
      { term: "Dark image", text: "Black ice or open water. Can't tell alone.", mark: "mk-dark" },
      { term: "Cracks seen", text: "White lines on the ice in a satellite photo. Means bare ice.", mark: "mk-crack" },
      { term: "Freeze-up", text: "The day ice first formed.", mark: "mk-reset" },
      { term: "Estimates", text: "Worked out from weather and lake size, not measured on the ice." },
    ],
  },
];
