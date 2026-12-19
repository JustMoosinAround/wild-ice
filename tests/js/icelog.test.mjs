import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GRADES, isGoodGrade, ratingFor, HAZARDS, GRADE_GUIDE, reportSummary, getDevice, setDevice, clearDevice, queueReport, queuedReports,
  flushReports, loadLake, postComment, redeemInvite, inviteCodeFromHash, inviteCodeFromText,
  makeReport, checkDevice, clearLegacy, inviteDecision, getSaved, setSaved, getSkated, account, readPage,
} from "../../site/icelog.js";

function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

function fakeFetch(handler) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : undefined });
    const [status, body] = await handler(url, init, calls.length);
    return new Response(JSON.stringify(body ?? {}), { status });
  };
  f.calls = calls;
  return f;
}

const BASE = "https://ice.example";

test("GRADES order and isGoodGrade", () => {
  assert.equal(GRADES.length, 15);
  assert.equal(GRADES[0], "A+");
  assert.equal(GRADES.at(-1), "F-");
  assert.equal(isGoodGrade("C-"), true);
  assert.equal(isGoodGrade("D+"), false);
  assert.equal(isGoodGrade("B", "B+"), false);
});

test("device key round trip", () => {
  const s = memStore();
  assert.equal(getDevice(s), null);
  setDevice(s, { key: "k", name: "Pat", role: "friend" });
  assert.deepEqual(getDevice(s), { key: "k", name: "Pat", role: "friend" });
  clearDevice(s);
  assert.equal(getDevice(s), null);
});

test("queued report gets one idem_key and is removed after 200", async () => {
  const s = memStore();
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  queueReport(s, { lake_id: "w1", rating: "skated", grade: "B" });
  const key = queuedReports(s)[0].idem_key;
  assert.ok(key && key.length >= 8);
  const f = fakeFetch(() => [200, { id: "r1" }]);
  const r = await flushReports({ fetch: f, storage: s, base: BASE });
  assert.deepEqual(r, { sent: 1, left: 0, revoked: false });
  assert.equal(f.calls[0].url, `${BASE}/api/reports`);
  assert.equal(f.calls[0].init.headers.Authorization, "Bearer dev");
  assert.equal(f.calls[0].body.idem_key, key);
  assert.equal(queuedReports(s).length, 0);
});

test("network error keeps the queue, and the retry reuses the idem_key", async () => {
  const s = memStore();
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  queueReport(s, { lake_id: "w1", rating: "water" });
  const key = queuedReports(s)[0].idem_key;
  const down = async () => { throw new TypeError("Failed to fetch"); };
  assert.deepEqual(await flushReports({ fetch: down, storage: s, base: BASE }), { sent: 0, left: 1, revoked: false });
  const f = fakeFetch(() => [200, { id: "r1" }]);
  await flushReports({ fetch: f, storage: s, base: BASE });
  assert.equal(f.calls[0].body.idem_key, key);
});

test("server error keeps the queue; a rejected report is dropped", async () => {
  const s = memStore();
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  queueReport(s, { lake_id: "w1", rating: "skated", grade: "Z" });
  queueReport(s, { lake_id: "w2", rating: "snow" });
  const f = fakeFetch((url, init, n) => (n === 1 ? [400, { error: "Unknown grade" }] : [503, {}]));
  const r = await flushReports({ fetch: f, storage: s, base: BASE });
  assert.deepEqual(r, { sent: 0, left: 1, revoked: false, rejected: ["Unknown grade"] });
  assert.equal(queuedReports(s)[0].lake_id, "w2");
});

test("401 clears the device but keeps unsent reports for the next log in", async () => {
  const s = memStore();
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  queueReport(s, { lake_id: "w1", rating: "skated" });
  queueReport(s, { lake_id: "w2", rating: "skated" });
  const f = fakeFetch(() => [401, { error: "Not signed in" }]);
  const r = await flushReports({ fetch: f, storage: s, base: BASE });
  assert.equal(r.revoked, true);
  assert.equal(r.left, 2);
  assert.equal(getDevice(s), null);
  assert.equal(queuedReports(s).length, 2);
  assert.equal(f.calls.length, 1);
});

