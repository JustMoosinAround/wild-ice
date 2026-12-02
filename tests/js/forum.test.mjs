import { test } from "node:test";
import assert from "node:assert/strict";
import { ago, CATS } from "../../site/views/forum-view.js";

test("ago: short relative times", () => {
  const now = Date.parse("2026-12-02T12:00:00Z");
  assert.equal(ago("2026-12-02T11:59:40Z", now), "now");
  assert.equal(ago("2026-12-02T11:15:00Z", now), "45m");
  assert.equal(ago("2026-12-02T07:00:00Z", now), "5h");
  assert.equal(ago("2026-11-29T12:00:00Z", now), "3d");
  assert.match(ago("2025-03-04T12:00:00Z", now), /Mar 4, 2025/);
});

test("forum categories match the worker", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../worker/src/forum.js", import.meta.url), "utf8");
  const worker = JSON.parse(src.match(/export const CATS = (\[[^\]]+\])/)[1]);
  assert.deepEqual(CATS.map(([v]) => v), worker);
});
