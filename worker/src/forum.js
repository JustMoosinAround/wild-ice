// Talk: threads in categories, flat replies, upvotes. Anyone reads; members post.
// The owner can hide or pin threads and hide replies.
import { deviceFriend, requireDevice, requireOwner } from "./auth.js";
import { HttpError, json, now, readJson } from "./http.js";

export const CATS = ["conditions", "gear", "trips", "spots", "general"];
const MAX_TITLE = 120;
const MAX_BODY = 5000;
const PER_DAY = 10;
const PAGE = 30;
const ID = /^[0-9a-f]{12}$/;

function newId() {
  return [...crypto.getRandomValues(new Uint8Array(6))].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function clean(s, max, what) {
  const t = typeof s === "string" ? s.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
  if (!t) throw new HttpError(400, `Add ${what}`);
  if (t.length > max) throw new HttpError(400, `Keep the ${what} under ${max} characters`);
  return t;
}

async function underLimit(env, who) {
  const since = new Date(Date.now() - 86400e3).toISOString();
  const n = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM forum_threads WHERE friend_id = ?1 AND created_at > ?2)
          + (SELECT COUNT(*) FROM forum_posts WHERE friend_id = ?1 AND created_at > ?2) AS n`,
  ).bind(who.id, since).first("n");
  if (n >= PER_DAY && who.role !== "owner") throw new HttpError(429, "That's a lot of posts today, try again tomorrow");
}

const AUTHOR = "f.name AS author, f.avatar_id AS avatar, f.public_id AS who";

// GET /api/forum?cat=&sort=active|new|top&page=
export async function listThreads(env, request) {
  const me = await deviceFriend(env, request).catch(() => null);
  const u = new URL(request.url);
  const cat = CATS.includes(u.searchParams.get("cat")) ? u.searchParams.get("cat") : null;
  const sort = { new: "t.created_at DESC", top: "t.votes DESC, t.last_at DESC" }[u.searchParams.get("sort")] || "t.last_at DESC";
  const page = Math.max(0, Math.min(50, parseInt(u.searchParams.get("page") || "0", 10) || 0));
  const { results } = await env.DB.prepare(
    `SELECT t.id, t.cat, t.title, substr(t.body, 1, 280) AS excerpt, t.created_at, t.last_at, t.replies, t.votes, t.pinned,
            ${AUTHOR}, EXISTS (SELECT 1 FROM forum_votes v WHERE v.target_id = t.id AND v.friend_id = ?) AS voted
     FROM forum_threads t JOIN friends f ON f.id = t.friend_id
     WHERE t.hidden = 0 AND (? IS NULL OR t.cat = ?)
     ORDER BY t.pinned DESC, ${sort} LIMIT ? OFFSET ?`,
  ).bind(me?.id ?? "", cat, cat, PAGE + 1, page * PAGE).all();
  return json({ threads: results.slice(0, PAGE).map((t) => ({ ...t, voted: !!t.voted, pinned: !!t.pinned })),
    more: results.length > PAGE });
}

// GET /api/forum/:id — the thread and its replies
export async function getThread(env, request, id) {
  if (!ID.test(id)) throw new HttpError(404, "No such thread");
  const me = await deviceFriend(env, request).catch(() => null);
  const t = await env.DB.prepare(
    `SELECT t.id, t.cat, t.title, t.body, t.created_at, t.replies, t.votes, t.pinned, ${AUTHOR},
            EXISTS (SELECT 1 FROM forum_votes v WHERE v.target_id = t.id AND v.friend_id = ?) AS voted
     FROM forum_threads t JOIN friends f ON f.id = t.friend_id WHERE t.id = ? AND t.hidden = 0`,
  ).bind(me?.id ?? "", id).first();
  if (!t) throw new HttpError(404, "No such thread");
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.body, p.created_at, p.votes, ${AUTHOR},
            EXISTS (SELECT 1 FROM forum_votes v WHERE v.target_id = p.id AND v.friend_id = ?) AS voted
     FROM forum_posts p JOIN friends f ON f.id = p.friend_id
     WHERE p.thread_id = ? AND p.hidden = 0 ORDER BY p.created_at LIMIT 500`,
  ).bind(me?.id ?? "", id).all();
  return json({ thread: { ...t, voted: !!t.voted, pinned: !!t.pinned },
    replies: results.map((p) => ({ ...p, voted: !!p.voted })) });
}

