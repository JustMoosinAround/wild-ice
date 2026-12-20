import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchRows, parseMuniPage } from "../../site/muni.js";

const data = JSON.parse(readFileSync(new URL("../../site/data/maintained.geojson", import.meta.url), "utf8"));
const page = readFileSync(new URL("../fixtures/muni-2026-12-18.txt", import.meta.url), "utf8");

function meters(coords) {
  let s = 0;
  for (let i = 1; i < coords.length; i++) {
    const [x1, y1] = coords[i - 1], [x2, y2] = coords[i];
    const k = 111320 * Math.cos((y1 * Math.PI) / 180);
    s += Math.hypot((x2 - x1) * k, (y2 - y1) * 110540);
  }
  return s;
}

test("every maintained place has a report-ready id; Muni places sit in Anchorage, the rest say who keeps them", () => {
  for (const f of data.features) {
    const p = f.properties;
    assert.match(p.id, /^a-[a-z0-9-]{1,40}$/);
    const pts = f.geometry.type === "Point" ? [f.geometry.coordinates] : f.geometry.coordinates;
    if (p.muni_names.length) {
      for (const [lon, lat] of pts) assert.ok(lat > 61.0 && lat < 61.35 && lon > -150.1 && lon < -149.6, p.id);
    } else {
      assert.ok(p.by, p.id);
      for (const [lon, lat] of pts) assert.ok(lat > 54 && lat < 72 && lon > -170 && lon < -129, p.id);
    }
  }
});

test("the forest trail is a loop of a few hundred meters", () => {
  const t = data.features.find((f) => f.properties.id === "a-centennial-forest-trail");
  assert.equal(t.geometry.type, "LineString");
  const m = meters(t.geometry.coordinates);
  assert.ok(m > 300 && m < 800, `${m} m`);
  assert.equal(t.properties.pilot, true);
});

test("every row on the Dec 18 Muni page matches a place", () => {
  const places = [...data.features.map((f) => f.properties),
    ...Object.entries(data.lake_links).map(([id, muni_names]) => ({ id, muni_names }))];
  const m = matchRows(parseMuniPage(page), places);
  assert.deepEqual(m.unmatched, []);
  assert.equal(m.matched.length, 10);
});