test("fourth queued photo drops the oldest photo but keeps its report", () => {
  const s = memStore();
  for (let i = 0; i < 4; i++) queueReport(s, { lake_id: `w${i}`, rating: "skated", photo: `p${i}` });
  const q = queuedReports(s);
  assert.equal(q.length, 4);
  assert.equal(q[0].photo, undefined);
  assert.deepEqual(q.slice(1).map((r) => r.photo), ["p1", "p2", "p3"]);
});

test("no device: flush does nothing", async () => {
  const s = memStore();
  queueReport(s, { lake_id: "w1", rating: "skated" });
  const f = fakeFetch(() => [200, {}]);
  assert.deepEqual(await flushReports({ fetch: f, storage: s, base: BASE }), { sent: 0, left: 1, revoked: false });
  assert.equal(f.calls.length, 0);
});

test("loadLake and postComment", async () => {
  const s = memStore();
  const f = fakeFetch((url) => (url.endsWith("/api/lakes/w1")
    ? [200, { comments: [{ name: "Sam", text: "hi", created_at: "x" }], photos: [] }]
    : [200, { status: "pending" }]));
  assert.equal((await loadLake("w1", { fetch: f, base: BASE })).comments[0].name, "Sam");
  const r = await postComment({ lake_id: "w1", name: "Sam", text: "hi", turnstile_token: "t" }, { fetch: f, storage: s, base: BASE });
  assert.deepEqual(r, { ok: true, status: "pending" });
  assert.equal(f.calls[1].init.headers.Authorization, undefined);
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  await postComment({ lake_id: "w1", name: "Pat", text: "hi" }, { fetch: f, storage: s, base: BASE });
  assert.equal(f.calls[2].init.headers.Authorization, "Bearer dev");
});

test("postComment surfaces the server's message", async () => {
  const f = fakeFetch(() => [429, { error: "Too many comments, try again later" }]);
  const r = await postComment({ lake_id: "w1", name: "S", text: "x" }, { fetch: f, storage: memStore(), base: BASE });
  assert.deepEqual(r, { ok: false, error: "Too many comments, try again later" });
});

test("redeemInvite stores the device", async () => {
  const s = memStore();
  const f = fakeFetch(() => [200, { device_key: "dk", name: "Pat", role: "friend" }]);
  const r = await redeemInvite("code1", "Pat", { fetch: f, storage: s, base: BASE });
  assert.deepEqual(r, { ok: true, name: "Pat", role: "friend" });
  assert.deepEqual(getDevice(s), { key: "dk", name: "Pat", role: "friend" });
  assert.deepEqual(f.calls[0].body, { code: "code1", name: "Pat" });
  const used = fakeFetch(() => [410, { error: "This invite was already used" }]);
  assert.deepEqual(await redeemInvite("code1", "Pat", { fetch: used, storage: memStore(), base: BASE }),
    { ok: false, error: "This invite was already used" });
});

test("inviteCodeFromHash reads only a well-formed invite", () => {
  assert.equal(inviteCodeFromHash("#invite=Qv2lif-B2_sS"), "Qv2lif-B2_sS");
  assert.equal(inviteCodeFromHash("#lake=w1"), null);
  assert.equal(inviteCodeFromHash("#invite="), null);
  assert.equal(inviteCodeFromHash("#invite=<script>"), null);
});

test("inviteCodeFromText takes a pasted invite link or code", () => {
  assert.equal(inviteCodeFromText(" https://x.github.io/wild-ice/#invite=Qv2lif-B2_sS \n"), "Qv2lif-B2_sS");
  assert.equal(inviteCodeFromText("Qv2lif-B2_sS"), "Qv2lif-B2_sS");
  assert.equal(inviteCodeFromText("https://x.github.io/wild-ice/#lake=w1"), null);
  assert.equal(inviteCodeFromText("hello"), null);
  assert.equal(inviteCodeFromText(""), null);
});

