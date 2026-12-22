// Learn more page content: how the forecast works, field logs and where the data comes
// from. Plain data; app.js renders it alongside the grade guide and the glossary.

// The idea Wild Ice is built on, and what its logo shows. Opens the Learn more page.
export const CRACKS = {
  title: "Reading ice from space",
  paras: [
    "Wild Ice started as one skater's routine: scroll through satellite photos of Southcentral lakes, look for one that froze before the snow came, then pick a lake and hope for the best.",
    "The hard part is that bare ice and open water can look the same in a photo. Skating Skilak Lake in February 2025 gave the answer. Cracks and pressure ridges show from space as a net of thin white lines. Open water has no cracks, and snow buries them.",
    "The logo is one of those cracks. The app looks for the lines in every clear photo, and when they show, the lake counts as bare ice.",
  ],
  // Skilak Lake's west end, same view, Sentinel-2 true color from the public archive.
  photos: [
    { src: "learn/skilak-bare-ice.jpg", label: "Bare ice", day: "Feb 12, 2025", alt: "Skilak Lake on Feb 12, 2025: blue-green ice covered in a net of thin white crack lines" },
    { src: "learn/skilak-open-water.jpg", label: "Open water", day: "Oct 10, 2025", alt: "Skilak Lake on Oct 10, 2025: smooth turquoise open water with no lines" },
    { src: "learn/skilak-snow.jpg", label: "Snow", day: "Jan 27, 2024", alt: "Skilak Lake on Jan 27, 2024: white snow cover hiding the ice" },
  ],
  credit: "Skilak Lake from Sentinel-2. Contains modified Copernicus Sentinel data, 2024 and 2025.",
};

// How the daily forecast decides a lake's color, in the order it runs.
export const METHOD = [
  { term: "Weather", text: "Every morning the app pulls air temperature, snowfall, rain and wind for each lake. If a snow station or volunteer observer is nearby, their measured snowfall replaces the weather model's." },
  { term: "Water temperature", text: "A lake can't freeze until its water reaches 32 °F. Big, deep lakes hold summer heat for weeks, so they freeze later than small ponds in the same cold snap." },
  { term: "Ice growth", text: "Once the water is at 32 °F, each freezing day adds ice. The estimate uses Ashton's thin-ice equation, below: ice grows fast at first and slower as it thickens. Days above freezing take ice away.", equation: true },
  { term: "Snow", text: "Snow that falls after freeze-up piles up on the ice. Once more than about 3/4 in has fallen since the ice was last known to be bare, the lake stops showing as skateable. Up to 4 in stops counting after a week with almost no new snow. Deeper snow counts until a thaw, a new photo or a skater shows it's gone." },
  { term: "Refreezes", text: "Rain, or two days above freezing, followed by a hard freeze can turn snow into a skateable crust. Strong wind can also blow light snow off, but the app doesn't count on it without a photo or a skater's report." },
  { term: "Satellites", text: "In Sentinel-2 and Landsat photos, snow looks white and bare ice looks dark. A photo of bare ice counts only until the next real snowfall." },
  { term: "Cracks", text: "Every new clear photo of a lake thick enough to skate gets checked for thin white crack lines. If they cover at least 1% of the lake, it counts as bare ice, even in low December sun.",
    photos: [
      { src: "learn/skilak-cracks-closeup.jpg", caption: "Skilak Lake, Feb 12, 2025, at full 10 m detail. Each white line is a crack or ridge that caught frost.", alt: "Close-up satellite photo of Skilak Lake ice crossed by many thin white crack lines" },
      { src: "learn/skilak-cracks-lines.jpg", caption: "The same view with the lines the app's detector found in pink. They cover about 5% of the lake.", alt: "The same close-up, darkened, with the detected crack lines drawn in pink" },
      { src: "learn/skilak-open-closeup.jpg", caption: "Same spot on Oct 10, 2025, before freeze-up. Open water: the detector finds nothing.", alt: "The same spot as smooth turquoise open water with no lines" },
    ] },
  { term: "Skater reports", text: "A report overrides the model. Skated keeps a lake skateable until snow covers it. Snow keeps it snow covered until a satellite sees dark ice. Open water starts the ice estimate over.",
    more: [
      "Location keeps reports honest. A report made on the ice carries where you were, and one from far off the lake is dropped as the wrong lake.",
      "A GPX or FIT track from your watch is read on your phone to find which lakes you skated and for how long. The track is added to the skating heatmap, minus about a quarter mile at each end, so where you started and finished never shows. Tracks from Strava are never kept.",
      "Measurements from a field log page, like ice depth, snow and water temperature, don't change today's colors yet. They're saved to tune the model: how fast water cools, how fast ice grows, and when snow and thaw reset the surface.",
      "Past trips set the crack check. Its 1% line came from comparing satellite photos on days people skated, found snow, or found open water.",
    ],
    link: { text: "Print a field log", section: "field-logs" } },
];

