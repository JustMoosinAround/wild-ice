import { test } from "node:test";
import assert from "node:assert/strict";
import { nextClearPass, nextPasses, passLines, passText } from "../../site/passes.js";

const NOW = new Date("2026-12-10T20:00:00Z");
const PASSES = [["s1", "2026-12-10T16:12+00:00", null], ["s2", "2026-12-11T21:10+00:00", 85],
  ["s1", "2026-12-13T16:12+00:00", 40], ["s2", "2026-12-14T21:20+00:00", 12.4], ["ls", "2026-12-15T21:30+00:00", null],
  ["xx", "2026-12-12T21:00+00:00"], "junk", ["s2", "not a date"]];

test("nextPasses keeps the soonest future pass per satellite, photos first", () => {
  assert.deepEqual(nextPasses(PASSES, NOW).map((p) => [p.sensor, p.time.toISOString(), p.cloud]), [
    ["s2", "2026-12-11T21:10:00.000Z", 85], ["ls", "2026-12-15T21:30:00.000Z", null],
    ["s1", "2026-12-13T16:12:00.000Z", null]]); // radar sees through cloud: no figure
});

test("passText is Alaska time, with the cloud forecast when there is one", () => {
  assert.equal(passText({ sensor: "s2", time: new Date("2026-12-11T21:10:00Z"), cloud: 85 }),
    "Sentinel-2 Fri, Dec 11, about 12 pm, 85% cloud");
  assert.equal(passText({ sensor: "ls", time: new Date("2026-12-11T21:10:00Z"), cloud: null }),
    "Landsat Fri, Dec 11, about 12 pm");
});

test("nextClearPass finds the soonest photo pass forecast clear", () => {
  const p = nextClearPass(PASSES, NOW);
  assert.equal(p.sensor, "s2");
  assert.equal(p.cloud, 12);
  assert.equal(nextClearPass([["s2", "2026-12-11T21:10+00:00", 85]], NOW), null);
});

test("passLines: passes, then the clear one or why there's none", () => {
  const lines = passLines(PASSES, NOW);
  assert.match(lines[0], /^Next satellite passes: Sentinel-2 .* · Landsat .* · Radar /);
  assert.equal(lines[1], "Next clear photo pass: Mon, Dec 14, about 12 pm (Sentinel-2, 12% cloud)");
  assert.equal(passLines([["s2", "2026-12-11T21:10+00:00", 85]], NOW)[1],
    "No clear photo pass in the cloud forecast yet.");
  assert.equal(passLines([["s2", "2026-12-11T21:10+00:00"]], NOW).length, 1); // no forecast: no verdict
  assert.deepEqual(passLines([], NOW), []);
  assert.deepEqual(passLines(undefined, NOW), []);
  assert.deepEqual(passLines([["s2", "2026-12-01T21:10+00:00", 5]], NOW), []);
});