test("makeReport keeps the day it was logged, not the day it is sent", () => {
  const r = makeReport({ lakeId: "w1", rating: "skated", grade: "B+", note: " glassy ", day: "2026-11-14" });
  assert.deepEqual(r, { lake_id: "w1", rating: "skated", grade: "B+", note: "glassy", day: "2026-11-14" });
  const water = makeReport({ lakeId: "w1", rating: "water", grade: "F", hazards: ["open_water", "open_water", "bogus"], day: "d" });
  assert.equal(water.grade, "F");
  assert.deepEqual(water.hazards, ["open_water"]);
  assert.equal(makeReport({ lakeId: "w1", rating: "skated", grade: "E", day: "d" }).grade, undefined);
  assert.equal(makeReport({ lakeId: "w1", rating: "skated", grade: "A", hazards: [], day: "d" }).hazards, undefined);
  const withPhoto = makeReport({ lakeId: "w1", rating: "rough", day: "d", photo: { jpegBase64: "AA", gps: { lat: 61, lon: -149 } },
    gps: { lat: 1, lon: 2, source: "device" } });
  assert.deepEqual(withPhoto.gps, { lat: 61, lon: -149, source: "photo" });
  assert.equal(withPhoto.photo, "AA");
});

test("makeReport sends field measurements in metric, only the ones filled in", () => {
  const r = makeReport({ lakeId: "w1", rating: "skated", day: "d",
    measures: { ice_in: 4, white_in: 1, snow_in: 0, water_f: 34, stage: "full" } });
  assert.equal(r.ice_cm, 10.2);
  assert.equal(r.white_ice_cm, 2.5);
  assert.equal(r.snow_cm, 0);          // a measured zero is data
  assert.equal(r.water_c, 1.1);
  assert.equal(r.stage, "full");
  const some = makeReport({ lakeId: "w1", rating: "water", day: "d", measures: { ice_in: null, water_f: 38, stage: "" } });
  assert.deepEqual(Object.keys(some).filter((k) => /_cm|_c$|stage/.test(k)), ["water_c"]);
  assert.equal(some.water_c, 3.3);
});

test("server trouble gives up on one report after 6 tries (photo dropped after 3), others go through", async () => {
  const s = memStore();
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  queueReport(s, { lake_id: "w1", rating: "skated", photo: "big" });
  queueReport(s, { lake_id: "w2", rating: "snow" });
  const f = fakeFetch((url, init) => (JSON.parse(init.body).lake_id === "w1" ? [503, {}] : [200, { id: "x" }]));
  let r;
  for (let i = 0; i < 3; i++) r = await flushReports({ fetch: f, storage: s, base: BASE });
  assert.equal(queuedReports(s)[0].photo, undefined);
  for (let i = 0; i < 3; i++) r = await flushReports({ fetch: f, storage: s, base: BASE });
  assert.equal(r.sent, 1);
  assert.equal(queuedReports(s).length, 0);
  assert.deepEqual(r.rejected, ["Couldn't send a report after several tries"]);
});

test("two sends at once never lose a report", async () => {
  const s = memStore();
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  queueReport(s, { lake_id: "w1", rating: "skated" });
  let release;
  const gate = new Promise((r) => { release = r; });
  const f = fakeFetch(async (url, init) => { if (JSON.parse(init.body).lake_id === "w1") await gate; return [200, { id: "x" }]; });
  const a = flushReports({ fetch: f, storage: s, base: BASE });
  queueReport(s, { lake_id: "w2", rating: "snow" });
  const b = flushReports({ fetch: f, storage: s, base: BASE });
  release();
  await Promise.all([a, b]);
  await flushReports({ fetch: f, storage: s, base: BASE });
  const sent = f.calls.map((c) => c.body.lake_id).sort();
  assert.deepEqual([...new Set(sent)], ["w1", "w2"]);
  assert.equal(queuedReports(s).length, 0);
});

test("checkDevice clears a switched-off phone at startup", async () => {
  const s = memStore();
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  queueReport(s, { lake_id: "w1", rating: "skated" });
  assert.equal(await checkDevice({ fetch: fakeFetch(() => [401, {}]), storage: s, base: BASE }), "revoked");
  assert.equal(getDevice(s), null);
  assert.equal(queuedReports(s).length, 1);
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  assert.equal(await checkDevice({ fetch: fakeFetch(() => [200, { name: "Pat", role: "friend" }]), storage: s, base: BASE }), "ok");
  assert.equal(await checkDevice({ fetch: async () => { throw new TypeError("offline"); }, storage: s, base: BASE }), "unknown");
  assert.ok(getDevice(s));
});