// Ashton (1989), the thin-ice growth equation the ice model runs (wildice/icemodel.py).
// Static MathML: rendered as a real fraction and square root.
export const ASHTON = {
  mathml: '<math display="block"><mi>h</mi><mo>=</mo><mo>−</mo><mfrac><mi>k</mi><mi>H</mi></mfrac><mo>+</mo>'
    + '<msqrt><msup><mrow><mo stretchy="true">(</mo><mfrac><mi>k</mi><mi>H</mi></mfrac><mo stretchy="true">)</mo></mrow><mn>2</mn></msup><mo>+</mo>'
    + '<mfrac><mrow><mn>2</mn><mi>k</mi><mo>·</mo><mi>FDD</mi></mrow><mrow><mi>ρ</mi><mi>L</mi></mrow></mfrac></msqrt></math>',
  key: [
    ["h", "ice thickness, in meters"],
    ["FDD", "freezing degree-days: how far below freezing each day averaged, added up since the water hit 32 °F (counted in °C, times 86,400 seconds a day)"],
    ["k", "how well ice conducts heat: 2.24 W/m·K"],
    ["H", "how fast the air carries heat off the ice: 20 W/m²·K"],
    ["ρ", "density of ice: 917 kg/m³"],
    ["L", "heat released when water freezes: 334 kJ/kg"],
  ],
  why: "The −k/H term is why the first cold night makes so little ice: the air can only carry heat away so fast. Once the ice is a few inches thick, growth slows because the heat has to work its way up through the ice.",
  example: "A week averaging 25 °F is 7 × 7 = 49 °F freezing degree-days. That grows about 4 in of ice.",
  source: "Ashton, G. D. (1989). Thin ice growth. Water Resources Research 25(3).",
};

export const METHOD_LIMITS = [
  "Thickness is estimated from the weather. Nobody measured it, and springs, inlets, currents and snow on top all leave thinner ice in places.",
  { text: "In December the sun is too low for most satellite photos, so the forecast leans on the weather and is less sure.",
    photo: { src: "learn/skilak-december.jpg", caption: "Skilak Lake, Dec 17, 2025, with the sun under 6° above the horizon. A mountain shadow covers most of the lake, and everything in it turns the same dark blue.", alt: "Skilak Lake in December, with a large jagged mountain shadow across most of the lake" } },
  "Clouds can hide a lake for days. Until the next clear look, its color comes from the last good evidence.",
];

export const FIELD_LOG = {
  intro: "A 20-page pocket notebook for what you measure on the ice: clear and white ice depth, snow, air temperature and conditions at up to three drill sites per visit.",
  prints: [
    { href: "field-log/field-log-letter-2up.pdf", label: "Print at home", text: "Two pages per letter sheet. Cut along the dashed line." },
    { href: "field-log/field-log-half-letter.pdf", label: "Booklet", text: "5.5 x 8.5 in pages. Print as a booklet and fold." },
  ],
  steps: [
    "Fill in a page on the ice. Pencil works best in the cold.",
    "At home, tap Report and photograph the page.",
    "Check what the app read, fix any mistakes, and post.",
  ],
  note: "The log has the same fields as the report's Measurements section. You can post pages up to 10 years old.",
};

