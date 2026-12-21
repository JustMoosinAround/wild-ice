// Upload tab: GPX / FIT (.gz) tracks become trip reports. Each file is read on the
// phone, matched to catalog lakes, and sent as lake + day + minutes + one point.
// Below them, a photo of a printed field log page becomes a trip report to check.
import { shortDate } from "../explore.js";
import { GRADES, makeReport } from "../icelog.js";
import { readToForm } from "../paperpage.js";
import { searchLakes } from "../search.js";
import { measuresBox } from "./measures.js";
import { TrackError, matchLakes, packTrack, readTrackFile, trackSummary } from "../track.js";
import { browserHref, parseActivityLink } from "../activitylink.js";

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
  }
  n.append(...kids.filter(Boolean));
  return n;
}

// From Strava or Garmin Connect without hunting for the export: paste the activity's
// link (Share -> Copy link in the app; on Android, Share -> Wild Ice fills it in), and
// the service's own GPX download opens. Then pick the file below.
function linkBox(opts) {
  const input = el("input", { type: "text", inputmode: "url", autocomplete: "off", placeholder: "Paste a Strava or Garmin share",
    "aria-label": "Activity link" });
  const out = el("div", { class: "link-out" });
  const go = async () => {
    let a = parseActivityLink(input.value);
    if (a && a.short) {
      out.replaceChildren(el("p", { class: "meta", text: "Opening the link…" }));
      const full = await opts.resolveLink(a.short).catch(() => null);
      a = full ? parseActivityLink(full) : null;
    }
    if (!a || a.short) {
      out.replaceChildren(el("p", { class: "warn", text: "No Strava or Garmin activity in that." }));
      return;
    }
    const how = a.service === "Strava" ? "⋯ (top right) → Export GPX" : "⚙ (top right) → Export to GPX";
    out.replaceChildren(
      el("a", { class: "act file-label", href: browserHref(a.gpxUrl, navigator.userAgent), target: "_blank", rel: "noopener",
        text: `⇩ Download the GPX from ${a.service}` }),
      el("p", { class: "meta", text: `Opens in Chrome (sign in to ${a.service} there once). Then choose the file below.` }),
      el("p", { class: "meta" }, el("a", { href: browserHref(a.pageUrl, navigator.userAgent), target: "_blank", rel: "noopener", text: "No file?" }),
        ` Open it on the website and use ${how}.`));
  };
  input.addEventListener("change", go);
  input.addEventListener("paste", () => setTimeout(go, 0)); // run as soon as it's pasted
  if (opts.sharedLink) { input.value = opts.sharedLink; setTimeout(go, 0); }
  return el("section", { class: "upload-card" }, el("b", { text: "From Strava or Garmin" }),
    el("p", { class: "meta", text: "In Strava or Garmin: Share → copy, then paste here." }),
    el("div", { class: "report-note" }, input, el("button", { type: "button", class: "act small", text: "Get the GPX", onclick: go })), out);
}

// Connect Strava: pick a recent activity, no file. Its minutes and track are shown only to you.
function stravaBox(opts, list) {
  const box = el("section", { class: "upload-card" }, el("b", { text: "Strava" }), el("p", { class: "meta", text: "Checking…" }));
  const S = opts.strava;
  (async () => {
    const st = await S.status().catch(() => null);
    if (!st || st.status !== 200 || !st.data.available) { box.remove(); return; }
    if (!st.data.connected) {
      box.replaceChildren(el("b", { text: "Strava" }),
        el("p", { class: "meta", text: "Pick a recent skate, no file needed. Your track stays private." }),
        el("button", { type: "button", class: "act strava-btn", text: "Connect with Strava", onclick: S.authorize }));
      return;
    }
    const acts = el("ol", { class: "skate-list" });
    box.replaceChildren(el("b", { text: `Strava${st.data.athlete ? " · " + st.data.athlete : ""}` }),
      el("p", { class: "meta", text: "Tap one to log it." }), acts,
      el("button", { type: "button", class: "linkish", text: "Disconnect Strava", onclick: async () => {
        if (!confirm("Disconnect Strava from Wild Ice?")) return;
        await S.disconnect(); box.replaceChildren(el("b", { text: "Strava" }), el("p", { class: "meta", text: "Disconnected." }));
      } }));
    const r = await S.activities().catch(() => null);
    if (!r || r.status !== 200) { acts.replaceWith(el("p", { class: "warn", text: (r && r.data.error) || "Couldn't reach Strava, try again" })); return; }
    if (!r.data.activities.length) { acts.replaceWith(el("p", { class: "meta", text: "No recent activities." })); return; }
    for (const a of r.data.activities.slice(0, 12)) {
      const li = el("li", { class: "acct-row" }, el("button", { type: "button", class: "acct-main", onclick: () => {
        list.prepend(trackCard({ name: a.name }, async () => {
          const p = await S.points(a.id);
          if (p.status !== 200) throw Object.assign(new Error("strava"), { userMessage: p.data.error || "Couldn't get this activity from Strava" });
          return p.data.points;
        }, opts, "strava"));
        list.scrollIntoView({ behavior: "smooth" });
      } }, el("b", { text: a.name }),
        el("span", { class: "meta", text: `${shortDate(a.start.slice(0, 10))} · ${a.type === "IceSkate" ? "Ice skate" : a.type} · ${a.minutes} min` })));
      acts.append(li);
    }
  })();
  return box;
}

