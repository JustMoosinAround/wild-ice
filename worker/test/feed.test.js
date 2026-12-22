import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { call, friend, owner } from "./helpers.js";

const JPEG = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(7)));
const report = (extra = {}) => ({ idem_key: crypto.randomUUID(), lake_id: "w123", rating: "skated", grade: "A", ...extra });

describe("trip reports", () => {
  it("story, photo and kudos show in the public feed and on the lake; notes stay private", async () => {
    const ok = await owner();
    const fk = await friend(ok, "Pat");
    const r = await (await call("POST", "/api/reports", {
      body: report({ story: "Glassy from the boat launch to the island.", note: "secret spot", photo: JPEG }), token: fk })).json();
    const feed = (await (await call("GET", "/api/feed")).json()).reports;
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({ id: r.id, name: "Pat", story: "Glassy from the boat launch to the island.", kudos: 0 });
    expect(feed[0].note).toBeUndefined();
    expect((await call("GET", `/api/photos/${feed[0].photo}`)).status).toBe(200); // public at once
    const k = await (await call("POST", `/api/reports/${r.id}/kudos`, { token: ok })).json();
    expect(k).toEqual({ kudos: 1, gave_kudos: true });
    const mine = (await (await call("GET", "/api/feed", { token: ok })).json()).reports[0];
    expect(mine).toMatchObject({ kudos: 1, gave_kudos: true });
    expect(await (await call("POST", `/api/reports/${r.id}/kudos`, { token: ok })).json()).toEqual({ kudos: 0, gave_kudos: false });
    expect((await call("POST", `/api/reports/${r.id}/kudos`)).status).toBe(401);
    const lake = await (await call("GET", "/api/lakes/w123")).json();
    expect(lake.reports.map((x) => x.id)).toEqual([r.id]);
  });

  it("no links in stories", async () => {
    const fk = await friend(await owner(), "Pat");
    expect((await call("POST", "/api/reports", { body: report({ story: "see www.spam.com/x" }), token: fk })).status).toBe(400);
  });

  it("names link to a skater page with all their reports, notes left out", async () => {
    const fk = await friend(await owner(), "Pat");
    await call("POST", "/api/reports", { body: report({ day: "2023-01-15", story: "Old one", note: "private", track_minutes: 60, gps: { lat: 61.1, lon: -149.9, source: "device" } }), token: fk });
    await call("POST", "/api/reports", { body: report({ lake_id: "w456" }), token: fk });
    const feed = (await (await call("GET", "/api/feed")).json()).reports;
    expect(feed).toHaveLength(1); // the 2023 report is too old for the feed
    expect(feed[0].who).toMatch(/^[0-9a-f]{10}$/);
    const page = await (await call("GET", `/api/skaters/${feed[0].who}`)).json();
    expect(page).toMatchObject({ name: "Pat", reports_count: 2, places: 2, spots_added: 0 });
    expect(page.reports.map((r) => r.day)).toContain("2023-01-15");
    expect(JSON.stringify(page)).not.toContain("private");
    expect(page.id).toBeUndefined();
    expect((await call("GET", "/api/skaters/0000000000")).status).toBe(404);
  });
});

describe("hand-drawn areas", () => {
  it("take reports and have a page", async () => {
    const fk = await friend(await owner(), "Pat");
    expect((await call("POST", "/api/reports", { body: report({ lake_id: "a-twentymile-marsh" }), token: fk })).status).toBe(200);
    const lake = await (await call("GET", "/api/lakes/a-twentymile-marsh")).json();
    expect(lake.reports).toHaveLength(1);
  });
});

describe("trip report videos", () => {
  it("a report's video shows in the feed and streams in byte ranges", async () => {
    const ok = await owner();
    const r = await (await call("POST", "/api/reports", { body: report(), token: ok })).json();
    const bytes = new Uint8Array(1000).map((_, i) => i % 251);
    await env.PHOTOS.put("video:v1", bytes);
    await env.DB.prepare("UPDATE reports SET video = 'v1' WHERE id = ?").bind(r.id).run();
    expect((await (await call("GET", "/api/feed")).json()).reports[0].video).toBe("v1");

    const whole = await call("GET", "/api/videos/v1");
    expect(whole.status).toBe(200);
    expect(whole.headers.get("Content-Type")).toBe("video/mp4");
    expect((await whole.arrayBuffer()).byteLength).toBe(1000);

    const part = await call("GET", "/api/videos/v1", { headers: { Range: "bytes=10-19" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("Content-Range")).toBe("bytes 10-19/1000");
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([...bytes.slice(10, 20)]);
    const tail = await call("GET", "/api/videos/v1", { headers: { Range: "bytes=-5" } });
    expect(tail.headers.get("Content-Range")).toBe("bytes 995-999/1000");
    expect((await call("GET", "/api/videos/v1", { headers: { Range: "bytes=2000-" } })).status).toBe(416);

    expect((await call("GET", "/api/videos/nope")).status).toBe(404);
    await env.PHOTOS.put("video:orphan", bytes); // in KV but on no report
    expect((await call("GET", "/api/videos/orphan")).status).toBe(404);

    expect((await call("POST", `/api/review/reports/${r.id}`, { body: { action: "remove" }, token: ok })).status).toBe(200);
    expect(await env.PHOTOS.get("video:v1")).toBeNull();
  });
});

describe("latest reports for several places", () => {
  it("one request gives each place's newest report, and turns away bad lists", async () => {
    const fk = await friend(await owner(), "Pat");
    const ago = (n) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);
    for (const [lake_id, day, grade] of [["w123", ago(4), "C"], ["w123", ago(1), "A"], ["w456", ago(2), "B"]])
      expect((await call("POST", "/api/reports", { body: report({ lake_id, day, grade }), token: fk })).status).toBe(200);
    const res = await call("GET", "/api/lakes-latest?ids=w123,w456,w789");
    expect(res.status).toBe(200);
    const { latest } = await res.json();
    expect(Object.keys(latest).sort()).toEqual(["w123", "w456"]);
    expect(latest.w123).toMatchObject({ day: ago(1), grade: "A" });
    expect(latest.w456).toMatchObject({ day: ago(2), grade: "B" });
    expect(latest.w123.story).toBeUndefined();
    expect((await call("GET", "/api/lakes-latest")).status).toBe(400);
    expect((await call("GET", "/api/lakes-latest?ids=w1,../x")).status).toBe(400);
    const many = Array.from({ length: 51 }, (_, i) => "w" + (i + 1)).join(",");
    expect((await call("GET", `/api/lakes-latest?ids=${many}`)).status).toBe(400);
  });
});
