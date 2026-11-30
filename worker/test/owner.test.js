import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { call, friend, owner } from "./helpers.js";

const JPEG = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(7)));
const report = (extra = {}) => ({ idem_key: crypto.randomUUID(), lake_id: "w123", rating: "skated", ...extra });

describe("owner tools", () => {
  it("rename, hide and pick a cover; members can't", async () => {
    const ok = await owner();
    const fk = await friend(ok, "Pat");
    await call("POST", "/api/reports", { body: report({ photo: JPEG }), token: fk });
    await env.DB.prepare("UPDATE photos SET status = 'featured', decided_at = '2026-01-01'").run();
    const cover = (await (await call("GET", "/api/lakes/w123")).json()).photos[0].public_id;
    expect((await call("PUT", "/api/owner/lakes/w123", { body: { name: "Nope" }, token: fk })).status).toBe(403);
    expect((await call("PUT", "/api/owner/lakes/w123", { body: { cover: "nope" }, token: ok })).status).toBe(400);
    const r = await call("PUT", "/api/owner/lakes/w123", { body: { name: " Moose  Pond ", cover, hidden: true }, token: ok });
    expect(await r.json()).toEqual({ name: "Moose Pond", cover, hidden: true });
    expect((await (await call("GET", "/api/lake-edits")).json()).lakes.w123).toEqual({ name: "Moose Pond", cover, hidden: true });
    // Deleting the cover photo clears it; clearing every edit removes the row.
    expect((await call("DELETE", `/api/owner/photos/${cover}`, { token: ok })).status).toBe(200);
    expect((await (await call("GET", "/api/lakes/w123")).json()).photos).toHaveLength(0);
    expect((await (await call("GET", "/api/lake-edits")).json()).lakes.w123.cover).toBeNull();
    await call("PUT", "/api/owner/lakes/w123", { body: { name: "", hidden: false }, token: ok });
    expect((await (await call("GET", "/api/lake-edits")).json()).lakes).toEqual({});
  });

  it("delete a comment; add a spot by tapping", async () => {
    const ok = await owner();
    await env.DB.prepare(`INSERT INTO comments (id, lake_id, name, text, sender_hash, created_at, status)
      VALUES ('c1', 'w123', 'Sam', 'spam', 'h', '2026-01-01T00:00:00Z', 'published')`).run();
    expect((await (await call("GET", "/api/lakes/w123")).json()).comments[0].id).toBe("c1");
    expect((await call("DELETE", "/api/owner/comments/c1", { token: ok })).status).toBe(200);
    expect((await (await call("GET", "/api/lakes/w123")).json()).comments).toHaveLength(0);
    const sp = await (await call("POST", "/api/owner/spots", { body: { name: "Hidden Pond", kind: "pond", lat: 61.2, lon: -149.8 }, token: ok })).json();
    expect(sp.id).toMatch(/^s[0-9a-f]{12}$/);
    const spots = (await (await call("GET", "/api/spots")).json()).spots;
    expect(spots.map((s) => s.name)).toEqual(["Hidden Pond"]);
    expect((await call("POST", `/api/spots/${sp.id}/hide`, { token: ok })).status).toBe(200);
  });
});

describe("names", () => {
  it("no two members share a name", async () => {
    const ok = await owner();
    const pat = await friend(ok, "Pat");
    const sam = await friend(ok, "Sam");
    expect((await call("PUT", "/api/me", { body: { name: "pat" }, token: sam })).status).toBe(409);
    expect((await call("PUT", "/api/me", { body: { name: "Pat" }, token: pat })).status).toBe(200); // your own is fine
    expect((await call("PUT", "/api/me", { body: { name: "Sammy" }, token: sam })).status).toBe(200);
  });
});

describe("calibration results", () => {
  it("the job posts them with the service token; only the owner reads them", async () => {
    const ok = await owner();
    const fk = await friend(ok, "Pat");
    const rows = [{ lake_id: "w1", day: "2025-01-02", observed: "skated", predicted: "snow_covered", match: false }];
    expect((await call("POST", "/api/calibration", { body: { run_at: "2026-12-01", rows }, token: fk })).status).toBe(401);
    expect((await call("POST", "/api/calibration", { body: { run_at: "2026-12-01", rows }, token: "test-service" })).status).toBe(200);
    expect((await call("GET", "/api/calibration", { token: fk })).status).toBe(403);
    expect((await (await call("GET", "/api/calibration", { token: ok })).json()).rows).toEqual(rows);
  });
});
