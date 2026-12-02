import { describe, expect, it } from "vitest";
import { call, friend, owner } from "./helpers.js";

const post = (token, body) => call("POST", "/api/forum", { body, token });

describe("Talk (forum)", () => {
  it("members post threads and replies; anyone reads; votes toggle", async () => {
    const ok = await owner();
    const pat = await friend(ok, "Pat");
    expect((await call("POST", "/api/forum", { body: { cat: "gear", title: "x", body: "y" } })).status).toBe(401);
    expect((await post(pat, { cat: "nope", title: "x", body: "y" })).status).toBe(400);
    const { id } = await (await post(pat, { cat: "gear", title: "  Best  nordic skates? ", body: "Looking at Lundhags vs Zandstra." })).json();
    expect(id).toMatch(/^[0-9a-f]{12}$/);
    const r = await (await call("POST", `/api/forum/${id}/replies`, { body: { body: "Lundhags for wild ice." }, token: ok })).json();
    const list = await (await call("GET", "/api/forum?cat=gear")).json();
    expect(list.threads).toHaveLength(1);
    expect(list.threads[0]).toMatchObject({ title: "Best nordic skates?", author: "Pat", replies: 1, votes: 0 });
    expect((await (await call("GET", "/api/forum?cat=trips")).json()).threads).toHaveLength(0);
    expect(await (await call("POST", `/api/forum/vote/${id}`, { token: ok })).json()).toEqual({ votes: 1, voted: true });
    expect(await (await call("POST", `/api/forum/vote/${r.id}`, { token: pat })).json()).toEqual({ votes: 1, voted: true });
    expect(await (await call("POST", `/api/forum/vote/${id}`, { token: ok })).json()).toEqual({ votes: 0, voted: false });
    const t = await (await call("GET", `/api/forum/${id}`)).json();
    expect(t.thread.body).toBe("Looking at Lundhags vs Zandstra.");
    expect(t.replies.map((p) => [p.body, p.votes])).toEqual([["Lundhags for wild ice.", 1]]);
  });

  it("owner hides and pins; members can't", async () => {
    const ok = await owner();
    const pat = await friend(ok, "Pat");
    const a = (await (await post(pat, { cat: "general", title: "A", body: "a" })).json()).id;
    const b = (await (await post(pat, { cat: "general", title: "B", body: "b" })).json()).id;
    const r = (await (await call("POST", `/api/forum/${a}/replies`, { body: { body: "spam" }, token: pat })).json()).id;
    expect((await call("POST", `/api/forum/${a}/mod`, { body: { action: "pin" }, token: pat })).status).toBe(403);
    await call("POST", `/api/forum/${a}/mod`, { body: { action: "pin" }, token: ok });
    expect((await (await call("GET", "/api/forum?sort=new")).json()).threads.map((t) => t.id)).toEqual([a, b]);
    await call("POST", `/api/forum/posts/${r}/hide`, { token: ok });
    expect((await (await call("GET", `/api/forum/${a}`)).json()).replies).toHaveLength(0);
    await call("POST", `/api/forum/${b}/mod`, { body: { action: "hide" }, token: ok });
    expect((await call("GET", `/api/forum/${b}`)).status).toBe(404);
  });

  it("ten posts a day per member", async () => {
    const pat = await friend(await owner(), "Pat");
    for (let i = 0; i < 10; i++) expect((await post(pat, { cat: "general", title: `t${i}`, body: "b" })).status).toBe(200);
    expect((await post(pat, { cat: "general", title: "one more", body: "b" })).status).toBe(429);
  });
});

describe("Forum, Mountain Project style", () => {
  it("sections index, lake-linked topics, search, author stats", async () => {
    const ok = await owner();
    const pat = await friend(ok, "Pat");
    const a = (await (await post(pat, { cat: "conditions", title: "Eklutna this weekend?", body: "How's the ice past the island?", lake_id: "w49200373" })).json()).id;
    await post(pat, { cat: "forsale", title: "FS: Lundhags, size 44", body: "Barely used." });
    expect((await post(pat, { cat: "general", title: "x", body: "y", lake_id: "bad id" })).status).toBe(400);
    await call("POST", `/api/forum/${a}/replies`, { body: { body: "Clear to the island Saturday." }, token: ok });
    const s = (await (await call("GET", "/api/forum/sections")).json()).sections;
    expect(s.map((x) => x.cat)).toEqual(["conditions", "gear", "trips", "spots", "forsale", "general", "help"]);
    expect(s[0]).toMatchObject({ topics: 1, posts: 2, latest: { id: a, title: "Eklutna this weekend?" } });
    expect(s[1]).toMatchObject({ topics: 0, latest: null });
    expect((await (await call("GET", "/api/forum?lake=w49200373")).json()).threads.map((t) => t.id)).toEqual([a]);
    expect((await (await call("GET", "/api/forum?q=island")).json()).threads.map((t) => t.id)).toEqual([a]);
    expect((await (await call("GET", "/api/forum?q=saturday")).json()).threads.map((t) => t.id)).toEqual([a]); // found in a reply
    const list = (await (await call("GET", "/api/forum?cat=conditions")).json()).threads;
    expect(list[0].last_by).toBe("Owner");
    const t = await (await call("GET", `/api/forum/${a}`)).json();
    expect(t.thread).toMatchObject({ author: "Pat", posts: 2, lake_id: "w49200373" });
    expect(t.thread.joined).toMatch(/^\d{4}-\d{2}$/);
    expect(t.replies[0]).toMatchObject({ is_owner: true });
  });

  it("members flag posts; only the owner sees the flags", async () => {
    const ok = await owner();
    const pat = await friend(ok, "Pat");
    const sam = await friend(ok, "Sam");
    const a = (await (await post(pat, { cat: "general", title: "Buy cheap watches", body: "spam" })).json()).id;
    expect((await call("POST", `/api/forum/flag/${a}`, { body: { reason: "spam" } })).status).toBe(401);
    await call("POST", `/api/forum/flag/${a}`, { body: { reason: "spam" }, token: sam });
    await call("POST", `/api/forum/flag/${a}`, { body: { reason: "ad" }, token: ok });
    expect((await call("GET", "/api/forum/flags", { token: sam })).status).toBe(403);
    const f = (await (await call("GET", "/api/forum/flags", { token: ok })).json()).flags;
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ id: a, flags: 2, kind: "topic", title: "Buy cheap watches" });
    await call("POST", `/api/forum/${a}/mod`, { body: { action: "hide" }, token: ok });
    expect((await (await call("GET", "/api/forum/flags", { token: ok })).json()).flags).toHaveLength(0);
  });
});
