import { test } from "node:test";
import assert from "node:assert/strict";
import { nextPasses, passLine, passText } from "../../site/passes.js";

const NOW = new Date("2026-12-10T20:00:00Z");
const PASSES = [["s1", "2026-12-10T16:12+00:00"], ["s2", "2026-12-11T21:10+00:00"],
  ["s1", "2026-12-13T16:12+00:00"], ["s2", "2026-12-14T21:20+00:00"], ["ls", "2026-12-15T21:30+00:00"],
  ["xx", "2026-12-12T21:00+00:00"], "junk", ["s2", "not a date"]];

test("nextPasses keeps the soonest future pass per satellite, photos first", () => {
  assert.deepEqual(nextPasses(PASSES, NOW).map((p) => [p.sensor, p.time.toISOString()]), [
    ["s2", "2026-12-11T21:10:00.000Z"], ["ls", "2026-12-15T21:30:00.000Z"], ["s1", "2026-12-13T16:12:00.000Z"]]);
});

test("passText is Alaska time", () => {
  assert.equal(passText({ sensor: "s2", time: new Date("2026-12-11T21:10:00Z") }), "Sentinel-2 Fri, Dec 11, about 12 pm");
});

test("passLine joins, and is empty with nothing ahead", () => {
  assert.match(passLine(PASSES, NOW), /^Next satellite passes: Sentinel-2 .* · Landsat .* · Radar /);
  assert.equal(passLine([], NOW), "");
  assert.equal(passLine(undefined, NOW), "");
  assert.equal(passLine([["s2", "2026-12-01T21:10+00:00"]], NOW), "");
});
