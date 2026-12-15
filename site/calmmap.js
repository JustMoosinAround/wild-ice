// The calm map (tester feedback, Dec 2026): it opens quiet and adds detail as you zoom in.
// Lakes graded in the last week get a pin with the grade letter; every other lake is a dot
// that starts small and faint and grows with the zoom; names show only when zoomed in.
// Plain functions, no Leaflet, so node can test them (tests/js/calmmap.test.mjs).

export const GRADE_DAYS = 7; // a grade older than this no longer gets a letter pin (reports.py REPORT_DAYS)
export const NAMES_ZOOM = 13; // lake names from here in

const dayNum = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000;

// The grade to show on the map for a lake, or null: my own report from today first, then
// the newest report the daily run knows about, if it was graded within GRADE_DAYS of the run.
export function mapGrade(d, runDate, today) {
  if (!d) return null;
  const mine = d.reported;
  if (mine && mine.grade && mine.day === today) return { grade: mine.grade, hazards: mine.hazards || [] };
  const r = d.last_report;
  if (!r || !r.grade || !runDate || dayNum(runDate) - dayNum(r.day) >= GRADE_DAYS) return null;
  return { grade: r.grade, hazards: r.hazards || [] };
}

// Pin color class by letter: A to C teal, D grey, F red.
export function gradeClass(grade) {
  const l = (grade || "")[0];
  return l === "F" ? "g-f" : l === "D" ? "g-d" : "g-ok";
}

// Dot size and strength by zoom. Lakes the model knows nothing about ("unknown", most of
// them) stay small and faint until you zoom in; the rest are a little bolder.
export function dotLook(label, zoom) {
  const quiet = label === "unknown";
  if (zoom < 10) return quiet ? { radius: 2.5, fade: 0.35 } : { radius: 4, fade: 0.9 };
  if (zoom < 12) return quiet ? { radius: 4, fade: 0.55 } : { radius: 5.5, fade: 1 };
  return { radius: 7, fade: 1 };
}

// Zoomed out (below AREAS_ZOOM), lakes are shown as zones, like an avalanche forecast
// map: USGS watersheds (site/data/watersheds.geojson, from tools/watersheds.py), the large
// ones (HUC8) all the way out and the smaller ones (HUC10) one step in. Each zone takes the
// best condition among its lakes (owner's pick, Dec 2026), once it has at least MIN_KNOWN
// lakes the model knows something about; the rest of the map stays plain.
export const AREAS_ZOOM = 10;
export const MIN_KNOWN = 2;
export const AREA_LOOK = {
  snow_covered: { color: "#94a3b8", order: 1 }, // white would vanish on the light map
  open_water: { color: "#3b82f6", order: 2 },
  freezing: { color: "#a78bfa", order: 3 },
  rough_ice: { color: "#e07a3f", order: 4 },
  likely_black_ice: { color: "#2fb3cf", order: 5 },
};

// Which watersheds to show at a zoom: 8 (large), 10 (small), or null (lake dots instead).
export function zoneLevel(zoom) {
  return zoom >= AREAS_ZOOM ? null : zoom <= 7 ? 8 : 10;
}

// The zone's color: its best condition, or null with fewer than MIN_KNOWN known lakes.
export function zoneLabel(labels) {
  const known = labels.filter((l) => AREA_LOOK[l]);
  if (known.length < MIN_KNOWN) return null;
  return known.reduce((a, b) => (AREA_LOOK[b].order > AREA_LOOK[a].order ? b : a));
}

// Is [lon, lat] inside a GeoJSON Polygon or MultiPolygon (holes count as outside)?
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function inZone(x, y, geometry) {
  const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  return polys.some(([outer, ...holes]) => inRing(x, y, outer) && !holes.some((h) => inRing(x, y, h)));
}

// Which lakes are in which zone: Map zone id -> [lake id]. lakes: [{id, lon, lat}].
export function zoneLakes(features, lakes) {
  const out = new Map();
  for (const f of features) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) for (const [x, y] of poly[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const ids = [];
    for (const l of lakes) {
      if (l.lon < x0 || l.lon > x1 || l.lat < y0 || l.lat > y1) continue;
      if (inZone(l.lon, l.lat, f.geometry)) ids.push(l.id);
    }
    out.set(`${f.properties.level}:${f.properties.id}`, ids);
  }
  return out;
}

// Town names for the zone view (its grey relief map has no labels of its own).
export const TOWNS = [["Anchorage", 61.218, -149.9], ["Wasilla", 61.58, -149.44], ["Palmer", 61.6, -149.11],
  ["Talkeetna", 62.32, -150.11], ["Willow", 61.75, -150.04], ["Big Lake", 61.52, -149.96], ["Soldotna", 60.49, -151.06],
  ["Kenai", 60.55, -151.26], ["Sterling", 60.54, -150.77], ["Seward", 60.1, -149.44], ["Homer", 59.64, -151.55],
  ["Girdwood", 60.94, -149.17], ["Valdez", 61.13, -146.35], ["Glennallen", 62.11, -145.55], ["Cordova", 60.54, -145.76]];
