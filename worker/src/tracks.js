// Stored tracks and the public skating heatmap built from them, start to finish: the
// approach shows where a lake is reached from (owner's call), not just the skating.
import { HttpError, json, now } from "./http.js";

const MAX_PTS = 2000;
const STEP_M = 15;          // keep a point every ~15 m: smooth lines, a small payload
const SNAP_LAT = 1 / 50000; // ~2 m: points snap to a fine grid
const SNAP_LON = 1 / 25000; // ~2 m at 61°N
const MAX_GAP_M = 500;      // a longer jump is a GPS gap: no line across it
const HEAT_KEY = "heat:v2";

function num(v) { return typeof v === "number" && Number.isFinite(v); }

// body.track: {pts: [[lat, lon, t], ...], ice: [[a, b], ...]}; null when absent.
export function validateTrack(t) {
  if (t == null) return null;
  const bad = (m) => { throw new HttpError(400, m); };
  if (typeof t !== "object" || !Array.isArray(t.pts) || !Array.isArray(t.ice)) bad("Bad track");
  if (t.pts.length < 2 || t.pts.length > MAX_PTS) bad("Bad track");
  for (const p of t.pts) {
    if (!Array.isArray(p) || p.length !== 3 || !p.every(num) || Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) bad("Bad track point");
  }
  for (const r of t.ice) {
    if (!Array.isArray(r) || r.length !== 2 || !Number.isInteger(r[0]) || !Number.isInteger(r[1])
        || r[0] < 0 || r[1] < r[0] || r[1] >= t.pts.length) bad("Bad track runs");
  }
  return { pts: t.pts, ice: t.ice };
}

export async function saveTrack(env, reportId, friendId, lakeId, day, track) {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO tracks (report_id, friend_id, lake_id, day, pts, ice, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).bind(reportId, friendId, lakeId, day, JSON.stringify(track.pts), JSON.stringify(track.ice), now()).run();
  await env.PHOTOS.delete(HEAT_KEY);
}

export async function dropTracks(env, where, value) {
  await env.DB.prepare(`DELETE FROM tracks WHERE ${where} = ?`).bind(value).run();
  await env.PHOTOS.delete(HEAT_KEY);
}

// The heatmap: every member's tracks broken into ~15 m line pieces, snapped to a
// ~2 m grid, merged where they match, each with how many times it was traveled. No times, no
// order, no owner: shared paths add up, as on Strava's heatmap. Cached.
export async function getHeat(env) {
  const cached = await env.PHOTOS.get(HEAT_KEY);
  if (cached) return json(JSON.parse(cached));
  const { results } = await env.DB.prepare(
    `SELECT t.pts, t.ice FROM tracks t JOIN friends f ON f.id = t.friend_id WHERE f.revoked_at IS NULL`).all();
  const segs = new Map();
  const snap = ([lat, lon]) => [Math.round(lat / SNAP_LAT), Math.round(lon / SNAP_LON)];
  for (const row of results) {
    let last = null;
    for (const p of JSON.parse(row.pts)) {
      if (!last) { last = p; continue; }
      const d = gapM(last, p);
      if (d < STEP_M) continue;
      const prev = last; last = p;
      if (d > MAX_GAP_M) continue;
      let a = snap(prev), b = snap(p);
      if (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])) [a, b] = [b, a]; // either direction is the same piece
      const key = `${a},${b}`;
      segs.set(key, (segs.get(key) || 0) + 1);
    }
  }
  const r5 = (v) => Math.round(v * 1e5) / 1e5;
  const out = { segs: [...segs].map(([k, n]) => { const [i1, j1, i2, j2] = k.split(",").map(Number);
    return [r5(i1 * SNAP_LAT), r5(j1 * SNAP_LON), r5(i2 * SNAP_LAT), r5(j2 * SNAP_LON), n]; }) };
  await env.PHOTOS.put(HEAT_KEY, JSON.stringify(out), { expirationTtl: 86400 });
  return json(out);
}

function gapM([lat1, lon1], [lat2, lon2]) {
  const y = (lat2 - lat1) * 111320, x = (lon2 - lon1) * 111320 * Math.cos(lat1 * Math.PI / 180);
  return Math.hypot(x, y);
}
