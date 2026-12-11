import { test } from "node:test";
import assert from "node:assert/strict";
import { averageSites, buildStory, readToForm } from "../../site/paperpage.js";

const GOOD = { page: "lake_visit_v2", date: "2026-12-01", time: "14:30", lake: "Mirror Lake",
  condition: "skated", grade: "B+", stage: "full", wind: 1, air_f: 18, surface: ["glassy"],
  sites: [{ clear_in: 4.5, white_in: 1, snow_in: 0.5, slush: false }],
  estimate: {},
  water_f: null, shore_snow_in: 2, rough_cause: "", since_last: "", notes: "Glassy by the island", unsure: [] };
const LAKES = { w1: { name: "Mirror Lake", area_acres: 65 }, w2: { name: "Mirror Lake", area_acres: 51 },
  w3: { name: "Eagle Lake", area_acres: 18 } };
const TODAY = "2026-12-04";

test("readToForm maps a good read", () => {
  const f = readToForm(GOOD, LAKES, TODAY);
  assert.deepEqual(f.lakeChoices.map((c) => c.id), ["w1", "w2"]);
  assert.equal(f.lakeChoices[0].name, "Mirror Lake");
  assert.equal(f.lakeQuery, "Mirror Lake");
  assert.equal(f.day, "2026-12-01");
  assert.equal(f.rating, "skated");
  assert.equal(f.grade, "B+");
  assert.deepEqual(f.measures, { stage: "full", ice_in: 4.5, white_in: 1, snow_in: 0.5, water_f: null });
  assert.equal(f.notPage, false);
  assert.equal(f.unsure.size, 0);
});

test("averages the sites", () => {
  assert.equal(averageSites([{ clear_in: 4 }, { clear_in: 5 }, { clear_in: null }], "clear_in"), 4.5);
  assert.equal(averageSites([{ clear_in: 1 }, { clear_in: 2 }, { clear_in: 2 }], "clear_in"), 1.7);
  assert.equal(averageSites([{ clear_in: null }], "clear_in"), null);
  assert.equal(averageSites([], "clear_in"), null);
  const f = readToForm({ ...GOOD,
    sites: [{ clear_in: 4, white_in: 1, snow_in: null }, { clear_in: 5, white_in: 2, snow_in: null }] }, LAKES, TODAY);
  assert.deepEqual(f.measures, { stage: "full", ice_in: 4.5, white_in: 1.5, snow_in: null, water_f: null });
});

test("grade only with skated or rough", () => {
  assert.equal(readToForm({ ...GOOD, condition: "water" }, LAKES, TODAY).grade, null);
  assert.equal(readToForm({ ...GOOD, condition: "rough" }, LAKES, TODAY).grade, "B+");
});

test("bad or future or too-old dates fall back to today, marked unsure", () => {
  for (const date of ["2026-13-40", "2027-01-01", "2010-01-01", null]) {
    const f = readToForm({ ...GOOD, date }, LAKES, TODAY);
    assert.equal(f.day, TODAY, String(date));
    assert.ok(f.unsure.has("date"), String(date));
  }
});

test("a lake name with a stray word still finds the lake", () => {
  assert.deepEqual(readToForm({ ...GOOD, lake: "Eagle lake" }, LAKES, TODAY).lakeChoices.map((c) => c.id), ["w3"]);
  assert.deepEqual(readToForm({ ...GOOD, lake: "Eagle Pond" }, LAKES, TODAY).lakeChoices.map((c) => c.id), ["w3"]);
});

test("no lake match gives no choices", () => {
  const f = readToForm({ ...GOOD, lake: "Zzz Pond" }, LAKES, TODAY);
  assert.deepEqual(f.lakeChoices, []);
  assert.ok(f.unsure.has("lake"));
});

test("not a lake-visit page", () => {
  assert.ok(readToForm({ ...GOOD, page: "unknown" }, LAKES, TODAY).notPage);
});

test("null read (failed) gives an empty form for today", () => {
  const f = readToForm(null, LAKES, TODAY);
  assert.equal(f.day, TODAY);
  assert.equal(f.rating, null);
  assert.equal(f.grade, null);
  assert.deepEqual(f.lakeChoices, []);
  assert.equal(f.story, "");
  assert.equal(f.notPage, false);
});

test("the model's unsure list carries over", () => {
  assert.ok(readToForm({ ...GOOD, unsure: ["grade", "sites.0.clear_in"] }, LAKES, TODAY).unsure.has("grade"));
});

test("buildStory joins the rest in order", () => {
  assert.equal(buildStory({ ...GOOD, rough_cause: "wind ridges", since_last: "thaw Tuesday" }),
    "Surface: glassy. Wind 1, air 18°F. Snow on shore 2 in. Rough because: wind ridges. Since last visit: thaw Tuesday. Glassy by the island");
});

test("buildStory adds total ice and the estimate", () => {
  assert.equal(buildStory({ ...GOOD, surface: [], wind: null, air_f: null, shore_snow_in: null, notes: "",
    sites: [{ total_in: 7 }, { total_in: 8 }], estimate: { total_in: 8, clear_in: 4 } }),
    "Total ice 7.5 in. Estimated: total 8 in, clear 4 in.");
});

test("buildStory skips blanks", () => {
  assert.equal(buildStory({ ...GOOD, surface: [], wind: null, shore_snow_in: null, notes: "" }), "Air 18°F.");
  assert.equal(buildStory({ ...GOOD, surface: ["glassy", "cracks"], air_f: null, shore_snow_in: null, notes: "" }),
    "Surface: glassy, cracks. Wind 1.");
  assert.equal(buildStory(null), "");
});

test("buildStory is cut to 1000 characters", () => {
  assert.equal(buildStory({ ...GOOD, notes: "x".repeat(2000) }).length, 1000);
});

test("a lake line naming two lakes offers both", () => {
  const lakes = { ...LAKES, w4: { name: "Little Campbell Lake", area_acres: 30 }, w5: { name: "Bergan Lake", area_acres: 12 } };
  const ids = (lake) => readToForm({ ...GOOD, lake }, lakes, TODAY).lakeChoices.map((c) => c.id);
  assert.deepEqual(ids("Bergan / Little Campbell"), ["w5", "w4"]);
  assert.deepEqual(ids("Bergan, Eagle Lake"), ["w5", "w3"]);
  assert.deepEqual(ids("Zzz / Eagle"), ["w3"]);
});
