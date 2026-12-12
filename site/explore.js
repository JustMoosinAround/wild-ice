// Explore feed logic: which lakes are in, "Just in", badges, the evidence line and
// the five sorts. ES module, no DOM; tested in node (tests/js/explore.test.mjs).

export const CHIPS = [
  { id: "just_in", label: "Just in" },
  { id: "best_ice", label: "Best ice" },
  { id: "biggest", label: "Biggest" },
  { id: "new_to_you", label: "New to you" },
  { id: "trip_reports", label: "Trip reports" }, // a feed of what people skated, not a sort
];
export const JUST_IN_DAYS = 3;
const IN = new Set(["likely_black_ice", "rough_ice"]);
const SKATED = new Set(["skated", "rough"]);
const GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "F+", "F", "F-"];
const OLD_DAYS = 7;

function days(a, b) { // b - a, ISO dates
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

// "Nov 5" for "2026-11-05".
export function shortDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const when = Date.UTC(y, m - 1, d);
  // Before this skating season (which starts Aug 1): show the year too.
  const now = new Date();
  const old = when < Date.UTC(now.getUTCFullYear() - (now.getUTCMonth() < 7 ? 1 : 0), 7, 1);
  return new Date(when).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(old ? { year: "numeric" } : {}), timeZone: "UTC" });
}

export function inLakes(lakes) {
  return Object.entries(lakes).filter(([, d]) => IN.has(d.label) && !d.hidden).map(([id, d]) => ({ id, ...d }));
}

function skatedReport(d) {
  return d.last_report && SKATED.has(d.last_report.rating) ? d.last_report : null;
}

// Someone skated it (or found it rough) on or after `day`.
export function reportedSince(d, day) {
  const r = skatedReport(d);
  return !!(r && day && r.day >= day);
}

export function isJustIn(d, runDate) {
  if (!d.came_in || days(d.came_in, runDate) >= JUST_IN_DAYS) return false;
  return !reportedSince(d, d.came_in);
}

export function isHikeIn(p) {
  return !!p && p.road_mi != null && p.road_mi > 0.5 && p.trail_mi != null && p.trail_mi <= 1;
}

export function badges(d, props, ctx) {
  const p = props[d.id] || {};
  const out = [];
  if (isJustIn(d, ctx.runDate)) out.push("Just in");
  const r = skatedReport(d);
  if (r && r.grade) out.push(`Grade ${r.grade}`);
  // Unnamed lakes already say "(17 ac)" in their name.
  if (p.area_acres != null && !/\(\d[\d,]* ac\)$/.test(d.name || "")) out.push(`${Math.round(p.area_acres).toLocaleString("en-US")} ac`);
  if (ctx.skated && !ctx.skated.has(d.id)) out.push("New to you");
  if (isHikeIn(p)) out.push(`Approach ~${p.road_mi.toFixed(1)} mi`);
  if (snowSoon(d)) out.push("Snow coming");
  return out;
}

// Forecast new snow (cm) in the next 48 hours, when it's enough to bury the ice (the
// daily run only sets snow_soon_cm then); 0 for open water and ice already under snow.
export function snowSoon(d) {
  return d && d.snow_soon_cm > 0 && d.label !== "open_water" && d.label !== "snow_covered" ? d.snow_soon_cm : 0;
}

// The daily run's snow forecast covers the 48 hours after it ran. Past that (the run
// failed or the page sat open), drop the warnings rather than show an old forecast.
export function dropStaleSnow(status, now = Date.now()) {
  const at = Date.parse(status.snow_soon_at || "");
  if (at && now < at + (status.snow_soon_hours || 48) * 3600000) return status;
  for (const d of Object.values(status.lakes || {})) {
    if (!("snow_soon_cm" in d)) continue;
    delete d.snow_soon_cm;
    d.hazards = (d.hazards || []).filter((h) => h.label !== "Snow coming");
  }
  return status;
}

// The freshest piece of evidence: a skated report, a crack network, or a clear image.
function evidence(d) {
  const ev = [];
  const r = skatedReport(d);
  if (r) ev.push({ day: r.day, rank: 0, r });
  const crack = (d.timeline || []).find((e) => e.kind === "image" && e.text === "Crack network seen");
  if (crack) ev.push({ day: crack.day, rank: 1 });
  if (d.last_clear_day) ev.push({ day: d.last_clear_day, rank: 2 });
  ev.sort((a, b) => b.day.localeCompare(a.day) || a.rank - b.rank);
  return ev[0] || null;
}

function when(day, runDate) {
  const n = days(day, runDate);
  return n === 0 ? "today" : n === 1 ? "yesterday" : shortDate(day);
}

export function evidenceLine(d, runDate) {
  const e = evidence(d);
  // Marshes, rivers and spots have no satellite check: only skaters' reports.
  if (!e) return { text: d && (d.spot || d.kind) ? "No reports yet" : "No clear image yet", old: true };
  const old = days(e.day, runDate) > OLD_DAYS;
  if (e.rank === 0) return { text: `Skated ${when(e.day, runDate)}${e.r.grade ? ` (${e.r.grade})` : ""}`, old };
  // A stand-in member's satellite look is its neighbour's.
  const via = d.via && d.via.name ? ` (via ${d.via.name})` : "";
  if (e.rank === 1) return { text: `Crack network seen ${shortDate(e.day)}${via}`, old };
  return { text: `Satellite ${shortDate(e.day)}${via}`, old };
}

