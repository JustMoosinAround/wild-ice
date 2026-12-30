// Public trip reports: what members skated, their story, photo and track time, with kudos.
import { deviceFriend, requireDevice } from "./auth.js";
import { HttpError, json, now } from "./http.js";
import { recentComments } from "./comments.js";
import { replySummary } from "./replies.js";

const FEED_DAYS = 60;
const FEED_MAX = 50;
const SKATER_MAX = 100;

// Recent trip reports, newest first; `lakeId` narrows to one lake. A skater's page
// passes `friendId` and gets their reports from every season.
export async function tripReports(env, request, lakeId = null, friendId = null) {
  const who = await deviceFriend(env, request).catch(() => null);
  // A lake or skater page shows every season (the app splits off past seasons).
  const since = friendId || lakeId ? "0000" : new Date(Date.now() - FEED_DAYS * 86400_000).toISOString().slice(0, 10);
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.lake_id, r.day, r.rating, r.grade, r.hazards, r.story, r.created_at, r.video,
            -- Strava's terms: a member's Strava data is shown only to that member
            CASE WHEN r.via = 'strava' AND r.friend_id != ? THEN NULL ELSE r.track_minutes END AS track_minutes,
            f.name, f.avatar_id AS avatar, f.public_id AS who,
            CASE WHEN p.status IS NOT NULL AND p.status != 'rejected' THEN p.public_id END AS photo,
            (SELECT COUNT(*) FROM kudos k WHERE k.report_id = r.id) AS kudos,
            (SELECT COUNT(*) FROM kudos k WHERE k.report_id = r.id AND k.friend_id = ?) AS mine,
            r.friend_id = ? AS own
     FROM reports r JOIN friends f ON f.id = r.friend_id
     LEFT JOIN photos p ON p.id = r.photo_id
     WHERE r.day >= ? AND f.revoked_at IS NULL AND (? IS NULL OR r.lake_id = ?)
       AND (? IS NULL OR r.friend_id = ?)
     ORDER BY r.day DESC, r.created_at DESC LIMIT ?`,
  ).bind(who?.id ?? "", who?.id ?? "", who?.id ?? "", since, lakeId, lakeId, friendId, friendId, friendId || lakeId ? SKATER_MAX : FEED_MAX).all();
  return results.map((r) => ({ ...r, mine: undefined, gave_kudos: r.mine > 0, own: r.own > 0 }));
}

// A skater's public page: name, photo, when they joined, where they've skated, their reports.
export async function getSkater(env, request, publicId) {
  const f = await env.DB.prepare(
    "SELECT id, name, avatar_id AS avatar, created_at FROM friends WHERE public_id = ? AND revoked_at IS NULL",
  ).bind(publicId).first();
  if (!f) throw new HttpError(404, "No such skater");
  const stats = await env.DB.prepare(
    "SELECT COUNT(*) AS reports, COUNT(DISTINCT lake_id) AS places FROM reports WHERE friend_id = ?",
  ).bind(f.id).first();
  const spots = await env.DB.prepare("SELECT COUNT(*) AS n FROM spots WHERE friend_id = ? AND hidden = 0").bind(f.id).first("n");
  return json({ name: f.name, avatar: f.avatar, joined: f.created_at.slice(0, 7),
    reports_count: stats.reports, places: stats.places, spots_added: spots,
    reports: await tripReports(env, request, null, f.id) });
}

export async function getFeed(env, request) {
  return json({ reports: await tripReports(env, request), comments: await recentComments(env), replies: await replySummary(env) });
}

// Members give (or take back) kudos on a trip report.
export async function postKudos(env, request, reportId) {
  const who = await requireDevice(env, request);
  const r = await env.DB.prepare("SELECT id FROM reports WHERE id = ?").bind(reportId).first();
  if (!r) throw new HttpError(404, "No such report");
  const had = await env.DB.prepare("DELETE FROM kudos WHERE report_id = ? AND friend_id = ?")
    .bind(reportId, who.id).run();
  if (had.meta.changes === 0) {
    await env.DB.prepare("INSERT INTO kudos (report_id, friend_id, created_at) VALUES (?, ?, ?)")
      .bind(reportId, who.id, now()).run();
  }
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM kudos WHERE report_id = ?").bind(reportId).first("n");
  return json({ kudos: n, gave_kudos: had.meta.changes === 0 });
}
