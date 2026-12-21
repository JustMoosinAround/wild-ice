import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { getPhotoThumb } from "../src/reports.js";
import { call, friend, owner } from "./helpers.js";

const BIG = new Uint8Array(4000).fill(9);
const SMALL = new Uint8Array(100).fill(5);

// A stand-in for Cloudflare's Images binding: records each call and returns `out`.
function fakeImages(out, calls = []) {
  return {
    calls,
    input(stream) {
      const chain = {
        transform(t) { calls.push(t); return chain; },
        output() {
          if (out instanceof Error) throw out;
          return { response: () => new Response(out) };
        },
      };
      return chain;
    },
  };
}

async function photo(publicId, status = "featured") {
  await env.PHOTOS.put(`photo:${publicId}`, BIG);
  await env.DB.prepare(
    `INSERT INTO photos (id, public_id, lake_id, friend_id, created_at, status) VALUES (?, ?, 'w1', 'f', '2026-12-01', ?)`,
  ).bind(crypto.randomUUID(), publicId, status).run();
}

const req = new Request("https://worker.test/");

describe("photo thumbnails", () => {
  it("makes a small copy once, saves it, and serves the saved copy after that", async () => {
    await photo("t1");
    const calls = [];
    const e = { ...env, IMAGES: fakeImages(SMALL, calls) };
    const r1 = await getPhotoThumb(e, req, "t1");
    expect(r1.headers.get("Content-Type")).toBe("image/jpeg");
    expect((await r1.arrayBuffer()).byteLength).toBe(100);
    expect(calls).toHaveLength(1);
    expect(calls[0].width).toBeLessThanOrEqual(640);
    const r2 = await getPhotoThumb(e, req, "t1");
    expect((await r2.arrayBuffer()).byteLength).toBe(100);
    expect(calls).toHaveLength(1); // served from the saved copy
  });

  it("falls back to the full photo when resizing fails or isn't set up", async () => {
    await photo("t2");
    const r = await getPhotoThumb({ ...env, IMAGES: fakeImages(new Error("9432")) }, req, "t2");
    expect((await r.arrayBuffer()).byteLength).toBe(4000);
    const r2 = await getPhotoThumb({ ...env, IMAGES: undefined }, req, "t2");
    expect((await r2.arrayBuffer()).byteLength).toBe(4000);
  });

  it("keeps removed photos hidden", async () => {
    await photo("t3", "rejected");
    await expect(getPhotoThumb({ ...env, IMAGES: fakeImages(SMALL) }, req, "t3")).rejects.toMatchObject({ status: 404 });
  });

  it("is reachable at /api/photos/:id/thumb, and removing a photo removes its small copy", async () => {
    const ok = await owner();
    const fk = await friend(ok);
    const JPEG = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(7)));
    await call("POST", "/api/reports", { body: { idem_key: crypto.randomUUID(), lake_id: "w1", rating: "skated", photo: JPEG }, token: fk });
    const { public_id } = await env.DB.prepare("SELECT public_id FROM photos").first();
    expect((await call("GET", `/api/photos/${public_id}/thumb`)).status).toBe(200);
    await env.PHOTOS.put(`thumb:${public_id}`, SMALL);
    expect((await call("DELETE", `/api/owner/photos/${public_id}`, { token: ok })).status).toBe(200);
    expect(await env.PHOTOS.get(`thumb:${public_id}`)).toBeNull();
    expect((await call("GET", `/api/photos/${public_id}/thumb`)).status).toBe(404);
  });
});
