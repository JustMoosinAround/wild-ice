import { test } from "node:test";
import assert from "node:assert/strict";
import { addPrivate, landKinds } from "../../site/private.js";
import { evidenceLine, inLakes } from "../../site/explore.js";

test("a private lake leaves the map but keeps an entry for its page", () => {
  const status = { lakes: { w1: { name: "Old", label: "likely_black_ice" }, w2: { name: "Open", label: "likely_black_ice" } } };
  const features = ["w1", "w2"].map((id) => ({ properties: { id } }));
  const left = addPrivate(status, features, [{ id: "w1", name: "Wallace Lake", acres: 58, lat: 61.5, lon: -149.5 }]);
  assert.deepEqual(left.map((f) => f.properties.id), ["w2"]);
  assert.equal(status.lakes.w1.name, "Wallace Lake");
  assert.equal(status.lakes.w1.private, true);
  assert.deepEqual(inLakes(status.lakes).map((d) => d.id), ["w2"]); // never in "In now"
  assert.equal(evidenceLine(status.lakes.w1, "2026-12-21").text, "No public access");
});

test("no private list (offline, not published yet): the map is unchanged", () => {
  const features = [{ properties: { id: "w2" } }];
  assert.equal(addPrivate({ lakes: {} }, features, null), features);
});

test("the legend lists only the owners at this lake", () => {
  assert.deepEqual(landKinds([["public", {}], ["private", {}], ["private", {}]]), ["private", "public"]);
});
