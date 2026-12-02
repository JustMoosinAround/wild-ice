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
