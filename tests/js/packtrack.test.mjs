import { test } from "node:test";
import assert from "node:assert/strict";
import { packTrack, PRIVATE_END_M } from "../../site/track.js";

const lake = { type: "Polygon", coordinates: [[[-150, 61], [-149.99, 61], [-149.99, 61.01], [-150, 61.01], [-150, 61]]] };
const M_PER_DEG_LON = 111320 * Math.cos(61.005 * Math.PI / 180);

test("packTrack marks the on-ice runs and keeps the approach past the private ends", () => {
  // walk in from ~1.1 km west (off the lake), skate across, walk ~1.1 km out east
  const pts = [];
  for (let i = 0; i < 80; i++) pts.push({ lat: 61.005, lon: -150.02 + i * 0.0005, t: 1e12 + i * 1000 });
  const { pts: kept, ice } = packTrack(pts, lake);
  // the first and last 400 m (off the lake) never leave the phone
  const fromStart = (kept[0][1] - pts[0].lon) * M_PER_DEG_LON;
  const fromEnd = (pts[79].lon - kept[kept.length - 1][1]) * M_PER_DEG_LON;
  assert.ok(fromStart >= PRIVATE_END_M && fromStart < PRIVATE_END_M + 40, `start trimmed ${fromStart}`);
  assert.ok(fromEnd >= PRIVATE_END_M && fromEnd < PRIVATE_END_M + 40, `end trimmed ${fromEnd}`);
  // the rest of the approach stays, and the on-ice run is marked
  assert.ok(kept[0][1] < -150);
  assert.equal(ice.length, 1);
  const [a, b] = ice[0];
  assert.ok(kept[a][1] > -150.002 && kept[b][1] < -149.988);
  assert.ok(kept[a - 1][1] < -150 && kept[b + 1][1] > -149.99);
});

test("a track that starts on the ice keeps all of its ice", () => {
  const pts = Array.from({ length: 30 }, (_, i) => ({ lat: 61.005, lon: -149.999 + i * 0.0003, t: i * 1000 }));
  const r = packTrack(pts, lake);
  assert.equal(r.pts.length, 30);
});

test("packTrack thins long tracks and has no runs without a polygon", () => {
  const pts = Array.from({ length: 5000 }, (_, i) => ({ lat: 61 + (i % 100) * 0.0002, lon: -150, t: i * 1000 }));
  pts.unshift({ lat: 60.99, lon: -150, t: -1000 }); pts.push({ lat: 60.99, lon: -150.01, t: 5e6 });
  const r = packTrack(pts, null);
  assert.ok(r.pts.length <= 2000 && r.pts.length > 100);
  assert.deepEqual(r.ice, []);
});

test("a short track off any lake near where it started sends no track at all", () => {
  const pts = Array.from({ length: 50 }, (_, i) => ({ lat: 61, lon: -150 + (i % 10) * 0.0005, t: i * 1000 }));
  assert.equal(packTrack(pts, null), null);
});
