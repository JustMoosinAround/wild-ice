import { test } from "node:test";
import assert from "node:assert/strict";
import { packTrack } from "../../site/track.js";

const lake = { type: "Polygon", coordinates: [[[-150, 61], [-149.99, 61], [-149.99, 61.01], [-150, 61.01], [-150, 61]]] };

test("packTrack keeps the whole track and marks the on-ice runs", () => {
  // walk in from the west (off the lake), skate, walk out
  const pts = [];
  for (let i = 0; i < 40; i++) pts.push({ lat: 61.005, lon: -150.01 + i * 0.0006, t: 1e12 + i * 1000 });
  const { pts: kept, ice } = packTrack(pts, lake);
  assert.equal(kept.length, 40);
  assert.deepEqual(kept[0], [61.005, -150.01, 1e9]);
  assert.equal(ice.length, 1);
  const [a, b] = ice[0];
  // on the lake, give or take the few metres of shore slack
  assert.ok(kept[a][1] > -150.002 && kept[b][1] < -149.988);
  assert.ok(kept[a - 1][1] < -150 && kept[b + 1][1] > -149.99);
});

test("packTrack thins long tracks and has no runs without a polygon", () => {
  const pts = Array.from({ length: 5000 }, (_, i) => ({ lat: 61, lon: -150, t: i * 1000 }));
  const r = packTrack(pts, null);
  assert.ok(r.pts.length <= 2000);
  assert.deepEqual(r.ice, []);
});
