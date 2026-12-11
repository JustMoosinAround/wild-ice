import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { call, friend, owner } from "./helpers.js";
import { cleanRead, MODELS, readPage } from "../src/readpage.js";

const JPEG = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(7)));

const GOOD = { page: "lake_visit_v2", date: "2026-12-01", time: "14:30", lake: "Mirror Lake",
  condition: "skated", grade: "B+", stage: "full", wind: 1, air_f: 18, surface: ["glassy", "bogus"],
  sites: [{ total_in: 5.5, clear_in: 4.5, white_in: 1, snow_in: 0.5, slush: false }],
  estimate: { total_in: 6, clear_in: null, white_in: null, snow_in: null },
  water_f: null, shore_snow_in: 2, rough_cause: "", since_last: "", notes: "Glassy by the island", unsure: [] };

// A stand-in for the Workers AI binding: answers with `answer` (a string, or a function that throws).
function fakeAI(answer) {
  const calls = [];
  return {
    calls,
    async run(model, input) {
      calls.push({ model, input });
      if (typeof answer === "function") return answer();
      return { response: answer };
    },
  };
}

async function read(key, ai, body = { photo: JPEG }) {
  const request = new Request("https://worker.test/api/read-page", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  try {
    return await readPage({ ...env, AI: ai }, request);
  } catch (e) {
    if (e.status) return new Response(JSON.stringify({ error: e.message }), { status: e.status });
    throw e;
  }
}

describe("cleanRead", () => {
  it("keeps good fields and drops bad ones into unsure", () => {
    const r = cleanRead({ ...GOOD, grade: "E", stage: "slushy", air_f: 400,
      sites: [{ clear_in: 999, white_in: 1, snow_in: 0.5, slush: "maybe" }] });
    expect(r.grade).toBeNull();
    expect(r.stage).toBeNull();
    expect(r.air_f).toBeNull();
    expect(r.sites[0].clear_in).toBeNull();
    expect(r.sites[0].white_in).toBe(1);
    expect(r.sites[0].slush).toBeNull();
    expect(r.surface).toEqual(["glassy"]);
    expect(r.unsure).toEqual(expect.arrayContaining(["grade", "stage", "air_f", "sites.0.clear_in", "sites.0.slush"]));
  });

  it("keeps the model's own unsure list and the good values", () => {
    const r = cleanRead({ ...GOOD, unsure: ["lake", 7] });
    expect(r).toMatchObject({ page: "lake_visit_v2", date: "2026-12-01", time: "14:30", lake: "Mirror Lake",
      condition: "skated", grade: "B+", stage: "full", wind: 1, air_f: 18, shore_snow_in: 2, water_f: null,
      notes: "Glassy by the island" });
    expect(r.unsure).toEqual(["lake"]);
    expect(r.sites[0].total_in).toBe(5.5);
    expect(r.estimate.total_in).toBe(6);
  });

  it("caps the sites at three and cuts long text", () => {
    const site = { clear_in: 1, white_in: 0, snow_in: 0, slush: true };
    const r = cleanRead({ ...GOOD, sites: [site, site, site, site], notes: "x".repeat(5000), lake: "y".repeat(500) });
    expect(r.sites).toHaveLength(3);
    expect(r.notes).toHaveLength(1000);
    expect(r.lake).toHaveLength(200);
  });

  it("treats a missing or odd answer as an unknown page", () => {
    const r = cleanRead({ page: "receipt", date: "Dec 1", time: "2pm", wind: 1.5 });
    expect(r.page).toBe("unknown");
    expect(r.date).toBeNull();
    expect(r.time).toBeNull();
    expect(r.wind).toBeNull();
    expect(r.sites).toEqual([]);
    expect(r.estimate).toEqual({ total_in: null, clear_in: null, white_in: null, snow_in: null });
  });
});

describe("read-page", () => {
  it("reads JSON wrapped in prose", async () => {
    const fk = await friend(await owner());
    const ai = fakeAI("Here you go:\n```json\n" + JSON.stringify(GOOD) + "\n```\nHope that helps {smile}");
    const r = await read(fk, ai);
    expect(r.status).toBe(200);
    const { read: page } = await r.json();
    expect(page.lake).toBe("Mirror Lake");
    expect(page.surface).toEqual(["glassy"]);
  });

  it("passes a page that isn't a lake visit through", async () => {
    const fk = await friend(await owner());
    const r = await read(fk, fakeAI(JSON.stringify({ page: "unknown" })));
    expect(r.status).toBe(200);
    expect((await r.json()).read.page).toBe("unknown");
  });

  it("junk answer is a 502", async () => {
    const fk = await friend(await owner());
    expect((await read(fk, fakeAI("I can't help with that"))).status).toBe(502);
    expect((await read(fk, fakeAI("{not json at all}"))).status).toBe(502);
  });

  it("AI failure is a 503", async () => {
    const fk = await friend(await owner());
    const r = await read(fk, fakeAI(() => { throw new Error("capacity"); }));
    expect(r.status).toBe(503);
    expect((await r.json()).error).toBe("The page reader is busy, try again later");
  });

  it("accepts a model's one-time license, then reads", async () => {
    const fk = await friend(await owner());
    const calls = [];
    let agreed = false;
    const ai = { async run(model, input) {
      calls.push(input.prompt === "agree" ? "agree" : "read");
      if (input.prompt === "agree") { agreed = true; return { response: "Thank you for agreeing" }; }
      if (!agreed) throw new Error("5016: Prior to using this model, you must submit the prompt 'agree'");
      return { response: JSON.stringify(GOOD) };
    } };
    const r = await read(fk, ai);
    expect(r.status).toBe(200);
    expect(calls).toEqual(["read", "agree", "read"]);
  });

  it("falls back to the other model when the first one fails", async () => {
    const fk = await friend(await owner());
    const seen = [];
    const ai = { async run(model) {
      seen.push(model);
      if (model === MODELS[0]) throw new Error("3040: Capacity temporarily exceeded");
      return { response: JSON.stringify(GOOD) };
    } };
    const r = await read(fk, ai);
    expect(r.status).toBe(200);
    expect((await r.json()).read.lake).toBe("Mirror Lake");
    expect(seen).toEqual([MODELS[0], MODELS[1]]);
  });

  it("falls back when the first model's answer isn't JSON", async () => {
    const fk = await friend(await owner());
    const ai = { async run(model) {
      return { response: model === MODELS[0] ? "I can't read handwriting" : JSON.stringify(GOOD) };
    } };
    expect((await read(fk, ai)).status).toBe(200);
  });

  it("tells the owner why both models failed, and no one else", async () => {
    const ok = await owner();
    const fk = await friend(ok);
    const failing = fakeAI(() => { throw new Error("3040: Capacity temporarily exceeded"); });
    const mine = await (await read(ok, failing)).json();
    expect(mine.detail).toContain("Capacity temporarily exceeded");
    const theirs = await (await read(fk, failing)).json();
    expect(theirs.error).toBe("The page reader is busy, try again later");
    expect(theirs.detail).toBeUndefined();
  });

  it("says so plainly when the free daily allowance is used up", async () => {
    const fk = await friend(await owner());
    const r = await read(fk, fakeAI(() => { throw new Error("4006: you have used up your daily free allocation of 10,000 neurons"); }));
    expect(r.status).toBe(503);
    expect((await r.json()).error).toBe("The page reader is out of free reads for today; fill it in by hand");
  });

  it("bad photo is a 400", async () => {
    const fk = await friend(await owner());
    const ai = fakeAI(JSON.stringify(GOOD));
    expect((await read(fk, ai, { photo: btoa("not a jpeg") })).status).toBe(400);
    expect(ai.calls).toHaveLength(0);
  });

  it("needs a device key", async () => {
    const r = await call("POST", "/api/read-page", { body: { photo: JPEG } });
    expect(r.status).toBe(401);
  });

  it("allows 20 reads a day", async () => {
    const fk = await friend(await owner(), "Lee");
    const { id } = await env.DB.prepare("SELECT id FROM friends WHERE name = 'Lee'").first();
    const t = new Date().toISOString();
    for (let i = 0; i < 20; i++) {
      await env.DB.prepare("INSERT INTO page_reads (friend_id, created_at) VALUES (?, ?)").bind(id, t).run();
    }
    const ai = fakeAI(JSON.stringify(GOOD));
    const r = await read(fk, ai);
    expect(r.status).toBe(429);
    expect((await r.json()).error).toBe("That's 20 pages today, try again tomorrow");
    expect(ai.calls).toHaveLength(0);
  });

  it("model override is for the owner only, and only a listed model", async () => {
    const ok = await owner();
    const fk = await friend(ok);
    const ai = fakeAI(JSON.stringify(GOOD));
    await read(fk, ai, { photo: JPEG, model: MODELS[1] });
    await read(ok, ai, { photo: JPEG, model: MODELS[1] });
    await read(ok, ai, { photo: JPEG, model: "@cf/someone/else" });
    expect(ai.calls.map((c) => c.model)).toEqual([MODELS[0], MODELS[1], MODELS[0]]);
  });

  it("an owner's chosen model is tried alone, with no fallback", async () => {
    const ok = await owner();
    const ai = fakeAI(() => { throw new Error("down"); });
    expect((await read(ok, ai, { photo: JPEG, model: MODELS[1] })).status).toBe(503);
    expect(ai.calls.map((c) => c.model)).toEqual([MODELS[1]]);
  });

  it("stores nothing but the count", async () => {
    const fk = await friend(await owner(), "Sam");
    const r = await read(fk, fakeAI(JSON.stringify(GOOD)));
    expect(r.status).toBe(200);
    const { n } = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM page_reads p JOIN friends f ON f.id = p.friend_id WHERE f.name = 'Sam'").first();
    expect(n).toBe(1);
    expect((await env.PHOTOS.list()).keys).toHaveLength(0);
  });
});
