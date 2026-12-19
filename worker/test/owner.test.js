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
    expect((await (await call("GET", "/api/calibration", { token: "test-service" })).json()).rows).toEqual(rows);
  });
});

describe("tracks and the heatmap", () => {
  // ~54 m pieces: a walk on (60 s), skating (10 s each), a walk off (60 s), then a GPS gap
  // trimmed: the app already took off the private ends (site/track.js packTrack)
  const track = { pts: [[61.0, -150.002, 0], [61.0, -150.001, 60], [61.0, -150.0, 70], [61.0, -149.999, 80], [61.0005, -149.998, 140], [61.5, -149.5, 200]], ice: [[1, 3]], trimmed: true };
  const rep = (extra = {}) => ({ idem_key: crypto.randomUUID(), lake_id: "w123", rating: "skated", track_minutes: 30,
    gps: { lat: 61, lon: -150, source: "device" }, track, ...extra });
  it("keeps the whole track; the heatmap draws every piece, approach included, but not across GPS gaps", async () => {
    const fk = await friend(await owner(), "Pat");
    const r = await (await call("POST", "/api/reports", { body: rep(), token: fk })).json();
    const stored = await env.DB.prepare("SELECT pts FROM tracks WHERE report_id = ?").bind(r.id).first("pts");
    expect(JSON.parse(stored)).toHaveLength(6);
    const heat = (await (await call("GET", "/api/heat")).json()).segs;
    expect(heat).toHaveLength(4); // the 55 km jump at the end is a gap, not a line
    expect(heat.every((s) => s.length === 5 && s[4] === 1)).toBe(true);
    expect(heat.some(([lat1, , lat2]) => lat1 > 61 || lat2 > 61)).toBe(true); // the walk off the lake shows too
    await call("POST", "/api/reports", { body: rep(), token: fk }); // the same path again adds up
    expect((await (await call("GET", "/api/heat")).json()).segs.every((s) => s[4] === 2)).toBe(true);
    await call("DELETE", `/api/reports/${r.id}`, { token: fk });
    expect((await (await call("GET", "/api/heat")).json()).segs.every((s) => s[4] === 1)).toBe(true);
  });
  it("leaves the drive off the heatmap: off the lake, only foot pace counts", async () => {
    const fk = await friend(await owner(), "Pat");
    // skate (10 s pieces), then the same ~54 m pieces at 3 s each (~65 km/h) down the road
    const pts = [[61.0, -150.002, 0], [61.0, -150.001, 10], [61.0, -150.0, 20]];
    for (let i = 1; i <= 40; i++) pts.push([61.0, -150.0 + i * 0.001, 20 + i * 3]);
    await call("POST", "/api/reports", { body: rep({ track: { pts, ice: [[0, 2]] } }), token: fk });
    const heat = (await (await call("GET", "/api/heat")).json()).segs;
    expect(heat).toHaveLength(2);
    expect(heat.every(([, lon1, , lon2]) => lon1 <= -150 && lon2 <= -150)).toBe(true);
  });
  it("takes the private ends off a track the app didn't trim, and off tracks stored before the rule", async () => {
    const fk = await friend(await owner(), "Pat");
    // ~1.5 km walk in from home (54 m steps), skate 3 pieces, ~1.5 km walk back out
    const pts = [];
    for (let i = 0; i < 28; i++) pts.push([61.0, -150.03 + i * 0.001, i * 40]);
    const on = pts.length;
    for (let i = 0; i < 4; i++) pts.push([61.0, -150.002 + i * 0.001, 1200 + i * 10]);
    for (let i = 1; i <= 28; i++) pts.push([61.0, -149.999 + i * 0.001, 1300 + i * 40]);
    const r = await (await call("POST", "/api/reports", { body: rep({ track: { pts, ice: [[on, on + 3]] } }), token: fk })).json();
    const kept = JSON.parse(await env.DB.prepare("SELECT pts FROM tracks WHERE report_id = ?").bind(r.id).first("pts"));
    const far = (p) => Math.abs(p[1] - pts[0][1]) * 111320 * Math.cos(61 * Math.PI / 180) >= 400
      && Math.abs(p[1] - pts[pts.length - 1][1]) * 111320 * Math.cos(61 * Math.PI / 180) >= 400;
    expect(kept.length).toBeLessThan(pts.length);
    expect(kept.every((p) => far(p) || (p[1] >= -150.002 && p[1] <= -149.999))).toBe(true);
    expect(kept.some((p) => p[1] < -150.01)).toBe(true); // the rest of the approach stays
    // a track stored before the rule, untrimmed, is trimmed when the heatmap is built
    await env.DB.prepare("UPDATE tracks SET pts = ?, ice = ?, created_at = '2026-12-01T00:00:00Z' WHERE report_id = ?")
      .bind(JSON.stringify(pts), JSON.stringify([[on, on + 3]]), r.id).run();
    await env.PHOTOS.delete("heat:v4");
    const heat = (await (await call("GET", "/api/heat")).json()).segs;
    expect(heat.length).toBeGreaterThan(3);
    expect(heat.every(([, lon1, , lon2]) => far([0, lon1]) || far([0, lon2]) || (lon1 >= -150.0021 && lon2 <= -149.9989))).toBe(true);
  });
  it("never keeps a Strava track", async () => {
    const fk = await friend(await owner(), "Pat");
    const r = await (await call("POST", "/api/reports", { body: rep({ via: "strava" }), token: fk })).json();
    expect(await env.DB.prepare("SELECT COUNT(*) n FROM tracks WHERE report_id = ?").bind(r.id).first("n")).toBe(0);
  });
});
