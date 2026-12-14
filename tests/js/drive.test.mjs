import { test } from "node:test";
import assert from "node:assert/strict";
import { batches, driveMinutes, originKey } from "../../site/drive.js";

const here = { lat: 61.2181, lon: -149.9003 }; // Anchorage
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test("only lakes within reach are routed, in request-sized groups", () => {
  const lakes = Array.from({ length: 600 }, (_, i) => ({ id: `w${i}`, lat: 61.3, lon: -149.5 }));
  lakes.push({ id: "far", lat: 64.5, lon: -165.4 }); // Nome: no road, and far past 5 hours
  const g = batches(here, lakes);
  assert.deepEqual(g.map((x) => x.length), [250, 250, 100]);
  assert.ok(!g.flat().some((p) => p.id === "far"));
});

test("asks the router with a rounded origin, keeps minutes, skips unroutable lakes, caches", async () => {
  const urls = [];
  const fetchFn = async (u) => { urls.push(u); return { ok: true, json: async () => ({ code: "Ok", durations: [[0, 1800, null]] }) }; };
  const lakes = [{ id: "a", lat: 61.3, lon: -149.5 }, { id: "b", lat: 61.31, lon: -149.51 }];
  const store = mem();
  assert.deepEqual(await driveMinutes(here, lakes, { fetchFn, store, wait: 0 }), { a: 30 });
  assert.ok(urls[0].includes("/driving/-149.9,61.22;"));
  assert.deepEqual(await driveMinutes({ lat: 61.2201, lon: -149.9049 }, lakes, { fetchFn, store, wait: 0 }), { a: 30 });
  assert.equal(urls.length, 1); // same ~1 km square: from the cache
  assert.equal(originKey(here), "61.22,-149.9");
});

test("a router failure is an error, not a map with every lake out of reach", async () => {
  const fetchFn = async () => ({ ok: false, status: 429 });
  await assert.rejects(driveMinutes(here, [{ id: "a", lat: 61.3, lon: -149.5 }], { fetchFn, store: mem(), wait: 0 }));
});