// opts: {joined: bool, features, queue(report) -> void, onJoin(), resolveLink(url), sharedLink?,
//        strava?: {status(), activities(), points(id), disconnect(), authorize()},
//        page?: {lakes() -> {id: {name, area_acres}}, prepPhoto(file), readPage(photo), today() -> "YYYY-MM-DD"}}
// Report from a lake's page: type a name, pick the lake, and its report form is there.
function lakePicker(opts) {
  const hits = el("ul", { class: "pick-lakes" });
  const input = el("input", { type: "search", autocomplete: "off", placeholder: "Which lake?", "aria-label": "Lake you skated" });
  input.addEventListener("input", () => hits.replaceChildren(...searchLakes(opts.lakes || {}, input.value, 8).map((h) =>
    el("li", {}, el("button", { type: "button", class: "act", text: h.name, onclick: () => opts.openLake(h.id) })))));
  return el("div", { class: "lake-picker" }, input, hits);
}

export function renderUpload(mount, opts) {
  if (!opts.joined) {
    // What a report takes, so people know before they sign up.
    mount.replaceChildren(el("h2", { text: "Report a trip" }),
      el("p", { class: "meta", text: "A report takes a minute and tells everyone what the ice is really like:" }),
      el("ul", { class: "report-preview" },
        el("li", {}, el("b", { text: "Grade: " }), "A to F for the skating, plus any hazards you saw"),
        el("li", {}, el("b", { text: "Photo: " }), "optional, from your phone"),
        el("li", {}, el("b", { text: "Note: " }), "a line or two, and ice thickness if you drilled"),
        el("li", {}, el("b", { text: "Or a track: " }), "a GPX or FIT file, a Strava or Garmin link, or a photo of a field log page")),
      el("button", { type: "button", class: "act on", text: "Join Wild Ice to post", onclick: opts.onJoin }));
    return;
  }
  const list = el("div", { class: "uploads" });
  const input = el("input", { type: "file", accept: ".gpx,.fit,.gz", multiple: true, class: "file-in", id: "track-file" });
  input.addEventListener("change", () => {
    const files = [...input.files];
    input.value = "";
    for (const f of files) list.prepend(fileCard(f, opts));
  });
  mount.replaceChildren(...[el("h2", { text: "Report a trip" }),
    el("p", { class: "meta", text: "Pick the lake you skated to give a quick report or add photos, or upload a GPS track below." }),
    opts.openLake ? lakePicker(opts) : null,
    el("h3", { text: "Upload a track" }),
    linkBox(opts),
    opts.strava ? stravaBox(opts, list) : null,
    el("h3", { text: "Or pick a file" }),
    el("p", { class: "meta", text: "GPX or FIT. The track goes on the skating heatmap, minus about a quarter mile at each end so your start and finish never show." }),
    el("label", { class: "act file-label", for: "track-file", text: "Choose track files" }), input, list,
    opts.page ? pageCard(opts) : null].filter(Boolean));
}

// --- a photo of a field log page ---------------------------------------------

const CONDITIONS = [["skated", "Skateable"], ["rough", "Rough ice"], ["snow", "Snow on ice"], ["water", "Open water"]];
const HISTORY_DAYS = 3653; // paper reports may be up to 10 years old (worker/src/reports.js)

