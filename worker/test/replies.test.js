import { describe, expect, it } from "vitest";
import { call, friend, owner } from "./helpers.js";

const report = (extra = {}) => ({ idem_key: crypto.randomUUID(), lake_id: "w123", rating: "skated", grade: "A", ...extra });
const reply = (target, text, token) => call("POST", "/api/replies", { body: { target, text }, token });

async function setup() {
  const ok = await owner();
  const pat = await friend(ok, "Pat");
  const r = await (await call("POST", "/api/reports", { body: report(), token: pat })).json();
  return { ok, pat, target: `report:${r.id}` };
}

describe("replies", () => {
  it("a member replies to a trip report and it shows in the feed summary", async () => {
    const { pat, target } = await setup();
    expect((await reply(target, "first", pat)).status).toBe(200);
    expect((await reply(target, "second", pat)).status).toBe(200);
    const feed = await (await call("GET", "/api/feed")).json();
    expect(feed.replies[target]).toMatchObject({ count: 2, first: [{ text: "first", name: "Pat" }, { text: "second" }] });
    const list = await (await call("GET", `/api/replies?target=${encodeURIComponent(target)}`)).json();
    expect(list.replies.map((x) => x.text)).toEqual(["first", "second"]);
    expect(list.replies[0].who).toMatch(/^[0-9a-f]{10}$/);
    expect(list.replies[0].friend_id).toBeUndefined();
  });

  it("strangers can't reply", async () => {
    const { target } = await setup();
    expect((await reply(target, "hi")).status).toBe(401);
  });

  it("links and empty text are refused", async () => {
    const { pat, target } = await setup();
    expect((await reply(target, "see www.x.com/a", pat)).status).toBe(400);
    expect((await reply(target, "  ", pat)).status).toBe(400);
  });

  it("unknown targets are 404, malformed ones 400", async () => {
    const { pat } = await setup();
    expect((await reply("report:nope", "hi", pat)).status).toBe(404);
    expect((await reply("comment:nope", "hi", pat)).status).toBe(404);
    expect((await reply("bogus", "hi", pat)).status).toBe(400);
  });

  it("the owner hides a reply", async () => {
    const { ok, pat, target } = await setup();
    const a = (await (await reply(target, "keep", pat)).json()).reply;
    const b = (await (await reply(target, "hide me", pat)).json()).reply;
    expect((await call("POST", `/api/replies/${b.id}/hide`, { token: pat })).status).toBe(403);
    expect((await call("POST", `/api/replies/${b.id}/hide`, { token: ok })).status).toBe(200);
    const list = await (await call("GET", `/api/replies?target=${encodeURIComponent(target)}`)).json();
    expect(list.replies.map((x) => x.id)).toEqual([a.id]);
    expect((await (await call("GET", "/api/feed")).json()).replies[target].count).toBe(1);
  });

  it("daily limit for members", async () => {
    const { pat, target } = await setup();
    for (let i = 0; i < 10; i++) expect((await reply(target, `r${i}`, pat)).status).toBe(200);
    expect((await reply(target, "one too many", pat)).status).toBe(429);
  });
});
