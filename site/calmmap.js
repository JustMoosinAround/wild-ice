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
// map: NWS public forecast zones (site/data/zones.geojson, from tools/zones.py). Each zone
// takes the best condition among its lakes (owner's pick, Dec 2026), once it has at least MIN_KNOWN
// lakes the model knows something about. A zone with lakes but fewer known ones is drawn in
// the key's Unknown grey (app.js), so every area with lakes, Portage included, shows.
export const AREAS_ZOOM = 10;
export const MIN_KNOWN = 2;
export const AREA_LOOK = {
  snow_covered: { color: "#94a3b8", order: 1 }, // white would vanish on the light map
  open_water: { color: "#3b82f6", order: 2 },
  freezing: { color: "#a78bfa", order: 3 },
  rough_ice: { color: "#e07a3f", order: 4 },
  likely_black_ice: { color: "#2fb3cf", order: 5 },
};

// A zone's name on one line, or two when it's long: split at " / " or the space nearest the middle.
export function nameLines(name) {
  if (name.length <= 16) return [name];
  const slash = name.indexOf(" / ");
  if (slash > 0) return [name.slice(0, slash), name.slice(slash + 1)];
  const mid = name.length / 2;
  let cut = -1;
  for (let i = 0; i < name.length; i++) if (name[i] === " " && (cut < 0 || Math.abs(i - mid) < Math.abs(cut - mid))) cut = i;
  return cut > 0 ? [name.slice(0, cut), name.slice(cut + 1)] : [name];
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
    out.set(f.properties.id, ids);
  }
  return out;
}

// The places to list in a zone's popup, most skated first. There's no popularity count yet,
// so: places with a skater report (newest first), then ones with a skater photo, then the
// biggest named lakes, up to max. lakes: [{id, name, acres, reportDay, photo}]; unnamed skipped.
export function popularLakes(lakes, max = 4) {
  const rank = (l) => (l.reportDay ? 2 : l.photo ? 1 : 0);
  return lakes.filter((l) => l.name)
    .sort((a, b) => rank(b) - rank(a) || (b.reportDay || "").localeCompare(a.reportDay || "") || (b.acres || 0) - (a.acres || 0))
    .slice(0, max);
}

// Town names for the zone view (its grey relief map has no labels of its own).
export const TOWNS = [["Anchorage", 61.218, -149.9], ["Wasilla", 61.58, -149.44], ["Palmer", 61.6, -149.11],
  ["Talkeetna", 62.32, -150.11], ["Willow", 61.75, -150.04], ["Big Lake", 61.52, -149.96], ["Soldotna", 60.49, -151.06],
  ["Kenai", 60.55, -151.26], ["Sterling", 60.54, -150.77], ["Seward", 60.1, -149.44], ["Homer", 59.64, -151.55],
  ["Girdwood", 60.94, -149.17], ["Valdez", 61.13, -146.35], ["Glennallen", 62.11, -145.55], ["Cordova", 60.54, -145.76]];

// Pins closer than `gap` pixels on screen can't be told apart by a finger. Groups them:
// each group is a list of ids, the first one leading (it stays and stands for the rest).
// points: [{ id, x, y }] in screen pixels. Greedy and order-kept, so the same view gives
// the same groups.
export function crowdGroups(points, gap = 28) {
  const groups = [];
  for (const p of points) {
    const g = groups.find((gr) => gr.some((q) => Math.abs(q.x - p.x) < gap && Math.abs(q.y - p.y) < gap));
    if (g) g.push(p); else groups.push([p]);
  }
  return groups.map((g) => g.map((p) => p.id));
}
