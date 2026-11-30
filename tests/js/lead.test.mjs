import { test } from "node:test";
import assert from "node:assert/strict";
import { leadPicture } from "../../site/explore.js";

test("lead picture: cover, else the newer of photo and clear satellite, else outline", () => {
  assert.equal(leadPicture({}), null);
  assert.deepEqual(leadPicture({ sat: ["2026-11-22", "2026-11-05"] }), { kind: "sat", day: "2026-11-22" });
  assert.deepEqual(leadPicture({ featured_photo: "p1", featured_day: "2025-12-26", sat: ["2026-11-22"] }), { kind: "sat", day: "2026-11-22" });
  assert.deepEqual(leadPicture({ featured_photo: "p1", featured_day: "2026-11-25", sat: ["2026-11-22"] }), { kind: "photo", id: "p1", day: "2026-11-25" });
  assert.equal(leadPicture({ cover: "c1", sat: ["2026-11-22"] }).id, "c1");
});