function pageCard(opts) {
  const card = el("section", { class: "upload-card page-card" });
  const input = el("input", { type: "file", accept: "image/*", capture: "environment", class: "file-in", id: "page-photo" });
  const start = (...above) => card.replaceChildren(el("b", { text: "Photo of a field log page" }), ...above,
    el("p", { class: "meta", text: "Snap a filled-in lake-visit page; check it, then post." }),
    el("label", { class: "act file-label", for: "page-photo", text: "Take or choose a photo" }), input);
  input.addEventListener("change", async () => {
    const file = input.files && input.files[0];
    input.value = "";
    if (!file) return;
    card.replaceChildren(el("b", { text: "Photo of a field log page" }), el("p", { class: "meta", text: "Reading the page…" }));
    let photo = null, res;
    try {
      photo = await opts.page.prepPhoto(file);
      res = await opts.page.readPage(photo);
    } catch {
      res = { ok: false, error: "Couldn't open that photo" };
    }
    const lakes = opts.page.lakes();
    const today = opts.page.today();
    const form = readToForm(res.ok ? res.read : null, lakes, today);
    const why = !res.ok ? `${res.error}. Fill it in below.`
      : form.notPage ? "That doesn't look like a lake-visit page. Fill it in below." : null;
    pageForm(card, { form: form.notPage ? readToForm(null, lakes, today) : form, why, lakes, today,
      src: photo ? `data:image/jpeg;base64,${photo.jpegBase64}` : null, opts,
      done: (msg) => start(el("p", { class: "meta", text: msg })) });
  });
  start();
  return card;
}

function daysBefore(day, n) {
  return new Date(Date.parse(`${day}T00:00:00Z`) - n * 86400e3).toISOString().slice(0, 10);
}

function pageForm(card, { form, why, lakes, today, src, opts, done }) {
  const st = { lakeId: form.lakeChoices[0]?.id || null, choices: form.lakeChoices, rating: form.rating,
    grade: form.grade, day: form.day, story: form.story, measures: { ...form.measures }, measOpen: true };
  const flag = (key) => (form.unsure.has(key) ? " unsure" : "");
  const img = src ? el("img", { src, alt: "The page photo", class: "page-img", onclick: () => img.classList.toggle("wide") }) : null;
  const search = el("input", { type: "text", autocomplete: "off", placeholder: "Search for the lake", "aria-label": "Lake" });
  search.value = form.lakeQuery;
  search.addEventListener("input", () => {
    st.choices = searchLakes(lakes, search.value, 4).map(({ id, name }) => ({ id, name }));
    if (!st.choices.some((c) => c.id === st.lakeId)) st.lakeId = st.choices[0]?.id || null;
    draw();
  });
  const day = el("input", { type: "date", max: today, min: daysBefore(today, HISTORY_DAYS), "aria-label": "Day" });
  day.value = st.day;
  day.addEventListener("change", () => { st.day = day.value || today; });
  const story = el("textarea", { maxlength: "1000", rows: "5", class: "story-in", "aria-label": "Trip report",
    placeholder: "Trip report (public)" });
  story.value = st.story;
  story.addEventListener("input", () => { st.story = story.value; });
  const lakeRow = el("div", { class: "row lake-chips" });
  const condRow = el("div", { class: "row" + flag("condition") });
  const gradeBox = el("div");
  const measures = el("div");
  const send = el("button", { type: "button", class: "act on", text: "Post trip report", onclick: () => {
    if (!st.lakeId || !st.rating) return;
    opts.queue(makeReport({ lakeId: st.lakeId, rating: st.rating, grade: st.grade, story: st.story, day: st.day,
      measures: st.measures, via: "paper", storage: opts.storage }));
    const name = st.choices.find((c) => c.id === st.lakeId)?.name || st.lakeId;
    done(`Posted: ${name}, ${shortDate(st.day)}. Photo another page?`);
  } });
  function draw() {
    // Same-name lakes are told apart by size.
    const acres = (id) => (lakes[id]?.area_acres ? ` · ${Math.round(lakes[id].area_acres)} ac` : "");
    lakeRow.replaceChildren(...st.choices.map((c) => el("button", { type: "button",
      class: "act" + (c.id === st.lakeId ? " sel" : ""), text: c.name + acres(c.id),
      onclick: () => { st.lakeId = c.id; draw(); } })));
    if (!st.choices.length) {
      lakeRow.append(el("p", { class: "meta", text: search.value.trim() ? "No lake by that name: search below." : "Search for the lake below." }));
    }
    condRow.replaceChildren(...CONDITIONS.map(([r, t]) => el("button", { type: "button",
      class: "act" + (r === st.rating ? " sel" : ""), text: t,
      onclick: () => { st.rating = r; if (r !== "skated" && r !== "rough") st.grade = null; draw(); } })));
    gradeBox.replaceChildren();
    if (st.rating === "skated" || st.rating === "rough") {
      const chips = el("div", { class: "grades" + flag("grade"), role: "radiogroup", "aria-label": "Ice quality grade" });
      for (const g of GRADES) {
        chips.append(el("button", { type: "button", class: "grade" + (st.grade === g ? " sel" : ""), role: "radio",
          "aria-checked": String(st.grade === g), text: g, onclick: () => { st.grade = st.grade === g ? null : g; draw(); } }));
      }
      gradeBox.append(el("p", { class: "meta", text: "Grade (optional)" }), chips);
    }
    measures.replaceChildren(measuresBox(st, draw, measureFlags(form.unsure)));
    send.disabled = !st.lakeId || !st.rating;
  }
  draw();
  card.replaceChildren(...[el("b", { text: "Photo of a field log page" }),
    why ? el("p", { class: "warn", text: why }) : null, img,
    el("p", { class: "meta", text: "Lake" }), el("div", { class: flag("lake").trim() }, lakeRow, search),
    el("p", { class: "meta", text: "Day" }), el("div", { class: flag("date").trim() }, day),
    el("p", { class: "meta", text: "How was the ice?" }), condRow, gradeBox, measures,
    el("p", { class: "meta", text: "Trip report (public; edit as you like)" }), story, send,
    el("button", { type: "button", class: "linkish", text: "Cancel", onclick: () => done("") })].filter(Boolean));
}