test("clearLegacy removes the old GitHub token and reports unsent old ratings", () => {
  const s = memStore();
  s.setItem("wildice.creds", JSON.stringify({ token: "github_pat_x", repo: "a/b" }));
  s.setItem("wildice.queue", JSON.stringify([{ path: "ratings/x" }, { path: "prefs/y" }]));
  assert.equal(clearLegacy(s), 2);
  assert.equal(s.getItem("wildice.creds"), null);
  assert.equal(s.getItem("wildice.queue"), null);
  assert.equal(clearLegacy(s), 0);
});

test("inviteDecision protects an already-signed-in phone", () => {
  assert.equal(inviteDecision(null), "join");
  assert.equal(inviteDecision({ role: "friend" }), "confirm");
  assert.equal(inviteDecision({ role: "owner" }), "refuse");
});


test("saved lakes sync through the worker when this phone has joined", async () => {
  const s = memStore();
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  const f = fakeFetch((url, init) => [200, init.method === "GET" || !init.method ? { lakes: ["w1"] } : { ok: true }]);
  assert.deepEqual(await getSaved({ fetch: f, storage: s, base: BASE }), ["w1"]);
  await setSaved("w2", true, { fetch: f, storage: s, base: BASE });
  await setSaved("w1", false, { fetch: f, storage: s, base: BASE });
  assert.equal(f.calls[1].url, `${BASE}/api/saved`);
  assert.deepEqual(f.calls[1].body, { lake_id: "w2" });
  assert.equal(f.calls[2].init.method, "DELETE");
  assert.equal(f.calls[2].url, `${BASE}/api/saved/w1`);
  assert.equal(f.calls[2].init.headers.Authorization, "Bearer dev");
});

test("without an invite, saved lakes stay on the phone and nothing is fetched", async () => {
  const s = memStore();
  const f = fakeFetch(() => [500, {}]);
  await setSaved("w2", true, { fetch: f, storage: s, base: BASE });
  await setSaved("w3", true, { fetch: f, storage: s, base: BASE });
  await setSaved("w2", false, { fetch: f, storage: s, base: BASE });
  assert.deepEqual(await getSaved({ fetch: f, storage: s, base: BASE }), ["w3"]);
  assert.deepEqual(await getSkated({ fetch: f, storage: s, base: BASE }), []);
  assert.equal(f.calls.length, 0);
});

test("skated list comes from the worker", async () => {
  const s = memStore();
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  const f = fakeFetch(() => [200, { lakes: [{ lake_id: "w1", day: "2026-01-05" }] }]);
  assert.deepEqual(await getSkated({ fetch: f, storage: s, base: BASE }), [{ lake_id: "w1", day: "2026-01-05" }]);
  assert.equal(f.calls[0].url, `${BASE}/api/me/skated`);
});

test("a report from a track carries its minutes and the lake point", () => {
  const r = makeReport({ lakeId: "w1", rating: "skated", grade: "A", day: "2025-02-08",
    trackMinutes: 42, point: { lat: 60.42, lon: -150.3 } });
  assert.equal(r.track_minutes, 42);
  assert.deepEqual(r.gps, { lat: 60.42, lon: -150.3, source: "device" });
  assert.equal(r.day, "2025-02-08");
});

test("a track report has a stable key, so uploading the same file twice queues it once", () => {
  const s = memStore();
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  const a = makeReport({ lakeId: "w1", rating: "skated", day: "2025-02-08", trackMinutes: 42, point: { lat: 1, lon: 2 }, storage: s });
  const b = makeReport({ lakeId: "w1", rating: "skated", day: "2025-02-08", trackMinutes: 42, point: { lat: 1, lon: 2 }, storage: s });
  assert.ok(a.idem_key && a.idem_key === b.idem_key && a.idem_key.length <= 64);
  queueReport(s, a);
  queueReport(s, b);
  assert.equal(queuedReports(s).length, 1);
  assert.equal(queuedReports(s)[0].idem_key, a.idem_key);
});

