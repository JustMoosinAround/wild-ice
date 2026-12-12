import { test } from "node:test";
import assert from "node:assert/strict";
import { badges, dropStaleSnow, snowSoon } from "../../site/explore.js";

const lake = (label, cm) => ({ id: "a", name: "A Lake", label, snow_soon_cm: cm,
  hazards: [{ label: "Snow coming", text: "x" }, { label: "Pressure ridges", text: "y" }] });

test("snow coming shows on ice, not on open water or ice already under snow", () => {
  assert.equal(snowSoon(lake("likely_black_ice", 3.2)), 3.2);
  assert.equal(snowSoon(lake("freezing", 2)), 2);
  assert.equal(snowSoon(lake("open_water", 5)), 0);
  assert.equal(snowSoon(lake("snow_covered", 5)), 0);
  assert.equal(snowSoon({ id: "b", label: "rough_ice" }), 0);
  assert.ok(badges(lake("rough_ice", 4), {}, {}).includes("Snow coming"));
  assert.ok(!badges({ id: "b", label: "rough_ice" }, {}, {}).includes("Snow coming"));
});

test("a forecast older than its 48 hours is dropped, warnings and chips both", () => {
  const at = "2026-12-12T17:20+00:00", t0 = Date.parse(at);
  const fresh = dropStaleSnow({ snow_soon_at: at, snow_soon_hours: 48, lakes: { a: lake("likely_black_ice", 3) } }, t0 + 47 * 3600000);
  assert.equal(fresh.lakes.a.snow_soon_cm, 3);
  const old = dropStaleSnow({ snow_soon_at: at, snow_soon_hours: 48, lakes: { a: lake("likely_black_ice", 3) } }, t0 + 49 * 3600000);
  assert.equal(snowSoon(old.lakes.a), 0);
  assert.deepEqual(old.lakes.a.hazards.map((h) => h.label), ["Pressure ridges"]);
  const none = dropStaleSnow({ lakes: { a: lake("likely_black_ice", 3) } }, t0); // no forecast time: don't trust it
  assert.equal(snowSoon(none.lakes.a), 0);
});
