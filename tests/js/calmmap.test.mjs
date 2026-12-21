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

test("zones: best condition once 2 lakes are known, lakes placed by outline, names wrapped", async () => {
  const { zoneLabel, zoneLakes, inZone, nameLines } = await import("../../site/calmmap.js");
  assert.deepEqual(nameLines("Portage"), ["Portage"]);
  assert.deepEqual(nameLines("Anchorage Hillside / Eagle River"), ["Anchorage Hillside", "/ Eagle River"]);
  assert.deepEqual(nameLines("Western Copper Valley"), ["Western", "Copper Valley"]);
  assert.deepEqual(nameLines("Southern Susitna Valley"), ["Southern", "Susitna Valley"]);
  assert.equal(zoneLabel(["snow_covered", "likely_black_ice", "unknown"]), "likely_black_ice");
  assert.equal(zoneLabel(["likely_black_ice", "unknown", "unknown"]), null); // one known lake is not a zone
  assert.equal(zoneLabel(["snow_covered", "snow_covered"]), "snow_covered");
  const square = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]];
  const donut = { type: "Polygon", coordinates: [square(0, 0, 10), square(4, 4, 2)] };
  assert.ok(inZone(1, 1, donut));
  assert.ok(!inZone(5, 5, donut)); // in the hole
  assert.ok(inZone(21, 1, { type: "MultiPolygon", coordinates: [[square(0, 0, 1)], [square(20, 0, 2)]] }));
  const got = zoneLakes([{ properties: { id: "AKZ1" }, geometry: donut }],
    [{ id: "a", lon: 1, lat: 1 }, { id: "b", lon: 5, lat: 5 }, { id: "c", lon: 50, lat: 1 }]);
  assert.deepEqual(got.get("AKZ1"), ["a"]);
});

test("popularLakes: reported first (newest), then photos, then the biggest named lakes", async () => {
  const { popularLakes } = await import("../../site/calmmap.js");
  const got = popularLakes([
    { id: "big", name: "Big Lake", acres: 3000 },
    { id: "none", name: null, acres: 9000, reportDay: "2026-12-10" }, // unnamed: never listed
    { id: "photo", name: "Portage Lake", acres: 1200, photo: "x" },
    { id: "old", name: "Twentymile River", acres: 300, reportDay: "2026-11-02" },
    { id: "new", name: "Twentymile Marsh", acres: 1100, reportDay: "2026-11-26" },
    { id: "small", name: "Pond", acres: 2 },
  ], 4);
  assert.deepEqual(got.map((l) => l.id), ["new", "old", "photo", "big"]);
});

test("crowdGroups: pins a finger can't tell apart share a group; the first one leads", async () => {
  const { crowdGroups } = await import("../../site/calmmap.js");
  const pts = [{ id: "a", x: 100, y: 100 }, { id: "b", x: 110, y: 105 }, { id: "c", x: 300, y: 300 }, { id: "d", x: 130, y: 100 }];
  assert.deepEqual(crowdGroups(pts), [["a", "b", "d"], ["c"]]);
  assert.deepEqual(crowdGroups(pts, 5), [["a"], ["b"], ["c"], ["d"]]);
  assert.deepEqual(crowdGroups([]), []);
});
