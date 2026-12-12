import { test } from "node:test";
import assert from "node:assert/strict";
import { gridPoints, routeTargets, namedLinks, routePieces, driveShade, colorFor, bandStep } from "../../site/driveshade.js";

const here = { lat: 61.22, lon: -149.9 }; // Anchorage
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test("the grid is centered on you and grows with the trip", () => {
  const a = gridPoints(here, 30, 3), b = gridPoints(here, 180, 3);
  assert.equal(a.length, 9);
  assert.ok(Math.abs(a[4].lat - here.lat) < 1e-9 && Math.abs(a[4].lon - here.lon) < 1e-9);
  assert.ok(b[0].lat < a[0].lat);
});

test("one route target per direction, the farthest still inside the trip", () => {
  const s = [{ lat: 61.5, lon: -149.9, min: 30 }, { lat: 61.8, lon: -149.9, min: 50 }, { lat: 62.5, lon: -149.9, min: 200 },
    { lat: 60.9, lon: -149.9, min: 40 }];
  const t = routeTargets(here, s, 60, 4);
  assert.deepEqual(t.map((x) => x.lat).sort(), [60.9, 61.8]);
});

test("grid points on the same named road are joined; different roads or odd times are not", () => {
  const s = [{ lat: 61.3, lon: -149.5, min: 20, name: "Glenn Highway" }, { lat: 61.4, lon: -149.4, min: 28, name: "Glenn Highway" },
    { lat: 61.41, lon: -149.41, min: 90, name: "Glenn Highway" }, { lat: 61.31, lon: -149.51, min: 21, name: "" }];
  const l = namedLinks(s, 10);
  assert.equal(l.length, 1);
  assert.deepEqual(l[0].slice(2, 3).concat(l[0].slice(5)), [20, 28]);
});

test("route pieces carry minutes along and stop past the trip", () => {
  const route = { geometry: { coordinates: [[0, 0], [0, 1], [0, 2], [0, 3]] }, legs: [{ annotation: { duration: [600, 600, 3600] } }] };
  const p = routePieces(route, 15);
  assert.deepEqual(p.map((x) => [x[2], x[5]]), [[0, 10], [10, 20]]);
});

test("asks the router, keeps reachable road points, caches by trip length", async () => {
  const urls = [];
  const fetchFn = async (u) => {
    urls.push(u);
    if (u.includes("/route/")) return { ok: true, json: async () => ({ code: "Ok", routes: [{ geometry: { coordinates: [[-149.9, 61.22], [-149.8, 61.3]] }, legs: [{ annotation: { duration: [300] } }] }] }) };
    const n = u.split("?")[0].split(";").length;
    return { ok: true, json: async () => ({ code: "Ok", durations: [Array.from({ length: n }, (_, i) => (i % 2 ? 600 : null))],
      destinations: Array.from({ length: n }, () => ({ location: [-149.5, 61.3], name: "" })) }) };
  };
  const store = mem();
  const a = await driveShade(here, 30, { fetchFn, store, wait: 0 });
  assert.ok(a.pts.length > 0 && a.pts.every((p) => p[2] === 10));
  assert.ok(a.segs.length > 0);
  const n = urls.length;
  await driveShade(here, 30, { fetchFn, store, wait: 0 });
  assert.equal(urls.length, n); // from the cache
  await driveShade(here, 60, { fetchFn, store, wait: 0 });
  assert.ok(urls.length > n); // a longer trip needs a wider grid
});

test("bands: cool near, hot far, steps sized to the trip", () => {
  assert.equal(bandStep(30), 10); assert.equal(bandStep(120), 15); assert.equal(bandStep(180), 30);
  assert.notDeepEqual(colorFor(0, 60), colorFor(59, 60));
  assert.deepEqual(colorFor(1, 60), colorFor(9, 60));
});

test("the gap pass picks the farthest reachable place no route has covered", async () => {
  const { nextGap } = await import("../../site/driveshade.js");
  const s = [{ lat: 61.5, lon: -149.9, min: 30 }, { lat: 61.8, lon: -149.9, min: 50 }, { lat: 61.9, lon: -149.9, min: 200 }];
  assert.equal(nextGap(here, s, [], 60, 3).lat, 61.8);
  assert.equal(nextGap(here, s, [[61.8, -149.9]], 60, 3).lat, 61.5);
  assert.equal(nextGap(here, s, [[61.8, -149.9], [61.5, -149.9]], 60, 3), null);
});

test("the shading reaches 3 hours in half-hour bands, with plain legend rows", async () => {
  const { SHADE_MAX, bandLabel } = await import("../../site/driveshade.js");
  assert.equal(SHADE_MAX, 180);
  const step = bandStep(SHADE_MAX), rows = [];
  for (let m = 0; m < SHADE_MAX; m += step) rows.push(bandLabel(m, Math.min(SHADE_MAX, m + step)));
  assert.deepEqual(rows, ["0 to 30 min", "30 min to 1 hr", "1 to 1.5 hr", "1.5 to 2 hr", "2 to 2.5 hr", "2.5 to 3 hr"]);
  assert.equal(bandLabel(0, 10), "0 to 10 min");
  assert.equal(bandLabel(45, 60), "45 min to 1 hr");
});
