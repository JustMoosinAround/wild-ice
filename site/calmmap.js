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

// Zoomed out (below AREAS_ZOOM), lakes are shown as zones, the way avalanche maps show
// forecast zones: the region is cut into hexagons (ZONE_PX across at ZONE_ZOOM, ~6 km),
// each takes the best condition of the lakes in it, and neighbors with the same color
// read as one zone because borders are drawn only where the color changes or a zone ends.
// "Unknown" lakes make no zone: the map stays plain there until you zoom in.
export const AREAS_ZOOM = 10;
export const ZONE_ZOOM = 9;  // hexagons are laid out in this zoom's pixels, so they stay put when you zoom
export const ZONE_PX = 40;   // hexagon size (center to corner) at ZONE_ZOOM
export const AREA_LOOK = {
  snow_covered: { color: "#94a3b8", order: 1 }, // white would vanish on the light map
  open_water: { color: "#3b82f6", order: 2 },
  freezing: { color: "#a78bfa", order: 3 },
  rough_ice: { color: "#e07a3f", order: 4 },
  likely_black_ice: { color: "#2fb3cf", order: 5 },
};

// Flat-top hexagons, axial coordinates (q, r), size s.
export function hexCenter(q, r, s) {
  return { x: s * 1.5 * q, y: s * Math.sqrt(3) * (r + q / 2) };
}
export function hexAt(x, y, s) {
  const fq = (2 / 3) * x / s, fr = (-x / 3 + (Math.sqrt(3) / 3) * y) / s, fs = -fq - fr;
  let q = Math.round(fq), r = Math.round(fr);
  const rs = Math.round(fs), dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(rs - fs);
  if (dq > dr && dq > ds) q = -r - rs; else if (dr > ds) r = -q - rs;
  return { q: q + 0, r: r + 0 };
}
export const hexKey = (q, r) => `${q},${r}`;

// Corner i of a hexagon (0..5), and the neighbor across edge i (corner i to corner i+1).
export function hexCorner(c, i, s) {
  const a = (Math.PI / 3) * i;
  return { x: c.x + s * Math.cos(a), y: c.y + s * Math.sin(a) };
}
export function hexAcross(q, r, i, s) {
  const c = hexCenter(q, r, s), a = (Math.PI / 3) * i + Math.PI / 6, d = s * Math.sqrt(3);
  return hexAt(c.x + d * Math.cos(a), c.y + d * Math.sin(a), s);
}

// points: [{x, y, label}] in ZONE_ZOOM pixels. Returns Map key -> {q, r, label} with the
// best condition in each hexagon; hexagons with only unknown lakes are left out.
export function zoneHexes(points, s = ZONE_PX) {
  const out = new Map();
  for (const p of points) {
    const look = AREA_LOOK[p.label];
    if (!look) continue;
    const { q, r } = hexAt(p.x, p.y, s), k = hexKey(q, r), had = out.get(k);
    if (!had || AREA_LOOK[had.label].order < look.order) out.set(k, { q, r, label: p.label });
  }
  return out;
}
