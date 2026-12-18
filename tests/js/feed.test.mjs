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
