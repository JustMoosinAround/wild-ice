// Public view of one lake's Ice Log: published comments and featured photos.
import { lakeComments } from "./comments.js";
import { HttpError, json, PLACE_ID } from "./http.js";
import { featuredPhotos } from "./review.js";
import { tripReports } from "./feed.js";

export async function getLake(env, request, lakeId) {
  if (!PLACE_ID.test(lakeId)) throw new HttpError(404, "Unknown lake");
  return json({ comments: await lakeComments(env, lakeId), photos: await featuredPhotos(env, lakeId),
    reports: await tripReports(env, request, lakeId) });
}

// The newest trip report at each of several places, in one request: the map shows how a
// maintained rink was last skated, and one request per rink spent the free plan's daily
// allowance on repeats. ?ids=a,b,c (at most LATEST_MAX); places with no report are left out.
const LATEST_MAX = 50;
export async function latestReports(env, request) {
  const ids = [...new Set((new URL(request.url).searchParams.get("ids") || "").split(",").filter(Boolean))];
  if (!ids.length || ids.length > LATEST_MAX || !ids.every((id) => PLACE_ID.test(id))) throw new HttpError(400, "Bad ids");
  const { results } = await env.DB.prepare(
    `SELECT r.lake_id, r.day, r.rating, r.grade, r.hazards
     FROM reports r JOIN friends f ON f.id = r.friend_id
     WHERE f.revoked_at IS NULL AND r.lake_id IN (${ids.map(() => "?").join(",")})
     ORDER BY r.day DESC, r.created_at DESC`,
  ).bind(...ids).all();
  const latest = {};
  for (const { lake_id, ...r } of results) if (!latest[lake_id]) latest[lake_id] = r;
  return json({ latest }, 200, { "Cache-Control": "public, max-age=300" });
}
