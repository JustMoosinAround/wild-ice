// Drive-time shading: the colored rings around you when trip time is on, the way
// delivery maps draw how far you get in 15, 30, 45 minutes. Built from the same free
// OSRM router as the lake drive times:
//  1) a grid of points around you goes to the table service, which snaps each one to
//     its nearest road and says how long the drive there is;
//  2) the farthest road you reach in each direction gets a full route, so the main
//     roads are sampled every few hundred feet, not just where a grid point landed;
//  3) grid points that snapped onto the same named road close together are joined.
// The map then paints every spot by drive time to a road plus the walk from it.
import { miles, HIKE_MIN_PER_MI } from "./mapfilter.js";
import { originKey } from "./drive.js";

const OSRM = "https://router.project-osrm.org";
const CHUNK = 250;
const GRID = 30;          // grid points a side
const SECTORS = 16;       // directions that get a full route
const FILL = 10;          // more routes, to reachable places the first ones missed
const MPH_REACH = 65;     // fastest highway average: how far a drive can get
const KEY = "wildice.shade.v1";
const TTL_MS = 30 * 86400000;

const round = (v) => Math.round(v * 100) / 100;
const LAT_MI = 69.05;
const lonMi = (lat) => LAT_MI * Math.cos(lat * Math.PI / 180);

// How far out (miles) the grid has to reach for a trip of this many minutes.
export function reachMiles(maxMinutes) { return Math.min(220, (maxMinutes / 60) * MPH_REACH + 3); }

// A GRID × GRID square of {lat, lon} around here, wide enough for the trip.
export function gridPoints(here, maxMinutes, n = GRID) {
  const r = reachMiles(maxMinutes), dLat = r / LAT_MI, dLon = r / lonMi(here.lat), out = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      out.push({ lat: here.lat - dLat + (2 * dLat * i) / (n - 1), lon: here.lon - dLon + (2 * dLon * j) / (n - 1) });
    }
  }
  return out;
}

// samples: [{lat, lon, min}] road points. The one farthest out in each direction that
// is still inside the trip, as route targets.
export function routeTargets(here, samples, maxMinutes, sectors = SECTORS) {
  const best = new Array(sectors).fill(null);
  for (const s of samples) {
    if (s.min > maxMinutes) continue;
    const d = miles(here.lat, here.lon, s.lat, s.lon);
    if (d < 1) continue;
    const a = Math.atan2(s.lat - here.lat, (s.lon - here.lon) * Math.cos(here.lat * Math.PI / 180));
    const k = Math.floor(((a + Math.PI) / (2 * Math.PI)) * sectors) % sectors;
    if (!best[k] || d > best[k].d) best[k] = { ...s, d };
  }
  return best.filter(Boolean);
}

// Grid points that snapped onto the same named road, near each other, with times that
// fit a drive between them: a road piece [lat1, lon1, min1, lat2, lon2, min2].
export function namedLinks(samples, spacingMi) {
  const out = [];
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i];
    if (!a.name) continue;
    for (let j = i + 1; j < samples.length; j++) {
      const b = samples[j];
      if (b.name !== a.name) continue;
      const d = miles(a.lat, a.lon, b.lat, b.lon);
      if (d < 0.05 || d > 1.6 * spacingMi) continue;
      if (Math.abs(a.min - b.min) > d * 3 + 2) continue; // slower than 20 mph between them: not the same stretch
      out.push([a.lat, a.lon, a.min, b.lat, b.lon, b.min]);
    }
  }
  return out;
}

// The next place worth a route: reachable, and farther than `gap` miles from every road
// point already routed. Farthest from you first, so one route covers the most road.
export function nextGap(here, samples, covered, maxMinutes, gap) {
  let pick = null, far = -1;
  for (const s of samples) {
    if (s.min > maxMinutes * 0.95) continue;
    const d = miles(here.lat, here.lon, s.lat, s.lon);
    if (d <= far || d < 1) continue;
    if (covered.some((c) => Math.abs(c[0] - s.lat) < gap / LAT_MI && miles(c[0], c[1], s.lat, s.lon) < gap)) continue;
    pick = s; far = d;
  }
  return pick;
}

// A route's points with the minutes to each, cut off past the trip.
export function routePieces(route, maxMinutes) {
  const c = route.geometry.coordinates, dur = route.legs[0].annotation.duration, out = [];
  let t = 0;
  for (let i = 1; i < c.length; i++) {
    const t2 = t + dur[i - 1] / 60;
    if (t > maxMinutes) break;
    out.push([c[i - 1][1], c[i - 1][0], t, c[i][1], c[i][0], t2]);
    t = t2;
  }
  return out;
}

const pause = (ms) => ms && new Promise((r) => setTimeout(r, ms));