export function sortLakes(list, chip, props, ctx) {
  const fresh = (d) => evidence(d)?.day || "";
  const grade = (d) => { const r = skatedReport(d); const i = r && r.grade ? GRADES.indexOf(r.grade) : -1; return i < 0 ? 99 : i; };
  const area = (d) => props[d.id]?.area_acres || 0;
  const justIn = (d) => isJustIn(d, ctx.runDate);
  const byJustIn = (a, b) => Number(justIn(b)) - Number(justIn(a))
    || (justIn(a) && justIn(b) ? String(b.came_in).localeCompare(String(a.came_in)) : 0)
    || fresh(b).localeCompare(fresh(a));
  const key = {
    just_in: byJustIn,
    best_ice: (a, b) => grade(a) - grade(b) || fresh(b).localeCompare(fresh(a)),
    biggest: (a, b) => area(b) - area(a),
    new_to_you: (a, b) => (ctx.skated ? Number(ctx.skated.has(a.id)) - Number(ctx.skated.has(b.id)) : 0) || byJustIn(a, b),
  }[chip] || byJustIn;
  return [...list].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
    || Number(!evidence(a)) - Number(!evidence(b))
    || key(a, b)
    || String(a.name).localeCompare(String(b.name)));
}

// One-line summary used by the simple list (when last seen, road distance).
export function skateMeta(d, labelText) {
  const parts = [];
  if (d.label !== "likely_black_ice") parts.push(labelText);
  parts.push(d.last_clear_day ? `seen ${shortDate(d.last_clear_day)}` : "no clear image");
  if (d.road_mi != null) parts.push(d.road_mi < 0.1 ? "at the road" : `${d.road_mi.toFixed(1)} mi from road`);
  return parts.join(" · ");
}

// --- home sections ---------------------------------------------------------------
export const SEASON_ORDER = ["likely_black_ice", "rough_ice", "freezing", "unknown", "snow_covered", "open_water"];

// How many lakes carry each color (hidden ones left out).
export function seasonCounts(lakes) {
  const out = Object.fromEntries(SEASON_ORDER.map((l) => [l, 0]));
  for (const d of Object.values(lakes)) if (!d.hidden && d.label in out) out[d.label] += 1;
  return out;
}

// Freezing lakes closest to skateable: thickest estimate first.
export function comingIn(lakes, n = 10) {
  return Object.entries(lakes).filter(([, d]) => d.label === "freezing" && !d.hidden)
    .map(([id, d]) => ({ id, ...d })).sort((a, b) => (b.thickness_cm || 0) - (a.thickness_cm || 0)).slice(0, n);
}

// The two numbers at the top of the home page: lakes in, and lakes coming in.
export function todayCounts(lakes) {
  return { in: inLakes(lakes).length, coming: comingIn(lakes, 5).length };
}

function km(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// Nearest lakes to `here` that aren't open water, with miles.
export function nearest(lakes, props, here, n = 10) {
  return Object.entries(lakes).filter(([id, d]) => !d.hidden && d.label !== "open_water" && props[id]?.lat != null)
    .map(([id, d]) => ({ id, ...d, mi: km(here, props[id]) * 0.621371 })).sort((a, b) => a.mi - b.mi).slice(0, n);
}

// An SVG path of a lake outline (GeoJSON Polygon/MultiPolygon) fitted to a w x h box.
export function outlinePath(geometry, w = 160, h = 90, pad = 8) {
  const polys = !geometry ? [] : geometry.type === "Polygon" ? [geometry.coordinates]
    : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  const rings = polys.flatMap((p) => p.slice(0, 1)); // outer rings only
  if (!rings.length) return "";
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, lat = 0, n = 0;
  for (const r of rings) for (const [x, y] of r) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); lat += y; n++; }
  const k = Math.cos((lat / n) * Math.PI / 180);
  const sx = (maxX - minX) * k || 1e-9, sy = maxY - minY || 1e-9;
  const s = Math.min((w - 2 * pad) / sx, (h - 2 * pad) / sy);
  const ox = (w - sx * s) / 2, oy = (h - sy * s) / 2;
  const f = (v) => Math.round(v * 10) / 10;
  return rings.map((r) => "M" + r.map(([x, y]) => `${f(ox + (x - minX) * k * s)},${f(oy + (maxY - y) * s)}`).join("L") + "Z").join("");
}

// The picture that leads a lake (cards and the top of its page): the owner's chosen cover;
// otherwise the newer of the newest skater photo and the newest clear-day satellite picture
// (a tie goes to the photo). Null: show the lake's outline. `photo` overrides d's newest
// skater photo ({public_id, day}) when the page has loaded fresher ones.
export function leadPicture(d, photo = null) {
  if (!d) return null;
  if (d.cover) return { kind: "photo", id: d.cover, day: d.cover_day || null };
  const p = photo || (d.featured_photo ? { public_id: d.featured_photo, day: d.featured_day || null } : null);
  const sat = Array.isArray(d.sat) && d.sat.length ? d.sat[0] : null;
  if (p && (!sat || !p.day || p.day >= sat)) return { kind: "photo", id: p.public_id, day: p.day };
  if (sat) return { kind: "sat", day: sat };
  return null;
}
