// Learn more page content: how the forecast works, field logs and where the data comes
// from. Plain data; app.js renders it alongside the grade guide and the glossary.

// How the daily forecast decides a lake's color, in the order it runs.
export const METHOD = [
  { term: "Weather every day", text: "Each morning the app pulls air temperature, snowfall, rain and wind for every lake. Where a snow station or volunteer observer is close by, their measured snowfall replaces the weather model's." },
  { term: "Water cools first", text: "A lake can't freeze until its water reaches 0 °C. Big, deep lakes hold summer heat for weeks, so they freeze later than small ponds in the same cold snap." },
  { term: "Ice grows with the cold", text: "Once the water is cold, each freezing day adds ice. Growth follows Ashton's thin-ice equation: fast at first, slower as the ice thickens. Thaw days take ice away." },
  { term: "Snow covers it", text: "Snow that falls after freeze-up builds up on the ice. Past about 3/4 in, the lake shows as snow covered." },
  { term: "Fresh surfaces", text: "Rain, or two or more days above freezing followed by a refreeze, can turn snow into a hard, skateable crust. Strong wind after a light snow can also scour the ice bare." },
  { term: "Satellites check", text: "Sentinel-2 and Landsat photos show snow as white and bare ice as dark. Radar from Sentinel-1 sees through cloud and helps tell frozen from open water." },
  { term: "Cracks are the tell", text: "A black lake can be open water. A network of thin white lines, cracks and ridges that caught frost, only shows on bare ice, so the app looks for it." },
  { term: "Skaters have the last word", text: "A report beats the model. Skated keeps a lake skateable until snow covers it. Snow keeps it snow covered until a satellite sees dark ice. Open water restarts the ice estimate from zero." },
];

export const METHOD_LIMITS = [
  "Thickness is an estimate from weather, not a measurement. Springs, inlets, currents and snow insulation all make real ice thinner in places.",
  "In December the sun is too low for most satellite photos. The forecast leans on weather and radar then, so it's less sure.",
  "Clouds can hide a lake for days. The color stays on the last good evidence.",
];

export const FIELD_LOG = {
  intro: "A 20-page pocket log for writing down what you measure on the ice: clear and white ice depth, snow, air temperature and conditions at each site you drill.",
  prints: [
    { href: "field-log/field-log-letter-2up.pdf", label: "Print at home", text: "Two pages per letter sheet. Cut along the dashed line." },
    { href: "field-log/field-log-half-letter.pdf", label: "Booklet", text: "5.5 x 8.5 in pages. Print as a booklet and fold." },
  ],
  steps: [
    "Fill in a page on the ice, in pencil if it's cold.",
    "Back home, tap Report and take a photo of the page.",
    "Check what the app read, fix anything it got wrong, and post.",
  ],
  note: "The log's fields match the Measurements section of the report, so nothing gets lost. Pages up to 10 years old are welcome.",
};

export const SOURCES = [
  { term: "Weather", text: "Open-Meteo" },
  { term: "Measured snow", text: "NRCS SNOTEL stations and CoCoRaHS volunteers" },
  { term: "Satellite photos", text: "Sentinel-2 and Sentinel-1 (Copernicus), Landsat 8 and 9 (USGS)" },
  { term: "Lakes, roads and trails", text: "OpenStreetMap contributors" },
  { term: "Lake depths", text: "HydroLAKES" },
  { term: "Base map", text: "USGS The National Map" },
];

export const SAFETY = "Wild Ice shows estimates, not guarantees. Check the ice yourself every time: drill, carry picks and a throw rope, and never skate alone on new ice.";
