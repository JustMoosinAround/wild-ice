// How the satellite check did on members' own trips (backtest --icelog): the job posts
// the per-trip rows here with the service token; only the owner reads them (Review).
import { requireOwner, requireService } from "./auth.js";
import { HttpError, json, readJson } from "./http.js";

const KEY = "calibration:latest";
const MAX_ROWS = 2000;

export async function postCalibration(env, request) {
  await requireService(env, request);
  const b = await readJson(request);
  if (!Array.isArray(b.rows) || b.rows.length > MAX_ROWS) throw new HttpError(400, "Bad rows");
  await env.PHOTOS.put(KEY, JSON.stringify({ run_at: String(b.run_at || ""), rows: b.rows }));
  return json({ ok: true, rows: b.rows.length });
}

export async function getCalibration(env, request) {
  // The owner (Review page) or the job itself (to skip a run when no trip days are new).
  try { await requireService(env, request); } catch { await requireOwner(env, request); }
  const v = await env.PHOTOS.get(KEY);
  return json(v ? JSON.parse(v) : { run_at: null, rows: [] });
}