// The read's unsure keys, as the measurements box names them: a doubtful site or
// average depth flags that depth; stage and water_f keep their names.
function measureFlags(unsure) {
  const to = { clear_in: "ice_in", white_in: "white_in", snow_in: "snow_in" };
  const out = new Set();
  for (const k of unsure) {
    const m = /^(?:average|sites\.\d)\.(clear_in|white_in|snow_in)$/.exec(k);
    out.add(m ? to[m[1]] : k);
  }
  return out;
}

const KINDS = [["marsh", "Marsh"], ["river", "River"], ["slough", "Slough"], ["pond", "Pond"], ["other", "Other"]];

// A track off the catalog lakes: name the place and say what it is; resolves to a match.
function newSpotForm(card, file, sum, opts, resolve) {
  let kind = "marsh";
  const name = el("input", { type: "text", maxlength: "60", placeholder: "Name, e.g. Potter Marsh", "aria-label": "Place name" });
  const msg = el("p", { class: "status" });
  const kinds = el("div", { class: "fchips" }, ...KINDS.map(([k, t]) => el("button", { type: "button",
    class: "fchip" + (k === kind ? " on" : ""), text: t, onclick: (e) => {
      kind = k; [...kinds.children].forEach((b) => b.classList.toggle("on", b === e.currentTarget)); } })));
  const add = el("button", { type: "button", class: "act on", text: "Add this place", onclick: async () => {
    if (!name.value.trim()) { msg.textContent = "Give it a name"; name.focus(); return; }
    add.disabled = true; msg.textContent = "Adding…";
    const r = await opts.addSpot({ name: name.value.trim(), kind, lat: sum.point.lat, lon: sum.point.lon, bbox: sum.bbox });
    if (!r.ok) { msg.textContent = r.error; add.disabled = false; return; }
    resolve({ lakeId: r.id, name: r.name, minutes: sum.minutes, day: sum.day, point: sum.point, existing: r.existing });
  } });
  card.replaceChildren(el("b", { text: file.name }),
    el("p", { class: "meta", text: `${shortDate(sum.day)} · ${sum.minutes} min · not on a known lake` }),
    el("p", { text: "Add it as a new place?" }),
    name, kinds, add, msg,
    el("button", { type: "button", class: "linkish", text: "Skip", onclick: () => {
      card.replaceChildren(el("b", { text: file.name }), el("p", { class: "meta", text: "Skipped." })); resolve(null); } }));
}

