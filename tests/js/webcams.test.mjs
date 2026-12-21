import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { WEBCAMS, webcamsFor } from "../../site/webcams.js";

test("Portage Lake links to the FAA site and says which views show the lake", () => {
  const [cam] = webcamsFor("r21378422");
  assert.equal(cam.name, "Portage Glacier (FAA)");
  assert.match(cam.url, /^https:\/\/weathercams\.faa\.gov\/.*cameraSite\/40\//);
  assert.match(cam.note, /East or South/);
});

test("a lake with no camera gets an empty list", () => {
  for (const id of ["w1", undefined, "constructor"]) assert.deepEqual(webcamsFor(id), []);
});

test("every entry is a secure link with a name and a note, for a lake on the map", () => {
  const points = new URL("../../site/data/lakes.points.json", import.meta.url);
  const ids = existsSync(points)
    ? new Set(JSON.parse(readFileSync(points, "utf8")).features.map((f) => f.properties.id)) : null;
  for (const [id, cams] of Object.entries(WEBCAMS)) {
    if (ids) assert.ok(ids.has(id), id);
    assert.ok(cams.length);
    for (const c of cams) assert.ok(c.name && c.note && c.url.startsWith("https://"), id);
  }
});

test("Upper Trail Lake and Lake Aleknagik link to their FAA sites", () => {
  const [trail] = webcamsFor("r1568486"), [aleknagik] = webcamsFor("r2894495");
  assert.match(trail.url, /cameraSite\/34\//);
  assert.match(trail.note, /North/);
  assert.match(aleknagik.url, /cameraSite\/1106\//);
  assert.match(aleknagik.note, /West/);
});

test("Lake Louise links to the lodge's webcam on Windy", () => {
  const [cam] = webcamsFor("r2601607");
  assert.match(cam.url, /^https:\/\/www\.windy\.com\/webcams\/1592842391/);
  assert.match(cam.note, /north/);
});
