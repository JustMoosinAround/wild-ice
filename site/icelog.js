// Ice Log browser client: this phone's device key, the offline report queue, photo
// preparation and calls to the Cloudflare worker. ES module, no dependencies; the
// non-DOM parts are tested in node (tests/js/icelog.test.mjs).

export const GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-",
  "D+", "D", "D-", "F+", "F", "F-"];
export const GOOD_GRADE_MIN = "C-"; // owner: A+ ... C- is worth the drive
// What each letter means (tester feedback, Dec 2026). +/- fine-tunes within a letter.
export const GRADE_GUIDE = [
  ["A", "Smooth, clear, dark. Generally flawless ice."],
  ["B", "Some texture, some hazards like cracks or variable thickness. Generally still very good skating."],
  ["C", "Prominent texture and more hazards. Beginners can find this challenging; experienced skaters make it look easy."],
  ["D", "You're glad you brought your poles: more poling than skating."],
  ["F", "Literally unskateable: thin, rotten or broken-up ice."],
];
// Hazards a skater can flag alongside the grade.
export const HAZARDS = [
  ["cracks", "Cracks"], ["ridges", "Pressure ridges"], ["thin", "Thin spots"],
  ["open_water", "Open water"], ["snow", "Snow on ice"],
];
const HAZARD_KEYS = new Set(HAZARDS.map(([k]) => k));
export const hazardName = (k) => (HAZARDS.find(([h]) => h === k) || [k, k])[1];
// The worker stores hazards as "cracks,snow"; reports made on this phone keep an array.
export const hazardList = (v) => (Array.isArray(v) ? v : String(v || "").split(",")).filter((h) => HAZARD_KEYS.has(h));
// Snow reads "Snow covered", as on the map key ("Snow on ice" stays the hazard: patches of snow).
const CONDITION = { skated: "Skateable", rough: "Rough ice", snow: "Snow covered", water: "Open water" };

// How a report reads: the grade leads, hazards follow. Reports from before every
// report had a grade fall back to their condition.
export function reportParts(rep) {
  const rest = hazardList(rep.hazards).map(hazardName);
  if (!rep.grade && rep.rating) rest.unshift(CONDITION[rep.rating] || rep.rating);
  return { grade: rep.grade || null, rest };
}
export function reportSummary(rep) {
  const { grade, rest } = reportParts(rep);
  return [grade, ...rest].filter(Boolean).join(" · ");
}

// The condition the ice model reads, from the grade and hazards. Open water or snow
// only stand for the whole lake when it was unskateable (an F); otherwise they are
// patches, and the grade says skated (C- or better) or rough (D+ or worse).
export function ratingFor(grade, hazards = []) {
  if (grade && grade[0] === "F") {
    if (hazards.includes("open_water")) return "water";
    if (hazards.includes("snow")) return "snow";
  }
  return grade && isGoodGrade(grade) ? "skated" : "rough";
}
const DEVICE_KEY = "wildice.device";
const QUEUE_KEY = "wildice.icelog.queue";
const MAX_QUEUED_PHOTOS = 3; // a resized photo is ~300 KB; browser storage is ~5 MB

export function isGoodGrade(grade, min = GOOD_GRADE_MIN) {
  return GRADES.indexOf(grade) <= GRADES.indexOf(min);
}

function read(storage, key, fallback) {
  try { return JSON.parse(storage.getItem(key)) ?? fallback; } catch { return fallback; }
}