// Each source links to its own public page.
export const SOURCES = [
  { term: "Weather", links: [["Open-Meteo", "https://open-meteo.com/"]] },
  { term: "Measured snow", links: [["NRCS SNOTEL stations", "https://www.nrcs.usda.gov/programs-initiatives/sswsf-snow-survey-and-water-supply-forecasting-program"],
    ["CoCoRaHS volunteers", "https://www.cocorahs.org/"]] },
  { term: "Satellite photos", links: [["Sentinel-2 and Sentinel-1, from the Copernicus Data Space", "https://dataspace.copernicus.eu/"],
    ["Landsat 8 and 9, from USGS", "https://www.usgs.gov/landsat-missions"]] },
  { term: "Lakes, roads and trails", links: [["OpenStreetMap contributors", "https://www.openstreetmap.org/copyright"]] },
  { term: "Lake depths", links: [["HydroLAKES", "https://www.hydrosheds.org/products/hydrolakes"]] },
  { term: "Base map", links: [["USGS The National Map", "https://www.usgs.gov/programs/national-geospatial-program/national-map"]] },
];

// A made-up lake's last 35 days for the sample graph: the water cools, the lake
// freezes, snow buries the ice, a rainy thaw refreezes it bare, then cracks show and
// someone skates it. Same shape as data/series/<lake>.json.
export function exampleSeries() {
  const n = 35;
  const day = [], t_min = [], t_max = [], t_mean = [], water_c = [], ice_cm = [], snow_cm = [];
  let water = 5, ice = 0;
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(2026, 10, 1 + i));
    day.push(d.toISOString().slice(0, 10));
    // Mild start, a cold snap, a two-day rainy thaw (days 19-20), then cold again.
    const mean = i < 6 ? 3 - i * 1.6 : i === 19 || i === 20 ? 2.5 : i < 19 ? -9 - Math.sin(i) * 2 : -13 + Math.cos(i) * 2;
    t_mean.push(+mean.toFixed(1));
    t_min.push(+(mean - 4).toFixed(1));
    t_max.push(+(mean + 3.5).toFixed(1));
    water = Math.max(0, water + (Math.min(mean, 0) - water) / 4);
    if (water < 0.3) water = 0;
    water_c.push(+water.toFixed(1));
    if (water === 0) ice = mean < 0 ? ice + Math.max(0.15, 1.1 - ice * 0.05) : Math.max(0, ice - mean * 0.4);
    ice_cm.push(+ice.toFixed(1));
    snow_cm.push(i === 13 ? 4 : i === 14 ? 3 : i === 29 ? 0.5 : 0);
  }
  return { day, t_min, t_max, t_mean, water_c, ice_cm, snow_cm };
}

export const EXAMPLE_MARKERS = [
  { day: "2026-11-08", text: "Froze", cls: "mk-reset" },
  { day: "2026-11-11", text: "Dark on image", cls: "mk-dark" },
  { day: "2026-11-16", text: "White (snow) on image", cls: "mk-white" },
  { day: "2026-11-22", text: "Refroze after rain", cls: "mk-reset" },
  { day: "2026-11-27", text: "Cracks seen", cls: "mk-crack" },
  { day: "2026-12-01", text: "Report: skated, B+", cls: "mk-report" },
];

// How to read the sample graph, in order of what happens on it.
export const EXAMPLE_STORY = "A made-up lake. Its water reaches 32 °F and it freezes on Nov 8. Snow on Nov 14 and 15 buries the ice. Two warm, rainy days turn the snow to slush, and it refreezes hard on Nov 22. A satellite sees cracks on Nov 27, and a skater grades it B+ on Dec 1.";

export const FIELD_LOG_PAGES = [
  { src: "field-log/cover.png", alt: "Field log cover: Wild Ice Field Log, with lines for name and season and a table of contents" },
  { src: "field-log/visit-page.png", alt: "A lake visit page: date, lake, weather, condition and grade boxes, a depth table for three drill sites, and notes" },
];
