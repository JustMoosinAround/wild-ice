import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFeed, dayInAlaska } from "../../site/feed.js";

const lakes = {
  gt: { name: "Game Trail Lake", label: "likely_black_ice", came_in: "2026-12-02", thickness_cm: 50, last_report: null },
  pm: { name: "Potter Marsh", label: "likely_black_ice", came_in: "2026-11-30", last_report: { day: "2026-12-01", rating: "skated" } },
  cl: { name: "Conners Lake", label: "snow_covered" },
  hid: { name: "Hidden", label: "likely_black_ice", came_in: "2026-12-03", hidden: true },
};
const reports = [
  { id: "r1", lake_id: "pm", day: "2026-12-01", rating: "skated", photo: "p1" },
  { id: "r2", lake_id: "gone", day: "2026-11-29", rating: "skated" },
];
const photos = [
  { public_id: "p1", lake_id: "pm", credit: "Tyler", created_at: "2026-12-01T20:00:00Z" },
  { public_id: "p2", lake_id: "cl", credit: "Tyler", created_at: "2026-11-12T22:00:00Z" },
  { public_id: "p3", lake_id: "cl", credit: "Tyler", created_at: "2026-11-12T23:00:00Z" },
  { public_id: "p4", lake_id: "gone", credit: "Tyler", created_at: "2026-11-12T23:00:00Z" },
];

test("day in Alaska", () => {
  assert.equal(dayInAlaska("2026-12-02T05:00:00Z"), "2026-12-01");
});

test("feed merges, dedupes and orders newest first, with no forecast posts", () => {
  const f = buildFeed({ reports, photos, lakes });
  assert.deepEqual(f.map((i) => [i.kind, i.day, i.lake_id ?? i.report.lake_id]), [
    ["trip", "2026-12-01", "pm"],
    ["photos", "2026-11-12", "cl"],
  ]);
  assert.deepEqual(f[1].ids, ["p2", "p3"]);
});

test("lake comments join the feed by their day in Alaska; unknown lakes are left out", () => {
  const comments = [
    { id: "c1", lake_id: "cl", name: "Sam", text: "Plowed lot", created_at: "2026-12-03T05:00:00Z" },
    { id: "c2", lake_id: "gone", name: "Sam", text: "?", created_at: "2026-12-03T06:00:00Z" },
  ];
  const f = buildFeed({ reports, photos, comments, lakes });
  assert.deepEqual(f.map((i) => [i.kind, i.day]), [["comment", "2026-12-02"], ["trip", "2026-12-01"], ["photos", "2026-11-12"]]);
});

test("empty inputs give an empty feed, with no forecast posts", () => {
  assert.deepEqual(buildFeed({ reports: [], photos: [], lakes: {} }), []);
  assert.deepEqual(buildFeed({ reports: null, photos: null, lakes }), []);
});

import { hotScore, inArea, lakeIdOf, sortFeed, targetOf } from "../../site/feed.js";

const trip = (id, lake, iso, kudos = 0) => ({ kind: "trip", day: iso.slice(0, 10), report: { id, lake_id: lake, created_at: iso, kudos } });
const NOW = Date.parse("2026-12-17T20:00:00Z");

test("targetOf and lakeIdOf name each kind of post", () => {
  assert.equal(targetOf(trip("r1", "pm", "2026-12-17T19:00:00Z")), "report:r1");
  assert.equal(targetOf({ kind: "photos", lake_id: "cl", ids: ["p2", "p3"] }), "photo:p2");
  assert.equal(targetOf({ kind: "comment", comment: { id: "c1", lake_id: "gt" } }), "comment:c1");
  assert.equal(lakeIdOf(trip("r1", "pm", "2026-12-17T19:00:00Z")), "pm");
  assert.equal(lakeIdOf({ kind: "photos", lake_id: "cl", ids: [] }), "cl");
  assert.equal(lakeIdOf({ kind: "comment", comment: { id: "c1", lake_id: "gt" } }), "gt");
});

test("hot: a fresh post with a few kudos beats an old one with many", () => {
  const fresh = trip("a", "pm", "2026-12-17T19:00:00Z", 5);
  const old = trip("b", "pm", "2026-12-15T20:00:00Z", 20);
  assert.ok(hotScore(fresh, 0, NOW) > hotScore(old, 0, NOW));
  assert.ok(Math.abs(hotScore(fresh, 2, NOW) - 8 / 3 ** 1.5) < 1e-9); // (5+2+1)/(1+2)^1.5
});

test("sortFeed: hot reorders, new keeps the order given", () => {
  const items = [trip("b", "pm", "2026-12-15T20:00:00Z", 20), trip("a", "pm", "2026-12-17T19:00:00Z", 5)];
  assert.deepEqual(sortFeed(items, "new", {}, NOW).map((i) => i.report.id), ["b", "a"]);
  assert.deepEqual(sortFeed(items, "hot", {}, NOW).map((i) => i.report.id), ["a", "b"]);
  // replies count toward hot
  const tie = [trip("x", "pm", "2026-12-17T19:00:00Z"), trip("y", "pm", "2026-12-17T19:00:00Z")];
  assert.deepEqual(sortFeed(tie, "hot", { "report:y": { count: 3 } }, NOW).map((i) => i.report.id), ["y", "x"]);
});

test("hot ranks a trip by the day skated, not when it was posted", () => {
  // logged late (a batch of old trips posted today) vs. a fresh trip posted a day ago
  const late = { kind: "trip", day: "2026-11-12", report: { id: "late", lake_id: "pm", created_at: "2026-12-17T19:00:00Z", kudos: 0 } };
  const fresh = trip("fresh", "pm", "2026-12-16T20:00:00Z");
  assert.deepEqual(sortFeed([late, fresh], "hot", {}, NOW).map((i) => i.report.id), ["fresh", "late"]);
});

test("inArea keeps posts whose lake is in view and drops ones with no point", () => {
  const pts = { in: [-149.9, 61.2], out: [-151, 60.5] };
  const items = [trip("1", "in", "2026-12-17T19:00:00Z"), trip("2", "out", "2026-12-17T19:00:00Z"), trip("3", "none", "2026-12-17T19:00:00Z")];
  const kept = inArea(items, { west: -150.5, south: 61, east: -149.5, north: 61.5 }, (id) => pts[id] || null);
  assert.deepEqual(kept.map((i) => i.report.id), ["1"]);
});