function fileCard(file, opts) {
  return trackCard({ name: file.name }, () => readTrackFile(file), opts, null);
}

// One track (a file, or a Strava activity): find the lake(s) it's on, or offer a new spot,
// then post the trip report. getPoints() -> [{lat, lon, t}]; via: null or "strava".
function trackCard(file, getPoints, opts, via) {
  const card = el("section", { class: "upload-card" }, el("b", { text: file.name }), el("p", { class: "meta", text: "Reading…" }));
  (async () => {
    let matches, points;
    try {
      points = await getPoints();
      if (opts.outlinesFor) await opts.outlinesFor(points); // outlines come in tiles (outlines.js)
      matches = matchLakes(points, opts.features);
    } catch (e) {
      card.replaceChildren(el("b", { text: file.name }),
        el("p", { class: "warn", text: e instanceof TrackError ? e.message : e && e.userMessage ? e.userMessage : "Couldn't read this track" }));
      return;
    }
    if (!matches.length) {
      const sum = trackSummary(points);
      if (!sum || !opts.addSpot) {
        card.replaceChildren(el("b", { text: file.name }),
          el("p", { class: "warn", text: "Under 10 minutes: nothing to log." }));
        return;
      }
      // Not on a catalog lake: a marsh, river or slough. Add it as a new spot.
      const m = await new Promise((resolve) => newSpotForm(card, file, sum, opts, resolve));
      if (!m) return;
      matches = [m];
    }
    let pick = matches[0], rating = "skated", grade = null;
    const posted = [];
    let pickers = null;
    function makePickers() {
      pickers = matches.length > 1 ? el("div", { class: "row" }, ...matches.map((m) => el("button", {
        type: "button", class: "act", text: `${m.name || m.lakeId} · ${m.minutes} min`,
        onclick: () => { pick = m; redraw(); } }))) : null;
    }
    makePickers();
    const gradeSel = el("select", { "aria-label": "Ice grade", class: "grade-sel" },
      el("option", { value: "", text: "Grade (optional)" }), ...GRADES.map((g) => el("option", { value: g, text: g })));
    gradeSel.addEventListener("change", () => { grade = gradeSel.value || null; });
    const note = el("textarea", { maxlength: "1000", rows: "3", class: "story-in",
      placeholder: "How was it? (optional)" });
    const msg = el("p", { class: "status" });
    const ratings = el("div", { class: "row" },
      ...[["skated", "Skateable"], ["rough", "Rough ice"]].map(([r, t]) => el("button", { type: "button",
        class: "act" + (r === rating ? " sel" : ""), text: t, onclick: () => { rating = r; redraw(); } })));
    const send = el("button", { type: "button", class: "act on", text: "Post trip report", onclick: () => {
      // The track is kept for the heatmap, less its private ends; Strava's are never kept.
      const geom = opts.features.find((f) => f.properties.id === pick.lakeId)?.geometry || null;
      const track = via === "strava" ? null : packTrack(points, geom);
      opts.queue(makeReport({ lakeId: pick.lakeId, rating, grade, story: note.value, day: pick.day,
        trackMinutes: pick.minutes, point: pick.point, storage: opts.storage, via, track }));
      posted.push(`${pick.name || pick.lakeId}, ${shortDate(pick.day)}, ${pick.minutes} min`);
      // A track over several lakes: offer the others next.
      matches = matches.filter((m) => m !== pick);
      if (matches.length) {
        pick = matches[0];
        note.value = "";
        makePickers();
        redraw();
        return;
      }
      card.replaceChildren(el("b", { text: file.name }),
        ...posted.map((t) => el("p", { class: "meta", text: `Posted: ${t}.` })));
    } });
    function redraw() {
      card.replaceChildren(...posted.map((t) => el("p", { class: "meta", text: `Posted: ${t}.` })),
        el("b", { text: `${pick.name || pick.lakeId}` }),
        el("p", { class: "meta", text: `${shortDate(pick.day)} · ${pick.minutes} min` }),
        ...(pickers ? [pickers] : []), ratings, gradeSel, note, send, msg);
      if (pickers) [...pickers.children].forEach((b, i) => b.classList.toggle("sel", matches[i] === pick));
      [...ratings.children].forEach((b, i) => b.classList.toggle("sel", ["skated", "rough"][i] === rating));
    }
    redraw();
  })();
  return card;
}
