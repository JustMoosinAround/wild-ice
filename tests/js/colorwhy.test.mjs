import { test } from "node:test";
import assert from "node:assert/strict";
import { runDates, seasonBands, seasonList, todayWhy } from "../../site/colorwhy.js";

// Portage Lake's season from the daily label files (Oct 27 to Dec 31, 2026), plus Jan 1 with reasons.
const SEASON = [
  { from: "2026-10-27", to: "2026-11-22", label: "open_water", why: [] },
  { from: "2026-11-23", to: "2026-11-23", label: "freezing", why: [] },
  { from: "2026-11-24", to: "2026-11-25", label: "unknown", why: [] },
  { from: "2026-11-26", to: "2026-12-18", label: "open_water", why: [] },
  { from: "2026-12-19", to: "2026-12-19", label: "freezing", why: [] },
  { from: "2026-12-20", to: "2027-01-01", label: "unknown", why: ["The ice model has 2+ in of ice, so it's probably thick enough."] },
];
const TODAY = "2027-01-01";

test("bands cover the season end to end, in order", () => {
  const b = seasonBands(SEASON, TODAY);
  assert.equal(b.length, 6);
  assert.deepEqual(b.map((x) => x.days), [27, 1, 2, 23, 1, 13]);
  assert.ok(Math.abs(b.reduce((t, x) => t + x.frac, 0) - 1) < 1e-9);
  assert.equal(b[5].current, true);
  assert.equal(b[0].current, false);
});

test("a missed daily run doesn't leave a hole; a stale run isn't current", () => {
  const b = seasonBands([{ from: "2026-12-01", to: "2026-12-02", label: "unknown", why: [] },
    { from: "2026-12-05", to: "2026-12-05", label: "snow_covered", why: [] }], "2026-12-07");
  assert.deepEqual(b.map((x) => x.days), [4, 3]);
  assert.equal(b[1].current, false);
});

test("dates read as a person would say them", () => {
  assert.equal(runDates(SEASON[5], TODAY), "Dec 20 to today");
  assert.equal(runDates(SEASON[2], TODAY), "Nov 24 to 25");
  assert.equal(runDates(SEASON[1], TODAY), "Nov 23");
  assert.equal(runDates(SEASON[0], TODAY), "Oct 27 to Nov 22");
  assert.equal(runDates({ from: TODAY, to: TODAY }, TODAY), "Today");
});

test("today's reasons only when the newest run reaches today", () => {
  assert.deepEqual(todayWhy(SEASON, TODAY), SEASON[5].why);
  assert.deepEqual(todayWhy(SEASON, "2027-01-02"), []);
  assert.deepEqual(todayWhy(undefined, TODAY), []);
});

test("the list is newest first and skips broken entries", () => {
  const list = seasonList([...SEASON, { from: "x" }, null], TODAY);
  assert.equal(list[0].dates, "Dec 20 to today");
  assert.equal(list.at(-1).label, "open_water");
  assert.equal(list.length, 6);
});