test("lakes saved before joining move to the worker on the first sync", async () => {
  const s = memStore();
  const none = fakeFetch(() => [500, {}]);
  await setSaved("w7", true, { fetch: none, storage: s, base: BASE });
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  const f = fakeFetch((url, init) => [200, init.method === "POST" ? { ok: true } : { lakes: ["w1", "w7"] }]);
  assert.deepEqual(await getSaved({ fetch: f, storage: s, base: BASE }), ["w1", "w7"]);
  assert.deepEqual(f.calls.filter((c) => c.init.method === "POST").map((c) => c.body), [{ lake_id: "w7" }]);
  const g = fakeFetch(() => [200, { lakes: ["w1", "w7"] }]);
  await getSaved({ fetch: g, storage: s, base: BASE });
  assert.equal(g.calls.filter((c) => c.init.method === "POST").length, 0);
});

test("offline, a member still sees the last saved list", async () => {
  const s = memStore();
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  await getSaved({ fetch: fakeFetch(() => [200, { lakes: ["w1"] }]), storage: s, base: BASE });
  const down = async () => { throw new TypeError("Failed to fetch"); };
  assert.deepEqual(await getSaved({ fetch: down, storage: s, base: BASE }), ["w1"]);
});


test("account calls send this phone's key; deleting the account or signing this phone out forgets the key", async () => {
  const s = memStore();
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  const f = fakeFetch(() => [200, { ok: true }]);
  const opts = { fetch: f, storage: s, base: BASE };
  await account.rename("Pat Q", opts);
  assert.equal(f.calls[0].init.method, "PUT");
  assert.deepEqual(f.calls[0].body, { name: "Pat Q" });
  assert.equal(f.calls[0].init.headers.Authorization, "Bearer dev");
  assert.equal(getDevice(s).name, "Pat Q");
  await account.signOut({ id: "abc", current: false }, opts);
  assert.equal(f.calls[1].url, `${BASE}/api/me/devices/abc`);
  assert.ok(getDevice(s));
  await account.signOut({ id: "def", current: true }, opts);
  assert.equal(getDevice(s), null);
  setDevice(s, { key: "dev", name: "Pat", role: "friend" });
  assert.equal((await account.remove(opts)).ok, true);
  assert.equal(f.calls.at(-1).url, `${BASE}/api/me/delete`);
  assert.equal(getDevice(s), null);
});

test("readPage sends the photo with the device key and returns the read", async () => {
  const storage = memStore();
  setDevice(storage, { key: "k1" });
  const f = fakeFetch(async () => [200, { read: { page: "lake_visit_v2", lake: "Mirror Lake" } }]);
  const r = await readPage({ jpegBase64: "abc" }, { fetch: f, storage, base: "https://w" });
  assert.deepEqual(r, { ok: true, read: { page: "lake_visit_v2", lake: "Mirror Lake" } });
  assert.equal(f.calls[0].url, "https://w/api/read-page");
  assert.equal(f.calls[0].init.headers.Authorization, "Bearer k1");
  assert.deepEqual(f.calls[0].body, { photo: "abc" });
});

test("readPage gives the worker's message, or no connection", async () => {
  const storage = memStore();
  setDevice(storage, { key: "k1" });
  const busy = fakeFetch(async () => [503, { error: "The page reader is busy, try again later" }]);
  assert.deepEqual(await readPage({ jpegBase64: "abc" }, { fetch: busy, storage, base: "" }),
    { ok: false, error: "The page reader is busy, try again later" });
  const down = async () => { throw new TypeError("offline"); };
  assert.deepEqual(await readPage({ jpegBase64: "abc" }, { fetch: down, storage, base: "" }),
    { ok: false, error: "No connection, try again" });
});

