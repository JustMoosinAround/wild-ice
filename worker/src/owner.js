// Owner tools: rename or hide a lake, pick its cover photo, delete photos and comments,
// add a spot anywhere. Everything here needs the owner's device key.
import { newPublicId, requireOwner } from "./auth.js";
import { deletePhotoBytes } from "./reports.js";
import { HttpError, json, now, readJson } from "./http.js";

const KINDS = ["marsh", "river", "slough", "pond", "other"];
const SPOT_HALF_DEG = 0.004; // a tapped spot gets a box ~800 m across

// Public: every lake the owner has edited (the app applies these over the catalog).
export async function getLakeEdits(env) {
  const { results } = await env.DB.prepare("SELECT lake_id, name, cover, hidden FROM lake_edits").all();
  const lakes = {};
  for (const r of results) lakes[r.lake_id] = { name: r.name, cover: r.cover, hidden: !!r.hidden };
  return json({ lakes });
}

// body: any of {name, cover, hidden}; null or "" clears that edit.
export async function putLakeEdit(env, request, lakeId) {
  await requireOwner(env, request);
  const b = await readJson(request);
  const old = await env.DB.prepare("SELECT name, cover, hidden FROM lake_edits WHERE lake_id = ?").bind(lakeId).first()
    || { name: null, cover: null, hidden: 0 };
  const next = { ...old };
  if ("name" in b) {
    const n = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
    if (n.length > 60) throw new HttpError(400, "Names are up to 60 characters");
    next.name = n || null;
  }
  if ("cover" in b) {
    if (b.cover) {
      const p = await env.DB.prepare("SELECT 1 FROM photos WHERE public_id = ? AND lake_id = ? AND status = 'featured'")
        .bind(b.cover, lakeId).first();
      if (!p) throw new HttpError(400, "That photo isn't on this lake");
    }
    next.cover = b.cover || null;
  }
  if ("hidden" in b) next.hidden = b.hidden ? 1 : 0;
  if (!next.name && !next.cover && !next.hidden) {
    await env.DB.prepare("DELETE FROM lake_edits WHERE lake_id = ?").bind(lakeId).run();
  } else {
    await env.DB.prepare(
      `INSERT INTO lake_edits (lake_id, name, cover, hidden, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (lake_id) DO UPDATE SET name = excluded.name, cover = excluded.cover,
         hidden = excluded.hidden, updated_at = excluded.updated_at`,
    ).bind(lakeId, next.name, next.cover, next.hidden, now()).run();
  }
  return json({ name: next.name, cover: next.cover, hidden: !!next.hidden });
}

export async function deletePhoto(env, request, publicId) {
  await requireOwner(env, request);
  const p = await env.DB.prepare("SELECT id FROM photos WHERE public_id = ? AND status != 'rejected'").bind(publicId).first();
  if (!p) throw new HttpError(404, "No such photo");
  await deletePhotoBytes(env, publicId);
  await env.DB.prepare("UPDATE photos SET status = 'rejected', decided_at = ? WHERE id = ?").bind(now(), p.id).run();
  await env.DB.prepare("UPDATE lake_edits SET cover = NULL WHERE cover = ?").bind(publicId).run();
  return json({ ok: true });
}

export async function deleteComment(env, request, id) {
  await requireOwner(env, request);
  const r = await env.DB.prepare("UPDATE comments SET status = 'rejected' WHERE id = ? AND status != 'rejected'").bind(id).run();
  if (r.meta.changes !== 1) throw new HttpError(404, "No such comment");
  return json({ ok: true });
}

// A spot at a tapped point (no track needed), e.g. a pond the catalog missed.
export async function postOwnerSpot(env, request) {
  const who = await requireOwner(env, request);
  const b = await readJson(request);
  const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 60) throw new HttpError(400, "Give it a name (up to 60 characters)");
  if (!KINDS.includes(b.kind)) throw new HttpError(400, "Pick what kind of place it is");
  if (![b.lat, b.lon].every((v) => typeof v === "number" && Number.isFinite(v)) || Math.abs(b.lat) > 90 || Math.abs(b.lon) > 180)
    throw new HttpError(400, "Bad location");
  const id = "s" + newPublicId() + newPublicId().slice(0, 2);
  const h = SPOT_HALF_DEG;
  await env.DB.prepare(
    `INSERT INTO spots (id, name, kind, lat, lon, min_lon, min_lat, max_lon, max_lat, friend_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, name, b.kind, b.lat, b.lon, b.lon - 2 * h, b.lat - h, b.lon + 2 * h, b.lat + h, who.id, now()).run();
  return json({ id, name, kind: b.kind });
}