// POST /api/forum {cat, title, body}
export async function postThread(env, request) {
  const who = await requireDevice(env, request);
  const b = await readJson(request);
  if (!CATS.includes(b.cat)) throw new HttpError(400, "Pick a category");
  const title = clean(b.title, MAX_TITLE, "title").replace(/\s+/g, " ");
  const body = clean(b.body, MAX_BODY, "post");
  await underLimit(env, who);
  const id = newId(), t = now();
  await env.DB.prepare(
    "INSERT INTO forum_threads (id, cat, title, body, friend_id, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).bind(id, b.cat, title, body, who.id, t, t).run();
  return json({ id });
}

// POST /api/forum/:id/replies {body}
export async function postReply(env, request, threadId) {
  const who = await requireDevice(env, request);
  if (!ID.test(threadId)) throw new HttpError(404, "No such thread");
  const body = clean((await readJson(request)).body, MAX_BODY, "reply");
  const t = await env.DB.prepare("SELECT id FROM forum_threads WHERE id = ? AND hidden = 0").bind(threadId).first();
  if (!t) throw new HttpError(404, "No such thread");
  await underLimit(env, who);
  const id = newId(), at = now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO forum_posts (id, thread_id, body, friend_id, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(id, threadId, body, who.id, at),
    env.DB.prepare("UPDATE forum_threads SET replies = replies + 1, last_at = ? WHERE id = ?").bind(at, threadId),
  ]);
  return json({ id });
}

// POST /api/forum/vote/:id — give or take back an upvote on a thread or reply
export async function vote(env, request, target) {
  const who = await requireDevice(env, request);
  if (!ID.test(target)) throw new HttpError(404, "Nothing to vote on");
  const isThread = await env.DB.prepare("SELECT 1 FROM forum_threads WHERE id = ? AND hidden = 0").bind(target).first();
  const isPost = !isThread && await env.DB.prepare("SELECT 1 FROM forum_posts WHERE id = ? AND hidden = 0").bind(target).first();
  if (!isThread && !isPost) throw new HttpError(404, "Nothing to vote on");
  const table = isThread ? "forum_threads" : "forum_posts";
  const had = await env.DB.prepare("DELETE FROM forum_votes WHERE target_id = ? AND friend_id = ?").bind(target, who.id).run();
  if (had.meta.changes === 0) {
    await env.DB.prepare("INSERT INTO forum_votes (target_id, friend_id, created_at) VALUES (?, ?, ?)").bind(target, who.id, now()).run();
  }
  const voted = had.meta.changes === 0;
  await env.DB.prepare(`UPDATE ${table} SET votes = (SELECT COUNT(*) FROM forum_votes WHERE target_id = ?) WHERE id = ?`).bind(target, target).run();
  const votes = await env.DB.prepare(`SELECT votes FROM ${table} WHERE id = ?`).bind(target).first("votes");
  return json({ votes, voted });
}

// Owner: POST /api/forum/:id/mod {action: hide | unhide | pin | unpin}; POST /api/forum/posts/:id/hide
export async function modThread(env, request, id) {
  await requireOwner(env, request);
  const a = (await readJson(request)).action;
  const set = { hide: "hidden = 1", unhide: "hidden = 0", pin: "pinned = 1", unpin: "pinned = 0" }[a];
  if (!set) throw new HttpError(400, "Unknown action");
  const r = await env.DB.prepare(`UPDATE forum_threads SET ${set} WHERE id = ?`).bind(id).run();
  if (r.meta.changes !== 1) throw new HttpError(404, "No such thread");
  return json({ ok: true });
}

export async function hidePost(env, request, id) {
  await requireOwner(env, request);
  const p = await env.DB.prepare("SELECT thread_id FROM forum_posts WHERE id = ? AND hidden = 0").bind(id).first();
  if (!p) throw new HttpError(404, "No such reply");
  await env.DB.batch([
    env.DB.prepare("UPDATE forum_posts SET hidden = 1 WHERE id = ?").bind(id),
    env.DB.prepare("UPDATE forum_threads SET replies = MAX(0, replies - 1) WHERE id = ?").bind(p.thread_id),
  ]);
  return json({ ok: true });
}