// {pts: [[lat, lon, min]], segs: [[lat1, lon1, min1, lat2, lon2, min2]]}
export async function driveShade(here, maxMinutes, { fetchFn = fetch, store = globalThis.localStorage, wait = 1000, onStep } = {}) {
  const key = `${originKey(here)}|${maxMinutes}`;
  let cache = {};
  try {
    const c = JSON.parse(store.getItem(KEY));
    if (c && c.origin === originKey(here)) cache = c.byMax || {};
    const hit = cache[maxMinutes];
    if (hit && Date.now() - hit.at < TTL_MS) return hit.shade;
  } catch { /* nothing cached */ }
  const o = { lat: round(here.lat), lon: round(here.lon) };
  const grid = gridPoints(o, maxMinutes);
  const samples = [];
  let calls = 0;
  for (let g = 0; g < grid.length; g += CHUNK) {
    if (calls++) await pause(wait); // the public router asks for 1 request a second
    const group = grid.slice(g, g + CHUNK);
    const coords = [[o.lon, o.lat], ...group.map((p) => [p.lon.toFixed(5), p.lat.toFixed(5)])].map((c) => c.join(",")).join(";");
    const r = await fetchFn(`${OSRM}/table/v1/driving/${coords}?sources=0&annotations=duration`);
    if (!r.ok) throw new Error(`router ${r.status}`);
    const body = await r.json();
    if (body.code !== "Ok") throw new Error(`router ${body.code}`);
    body.durations[0].slice(1).forEach((s, i) => {
      const dst = body.destinations[i + 1];
      if (s == null || !dst) return;
      samples.push({ lat: dst.location[1], lon: dst.location[0], min: s / 60, name: dst.name || "" });
    });
  }
  const spacing = (2 * reachMiles(maxMinutes)) / (GRID - 1);
  const segs = namedLinks(samples.filter((s) => s.min <= maxMinutes), spacing);
  const pack = () => ({ pts: samples.filter((s) => s.min <= maxMinutes).map((s) => [s.lat, s.lon, s.min]), segs: segs.slice() });
  onStep && onStep(pack());
  const covered = []; // road points routed so far (thinned), to spot the gaps
  const route = async (t) => {
    await pause(wait);
    try {
      const r = await fetchFn(`${OSRM}/route/v1/driving/${o.lon},${o.lat};${t.lon.toFixed(5)},${t.lat.toFixed(5)}?overview=full&geometries=geojson&annotations=duration`);
      const body = r.ok ? await r.json() : null;
      if (body && body.code === "Ok" && body.routes[0]) {
        const p = routePieces(body.routes[0], maxMinutes);
        segs.push(...p);
        for (let i = 0; i < p.length; i += 4) covered.push([p[i][0], p[i][1]]);
      }
    } catch { /* a missing route only leaves that road a little patchier */ }
    covered.push([t.lat, t.lon]);
    onStep && onStep(pack());
  };
  for (const t of routeTargets(o, samples, maxMinutes)) await route(t);
  for (let n = 0; n < FILL; n++) {
    const t = nextGap(o, samples, covered, maxMinutes, Math.max(2, 1.2 * spacing));
    if (!t) break;
    await route(t);
  }
  const r5 = (v) => Math.round(v * 1e5) / 1e5, r1 = (v) => Math.round(v * 10) / 10;
  const shade = {
    pts: samples.filter((s) => s.min <= maxMinutes).map((s) => [r5(s.lat), r5(s.lon), r1(s.min)]),
    segs: segs.map((s) => [r5(s[0]), r5(s[1]), r1(s[2]), r5(s[3]), r5(s[4]), r1(s[5])]),
  };
  cache[maxMinutes] = { at: Date.now(), shade };
  try { store.setItem(KEY, JSON.stringify({ origin: originKey(here), byMax: cache })); } catch { /* storage full or blocked */ }
  return shade;
}

// How far out the shading reaches, whatever trip time the filter is set to: in Alaska a
// half-hour drive barely leaves town (owner, Dec 2026). The filter still picks the lakes.
export const SHADE_MAX = 180;

// --- coloring: bands like a travel-time map, near is cool, far is hot ---
const STOPS = [[0, 72, 52, 160], [0.15, 52, 110, 205], [0.3, 40, 170, 190], [0.45, 120, 200, 140],
  [0.6, 235, 225, 120], [0.75, 245, 160, 70], [0.88, 225, 85, 75], [1, 190, 40, 110]];
export function bandStep(maxMinutes) { return maxMinutes <= 60 ? 10 : maxMinutes <= 120 ? 15 : 30; }
export function bandColor(t) { // t 0..1 → [r, g, b]
  let i = 0; while (i < STOPS.length - 2 && t > STOPS[i + 1][0]) i++;
  const a = STOPS[i], b = STOPS[i + 1], f = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
  return [1, 2, 3].map((k) => Math.round(a[k] + (b[k] - a[k]) * f));
}
// The color of the band a trip of `min` minutes falls in.
export function colorFor(min, maxMinutes) {
  const step = bandStep(maxMinutes), n = Math.ceil(maxMinutes / step);
  const band = Math.min(n - 1, Math.floor(min / step));
  return bandColor(n > 1 ? band / (n - 1) : 0);
}
export const WALK_MIN_PER_MI = HIKE_MIN_PER_MI;

// "0 to 30 min", "30 min to 1 hr", "1 to 1.5 hr": one legend row.
export function bandLabel(lo, hi) {
  const hr = (x) => String(Math.round((x / 60) * 100) / 100);
  if (hi <= 60 && lo < 60) return hi === 60 ? `${lo ? `${lo} min` : "0"} to 1 hr` : `${lo} to ${hi} min`;
  return `${hr(lo)} to ${hr(hi)} hr`;
}
