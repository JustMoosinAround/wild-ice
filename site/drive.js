// Drive times from you to each lake, from the free public OSRM router (OpenStreetMap
// roads). It routes to the road nearest the lake, which is where you park. Your spot
// is rounded to about 1 km before it leaves the device, and answers are kept on the
// device for 30 days, so moving around town doesn't ask again.
import { miles } from "./mapfilter.js";

const OSRM = "https://router.project-osrm.org/table/v1/driving/";
const CHUNK = 250;      // lakes per request: more makes the URL too long
const REACH_MI = 220;   // straight-line cutoff: farther can't be under 3 hours of driving
const KEY = "wildice.drive.v1";
const TTL_MS = 30 * 86400000;

const round = (v) => Math.round(v * 100) / 100;

export function originKey(here) { return `${round(here.lat)},${round(here.lon)}`; }

// The lakes worth routing, in request-sized groups. lakes: [{id, lat, lon}]
export function batches(here, lakes) {
  const near = lakes.filter((p) => p && p.lat != null && miles(here.lat, here.lon, p.lat, p.lon) <= REACH_MI);
  const out = [];
  for (let i = 0; i < near.length; i += CHUNK) out.push(near.slice(i, i + CHUNK));
  return out;
}

// {lakeId: minutes} for every lake a road reaches; lakes out of reach are left out.
export async function driveMinutes(here, lakes, { fetchFn = fetch, store = globalThis.localStorage, wait = 1000 } = {}) {
  const key = originKey(here);
  try {
    const c = JSON.parse(store.getItem(KEY));
    if (c && c.key === key && Date.now() - c.at < TTL_MS) return c.mins;
  } catch { /* nothing cached */ }
  const o = [round(here.lon), round(here.lat)];
  const mins = {};
  const groups = batches(here, lakes);
  for (let g = 0; g < groups.length; g++) {
    if (g && wait) await new Promise((r) => setTimeout(r, wait)); // the public router asks for 1 request a second
    const coords = [o, ...groups[g].map((p) => [p.lon.toFixed(5), p.lat.toFixed(5)])].map((c) => c.join(",")).join(";");
    const r = await fetchFn(`${OSRM}${coords}?sources=0&annotations=duration`);
    if (!r.ok) throw new Error(`router ${r.status}`);
    const body = await r.json();
    if (body.code !== "Ok") throw new Error(`router ${body.code}`);
    body.durations[0].slice(1).forEach((s, i) => { if (s != null) mins[groups[g][i].id] = Math.round(s / 60); });
  }
  if (!groups.length) return mins; // nothing to route yet: don't remember that as the answer
  try { store.setItem(KEY, JSON.stringify({ key, at: Date.now(), mins })); } catch { /* storage full or blocked */ }
  return mins;
}