test("readPage shows the owner why a read failed", async () => {
  const storage = memStore();
  setDevice(storage, { key: "k1" });
  const f = fakeFetch(async () => [503, { error: "The page reader is busy, try again later", detail: "scout: 3040: Capacity" }]);
  assert.deepEqual(await readPage({ jpegBase64: "abc" }, { fetch: f, storage, base: "" }),
    { ok: false, error: "The page reader is busy, try again later (scout: 3040: Capacity)" });
});

test("ratingFor: the grade picks skated or rough; open water and snow count only with an F", () => {
  assert.equal(ratingFor("A+"), "skated");
  assert.equal(ratingFor("C-"), "skated");
  assert.equal(ratingFor("D+"), "rough");
  assert.equal(ratingFor("F"), "rough");
  assert.equal(ratingFor("B", ["open_water", "snow"]), "skated"); // patches, not the whole lake
  assert.equal(ratingFor("D", ["open_water"]), "rough");
  assert.equal(ratingFor("F-", ["open_water"]), "water");
  assert.equal(ratingFor("F+", ["snow"]), "snow");
  assert.equal(ratingFor("F", ["snow", "open_water"]), "water");
  assert.equal(GRADE_GUIDE.map(([g]) => g).join(""), "ABCDF");
  assert.equal(HAZARDS.length, 5);
});

test("reportSummary leads with the grade; old reports show their condition", () => {
  assert.equal(reportSummary({ rating: "skated", grade: "B+" }), "B+");
  assert.equal(reportSummary({ rating: "water", grade: "F", hazards: "cracks,open_water" }), "F · Cracks · Open water");
  assert.equal(reportSummary({ rating: "rough", grade: "D", hazards: ["ridges"] }), "D · Pressure ridges");
  assert.equal(reportSummary({ rating: "snow" }), "Snow covered");
  assert.equal(reportSummary({ rating: "skated", hazards: "lava" }), "Skateable");
});

import { replies } from "../../site/icelog.js";

test("replies.list asks for one post's replies", async () => {
  const fetch = fakeFetch(() => [200, { replies: [{ id: "a", text: "hi" }] }]);
  const got = await replies.list({ fetch, storage: memStore(), base: BASE }, "report:r1");
  assert.deepEqual(got, [{ id: "a", text: "hi" }]);
  assert.equal(fetch.calls[0].url, `${BASE}/api/replies?target=report%3Ar1`);
  assert.equal(await replies.list({ fetch: fakeFetch(() => [500, {}]), storage: memStore(), base: BASE }, "report:r1"), null);
});

test("replies.post sends the text with this phone's key, or says what went wrong", async () => {
  const storage = memStore();
  setDevice(storage, { key: "k1", name: "Pat" });
  const fetch = fakeFetch(() => [200, { reply: { id: "a", text: "nice" } }]);
  assert.deepEqual(await replies.post({ fetch, storage, base: BASE }, "comment:c1", "nice"), { reply: { id: "a", text: "nice" } });
  assert.equal(fetch.calls[0].url, `${BASE}/api/replies`);
  assert.equal(fetch.calls[0].init.method, "POST");
  assert.deepEqual(fetch.calls[0].body, { target: "comment:c1", text: "nice" });
  assert.equal(fetch.calls[0].init.headers.Authorization, "Bearer k1");
  const bad = await replies.post({ fetch: fakeFetch(() => [400, { error: "Links aren't allowed in comments" }]), storage, base: BASE }, "comment:c1", "www.x.com/a");
  assert.deepEqual(bad, { error: "Links aren't allowed in comments" });
});

test("replies.hide (owner) posts to the hide route and reports success", async () => {
  const storage = memStore();
  setDevice(storage, { key: "own", name: "Owner", role: "owner" });
  const fetch = fakeFetch(() => [200, { ok: true }]);
  assert.equal(await replies.hide({ fetch, storage, base: BASE }, "rep-1"), true);
  assert.equal(fetch.calls[0].url, `${BASE}/api/replies/rep-1/hide`);
  assert.equal(fetch.calls[0].init.method, "POST");
  assert.equal(fetch.calls[0].init.headers.Authorization, "Bearer own");
  assert.equal(await replies.hide({ fetch: fakeFetch(() => [403, {}]), storage, base: BASE }, "rep-1"), false);
});
