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
