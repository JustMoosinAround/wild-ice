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

test("feed merges, dedupes and orders newest first", () => {
  const f = buildFeed({ reports, photos, lakes, runDate: "2026-12-04" });
  assert.deepEqual(f.map((i) => [i.kind, i.day, i.lake_id ?? i.report.lake_id]), [
    ["forecast", "2026-12-02", "gt"],
    ["trip", "2026-12-01", "pm"],
    ["forecast", "2026-11-30", "pm"],
    ["photos", "2026-11-12", "cl"],
  ]);
  assert.equal(f[0].unreported, true);
  assert.equal(f[0].thickness_cm, 50);
  assert.equal(f[2].unreported, false);
  assert.deepEqual(f[3].ids, ["p2", "p3"]);
});

test("empty inputs give an empty feed", () => {
  assert.deepEqual(buildFeed({ reports: [], photos: [], lakes: {}, runDate: "2026-12-04" }), []);
  assert.deepEqual(buildFeed({ reports: null, photos: null, lakes, runDate: "2026-12-04" }).map((i) => i.kind), ["forecast", "forecast"]);
});

test("no thickness estimate is null, not 0 cm", () => {
  const f = buildFeed({ reports: [], photos: [], lakes: { m: { name: "Marsh", label: "likely_black_ice", came_in: "2026-11-29", thickness_cm: 0 } }, runDate: "2026-12-04" });
  assert.equal(f[0].thickness_cm, null);
});
