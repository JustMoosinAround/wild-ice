// Replies under Home feed posts (trip reports, featured photos, lake comments).
// Members only, no links, a daily limit; the owner can hide one. No notifications.
import { requireDevice, requireOwner } from "./auth.js";
import { checkText } from "./comments.js";
import { HttpError, json, now, readJson } from "./http.js";

const TARGET = /^(report|photo|comment):([\w-]{1,80})$/;
const PER_DAY = 10;
const SUMMARY_DAYS = 60;
const SHOWN = 2;
const COLS = `r.id, r.target, r.text, r.created_at, f.name, f.avatar_id AS avatar, f.public_id AS who`;
const EXISTS = {
  report: "SELECT 1 FROM reports WHERE id = ?",
  photo: "SELECT 1 FROM photos WHERE public_id = ? AND status = 'featured'",
  comment: "SELECT 1 FROM comments WHERE id = ? AND status = 'published'",
};

function parseTarget(t) {
  const m = typeof t === "string" ? t.match(TARGET) : null;
  if (!m) throw new HttpError(400, "Unknown post");
  return { kind: m[1], id: m[2] };
}

// GET /api/replies?target=
export async function listReplies(env, request) {
  const target = new URL(request.url).searchParams.get("target");
  parseTarget(target);
  const { results } = await env.DB.prepare(
    `SELECT ${COLS} FROM replies r JOIN friends f ON f.id = r.friend_id
     WHERE r.target = ? AND r.hidden = 0 AND f.revoked_at IS NULL ORDER BY r.created_at, r.rowid LIMIT 200`,
  ).bind(target).all();
  return json({ replies: results.map(({ target: _, ...r }) => r) });
}

// POST /api/replies {target, text}
export async function postFeedReply(env, request) {
  const who = await requireDevice(env, request);
  const body = await readJson(request);
  const { kind, id } = parseTarget(body.target);
  const problem = checkText(body.text);
  if (problem) throw new HttpError(400, problem);
  if (!(await env.DB.prepare(EXISTS[kind]).bind(id).first())) throw new HttpError(404, "No such post");
  if (who.role !== "owner") {
    const since = new Date(Date.now() - 86400_000).toISOString();
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM replies WHERE friend_id = ? AND created_at > ?")
      .bind(who.id, since).first("n");
    if (n >= PER_DAY) throw new HttpError(429, "That's a lot of replies today, try again tomorrow");
  }
  const reply = { id: crypto.randomUUID(), text: body.text.trim(), created_at: now() };
  await env.DB.prepare("INSERT INTO replies (id, target, friend_id, text, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(reply.id, body.target, who.id, reply.text, reply.created_at).run();
  const f = await env.DB.prepare("SELECT name, avatar_id AS avatar, public_id AS who FROM friends WHERE id = ?").bind(who.id).first();
  return json({ reply: { ...reply, ...f } });
}

// POST /api/replies/:id/hide (owner)
export async function hideReply(env, request, id) {
  await requireOwner(env, request);
  const r = await env.DB.prepare("UPDATE replies SET hidden = 1 WHERE id = ? AND hidden = 0").bind(id).run();
  if (r.meta.changes === 0) throw new HttpError(404, "No such reply");
  return json({ ok: true });
}

// For /api/feed: {target: {count, first: [two oldest]}} for posts with recent replies.
export async function replySummary(env) {
  const since = new Date(Date.now() - SUMMARY_DAYS * 86400_000).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT ${COLS} FROM replies r JOIN friends f ON f.id = r.friend_id
     WHERE r.hidden = 0 AND f.revoked_at IS NULL
       AND r.target IN (SELECT target FROM replies WHERE hidden = 0 AND created_at >= ?)
     ORDER BY r.target, r.created_at, r.rowid`,
  ).bind(since).all();
  const out = {};
  for (const { target, ...r } of results) {
    const s = (out[target] ||= { count: 0, first: [] });
    s.count++;
    if (s.first.length < SHOWN) s.first.push(r);
  }
  return out;
}
