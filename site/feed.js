// The Explore "Latest" feed: trip reports, featured photos and forecast posts (a lake
// came in) merged newest first. ES module, no DOM; tested in node (tests/js/feed.test.mjs).
import { inLakes, reportedSince } from "./explore.js";

export const FEED_PAGE = 15;
const MAX_PHOTOS = 4;
const ORDER = { trip: 0, photos: 1, forecast: 2 };

// "2026-12-01" for an ISO time, as the day was in Alaska.
export function dayInAlaska(iso) {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Anchorage" });
}

export function buildFeed({ reports, photos, lakes, runDate }) {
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
  for (const d of inLakes(lakes)) {
    if (!d.came_in || (runDate && d.came_in > runDate)) continue;
    // Marshes and rivers carry 0: no estimate, not 0 cm.
    const cm = d.thickness_cm > 0 ? d.thickness_cm : null;
    items.push({ kind: "forecast", day: d.came_in, lake_id: d.id, thickness_cm: cm, unreported: !reportedSince(d, d.came_in) });
  }
  return items.sort((a, b) => b.day.localeCompare(a.day) || ORDER[a.kind] - ORDER[b.kind]);
}
