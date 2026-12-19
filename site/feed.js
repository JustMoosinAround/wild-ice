// The Explore "From the ice" feed: trip reports, featured photos and lake comments merged
// newest first.
// Forecasts stay in "In now" and forum talk gets one card of its own, so neither floods it. ES module, no DOM; tested in node (tests/js/feed.test.mjs).
export const FEED_PAGE = 15;
const MAX_PHOTOS = 4;
const ORDER = { trip: 0, photos: 1, comment: 2 };

// "2026-12-01" for an ISO time, as the day was in Alaska.
export function dayInAlaska(iso) {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Anchorage" });
}

export function buildFeed({ reports, photos, comments, lakes }) {
  const known = (id) => lakes[id] && !lakes[id].hidden;
  const items = [];
  const inReports = new Set();
  for (const r of reports || []) {
    if (r.photo) inReports.add(r.photo);
    if (known(r.lake_id)) items.push({ kind: "trip", day: r.day, report: r });
  }
  const groups = new Map();
  for (const p of photos || []) {
    if (inReports.has(p.public_id) || !known(p.lake_id)) continue;
    const day = dayInAlaska(p.created_at);
    const key = `${p.credit}|${p.lake_id}|${day}`;
    if (!groups.has(key)) groups.set(key, { kind: "photos", day, lake_id: p.lake_id, credit: p.credit, avatar: p.avatar, at: [] });
    groups.get(key).at.push(p);
  }
  for (const g of groups.values()) {
    const ids = g.at.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).slice(0, MAX_PHOTOS).map((p) => p.public_id);
    items.push({ kind: g.kind, day: g.day, lake_id: g.lake_id, credit: g.credit, avatar: g.avatar, ids });
  }
  for (const c of comments || []) {
    if (known(c.lake_id)) items.push({ kind: "comment", day: dayInAlaska(c.created_at), comment: c });
  }
  return items.sort((a, b) => b.day.localeCompare(a.day) || ORDER[a.kind] - ORDER[b.kind]);
}

// Home: which post a reply belongs to, which lake a post is about.
export function targetOf(it) {
  if (it.kind === "trip") return "report:" + it.report.id;
  if (it.kind === "photos") return "photo:" + it.ids[0];
  return "comment:" + it.comment.id;
}

export function lakeIdOf(it) {
  return it.kind === "trip" ? it.report.lake_id : it.kind === "comment" ? it.comment.lake_id : it.lake_id;
}

function postedAt(it) {
  const iso = it.kind === "trip" ? it.report.created_at : it.kind === "comment" ? it.comment.created_at : null;
  const posted = Date.parse(iso || `${it.day}T21:00:00Z`); // photo posts: noon in Alaska that day
  // A trip is as old as the ice it describes: one logged weeks late (or in a batch) ages
  // from the end of the day skated (midnight in Alaska), not from when it was posted.
  if (it.kind !== "trip" || !it.day) return posted;
  const skated = Date.parse(`${it.day}T09:00:00Z`) + 86400_000;
  return Number.isNaN(skated) ? posted : Math.min(posted, skated);
}

// Hot, Reddit/Hacker News style: (kudos + replies + 1) / (age in hours + 2)^1.5.
export function hotScore(it, replyCount, nowMs) {
  const hours = Math.max(0, (nowMs - postedAt(it)) / 3600_000);
  return ((it.report?.kudos || 0) + replyCount + 1) / (hours + 2) ** 1.5;
}

// "new" keeps buildFeed's newest-first order; "hot" ranks by hotScore.
export function sortFeed(items, mode, replies, nowMs) {
  if (mode !== "hot") return items.slice();
  const score = new Map(items.map((it) => [it, hotScore(it, replies?.[targetOf(it)]?.count || 0, nowMs)]));
  return items.slice().sort((a, b) => score.get(b) - score.get(a));
}

// Posts whose lake is inside bounds {west, south, east, north}; pointOf(lakeId) -> [lon, lat] | null.
export function inArea(items, bounds, pointOf) {
  return items.filter((it) => {
    const p = pointOf(lakeIdOf(it));
    return p && p[0] >= bounds.west && p[0] <= bounds.east && p[1] >= bounds.south && p[1] <= bounds.north;
  });
}