function write(storage, key, value) {
  try { storage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

export function getDevice(storage) { return read(storage, DEVICE_KEY, null); }
export function setDevice(storage, device) { write(storage, DEVICE_KEY, device); }
export function clearDevice(storage) {
  try { storage.removeItem(DEVICE_KEY); } catch { /* ignore */ }
}

export function queuedReports(storage) { return read(storage, QUEUE_KEY, []); }

// Add a report to the send queue. Its idem_key lets the worker save a resend once.
export function queueReport(storage, report) {
  const q = queuedReports(storage);
  const idem = report.idem_key || crypto.randomUUID();
  if (q.some((r) => r.idem_key === idem)) return; // the same track file again
  q.push({ ...report, idem_key: idem });
  let photos = q.filter((r) => r.photo).length;
  for (const r of q) {
    if (photos <= MAX_QUEUED_PHOTOS) break;
    if (r.photo) { delete r.photo; photos--; }
  }
  write(storage, QUEUE_KEY, q);
}

async function call(base, path, { fetch, method = "GET", body, token }) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`${base}${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try { data = await r.json(); } catch { /* empty or not JSON */ }
  return { status: r.status, data };
}

const MAX_TRIES = 6;        // network/server failures before a report is given up
const PHOTO_TRIES = 3;      // ...and before its photo is dropped (it may be what fails)
let inflight = null;

function updateQueue(storage, fn) {
  write(storage, QUEUE_KEY, fn(queuedReports(storage)));
}

// Send queued reports in order, one send at a time (a second call waits for the first).
// 401 = this phone's login is no longer good: forget the key but keep the queue, so the
// reports go out after the next log in. 400/413 =
// the report can never succeed: drop it. Network or server trouble: count a try, keep
// it for later, and stop; a report that keeps failing loses its photo, then gives up,
// so it can never block the ones behind it.
export function flushReports(opts) {
  const run = () => sendAll(opts);
  inflight = (inflight || Promise.resolve()).then(run, run);
  return inflight;
}

async function sendAll({ fetch, storage, base }) {
  const device = getDevice(storage);
  const out = { sent: 0, left: queuedReports(storage).length, revoked: false };
  if (!device || !out.left) return out;
  const rejected = [];
  for (;;) {
    const head = queuedReports(storage)[0];
    if (!head) break;
    const drop = () => updateQueue(storage, (q) => q.filter((r) => r.idem_key !== head.idem_key));
    let res = null;
    try {
      const { tries, ...body } = head;
      res = await call(base, "/api/reports", { fetch, method: "POST", body, token: device.key });
    } catch { /* network trouble: handled below */ }
    if (res && res.status === 401) {
      clearDevice(storage);
      return { sent: out.sent, left: queuedReports(storage).length, revoked: true };
    }
    if (res && res.status === 200) { out.sent++; drop(); continue; }
    if (res && res.status >= 400 && res.status < 500) {
      rejected.push(res.data.error || `HTTP ${res.status}`);
      drop();
      continue;
    }
    const tries = (head.tries || 0) + 1;
    if (tries >= MAX_TRIES) {
      rejected.push("Couldn't send a report after several tries");
      drop();
      continue;
    }
    updateQueue(storage, (q) => q.map((r) => {
      if (r.idem_key !== head.idem_key) return r;
      const next = { ...r, tries };
      if (tries >= PHOTO_TRIES) delete next.photo;
      return next;
    }));
    break;
  }
  out.left = queuedReports(storage).length;
  if (rejected.length) out.rejected = rejected;
  return out;
}

// The report to queue: keeps the day it was logged (it may be sent days later).
// A per-phone random tag, so two skaters' identical track reports don't share a key.
function phoneSalt(storage) {
  let salt = read(storage, "wildice.salt", null);
  if (!salt) { salt = crypto.randomUUID().slice(0, 8); write(storage, "wildice.salt", salt); }
  return salt;
}

// Freeze-up stages, in order (worker/src/reports.js STAGES).
export const STAGES = [["open", "Open water"], ["edges", "Ice at the edges"],
  ["partial", "Partly covered"], ["full", "Fully covered"]];

// Field measurements typed in inches and degrees F, sent in cm and degrees C (one decimal).
function addMeasures(r, m) {
  if (!m) return;
  const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  const r1 = (v) => Math.round(v * 10) / 10;
  const inch = { ice_in: "ice_cm", white_in: "white_ice_cm", snow_in: "snow_cm" };
  for (const [from, to] of Object.entries(inch)) {
    const v = num(m[from]);
    if (v !== null) r[to] = r1(v * 2.54);
  }
  const f = num(m.water_f);
  if (f !== null) r.water_c = r1((f - 32) * 5 / 9);
  if (STAGES.some(([s]) => s === m.stage)) r.stage = m.stage;
}

export function makeReport({ lakeId, rating, grade, hazards, note, story, photo, gps, day, trackMinutes, point, storage, via, track, measures }) {
  const r = { lake_id: lakeId, rating };
  addMeasures(r, measures);
  if (track && trackMinutes) r.track = track; // {pts, ice}: kept by the worker for the heatmap
  if (via) r.via = via; // "strava": its track details are never shown to others
  if (grade && GRADES.includes(grade)) r.grade = grade;
  const hz = [...new Set(hazards || [])].filter((h) => HAZARD_KEYS.has(h));
  if (hz.length) r.hazards = hz;
  const n = (note || "").trim().slice(0, 300);
  if (n) r.note = n;
  const st = (story || "").trim().slice(0, 1000);
  if (st) r.story = st; // public trip report
  if (photo) r.photo = photo.jpegBase64;
  // A track's point on the lake beats a photo's GPS; both beat the phone's location.
  const where = point ? { lat: point.lat, lon: point.lon, source: "device" }
    : photo && photo.gps ? { ...photo.gps, source: "photo" } : gps;
  if (trackMinutes) {
    r.track_minutes = Math.round(trackMinutes);
    // Same file uploaded twice = same report: the worker saves a key once.
    r.idem_key = `trk-${storage ? phoneSalt(storage) : "x"}-${lakeId}-${day}-${r.track_minutes}`;
  }
  if (where) r.gps = where;
  r.day = day;
  return r;
}

// At startup: is this phone's key still good? "revoked" clears it; unsent reports stay queued.
export async function checkDevice({ fetch, storage, base }) {
  const device = getDevice(storage);
  if (!device) return "none";
  try {
    const res = await call(base, "/api/me", { fetch, token: device.key });
    if (res.status === 401) {
      clearDevice(storage);
      return "revoked";
    }
    return res.status === 200 ? "ok" : "unknown";
  } catch {
    return "unknown";
  }
}

// The map used to save through the owner's GitHub token: remove that token and its old
// queue for good. Returns how many old unsent items were dropped.
export function clearLegacy(storage) {
  const old = read(storage, "wildice.queue", []);
  try {
    storage.removeItem("wildice.creds");
    storage.removeItem("wildice.queue");
  } catch { /* ignore */ }
  return Array.isArray(old) ? old.length : 0;
}

// An invite link opened on a phone that is already signed in.
export function inviteDecision(device) {
  if (!device) return "join";
  return device.role === "owner" ? "refuse" : "confirm";
}

export async function loadLake(lakeId, { fetch, base, storage }) {
  const res = await call(base, `/api/lakes/${encodeURIComponent(lakeId)}`, { fetch, token: storage ? getDevice(storage)?.key : undefined });
  return res.status === 200 ? res.data : { comments: [], photos: [], reports: [] };
}

export async function postComment(comment, { fetch, storage, base }) {
  const device = getDevice(storage);
  try {
    const res = await call(base, "/api/comments", { fetch, method: "POST", body: comment, token: device?.key });
    if (res.status === 200) return { ok: true, status: res.data.status };
    return { ok: false, error: res.data.error || "Couldn't post, try again" };
  } catch {
    return { ok: false, error: "No connection, try again" };
  }
}

export async function redeemInvite(code, name, { fetch, storage, base }) {
  try {
    const res = await call(base, "/api/invites/redeem", { fetch, method: "POST", body: { code, name } });
    if (res.status !== 200) return { ok: false, error: res.data.error || "That invite didn't work" };
    setDevice(storage, { key: res.data.device_key, name: res.data.name, role: res.data.role });
    return { ok: true, name: res.data.name, role: res.data.role };
  } catch {
    return { ok: false, error: "No connection, try again" };
  }
}

// Kudos on a trip report (members only): toggles; returns {kudos, gave_kudos} or null.
export async function giveKudos(reportId, { fetch, storage, base }) {
  const device = getDevice(storage);
  if (!device) return null;
  try {
    const res = await call(base, `/api/reports/${encodeURIComponent(reportId)}/kudos`, { fetch, method: "POST", body: {}, token: device.key });
    return res.status === 200 ? res.data : null;
  } catch {
    return null;
  }
}

// Member-added spots (marshes, rivers, sloughs, ponds) with their newest recent report.
// Owner edits over the catalog: {lakeId: {name, cover, hidden}}.
// The newest report at each of several places, in one request: { lakeId: {day, rating,
// grade, hazards} }. null when the worker doesn't offer it yet (the caller asks one by one).
export async function loadLatest(ids, { fetch, base }) {
  const res = await call(base, `/api/lakes-latest?ids=${ids.map(encodeURIComponent).join(",")}`, { fetch });
  return res.status === 200 ? res.data.latest : null;
}

export async function loadLakeEdits({ fetch, base }) {
  const res = await call(base, "/api/lake-edits", { fetch });
  if (res.status !== 200) throw new Error("edits");
  return res.data.lakes;
}

// Muni status rows for maintained places (pasted in by the owner).
export async function loadMuni({ fetch, base }) {
  const res = await call(base, "/api/muni", { fetch });
  if (res.status !== 200) throw new Error("muni");
  return res.data.rows;
}

// Owner: save Muni status rows. Returns {ok, saved, kept} or {ok:false, error}.
export async function saveMuni(rows, opts) {
  const res = await ownerCall("/api/owner/muni", { ...opts, method: "PUT", body: { rows } }).catch(() => null);
  if (!res || res.status !== 200) return { ok: false, error: (res && res.data && res.data.error) || "Couldn't save, try again" };
  return { ok: true, ...res.data };
}

export async function loadSpots({ fetch, base }) {
  const res = await call(base, "/api/spots", { fetch });
  if (res.status !== 200) throw new Error("spots");
  return res.data.spots;
}

// Add a spot from a track: {name, kind, lat, lon, bbox}. Returns {ok, id, name, existing} or {ok:false, error}.
export async function addSpot(spot, { fetch, storage, base }) {
  try {
    const res = await call(base, "/api/spots", { fetch, method: "POST", body: spot, token: getDevice(storage)?.key });
    return res.status === 200 ? { ok: true, ...res.data } : { ok: false, error: res.data.error || "Couldn't add the place, try again" };
  } catch {
    return { ok: false, error: "No connection, try again" };
  }
}

// Read a photo of a field log page (worker: POST /api/read-page). Nothing is posted or kept.
// Returns {ok, read} or {ok:false, error}.
export async function readPage(photo, { fetch, storage, base }) {
  try {
    const res = await call(base, "/api/read-page", { fetch, method: "POST", body: { photo: photo.jpegBase64 },
      token: getDevice(storage)?.key });
    if (res.status === 200) return { ok: true, read: res.data.read };
    // detail: why the models failed; the worker sends it to the owner only.
    const why = res.data.detail ? ` (${res.data.detail})` : "";
    return { ok: false, error: (res.data.error || "Couldn't read the page") + why };
  } catch {
    return { ok: false, error: "No connection, try again" };
  }
}

// Signed-in calls for Connect Strava. Each returns {status, data}.
export const strava = {
  status: (o) => call(o.base, "/api/strava", { fetch: o.fetch, token: getDevice(o.storage)?.key }),
  connect: (code, scope, o) => call(o.base, "/api/strava/connect", { fetch: o.fetch, method: "POST", body: { code, scope }, token: getDevice(o.storage)?.key }),
  activities: (o) => call(o.base, "/api/strava/activities", { fetch: o.fetch, token: getDevice(o.storage)?.key }),
  points: (id, o) => call(o.base, `/api/strava/activities/${encodeURIComponent(id)}/points`, { fetch: o.fetch, token: getDevice(o.storage)?.key }),
  disconnect: (o) => call(o.base, "/api/strava", { fetch: o.fetch, method: "DELETE", token: getDevice(o.storage)?.key }),
};

// Recent public trip reports, lake comments and reply summaries (all lakes).
export async function loadFeed({ fetch, storage, base }) {
  const res = await call(base, "/api/feed", { fetch, token: getDevice(storage)?.key });
  if (res.status !== 200) throw new Error("feed");
  return { reports: res.data.reports, comments: res.data.comments || [], replies: res.data.replies || {} };
}

// Replies under Home feed posts. target: "report:<id>", "photo:<public id>" or "comment:<id>".
export const replies = {
  async list({ fetch, storage, base }, target) {
    const r = await call(base, `/api/replies?target=${encodeURIComponent(target)}`, { fetch, token: getDevice(storage)?.key });
    return r.status === 200 ? r.data.replies : null;
  },
  async post({ fetch, storage, base }, target, text) {
    const r = await call(base, "/api/replies", { fetch, method: "POST", body: { target, text }, token: getDevice(storage)?.key })
      .catch(() => ({ status: 0, data: {} }));
    return r.status === 200 ? { reply: r.data.reply } : { error: r.data.error || "Couldn't send, try again" };
  },
  // Owner only.
  async hide({ fetch, storage, base }, id) {
    const r = await call(base, `/api/replies/${encodeURIComponent(id)}/hide`, { fetch, method: "POST", token: getDevice(storage)?.key })
      .catch(() => ({ status: 0 }));
    return r.status === 200;
  },
};

// Forum. Each returns the response data, or null / {error} on failure.
export const forum = {
  async sections({ fetch, base }) {
    const r = await call(base, "/api/forum/sections", { fetch });
    return r.status === 200 ? r.data : null;
  },
  async flag({ fetch, storage, base }, id, reason) {
    const r = await call(base, `/api/forum/flag/${encodeURIComponent(id)}`, { fetch, method: "POST", body: { reason }, token: getDevice(storage)?.key });
    return r.status === 200;
  },
  async list({ fetch, storage, base }, { cat, sort, page, q: text, lake }) {
    const q = new URLSearchParams({ sort: sort || "active", page: String(page || 0) });
    if (cat) q.set("cat", cat);
    if (text) q.set("q", text);
    if (lake) q.set("lake", lake);
    const r = await call(base, `/api/forum?${q}`, { fetch, token: getDevice(storage)?.key });
    return r.status === 200 ? r.data : null;
  },
  async get({ fetch, storage, base }, id) {
    const r = await call(base, `/api/forum/${encodeURIComponent(id)}`, { fetch, token: getDevice(storage)?.key });
    return r.status === 200 ? r.data : null;
  },
  async post({ fetch, storage, base }, body) {
    const r = await call(base, "/api/forum", { fetch, method: "POST", body, token: getDevice(storage)?.key });
    return r.status === 200 ? { ok: true, id: r.data.id } : { error: r.data?.error };
  },
  async reply({ fetch, storage, base }, id, body) {
    const r = await call(base, `/api/forum/${encodeURIComponent(id)}/replies`, { fetch, method: "POST", body: { body }, token: getDevice(storage)?.key });
    return r.status === 200 ? { ok: true } : { error: r.data?.error };
  },
  async vote({ fetch, storage, base }, id) {
    const r = await call(base, `/api/forum/vote/${encodeURIComponent(id)}`, { fetch, method: "POST", token: getDevice(storage)?.key });
    return r.status === 200 ? r.data : null;
  },
};

// A skater's public page (name, photo, places, all their trip reports).
export async function loadSkater({ fetch, storage, base }, publicId) {
  const res = await call(base, `/api/skaters/${encodeURIComponent(publicId)}`, { fetch, token: getDevice(storage)?.key });
  if (res.status !== 200) throw new Error("skater");
  return res.data;
}

// Accounts: sign up / log in / reset password; each success saves this device's key.
async function keyCall(path, body, { fetch, storage, base }) {
  try {
    const res = await call(base, path, { fetch, method: "POST", body });
    if (res.status !== 200) return { ok: false, error: res.data.error || "Something went wrong, try again" };
    setDevice(storage, { key: res.data.device_key, name: res.data.name, role: res.data.role });
    return { ok: true, name: res.data.name, role: res.data.role };
  } catch {
    return { ok: false, error: "No connection, try again" };
  }
}
export const signup = (b, o) => keyCall("/api/signup", b, o);
export const login = (b, o) => keyCall("/api/login", b, o);
export const resetPassword = (token, password, o) => keyCall("/api/password/reset", { token, password }, o);
export const forgotPassword = (email, o) => call(o.base, "/api/password/forgot", { fetch: o.fetch, method: "POST", body: { email } });
export const loginInfo = (o) => call(o.base, "/api/me/login", { fetch: o.fetch, token: getDevice(o.storage)?.key });
export const setLogin = (b, o) => call(o.base, "/api/me/login", { fetch: o.fetch, method: "POST", body: b, token: getDevice(o.storage)?.key });

// Open sign-up: a name and a Turnstile token, no invite needed.
export async function joinOpen(name, turnstileToken, { fetch, storage, base }) {
  try {
    const res = await call(base, "/api/join", { fetch, method: "POST", body: { name, turnstile_token: turnstileToken } });
    if (res.status !== 200) return { ok: false, error: res.data.error || "Couldn't sign you up, try again" };
    setDevice(storage, { key: res.data.device_key, name: res.data.name, role: res.data.role });
    return { ok: true, name: res.data.name, role: res.data.role };
  } catch {
    return { ok: false, error: "No connection, try again" };
  }
}

// Owner-only calls (review page, pins). Returns {status, data}.
export function ownerCall(path, { fetch, storage, base, method = "GET", body }) {
  return call(base, path, { fetch, method, body, token: getDevice(storage)?.key });
}

// Browser only: read the photo's GPS (if the phone kept it), then redraw it at most
// 1600 px on the long side and re-encode as JPEG, which drops every bit of metadata.
export async function prepPhoto(file) {
  let gps = null;
  try {
    const g = window.exifr ? await window.exifr.gps(file) : null;
    if (g && Number.isFinite(g.latitude) && Number.isFinite(g.longitude)) {
      gps = { lat: g.latitude, lon: g.longitude };
    }
  } catch { /* no GPS: fine */ }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { jpegBase64: btoa(bin), gps };
}

// "#invite=<code>" from an invite link; null for anything else.
export function inviteCodeFromHash(hash) {
  const m = /^#invite=([A-Za-z0-9_-]{8,128})$/.exec(hash || "");
  return m ? m[1] : null;
}

// A pasted invite link (or bare code), for a home-screen app that can't open links:
// on iPhone it doesn't share storage with Safari, so it has to join by itself.
export function inviteCodeFromText(text) {
  const t = (text || "").trim();
  const i = t.indexOf("#invite=");
  if (i >= 0) return inviteCodeFromHash(t.slice(i));
  return /^[A-Za-z0-9_-]{8,128}$/.test(t) ? t : null;
}

// --- My lakes -------------------------------------------------------------------
// Joined phones keep saved lakes in the worker (synced across their phones); other
// phones keep them in this browser only. Neither calls the worker without a key.
const SAVED_KEY = "wildice.saved";

const SAVED_CACHE = "wildice.saved.cache";

export async function getSaved({ fetch, storage, base }) {
  const device = getDevice(storage);
  const local = read(storage, SAVED_KEY, []);
  if (!device) return local;
  // Lakes saved on this phone before joining move to the worker once.
  if (local.length) {
    const sent = [];
    for (const id of local) if (await setSaved(id, true, { fetch, storage, base })) sent.push(id);
    write(storage, SAVED_KEY, local.filter((id) => !sent.includes(id)));
  }
  try {
    const res = await call(base, "/api/saved", { fetch, token: device.key });
    if (res.status === 200) {
      const lakes = res.data.lakes || [];
      write(storage, SAVED_CACHE, lakes);
      return lakes;
    }
  } catch { /* offline: fall through to the last good list */ }
  const cached = read(storage, SAVED_CACHE, []);
  return [...cached, ...read(storage, SAVED_KEY, []).filter((id) => !cached.includes(id))];
}

export async function setSaved(lakeId, on, { fetch, storage, base }) {
  const device = getDevice(storage);
  if (!device) {
    const cur = read(storage, SAVED_KEY, []).filter((id) => id !== lakeId);
    write(storage, SAVED_KEY, on ? [...cur, lakeId] : cur);
    return true;
  }
  try {
    const res = on
      ? await call(base, "/api/saved", { fetch, method: "POST", body: { lake_id: lakeId }, token: device.key })
      : await call(base, `/api/saved/${encodeURIComponent(lakeId)}`, { fetch, method: "DELETE", token: device.key });
    if (res.status === 200) {
      const cached = read(storage, SAVED_CACHE, []).filter((id) => id !== lakeId);
      write(storage, SAVED_CACHE, on ? [...cached, lakeId] : cached);
    }
    return res.status === 200;
  } catch {
    return false;
  }
}

export async function getSkated({ fetch, storage, base }) {
  const device = getDevice(storage);
  if (!device) return [];
  try {
    const res = await call(base, "/api/me/skated", { fetch, token: device.key });
    return res.status === 200 ? res.data.lakes || [] : [];
  } catch {
    return [];
  }
}

// --- Account page ---------------------------------------------------------------
async function mine(path, opts, method = "GET", body) {
  const device = getDevice(opts.storage);
  if (!device) return { status: 401, data: {} };
  try {
    return await call(opts.base, path, { fetch: opts.fetch, method, body, token: device.key });
  } catch {
    return { status: 0, data: { error: "No connection, try again" } };
  }
}

export const account = {
  me: (opts) => mine("/api/me", opts),
  async rename(name, opts) {
    const r = await mine("/api/me", opts, "PUT", { name });
    if (r.status === 200) setDevice(opts.storage, { ...getDevice(opts.storage), name: r.data.name || name });
    return r;
  },
  photo: (jpegBase64, opts) => mine("/api/me/photo", opts, "POST", { photo: jpegBase64 }),
  reports: (opts) => mine("/api/me/reports", opts),
  deleteReport: (id, opts) => mine(`/api/reports/${encodeURIComponent(id)}`, opts, "DELETE"),
  deleteMedia: (id, kind, opts) => mine(`/api/reports/${encodeURIComponent(id)}/${kind}`, opts, "DELETE"), // "photo" | "video"
  devices: (opts) => mine("/api/me/devices", opts),
  async signOut(device, opts) {
    const r = await mine(`/api/me/devices/${encodeURIComponent(device.id)}`, opts, "DELETE");
    if (r.status === 200 && device.current) clearDevice(opts.storage);
    return r;
  },
  newPhoneLink: (opts) => mine("/api/me/invite", opts, "POST", {}),
  download: (opts) => mine("/api/me/export", opts),
  async remove(opts) {
    const r = await mine("/api/me/delete", opts, "POST", {});
    if (r.status === 200) { clearDevice(opts.storage); write(opts.storage, QUEUE_KEY, []); }
    return { ok: r.status === 200, error: r.data.error };
  },
};

// Browser only: a square 400 px JPEG of the middle of the picture, no metadata.
export async function prepAvatar(file) {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 400;
  canvas.getContext("2d").drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 400, 400);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
