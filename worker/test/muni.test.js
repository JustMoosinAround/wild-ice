import { describe, expect, it } from "vitest";
import { call, friend, owner } from "./helpers.js";

const west = { place_id: "r2375186", condition: "Establishing Ice (Closed)", depth_in: 11.5, muni_day: "2026-12-18", source: "muni" };
const oval = { place_id: "a-cuddy-oval", condition: "Excellent", depth_in: null, muni_day: "2026-12-18", source: "muni" };

describe("muni status", () => {
  it("only the owner saves; everyone reads", async () => {
    const ok = await owner();
    const fk = await friend(ok, "Pat");
    expect((await call("PUT", "/api/owner/muni", { body: { rows: [west] } })).status).toBe(401);
    expect((await call("PUT", "/api/owner/muni", { body: { rows: [west] }, token: fk })).status).toBe(403);
    const r = await call("PUT", "/api/owner/muni", { body: { rows: [west, oval] }, token: ok });
    expect(await r.json()).toEqual({ saved: 2, kept: 0 });
    const rows = (await (await call("GET", "/api/muni")).json()).rows;
    expect(rows).toHaveLength(2);
    expect(rows.find((x) => x.place_id === "r2375186")).toMatchObject(west);
    expect(rows.find((x) => x.place_id === "a-cuddy-oval")).toMatchObject(oval);
  });

  it("an older paste doesn't overwrite a newer row", async () => {
    const ok = await owner();
    await call("PUT", "/api/owner/muni", { body: { rows: [west] }, token: ok });
    const r = await call("PUT", "/api/owner/muni", { body: { rows: [{ ...west, depth_in: 9, muni_day: "2026-12-10" }] }, token: ok });
    expect(await r.json()).toEqual({ saved: 0, kept: 1 });
    const row = (await (await call("GET", "/api/muni")).json()).rows[0];
    expect(row).toMatchObject({ depth_in: 11.5, muni_day: "2026-12-18" });
  });

  it("checks every field", async () => {
    const ok = await owner();
    for (const bad of [{ place_id: "x!" }, { condition: "x".repeat(200) }, { condition: "see https://x.co/" },
      { depth_in: 500 }, { muni_day: "2026-13-40" }, { source: "robot" }, { facts: "y".repeat(200) }]) {
      expect((await call("PUT", "/api/owner/muni", { body: { rows: [{ ...west, ...bad }] }, token: ok })).status).toBe(400);
    }
  });
});
