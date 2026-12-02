import { test } from "node:test";
import assert from "node:assert/strict";
import { ago, CATS, joinedText, quoteOf } from "../../site/views/forum-view.js";

test("ago: short relative times", () => {
  const now = Date.parse("2026-12-02T12:00:00Z");
  assert.equal(ago("2026-12-02T11:59:40Z", now), "now");
  assert.equal(ago("2026-12-02T11:15:00Z", now), "45m");
  assert.equal(ago("2026-12-02T07:00:00Z", now), "5h");
  assert.equal(ago("2026-11-29T12:00:00Z", now), "3d");
  assert.match(ago("2025-03-04T12:00:00Z", now), /Mar 4, 2025/);
});

test("forum sections match the worker", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../worker/src/forum.js", import.meta.url), "utf8");
  const worker = JSON.parse(src.match(/export const CATS = (\[[^\]]+\])/)[1]);
  assert.deepEqual(CATS.map(([v]) => v), worker);
});

test("quotes carry who wrote it and drop nested quotes", () => {
  assert.equal(quoteOf("Sam", "> Pat wrote:\n> old\nClear to the island.\nBring picks."),
    "> Sam wrote:\n> Clear to the island.\n> Bring picks.\n\n");
  assert.equal(joinedText("2026-03"), "Mar 2026");
  assert.equal(joinedText(null), "");
});
