// Fixes from the 2026-12-19 security review: sign-outs on password changes, invite
// expiry, reset-email and install-count limits, and the heatmap cache.
import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { call, codeOf, friend, owner } from "./helpers.js";

const realFetch = globalThis.fetch;
function stub() {
  const mails = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const u = typeof input === "string" ? input : input.url;
    if (u.startsWith("https://challenges.cloudflare.com/")) return Response.json({ success: true });
    if (u === "https://api.resend.com/emails") { mails.push(JSON.parse(init.body)); return Response.json({ id: "m1" }); }
    return realFetch(input, init);
  });
  return mails;
}
afterEach(() => vi.restoreAllMocks());

const ip = (n) => ({ "CF-Connecting-IP": `198.51.100.${n}`, "User-Agent": "Mozilla/5.0 (iPhone)" });
async function member(name, n) {
  const r = await call("POST", "/api/signup", { headers: ip(n),
    body: { username: name, email: `${name}@example.com`, password: "password1", turnstile_token: "good" } });
  return (await r.json()).device_key;
}
const me = (key) => call("GET", "/api/me", { token: key }).then((r) => r.status);
const login = (name, password, n) => call("POST", "/api/login", { headers: ip(n), body: { login: name, password } })
  .then((r) => r.json()).then((d) => d.device_key);

describe("security review fixes", () => {
  it("a password reset signs out every phone", async () => {
    stub();
    const a = await member("ana", 1);
    const b = await login("ana", "password1", 1);
    const ok = await owner();
    const ana = await env.DB.prepare("SELECT id FROM friends WHERE username = 'ana'").first();
    const link = await (await call("POST", `/api/friends/${ana.id}/reset-link`, { token: ok })).json();
    const token = link.reset_url.split("#reset=")[1];
    const r = await (await call("POST", "/api/password/reset", { body: { token, password: "brandnew1" } })).json();
    expect(await me(a)).toBe(401);
    expect(await me(b)).toBe(401);
    expect(await me(r.device_key)).toBe(200);
  });

  it("changing a password signs out the other phones, not this one", async () => {
    stub();
    const a = await member("bob", 2);
    const b = await login("bob", "password1", 2);
    const r = await call("POST", "/api/me/login", { token: a, body: { password: "password2", current_password: "password1" } });
    expect(r.status).toBe(200);
    expect(await me(a)).toBe(200);
    expect(await me(b)).toBe(401);
  });

  it("a reset link works once, even when used twice at the same moment", async () => {
    stub();
    await member("cyd", 3);
    const ok = await owner();
    const cy = await env.DB.prepare("SELECT id FROM friends WHERE username = 'cyd'").first();
    const token = (await (await call("POST", `/api/friends/${cy.id}/reset-link`, { token: ok })).json()).reset_url.split("#reset=")[1];
    const both = await Promise.all([1, 2].map(() => call("POST", "/api/password/reset", { body: { token, password: "brandnew1" } })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 410]);
  });

  it("an unused invite stops working after 30 days", async () => {
    const ok = await owner();
    const inv = await (await call("POST", "/api/invites", { body: { name: "Old" }, token: ok })).json();
    const code = codeOf(inv.invite_url);
    await env.DB.prepare("UPDATE invites SET created_at = ? WHERE used_at IS NULL")
      .bind(new Date(Date.now() - 31 * 86400e3).toISOString()).run();
    expect((await call("POST", "/api/invites/redeem", { body: { code, name: "Old" } })).status).toBe(410);
  });

  it("reset emails are limited per address and per connection", async () => {
    const mails = stub();
    await member("dee", 4);
    env.RESEND_API_KEY = "re_test"; env.MAIL_FROM = "Wild Ice <ice@example.com>";
    try {
      const forgot = (email, n) => call("POST", "/api/password/forgot", { headers: ip(n), body: { email } }).then((r) => r.status);
      for (let i = 0; i < 4; i++) expect(await forgot("dee@example.com", 10 + i)).toBe(200);
      expect(mails).toHaveLength(3); // the fourth gets the same answer, no email
      for (let i = 0; i < 5; i++) await forgot(`x${i}@example.com`, 20);
      expect(await forgot("y@example.com", 20)).toBe(429);
    } finally { delete env.RESEND_API_KEY; delete env.MAIL_FROM; }
  });

  it("deleting an account or switching one off clears the cached heatmap", async () => {
    stub();
    const ok = await owner();
    const fk = await friend(ok, "Eli");
    await env.PHOTOS.put("heat:v4", JSON.stringify({ segs: [[1, 2, 3, 4, 1]] }));
    expect((await call("POST", "/api/me/delete", { token: fk, body: {} })).status).toBe(200);
    expect(await env.PHOTOS.get("heat:v4")).toBeNull();
    await friend(ok, "Fay");
    const fay = await env.DB.prepare("SELECT id FROM friends WHERE name = 'Fay'").first();
    await env.PHOTOS.put("heat:v4", "{}");
    expect((await call("POST", `/api/friends/${fay.id}/revoke`, { token: ok })).status).toBe(200);
    expect(await env.PHOTOS.get("heat:v4")).toBeNull();
  });

  it("one connection can't pad the install count", async () => {
    for (let i = 0; i < 8; i++) {
      await call("POST", "/api/ping", { headers: ip(30), body: { id: `install-id-${i}-abcdefgh`, platform: "ios" } });
    }
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM installs").first("n")).toBe(5);
    // a known install still checks in
    expect((await call("POST", "/api/ping", { headers: ip(30), body: { id: "install-id-0-abcdefgh", platform: "ios" } })).status).toBe(200);
  });
});
