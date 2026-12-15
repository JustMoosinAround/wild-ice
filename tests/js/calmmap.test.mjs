import { test } from "node:test";
import assert from "node:assert/strict";
import { dotLook, gradeClass, mapGrade } from "../../site/calmmap.js";

test("mapGrade: a grade from the last 7 days, or my own from today", () => {
  const run = "2026-12-10";
  assert.deepEqual(mapGrade({ last_report: { day: "2026-12-09", grade: "B+", hazards: "cracks" } }, run, "2026-12-14"),
    { grade: "B+", hazards: "cracks" });
  assert.equal(mapGrade({ last_report: { day: "2026-12-03", grade: "A" } }, run, "2026-12-14"), null); // 7 days old
  assert.deepEqual(mapGrade({ last_report: { day: "2026-12-04", grade: "A" } }, run, "x").grade, "A");
  assert.equal(mapGrade({ last_report: { day: "2026-12-09", rating: "skated", grade: null } }, run, "x"), null);
  assert.equal(mapGrade(undefined, run, "x"), null);
  const mine = { day: "2026-12-14", grade: "F", hazards: ["open_water"] };
  assert.deepEqual(mapGrade({ reported: mine, last_report: { day: "2026-12-09", grade: "A" } }, run, "2026-12-14"),
    { grade: "F", hazards: ["open_water"] });
  assert.equal(mapGrade({ reported: { ...mine, day: "2026-12-13" } }, run, "2026-12-14"), null);
});

test("gradeClass and dotLook", () => {
  assert.equal(gradeClass("A+"), "g-ok");
  assert.equal(gradeClass("C-"), "g-ok");
  assert.equal(gradeClass("D+"), "g-d");
  assert.equal(gradeClass("F-"), "g-f");
  assert.ok(dotLook("unknown", 8).radius < dotLook("likely_black_ice", 8).radius);
  assert.ok(dotLook("unknown", 8).fade < dotLook("unknown", 11).fade);
  assert.deepEqual(dotLook("unknown", 12), dotLook("snow_covered", 14));
});

test("zones: hexagons round-trip, neighbors share an edge, best condition wins", async () => {
  const { hexAt, hexCenter, hexAcross, hexCorner, zoneHexes } = await import("../../site/calmmap.js");
  for (const [q, r] of [[0, 0], [3, -2], [-5, 7]]) {
    const c = hexCenter(q, r, 40);
    assert.deepEqual(hexAt(c.x + 5, c.y - 7, 40), { q, r });
  }
  // the neighbor across edge i has the same two corners
  for (let i = 0; i < 6; i++) {
    const n = hexAcross(2, 1, i, 40), a = hexCorner(hexCenter(2, 1, 40), i, 40);
    const corners = [0, 1, 2, 3, 4, 5].map((j) => hexCorner(hexCenter(n.q, n.r, 40), j, 40));
    assert.ok(corners.some((p) => Math.hypot(p.x - a.x, p.y - a.y) < 1e-6), `edge ${i}`);
    assert.ok(!(n.q === 2 && n.r === 1));
  }
  const z = zoneHexes([{ x: 1, y: 1, label: "snow_covered" }, { x: 2, y: 3, label: "likely_black_ice" },
    { x: 400, y: 400, label: "unknown" }, { x: 200, y: 0, label: "rough_ice" }], 40);
  assert.equal(z.get("0,0").label, "likely_black_ice");
  assert.equal(z.size, 2); // the unknown-only hexagon makes no zone
});
