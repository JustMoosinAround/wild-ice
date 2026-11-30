// Stored tracks and the public skating heatmap built from them, start to finish: the
// approach shows where a lake is reached from (owner's call), not just the skating.
import { HttpError, json, now } from "./http.js";

const MAX_PTS = 2000;
const CELL_LAT = 1 / 2000;  // ~55 m
const CELL_LON = 1 / 1000;  // ~54 m at 61°N
const HEAT_KEY = "heat:v1";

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

// The heatmap: how many track points fell in each ~55 m cell, from every member's
// tracks (never the tracks themselves). Cached.
export async function getHeat(env) {
  const cached = await env.PHOTOS.get(HEAT_KEY);
  if (cached) return json(JSON.parse(cached));
  const { results } = await env.DB.prepare(
    `SELECT t.pts, t.ice FROM tracks t JOIN friends f ON f.id = t.friend_id WHERE f.revoked_at IS NULL`).all();
  const cells = new Map();
  for (const row of results) {
    for (const [lat, lon] of JSON.parse(row.pts)) {
      const k = `${Math.round(lat / CELL_LAT)},${Math.round(lon / CELL_LON)}`;
      cells.set(k, (cells.get(k) || 0) + 1);
    }
  }
  const out = { cells: [...cells].map(([k, n]) => { const [i, j] = k.split(",").map(Number);
    return [Math.round(i * CELL_LAT * 1e5) / 1e5, Math.round(j * CELL_LON * 1e5) / 1e5, n]; }) };
  await env.PHOTOS.put(HEAT_KEY, JSON.stringify(out), { expirationTtl: 86400 });
  return json(out);
}
