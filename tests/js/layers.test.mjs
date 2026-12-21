import { test } from "node:test";
import assert from "node:assert/strict";
import { illumination, metersPerPixel, slopeAspect, slopeColor, sunPosition, terrariumElevation } from "../../site/layers.js";

test("terrarium decoding", () => {
  assert.equal(terrariumElevation(128, 0, 0), 0);
  assert.equal(terrariumElevation(128, 100, 128), 100.5);
});

test("slope and aspect from a 3x3 window", () => {
  const cell = 10;
  // rises 10 m per 10 m to the east: 45 degrees, facing west (downhill to the west)
  const r = slopeAspect(0, 10, 20, 0, 20, 0, 10, 20, cell);
  assert.ok(Math.abs(r.slope - 45) < 0.01);
  assert.ok(Math.abs(r.aspect - 1.5 * Math.PI) < 0.01);
  assert.equal(slopeAspect(5, 5, 5, 5, 5, 5, 5, 5, cell).slope, 0);
});

test("avalanche bands", () => {
  assert.equal(slopeColor(20), null);
  assert.deepEqual(slopeColor(28), [242, 230, 80]);
  assert.deepEqual(slopeColor(37), [225, 50, 30]);
  assert.deepEqual(slopeColor(60), [30, 30, 30]);
});

test("sun over Anchorage", () => {
  // winter solstice, local solar noon (~22:10 UTC): low in the south, about 5 degrees up
  const noon = sunPosition(new Date("2026-12-21T22:10:00Z"), 61.2, -149.9);
  assert.ok(Math.abs(noon.altitude * 180 / Math.PI - 5.3) < 1, `alt ${noon.altitude * 180 / Math.PI}`);
  assert.ok(Math.abs(noon.azimuth * 180 / Math.PI - 180) < 5, `az ${noon.azimuth * 180 / Math.PI}`);
  // midnight: below the horizon, so nothing is lit
  const night = sunPosition(new Date("2026-12-21T10:00:00Z"), 61.2, -149.9);
  assert.ok(night.altitude < 0);
  assert.equal(illumination(10, 0, night), 0);
  // a south-facing slope gets more of a low winter sun than a north-facing one
  assert.ok(illumination(30, Math.PI, noon) > illumination(30, 0, noon));
});

test("pixel size", () => {
  assert.ok(Math.abs(metersPerPixel(0, 0) - 156543) < 1);
  assert.ok(Math.abs(metersPerPixel(61.2, 12) - 18.4) < 0.2);
});

test("no base map uses OpenStreetMap's own tile servers (their policy bars app traffic)", async () => {
  const { BASES, previewTile } = await import("../../site/layers.js");
  for (const b of BASES) {
    assert.ok(!/tile\.openstreetmap\.org/.test(b.url), b.id);
    assert.ok(!/[{}]/.test(previewTile(b)), `${b.id} preview has no placeholders left`);
  }
});
