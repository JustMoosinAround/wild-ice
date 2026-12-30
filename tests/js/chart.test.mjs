import { test } from "node:test";
import assert from "node:assert/strict";
import { chartMarkers } from "../../site/chart.js";

test("graph markers: clear images and reports, colored by what was seen", () => {
  const m = chartMarkers([
    { day: "2026-11-21", kind: "report", text: "Skated (B+)" },
    { day: "2026-11-20", kind: "image", text: "Crack network seen" },
    { day: "2026-11-18", kind: "snow", text: "8 cm new snow at Willow" },
    { day: "2026-11-12", kind: "image", text: "White (snow) on image" },
    { day: "2026-11-10", kind: "reset", text: "Froze up" },
  ]);
  assert.deepEqual(m.map((x) => [x.day, x.cls]), [
    ["2026-11-21", "mk-report"], ["2026-11-20", "mk-crack"], ["2026-11-12", "mk-white"], ["2026-11-10", "mk-reset"]]);
  assert.equal(m[0].text, "Skated (B+)");
  assert.deepEqual(chartMarkers(undefined), []);
});

test("graph shows US units: °C to °F and cm to inches, one decimal", async () => {
  const { toUS } = await import("../../site/chart.js");
  const s = toUS({ day: ["2026-12-01"], t_min: [-10], t_max: [0], t_mean: [-5], water_c: [0], ice_cm: [10.16], snow_cm: [2.54] });
  assert.deepEqual([s.t_min[0], s.t_max[0], s.t_mean[0], s.water_c[0], s.ice_cm[0], s.snow_cm[0]], [14, 32, 23, 32, 4, 1]);
  assert.deepEqual(s.day, ["2026-12-01"]);
});

test("a tap near a graph marker opens that marker's day, otherwise the nearest day", async () => {
  const { nearestDay } = await import("../../site/chart.js");
  const x = (i) => 10 * i; // day i at x = 10 i
  assert.equal(nearestDay(41, 30, x), 4);
  assert.equal(nearestDay(41, 30, x, [6], 22), 6); // marker 19 units away: within reach
  assert.equal(nearestDay(41, 30, x, [9], 22), 4); // marker 49 units away: too far
  assert.equal(nearestDay(41, 30, x, [2, 5], 22), 5); // the closer marker wins
  assert.equal(nearestDay(-50, 30, x), 0);
  assert.equal(nearestDay(9999, 30, x), 29);
});
