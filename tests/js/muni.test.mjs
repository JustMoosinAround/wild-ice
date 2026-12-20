import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isStale, matchRows, muniTone, newestStatus, parseMuniPage } from "../../site/muni.js";

const page = readFileSync(new URL("../fixtures/muni-2026-12-18.txt", import.meta.url), "utf8");

test("parseMuniPage reads both tables and their dates", () => {
  const p = parseMuniPage(page);
  assert.equal(p.lakeDay, "2026-12-18");
  assert.equal(p.rinkDay, "2026-12-18");
  assert.equal(p.rows.length, 11);
  const by = (n) => p.rows.find((r) => r.name === n);
  assert.deepEqual(by("Westchester Lagoon"), { table: "lake", name: "Westchester Lagoon", depthIn: 11.5, condition: "Establishing Ice (Closed)" });
  assert.deepEqual(by("Jewel Lake"), { table: "fishing", name: "Jewel Lake", depthIn: 12, condition: "N/A" });
  assert.deepEqual(by("Bonnie Cusack Memorial Rinks"),
    { table: "rink", name: "Bonnie Cusack Memorial Rinks", depthIn: null, condition: "Maintained by Alpine Services 907-277-2050" });
  assert.equal(by("Cuddy Family Midtown Park - Skating Oval").condition, "Excellent");
  assert.ok(!p.rows.some((r) => /Trail Grooming/.test(r.name)));
});

test("rows copied as tab-separated lines parse the same", () => {
  const tabbed = page
    .replace(/\n\t\n/g, "\t")          // "Name\n\t\n11 in" -> "Name\t11 in"
    .replace(/\u200b/g, "\u200b  ");   // extra stray spaces
  assert.match(tabbed, /Cheney Lake\t11 in\tEstablishing Ice \(Closed\)/);
  assert.deepEqual(parseMuniPage(tabbed).rows, parseMuniPage(page).rows);
});

test("junk paste gives nothing", () => {
  assert.deepEqual(parseMuniPage("hello"), { lakeDay: null, rinkDay: null, rows: [] });
});

test("matchRows joins rows per place and lists the rest", () => {
  const places = [{ id: "a-cuddy-oval", muni_names: ["skating oval"] }, { id: "a-delaney", muni_names: ["delaney"] }];
  const m = matchRows(parseMuniPage(page), places);
  const oval = m.matched.find((x) => x.place_id === "a-cuddy-oval");
  assert.deepEqual(oval, { place_id: "a-cuddy-oval", name: "Cuddy Family Midtown Park - Skating Oval", condition: "Excellent", depth_in: null, muni_day: "2026-12-18" });
  assert.equal(m.matched.find((x) => x.place_id === "a-delaney").condition, "Good · Closed - Ice is being established");
  assert.ok(m.unmatched.includes("Tikishla - Scotty Gomez"));
  assert.ok(!m.unmatched.includes("Delaney Hockey"));
});

test("muniTone: the best word wins", () => {
  assert.equal(muniTone("Excellent"), "open");
  assert.equal(muniTone("Fair"), "fair");
  assert.equal(muniTone("Establishing Ice (Closed)"), "closed");
  assert.equal(muniTone("N/A"), "none");
  assert.equal(muniTone(null), "none");
  assert.equal(muniTone("Good · Closed - Ice is being established"), "open");
});

test("isStale after 3 days", () => {
  assert.equal(isStale("2026-12-18", "2026-12-21"), false);
  assert.equal(isStale("2026-12-18", "2026-12-22"), true);
});

test("newestStatus: newer wins, a skater report wins ties", () => {
  const row = { condition: "Good", muni_day: "2026-12-20", source: "owner" };
  const rep = { day: "2026-12-21", rating: "skated", grade: "B" };
  assert.equal(newestStatus(row, rep).from, "report");
  assert.equal(newestStatus(row, { ...rep, day: "2026-12-20" }).from, "report");
  assert.equal(newestStatus(row, null).from, "muni");
  assert.equal(newestStatus(null, null).from, null);
});

test("muniLine: the words, the date, and fading after 3 days", async () => {
  const { muniLine } = await import("../../site/muni.js");
  const oval = { condition: "Excellent", depth_in: null, muni_day: "2026-12-18", source: "muni" };
  assert.deepEqual(muniLine(oval, "2026-12-19"), { text: "Excellent · Muni, Dec 18", tone: "open", stale: false });
  assert.deepEqual(muniLine(oval, "2026-12-23"), { text: "Excellent · last Muni update Dec 18", tone: "open", stale: true });
  assert.equal(muniLine({ condition: "Establishing Ice (Closed)", depth_in: 11.5, muni_day: "2026-12-18", source: "muni" }, "2026-12-19").text,
    "Establishing Ice (Closed) · 11.5 in measured · Muni, Dec 18");
  assert.deepEqual(muniLine({ condition: "N/A", depth_in: 12, muni_day: "2026-12-18", source: "muni" }, "2026-12-19"),
    { text: "12 in measured · Muni, Dec 18", tone: "none", stale: false });
  assert.equal(muniLine({ condition: "Good", depth_in: null, muni_day: "2026-12-19", source: "owner" }, "2026-12-19").text, "Good · set by owner, Dec 19");
  assert.deepEqual(muniLine(null, "2026-12-19"), { text: "No Muni update yet", tone: "none", stale: false });
});
