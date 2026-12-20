// Muni status for maintained places: the owner pastes the Muni's winter maintenance page
// into the app, which parses it and saves the rows here. The Muni site blocks automated
// downloads, so nothing here fetches it.
import { requireOwner } from "./auth.js";
import { HttpError, PLACE_ID, json, now, readJson } from "./http.js";

const LINK = /https?:\/\/|www\.|\.[a-z]{2,}\//i;
const MAX_ROWS = 40;

export async function getMuni(env) {
  const { results } = await env.DB.prepare(
    "SELECT place_id, condition, depth_in, muni_day, source, facts, updated_at FROM muni_status").all();
  return json({ rows: results });
}

function text(v, max, what) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string") throw new HttpError(400, `Bad ${what}`);
  const t = v.trim().replace(/\s+/g, " ");
  if (t.length > max || LINK.test(t)) throw new HttpError(400, `Bad ${what}`);
  return t || null;
}

function realDay(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === s && d.getTime() <= Date.now() + 86400e3;
}

function checkRow(r) {
  if (!r || typeof r !== "object") throw new HttpError(400, "Bad row");
  if (typeof r.place_id !== "string" || !PLACE_ID.test(r.place_id)) throw new HttpError(400, "Bad place");
  const depth = r.depth_in === null || r.depth_in === undefined ? null : r.depth_in;
  if (depth !== null && !(typeof depth === "number" && depth >= 0 && depth <= 100)) throw new HttpError(400, "Bad depth");
  if (!realDay(r.muni_day)) throw new HttpError(400, "Bad date");
  if (r.source !== "muni" && r.source !== "owner") throw new HttpError(400, "Bad source");
  return { place_id: r.place_id, condition: text(r.condition, 80, "condition"), depth_in: depth,
    muni_day: r.muni_day, source: r.source, facts: text(r.facts, 120, "facts") };
}

// body {rows: [...]}: upsert each row unless the saved one is from a newer Muni update.
export async function putMuni(env, request) {
  await requireOwner(env, request);
  const b = await readJson(request);
  if (!Array.isArray(b.rows) || b.rows.length > MAX_ROWS) throw new HttpError(400, "Bad rows");
  const rows = b.rows.map(checkRow);
  let saved = 0;
  for (const r of rows) {
    const res = await env.DB.prepare(
      `INSERT INTO muni_status (place_id, condition, depth_in, muni_day, source, facts, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (place_id) DO UPDATE SET condition = excluded.condition, depth_in = excluded.depth_in,
         muni_day = excluded.muni_day, source = excluded.source, facts = excluded.facts, updated_at = excluded.updated_at
       WHERE excluded.muni_day >= muni_status.muni_day`,
    ).bind(r.place_id, r.condition, r.depth_in, r.muni_day, r.source, r.facts, now()).run();
    saved += res.meta.changes;
  }
  return json({ saved, kept: rows.length - saved });
}
