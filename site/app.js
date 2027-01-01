import { chartMarkers, renderWeatherChart } from "./chart.js";
import { searchLakes } from "./search.js";
import { hybridArt, outlineArt } from "./views/explore-view.js";
import { renderHome } from "./views/home-feed.js";
import { heroSection } from "./views/lake-page.js";
import { GLOSSARY } from "./glossary.js";
import { ASHTON, CRACKS, EXAMPLE_MARKERS, EXAMPLE_STORY, FIELD_LOG, FIELD_LOG_PAGES, METHOD, METHOD_LIMITS, SOURCES, exampleSeries } from "./learn.js";
import {
  AREAS_ZOOM, AREA_LOOK, NAMES_ZOOM, TOWNS, crowdGroups, dotLook, gradeClass, inZone, mapGrade, nameLines, popularLakes, zoneLabel, zoneLakes,
} from "./calmmap.js";
import { renderMine } from "./views/mine-view.js";
import { composeForm, renderForum, renderLakeTopics, renderThread } from "./views/forum-view.js";
import { renderUpload } from "./views/upload-view.js";
import { measuresBox } from "./views/measures.js";
import { avatarEl, avatarUrl, renderAccount } from "./views/account-view.js";
import { renderTrips, skaterName, tripCard } from "./views/trips-view.js";
import { spotFeature } from "./track.js";
import { sharedText } from "./activitylink.js";
import { badges, evidenceLine, leadPicture, shortDate } from "./explore.js";
import { BASES, OVERLAYS, baseLayer, previewTile, radarLayer, terrainLayer } from "./layers.js";
import { ACCESS, LABELS, SIZES, SKATE, activeCount, clean, defaults, passes } from "./mapfilter.js";

const SKATE_CM = 5; // config.yaml ice.skate_cm: past 2" the thickness doesn't matter
import {
  GRADE_GUIDE, HAZARDS, ratingFor, reportSummary, flushReports, getDevice, setDevice, readPage, inviteCodeFromHash, loadLake, ownerCall, postComment, prepPhoto,
  queueReport, queuedReports, redeemInvite, joinOpen, signup, login, resetPassword, forgotPassword, loginInfo, setLogin, giveKudos, loadFeed, loadLatest, replies, loadSkater, loadLakeEdits, forum, loadSpots, loadMuni, saveMuni, addSpot, strava, getSaved, setSaved, getSkated, account, inviteCodeFromText, makeReport, checkDevice, clearLegacy, inviteDecision,
} from "./icelog.js";
import { gradePicker } from "./gradepick.js";
import { STRAVA_CLIENT_ID, TURNSTILE_SITEKEY, WORKER_URL } from "./config.js";
import { passLines } from "./passes.js";
import { fcDay, forecastLines, laterLine, oddsStrip } from "./iceforecast.js";
import { webcamsFor } from "./webcams.js";
import { lakeFacts, whyLines } from "./why.js";
import { seasonBands, seasonList, todayWhy } from "./colorwhy.js";
import { LAND, addPrivate, landKinds } from "./private.js";
import { decodeOutline, loadTile, tilesFor } from "./outlines.js";
import { MUNI_URL, matchRows, muniLine, newestStatus, parseMuniPage } from "./muni.js";

const STYLE = {
  open_water: { fill: "#3b82f6", line: "#1d4ed8", text: "Open water" },
  freezing: { fill: "#a78bfa", line: "#6d28d9", text: "Freezing" },  // violet: far from the ice-cyan of "Likely skateable"
  likely_black_ice: { fill: "#2fb3cf", line: "#facc15", text: "Likely skateable" },
  rough_ice: { fill: "#e07a3f", line: "#facc15", text: "Skateable, rough" },  // burnt orange: apart from Unknown grey
  snow_covered: { fill: "#f8fafc", line: "#6b7280", text: "Snow covered" },
  unknown: { fill: "#9ca3af", line: "#6b7280", text: "Unknown" },
  private: { fill: "#4b5563", line: "#9ca3af", text: "Private" },  // no public access: a page, never on the map
  no_skating: { fill: "#4b5563", line: "#dc2626", text: "No skating" },  // seaplane bases and the like (config.yaml no_skating)
};
// Map key, best skating first.
const KEY = [
  ["likely_black_ice", "Thick enough, little snow, and cracks, a cold satellite reading or a skater confirm bare ice"],
  ["rough_ice", "Someone skated it but graded the ice D or worse"],
  ["freezing", "Ice forming, still too thin to skate"],
  ["unknown", "Thick enough, but nothing confirms it yet: a dark image alone could be open water"],
  ["snow_covered", "Snow on the ice"],
  ["open_water", "No ice yet"],
];
// "How was it?" choices: map color they set right away (rough keeps the current one).
const REPORT = {
  skated: { text: "Skateable", label: "likely_black_ice" },
  water: { text: "Open water", label: "open_water" },
  snow: { text: "Snow covered", label: "snow_covered" },
  rough: { text: "Rough ice", label: null },
};
// ?embed: view-only map for other websites. No reports, pins or GitHub token.
const VIEW_ONLY = new URLSearchParams(location.search).has("embed");
const REPORTED_KEY = "wildice.reported"; // lake id -> {day, rating, note}, until the next daily run
const UNDO_MS = 5000;
let pendingReport = null; // {id, rating, note, timer, before}

const $ = (id) => document.getElementById(id);
const store = (() => { try { return window.localStorage; } catch { return null; } })()
  || { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); }, removeItem(k) { delete this._m[k]; } };

let map;
let currentId = null;
let status = { lakes: {} };
let features = [];
const layers = new Map(); // id -> {group, feature}

function pending() { return queuedReports(store).length; }

// A short note above the tab bar that goes away by itself (or when tapped).
let msgTimer = null;
function showMsg(text) {
  const m = $("msg");
  m.textContent = text;
  m.hidden = !text;
  clearTimeout(msgTimer);
  if (text) msgTimer = setTimeout(() => { m.hidden = true; }, 6000);
}

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v); // false/null: leave it off
  }
  for (const k of kids) if (k) n.append(k);
  return n;
}

function info(id) { return status.lakes[id]; }

// Lakes whose colored fill the skater turned off on the lake page (outline stays), kept on this device.
const SHADE_KEY = "wildice.unshaded";
const unshaded = (() => { try { return new Set(JSON.parse(localStorage.getItem(SHADE_KEY)) || []); } catch { return new Set(); } })();
const fillOf = (id, st) => (unshaded.has(id) ? 0 : st.fillOpacity);
function toggleShade(id) {
  if (unshaded.has(id)) unshaded.delete(id); else unshaded.add(id);
  try { localStorage.setItem(SHADE_KEY, JSON.stringify([...unshaded])); } catch { /* storage blocked */ }
  const rec = layers.get(id);
  if (!rec) return;
  const out = zoned();
  for (const o of rec.outlines || []) if (o.options.opacity > 0 || !out) o.setStyle({ fillOpacity: fillOf(id, rec.st) });
  rec.edge?.setStyle({ fillOpacity: unshaded.has(id) ? 0 : 0.08 });
}

// --- member-added spots: marshes, rivers, sloughs, ponds (reports only, no satellite) ---
const SPOT_KIND = { marsh: "Marsh", river: "River", slough: "Slough", pond: "Pond", other: "Place" };
const SPOT_LABEL = { skated: "likely_black_ice", rough: "rough_ice", snow: "snow_covered", water: "open_water" };
let spotFeatures = []; // spot boxes as polygons, for matching uploaded tracks

function addSpots(list) {
  for (const sp of list) {
    if (status.lakes[sp.id]) continue;
    const r = sp.last_report;
    status.lakes[sp.id] = { name: sp.name, label: (r && SPOT_LABEL[r.rating]) || "unknown", spot: true, kind: sp.kind,
      added_by: sp.added_by, added_by_id: sp.added_by_id, hidden: false, history: [], hazards: [],
      last_report: r ? { day: r.day, rating: r.rating, grade: r.grade, hazards: r.hazards } : null };
    features.push({ type: "Feature", properties: { id: sp.id, name: sp.name, lat: sp.lat, lon: sp.lon, spot: true, kind: sp.kind }, geometry: null });
    spotFeatures.push(spotFeature(sp));
  }
}

// --- places the Muni maintains (rinks, the oval, the forest trail): their status is the
// Muni's own words (owner-pasted), never an A–F grade. Places are in data/maintained.geojson.
const TONE_COLOR = { open: "#16a34a", fair: "#e07a3f", closed: "#9ca3af", none: "#9ca3af" };
const MAINTAINED_TYPE = { rink: "Rink", oval: "Skating oval", ribbon: "Skating ribbon", trail: "Skating trail", pond: "Skating pond" };
const REPORT_TONE = { skated: "open", rough: "fair", snow: "closed", water: "closed" };
let maintained = null; // the places file, kept for the owner's Muni page

function addMaintained(fc, rows) {
  maintained = fc;
  const byId = Object.fromEntries((rows || []).map((r) => [r.place_id, r]));
  for (const f of fc.features) {
    const p = f.properties;
    if (status.lakes[p.id]) continue;
    const line = f.geometry.type === "LineString" ? f.geometry : null;
    const [lon, lat] = line ? line.coordinates[0] : f.geometry.coordinates;
    const row = byId[p.id] || null;
    status.lakes[p.id] = { name: p.name, label: "unknown", maintained: true, type: p.type, pilot: !!p.pilot,
      by: p.by || null, onMuni: (p.muni_names || []).length > 0,
      facts: (row && row.facts) || p.facts || "", muni: row, hidden: false, history: [], hazards: [], last_report: null };
    features.push({ type: "Feature", properties: { id: p.id, name: p.name, lat, lon, maintained: true }, geometry: line });
  }
  for (const id of Object.keys(fc.lake_links || {})) if (status.lakes[id] && byId[id]) status.lakes[id].muni = byId[id];
}

// What colors a maintained place now: the Muni row, or a newer skater report (forest trail).
function maintainedNow(d) {
  const n = newestStatus(d.muni, d.last_report);
  if (n.from === "report") return { tone: REPORT_TONE[d.last_report.rating] || "none", stale: false, text: `${reportSummary(d.last_report)} · skater report, ${shortDay(d.last_report.day)}` };
  // Places outside the Muni: their status comes only from skaters' reports.
  if (!d.onMuni && !d.muni) return { tone: "none", stale: false, text: "No skater report yet" };
  return muniLine(d.muni, todayLocal());
}

// A place with no Muni row (the forest trail until the Muni lists it) takes its newest report.
async function maintainedReports() {
  const ids = Object.entries(status.lakes).filter(([, d]) => d.maintained && !(d.muni && d.muni.source === "muni")).map(([id]) => id);
  if (!ids.length) return;
  const keep = (id, r) => { if (r) status.lakes[id].last_report = { day: r.day, rating: r.rating, grade: r.grade, hazards: r.hazards }; };
  // One request for every rink; a worker from before that request existed gets one per rink.
  const latest = ids.length <= 50 ? await loadLatest(ids, ICELOG).catch(() => null) : null;
  if (latest) { for (const id of ids) keep(id, latest[id]); return; }
  await Promise.all(ids.map(async (id) => keep(id, (await loadLake(id, ICELOG).catch(() => null))?.reports?.[0])));
}

function lakeStyle(id) {
  const d = info(id);
  const s = STYLE[d ? d.label : "unknown"] || STYLE.unknown;
  const hidden = d && d.hidden;
  if (d && d.no_skating) return { color: s.line, fillColor: s.fill, weight: 2, dashArray: "6 4", fillOpacity: 0.35, opacity: 0.9 };
  return {
    color: s.line, fillColor: s.fill, weight: d && d.label === "likely_black_ice" ? 3 : 1.5,
    fillOpacity: hidden ? 0.3 : 0.85, opacity: hidden ? 0.3 : 1,
  };
}

function visible(id) {
  const d = info(id);
  if (VIEW_ONLY && d && d.hidden) return false;
  if (d && d.maintained) return true; // the city's places aren't wild ice: the ice filters don't apply
  const p = layers.get(id)?.feature.properties;
  return passes(mapFilter, p, d, { runDate: status.run_date });
}

function build() {
  for (const { group } of layers.values()) group.remove();
  layers.clear();
  for (const f of features) {
    const id = f.properties.id;
    const group = L.layerGroup();
    const d = info(id);
    const now = d && d.maintained ? maintainedNow(d) : null;
    const st = now ? { color: TONE_COLOR[now.tone], weight: 5, opacity: now.stale ? 0.5 : 0.9, fillOpacity: 0 } : lakeStyle(id);
    const outlines = [];
    // A marker for every lake: polygons are invisible at region zoom, and
    // lakes without geometry are only reachable this way. A lake graded this week
    // gets its grade letter; the rest are dots that grow as you zoom in (calmmap.js).
    const graded = mapGrade(d, status.run_date, todayLocal());
    let pin;
    if (now) {
      // The city's places: a rounded-square pin in the Muni's color, faded when the status is old.
      const icon = L.divIcon({ className: "rink-pin tone-" + now.tone + (now.stale ? " faded" : ""), iconSize: [28, 28], html: "<span></span>" });
      pin = L.marker([f.properties.lat, f.properties.lon], { icon, title: f.properties.name, keyboard: true,
        alt: `${f.properties.name}: ${now.text}` });
      group.addLayer(pin);
    } else if (graded) {
      const hz = graded.hazards && graded.hazards.length ? '<i class="hz" aria-hidden="true">!</i>' : "";
      const icon = L.divIcon({ className: "grade-pin " + gradeClass(graded.grade) + (d && d.hidden ? " faded" : ""),
        iconSize: [30, 30], html: `<b>${graded.grade}</b>${hz}` });
      pin = L.marker([f.properties.lat, f.properties.lon], { icon, title: f.properties.name, zIndexOffset: 1000,
        keyboard: true, alt: `${f.properties.name || "Lake"}: grade ${graded.grade}` });
      group.addLayer(pin);
    } else if (f.properties.spot) {
      // Member-added spots (no outline): a diamond, so they read apart from lakes.
      const icon = L.divIcon({ className: "spot-pin", iconSize: [18, 18],
        html: `<span style="background:${st.fillColor};border-color:${st.color}"></span>` });
      pin = L.marker([f.properties.lat, f.properties.lon], { icon, title: f.properties.name });
      group.addLayer(pin);
    } else {
      pin = L.circleMarker([f.properties.lat, f.properties.lon], { ...st, radius: 7 });
      pin.dot = { label: d ? d.label : "unknown", opacity: st.opacity, fillOpacity: st.fillOpacity };
      group.addLayer(pin);
    }
    // A tap opens the lake's page: forecast, photos, reports and comments in one place.
    // A rink pin standing for others too close to tap apart zooms in on them instead (crowdRinks).
    group.eachLayer((l) => l.on("click", () => (l.crowd ? map.fitBounds(l.crowd, { padding: [60, 60], maxZoom: 15 }) : openLake(id, false))));
    layers.set(id, { group, feature: f, pin, outlines, st, edge: null });
    drawOutline(id, false); // an outline fetched earlier (lake outlines come in tiles: outlines.js)
  }
  applyFilter();
  calmByZoom.zoom = null; // new markers: style them all
  calmByZoom();
  setTimeout(() => loadTile("big").then(addOutlines), 1500); // big lakes show zoomed out: fetch once the map is up
  outlinesInView();
}

// Draw a lake's outline once its geometry is in (feature.geometry). `live`: the map is
// already styled for this zoom, so match it (build() styles everything after).
function drawOutline(id, live = true) {
  const rec = layers.get(id);
  const f = rec?.feature;
  if (!f || !f.geometry || rec.outlines.length) return;
  const { group, st } = rec;
  L.geoJSON(f, { style: () => ({ ...st, fillOpacity: fillOf(id, st) }) }).eachLayer((l) => {
    l.on("click", () => openLake(id, false));
    group.addLayer(l);
    rec.outlines.push(l);
  });
  // An averaged area (small lakes far from a road, tracked as one): a dashed line around them all.
  if (f.properties.kind === "lakes") {
    const ring = hull(allCoords(f.geometry.coordinates));
    if (ring.length > 2) {
      const edge = L.polygon(ring.map(([x, y]) => [y, x]), { color: st.color, weight: 2, dashArray: "6 5", opacity: 0.9, fillColor: st.fillColor, fillOpacity: unshaded.has(id) ? 0 : 0.08 });
      edge.on("click", () => openLake(id, false));
      group.addLayer(edge);
      rec.edge = edge;
    }
  }
  if (live && map && zoned()) {
    const z = map.getZoom();
    const big = rec.outlines.some((o) => bigOnScreen(o, z));
    for (const o of rec.outlines) { if (!big) o.setStyle({ opacity: 0, fillOpacity: 0 }); o.options.interactive = big; }
  }
}

// Outlines arriving from a tile: {id: encoded}.
function addOutlines(tile) {
  for (const [id, enc] of Object.entries(tile || {})) {
    const rec = layers.get(id);
    if (!rec || rec.feature.geometry) continue;
    rec.feature.geometry = decodeOutline(enc);
    drawOutline(id);
  }
}

// Fetch the outline tiles for what's on screen. Zoomed far out, lakes are dots and zones,
// so only the big lakes' tile is needed (build() fetches it).
const OUTLINE_ZOOM = 9;
function outlinesInView() {
  if (!map || map.getZoom() < OUTLINE_ZOOM) return;
  const b = map.getBounds().pad(0.3);
  for (const key of tilesFor(b.getSouth(), b.getWest(), b.getNorth(), b.getEast())) loadTile(key).then(addOutlines);
}

// Every outline a track could be on: fetch the tiles its points cross (and the big lakes').
async function outlinesFor(points) {
  let s = 90, w = 180, n = -90, e = -180;
  for (const p of points) { if (p.lat < s) s = p.lat; if (p.lat > n) n = p.lat; if (p.lon < w) w = p.lon; if (p.lon > e) e = p.lon; }
  if (s > n) return;
  const keys = ["big", ...tilesFor(s, w, n, e)];
  const got = await Promise.all(keys.map((k) => loadTile(k)));
  for (const tile of got) {
    for (const [id, enc] of Object.entries(tile)) {
      const f = layers.get(id)?.feature || features.find((x) => x.properties.id === id);
      if (f && !f.geometry) { f.geometry = decodeOutline(enc); if (layers.has(id)) drawOutline(id); }
    }
  }
}

// One lake's outline, fetching its tile if need be (null: the lake has none).
async function outlineOf(id) {
  const rec = layers.get(id);
  const f = rec?.feature || features.find((x) => x.properties.id === id);
  if (!f) return null;
  if (!f.geometry && f.properties.tile) {
    const tile = await loadTile(f.properties.tile);
    if (!f.geometry && tile[id]) f.geometry = decodeOutline(tile[id]);
    if (rec) drawOutline(id);
  }
  return f.geometry || null;
}

// Zoomed out, lakes are shown as zones, like an avalanche forecast map (calmmap.js): NWS
// forecast zones, each filled with the best condition among its lakes and outlined in dark
// grey. Tapping one shows what's in it.
const zones = { data: null, lakes: null, layer: null, key: "", shown: [], names: null };
fetch("data/zones.geojson").then((r) => r.json()).then((fc) => { zones.data = fc.features; drawZones(); placeZoneNames(); }).catch(() => {});

// Zoomed out with the colored areas on (Layers sheet): areas stand in for dots and outlines.
function zoned() { return map.getZoom() < AREAS_ZOOM && layerState.areas; }

function drawZones() {
  if (!map || !zones.data || !features.length) return;
  const out = zoned();
  if (!zones.lakes) {
    zones.lakes = zoneLakes(zones.data, features.map((f) => ({ id: f.properties.id, lon: f.properties.lon, lat: f.properties.lat })));
  }
  // what each zone holds now, from the lakes the filter shows
  const shown = [];
  if (out) {
    for (const f of zones.data) {
      const ids = (zones.lakes.get(f.properties.id) || []).filter((id) => layers.has(id) && visible(id));
      if (!ids.length) continue;
      // too few known lakes for a color: still drawn, in the key's Unknown grey, so every area with lakes shows
      const labels = ids.map((id) => info(id)?.label || "unknown"), label = zoneLabel(labels) || "unknown";
      shown.push({ f, label, labels, ids, best: ids.filter((id) => (info(id)?.label || "unknown") === label) });
    }
  }
  zones.shown = shown;
  filterHint(out, shown);
  const key = out + "|" + shown.map((z) => z.f.properties.id + z.label).join(",");
  if (key === zones.key) return; // nothing changed: keep the layer (and any open popup)
  zones.key = key;
  if (zones.layer) { zones.layer.remove(); zones.layer = null; }
  if (!shown.length) return;
  if (!map.getPane("zones")) { map.createPane("zones"); map.getPane("zones").style.zIndex = 390; }
  zones.layer = L.layerGroup(shown.map(({ f, label, labels, ids, best }) => {
    const look = AREA_LOOK[label];
    const shape = L.geoJSON(f, { pane: "zones", style: () => ({ color: "#2c3236", weight: 2, opacity: 0.9,
      fillColor: look ? look.color : STYLE.unknown.fill, fillOpacity: look ? 0.72 : 0.45, dashArray: look ? null : "7 5" }) });
    shape.bindPopup(() => zonePopup(f, labels, best, ids));
    shape.on("mouseover", () => shape.setStyle({ weight: 3.5 }));
    shape.on("mouseout", () => shape.setStyle({ weight: 2 }));
    return shape;
  })).addTo(map);
}

// Into the lake view (AREAS_ZOOM and closer) showing these points: all of them if they fit,
// else the one nearest the middle of the map, so it never lands between far-apart lakes.
function zoomToLakes(pts) {
  if (!pts.length) return;
  const b = L.latLngBounds(pts), fit = map.getBoundsZoom(b.pad(0.2));
  if (fit >= AREAS_ZOOM) { map.setView(b.getCenter(), Math.min(fit, 13)); return; }
  const mid = map.getCenter();
  map.setView(pts.reduce((a, c) => (c.distanceTo(mid) < a.distanceTo(mid) ? c : a)), AREAS_ZOOM + 1);
}

// Zoomed out with a filter on, a zone needs MIN_KNOWN matching lakes to take a color, so a
// strict filter can leave the map blank. Say how many lakes match and take you to them.
function filterHint(out, shown) {
  map.getContainer().querySelector(".filter-hint")?.remove();
  if (!out || !activeCount(mapFilter)) return;
  const colored = shown.filter((z) => AREA_LOOK[z.label]);
  const inZones = new Set(colored.flatMap((z) => z.ids));
  const left = [...layers.keys()].filter((id) => visible(id) && !inZones.has(id));
  if (!left.length && colored.length) return;
  const hint = el("div", { class: "filter-hint" });
  if (!left.length) hint.append(el("span", { text: "No lakes match this filter." }));
  else {
    const pts = left.map((id) => layers.get(id).feature.properties).map((p) => L.latLng(p.lat, p.lon));
    const more = colored.length ? " more" : "";
    hint.append(el("span", { text: `${left.length}${more} ${left.length === 1 ? "lake matches" : "lakes match"}` }),
      el("button", { type: "button", class: "linkish", onclick: () => zoomToLakes(pts),
        text: left.length === 1 ? "Show it ›" : map.getBoundsZoom(L.latLngBounds(pts).pad(0.2)) >= AREAS_ZOOM ? "Show them ›" : "Show the nearest ›" }));
  }
  L.DomEvent.disableClickPropagation(hint);
  map.getContainer().append(hint);
}

// Zone names: biggest zones first, each only where its whole name fits inside the zone,
// clear of names already placed and of town names, on a light card so borders never run
// through the letters. At the zone's middle (label_at, from tools/zones.py) if it fits
// there, else the nearest spot in view that does. Placed again after every zoom and pan.
// A zone's bounds, worked out once: making a Leaflet layer for it on every sort step and
// every zoom held up a phone for a quarter second.
const ZONE_BOUNDS = new WeakMap();
function zoneBounds(f) {
  let b = ZONE_BOUNDS.get(f);
  if (!b) { b = L.geoJSON(f).getBounds(); ZONE_BOUNDS.set(f, b); }
  return b;
}

function placeZoneNames() {
  if (!map) return;
  if (!zones.names) {
    map.createPane("zonenames"); map.getPane("zonenames").style.zIndex = 645; map.getPane("zonenames").style.pointerEvents = "none";
    zones.names = L.layerGroup().addTo(map);
  }
  zones.names.clearLayers();
  if (!zoned() || !zones.shown.length) return;
  const size = map.getSize(), frame = map.getContainer().getBoundingClientRect();
  // town names and the map's own controls (buttons, key, legend) count as taken
  const taken = [...map.getContainer().querySelectorAll(".town, .leaflet-control, .zone-legend")].map((t) => {
    const r = t.getBoundingClientRect();
    return { x0: r.left - frame.left - 2, x1: r.right - frame.left + 2, y0: r.top - frame.top - 2, y1: r.bottom - frame.top + 2 };
  }).filter((t) => t.x1 > t.x0 + 4);
  const probe = el("div", { class: "zone-name" });
  probe.style.visibility = "hidden";
  map.getContainer().append(probe);
  const bounds = zoneBounds;
  const span = (b) => (b.getEast() - b.getWest()) * (b.getNorth() - b.getSouth());
  for (const { f } of [...zones.shown].sort((a, b) => span(bounds(b.f)) - span(bounds(a.f)))) {
    const zb = bounds(f); // a box test first: most spots tried are outside it, and the outline test is slow
    const lines = nameLines(f.properties.name);
    probe.replaceChildren(...lines.flatMap((t, i) => (i ? [" ", el("br"), t] : [t])));
    const w = probe.offsetWidth, h = probe.offsetHeight;
    const boxAt = (c) => ({ c, x0: c.x - w / 2 - 3, x1: c.x + w / 2 + 3, y0: c.y - h / 2 - 3, y1: c.y + h / 2 + 3 });
    const fits = (b) => {
      if (b.x0 < 4 || b.y0 < 4 || b.x1 > size.x - 4 || b.y1 > size.y - 4) return false;
      if (taken.some((t) => b.x0 < t.x1 && b.x1 > t.x0 && b.y0 < t.y1 && b.y1 > t.y0)) return false;
      const { c } = b;
      return [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1], [c.x, b.y0], [c.x, b.y1], [b.x0, c.y], [b.x1, c.y]]
        .every(([x, y]) => { const ll = map.containerPointToLatLng([x, y]); return zb.contains(ll) && inZone(ll.lng, ll.lat, f.geometry); });
    };
    const home = map.latLngToContainerPoint(L.latLng(f.properties.label_at[1], f.properties.label_at[0]));
    let box = boxAt(home);
    if (!fits(box)) {
      const b = zb, a = map.latLngToContainerPoint(b.getNorthWest()), z = map.latLngToContainerPoint(b.getSouthEast());
      const spots = [];
      for (let x = Math.max(a.x, 0); x <= Math.min(z.x, size.x); x += 10)
        for (let y = Math.max(a.y, 0); y <= Math.min(z.y, size.y); y += 10) spots.push(L.point(x, y));
      spots.sort((p, q) => p.distanceTo(home) - q.distanceTo(home));
      box = spots.map(boxAt).find(fits);
      if (!box) continue;
    }
    taken.push(box);
    L.marker(map.containerPointToLatLng(box.c), { pane: "zonenames", interactive: false, keyboard: false,
      icon: L.divIcon({ className: "", html: probe.innerHTML.replace(/^/, '<div class="zone-name">') + "</div>", iconSize: [0, 0] }) }).addTo(zones.names);
  }
  probe.remove();
}

// What a zone holds, most first, its most skated places with their status (tap one to open
// it), and a way in: to the lakes that gave it its color.
function zonePopup(f, labels, best, ids) {
  const counts = {};
  for (const l of labels) counts[l] = (counts[l] || 0) + 1;
  const box = el("div", { class: "zone-pop" }, el("b", { text: f.properties.name }));
  for (const [l, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    const sw = el("i");
    sw.style.background = (AREA_LOOK[l] || { color: STYLE.unknown.fill }).color;
    box.append(el("div", {}, sw, `${n} ${(STYLE[l] || STYLE.unknown).text.toLowerCase()}`));
  }
  const places = popularLakes(ids.map((id) => {
    const p = layers.get(id)?.feature.properties || {}, d = info(id) || {};
    return { id, name: p.name, acres: p.area_acres, reportDay: d.last_report?.day, photo: d.featured_photo };
  }));
  if (places.length) {
    const list = el("div", { class: "zone-places" });
    for (const { id, name } of places) {
      const d = info(id), label = d?.label || "unknown", g = mapGrade(d, status.run_date, todayLocal());
      const sw = el("i");
      sw.style.background = (AREA_LOOK[label] || { color: STYLE.unknown.fill }).color;
      list.append(el("button", { type: "button", onclick: () => { map.closePopup(); openLake(id, true); } },
        sw, el("span", { class: "place", text: name }),
        el("span", { class: "word", text: g ? g.grade : (STYLE[label] || STYLE.unknown).text })));
    }
    box.append(list);
  }
  box.append(el("button", { type: "button", class: "linkish", text: "Zoom in to the lakes ›", onclick: () => {
    // the lakes this popup lists (else the ones that gave the zone its color), all in view
    map.closePopup();
    const ll = (list) => list.map((id) => layers.get(id)?.feature.properties).filter(Boolean).map((p) => L.latLng(p.lat, p.lon));
    const pts = places.length ? ll(places.map((p) => p.id)) : ll(best);
    if (!pts.length) { map.fitBounds(L.geoJSON(f).getBounds()); return; }
    zoomToLakes(pts);
  } }));
  return box;
}

// The zone view's grey relief map and town names, while the base map is Streets (other
// base maps are a choice the viewer made: they stay).
const reliefBase = L.layerGroup([
  L.tileLayer("https://basemap.nationalmap.gov/arcgis/rest/services/USGSShadedReliefOnly/MapServer/tile/{z}/{y}/{x}",
    { maxZoom: 13, className: "tiles-relief", attribution: "USGS The National Map" }),
  L.tileLayer("https://basemap.nationalmap.gov/arcgis/rest/services/USGSHydroCached/MapServer/tile/{z}/{y}/{x}",
    { maxZoom: 13, className: "tiles-relief", opacity: 0.9 }),
]);
let townLayer = null;
function reliefByZoom(out) {
  const want = out && layerState.base === "streets";
  if (want && !map.hasLayer(reliefBase)) reliefBase.addTo(map);
  if (!want && map.hasLayer(reliefBase)) reliefBase.remove();
  if (!townLayer) {
    map.createPane("towns"); map.getPane("towns").style.zIndex = 640; map.getPane("towns").style.pointerEvents = "none";
    townLayer = L.layerGroup(TOWNS.map(([name, lat, lon]) => L.marker([lat, lon], { pane: "towns", interactive: false, keyboard: false,
      icon: L.divIcon({ className: "town", html: `<i></i>${name}`, iconSize: null, iconAnchor: [4, 8] }) })));
  }
  const towns = want && map.getZoom() >= 8;
  if (towns && !map.hasLayer(townLayer)) townLayer.addTo(map);
  if (!towns && map.hasLayer(townLayer)) townLayer.remove();
}

const ZONE_WORD = { likely_black_ice: "Skateable", rough_ice: "Rough", freezing: "Freezing", open_water: "Open water", snow_covered: "Snow" };
// The zone colors along the bottom of the map, best skating first, shown while zoomed out.
function zoneLegend() {
  const order = Object.entries(AREA_LOOK).sort((a, b) => b[1].order - a[1].order);
  const bar = el("div", { class: "zone-legend", "aria-label": "Zone colors" },
    ...order.map(([label, look]) => {
      const cell = el("span", { text: ZONE_WORD[label] || STYLE[label].text, title: STYLE[label].text });
      cell.style.background = look.color;
      if (label === "open_water") cell.style.color = "#fff";
      return cell;
    }),
    el("span", { class: "zone-unknown", text: "Unknown", title: "Not enough readings yet" }));
  L.DomEvent.disableClickPropagation(bar);
  return bar;
}

// Every [lon, lat] in a GeoJSON coordinate array, and their convex hull (monotone chain).
function allCoords(c) { return typeof c[0] === "number" ? [c] : c.flatMap(allCoords); }
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return p.length < 3 ? p : [...half(p), ...half([...p].reverse())];
}

// Long side of a lake outline on screen, in pixels, at zoom z.
const BIG_PX = 60;
function bigOnScreen(o, z) {
  const b = o.getBounds();
  const a = map.project(b.getNorthWest(), z), c = map.project(b.getSouthEast(), z);
  return Math.max(Math.abs(c.x - a.x), Math.abs(c.y - a.y)) >= BIG_PX;
}

// Dots grow and lake names appear as you zoom in (calmmap.js). Names only for lakes in view.
function calmByZoom() {
  if (!map) return;
  const z = map.getZoom(), names = z >= NAMES_ZOOM, view = map.getBounds().pad(0.2);
  const out = zoned(); // zoomed out: the colored areas stand in for dots and outlines
  map.getContainer().classList.toggle("zoned", out); // the zone legend
  reliefByZoom(out);
  drawZones();
  placeZoneNames();
  if (!map.getContainer().querySelector(".zone-legend")) map.getContainer().append(zoneLegend());
  const restyle = calmByZoom.zoom !== z + "" + out; // a pan alone only changes the names
  calmByZoom.zoom = z + "" + out;
  for (const [id, { feature, pin, outlines, st }] of layers) {
    // Zoomed out, a lake big enough to see (Lake Clark, Iliamna) keeps its outline and its tap.
    const big = out && restyle && (outlines || []).some((o) => bigOnScreen(o, z));
    const hide = out && !big;
    // On the canvas a shape has no element of its own: the canvas checks this flag on each tap.
    const tappable = (l) => { l.options.interactive = !hide; };
    if (restyle) for (const o of outlines || []) { o.setStyle(hide ? { opacity: 0, fillOpacity: 0 } : { opacity: st.opacity, fillOpacity: fillOf(id, st) }); tappable(o); }
    if (!pin) continue;
    if (pin.dot && restyle) {
      const look = dotLook(pin.dot.label, z), fade = out ? 0 : look.fade; // zoomed out: the areas show instead
      pin.setRadius(look.radius);
      pin.setStyle({ opacity: pin.dot.opacity * fade, fillOpacity: pin.dot.fillOpacity * fade });
      tappable(pin);
    }
    const p = feature.properties, want = names && p.name && view.contains([p.lat, p.lon]);
    if (want && !pin.getTooltip()) {
      pin.bindTooltip(p.name, { permanent: true, direction: "bottom", offset: [0, pin.dot ? 6 : 14], className: "lake-name", interactive: false });
    } else if (!want && pin.getTooltip()) {
      pin.unbindTooltip();
    }
  }
  crowdRinks();
}

// Anchorage's rinks sit a few hundred meters apart: zoomed out, their pins pile up and a
// finger can't pick one. Each pile shows one pin with a count; a tap on it zooms in.
function crowdRinks() {
  const rinks = [...layers.values()].filter((v) => v.pin && v.pin.getElement?.()?.classList.contains("rink-pin")
    && map.hasLayer(v.group));
  const at = new Map(rinks.map((v) => [v.feature.properties.id, v]));
  const pts = rinks.map((v) => ({ id: v.feature.properties.id, ...map.latLngToContainerPoint(v.pin.getLatLng()) }));
  for (const ids of crowdGroups(pts)) {
    ids.forEach((id, i) => {
      const { pin } = at.get(id), elt = pin.getElement();
      elt.classList.toggle("crowd-hidden", i > 0);
      elt.tabIndex = i > 0 ? -1 : 0;
      pin.crowd = i === 0 && ids.length > 1 ? L.latLngBounds(ids.map((k) => at.get(k).pin.getLatLng())) : null;
      elt.dataset.count = i === 0 && ids.length > 1 ? String(ids.length) : "";
      elt.setAttribute("aria-label", pin.crowd ? `${ids.length} maintained places: zoom in`
        : pin.options.alt || pin.options.title || "");
    });
  }
}

// --- map tools: search (embedded map) and filter buttons under the zoom ---
const FILTER_KEY = "wildice.mapFilter";
let mapFilter = (() => { try { return clean(JSON.parse(localStorage.getItem(FILTER_KEY))); } catch { return defaults(); } })();

function setFilter(f) {
  mapFilter = clean(f);
  try { localStorage.setItem(FILTER_KEY, JSON.stringify(mapFilter)); } catch { /* storage blocked */ }
  applyFilter();
  paintFilterButton();
  if (!$("filter-sheet").hidden) drawFilterSheet();
}

const ICON = {
  search: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>',
  filter: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M3 5h18l-7 8.5V20l-4-2v-4.5z"/></svg>',
  layers: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3 2 8l10 5 10-5z"/><path d="m2 13 10 5 10-5"/></svg>',
  heat: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-3.5 2-5.5.8 1.5 1.6 2 2.5 2C11 7 11 5 12 3z"/></svg>',
};

// --- heatmap: where people skate, drawn the way Strava's is: every track piece adds
// light to the pixels it crosses, then brightness picks the color. One pass is a dim
// red line; where tracks bunch it glows orange, then yellow, then near white. ---
const HEAT_LUT = (() => { // brightness 0..255 → [r, g, b, a]
  const stops = [[0, 90, 15, 5, 0], [5, 130, 25, 5, 110], [22, 205, 50, 0, 200], [60, 252, 82, 0, 240],
    [120, 255, 150, 25, 252], [190, 255, 215, 110, 255], [255, 255, 252, 235, 255]];
  const lut = new Uint8ClampedArray(256 * 4);
  for (let v = 0; v < 256; v++) {
    let i = 0; while (i < stops.length - 2 && v > stops[i + 1][0]) i++;
    const a = stops[i], b = stops[i + 1], t = Math.min(1, Math.max(0, (v - a[0]) / (b[0] - a[0])));
    for (let k = 1; k < 5; k++) lut[v * 4 + k - 1] = a[k] + (b[k] - a[k]) * t;
  }
  return lut;
})();
const HeatLines = L.Layer.extend({
  initialize(segs) { this.segs = segs; },
  onAdd(map) {
    this.canvas = L.DomUtil.create("canvas", "heat-canvas");
    this.canvas.style.pointerEvents = "none";
    map.getPane("heat").appendChild(this.canvas);
    map.on("moveend zoomend resize", this.draw, this);
    map.on("zoomstart", this.hide, this);
    this.draw();
  },
  onRemove(map) {
    map.off("moveend zoomend resize", this.draw, this);
    map.off("zoomstart", this.hide, this);
    this.canvas.remove();
  },
  hide() { this.canvas.style.visibility = "hidden"; },
  draw() {
    const map = this._map, size = map.getSize(), dpr = window.devicePixelRatio || 1, c = this.canvas;
    const w = Math.round(size.x * dpr), h = Math.round(size.y * dpr);
    L.DomUtil.setPosition(c, map.containerPointToLayerPoint([0, 0]));
    c.width = w; c.height = h;
    c.style.width = size.x + "px"; c.style.height = size.y + "px";
    c.style.visibility = "";
    // 1) pile up light on a hidden canvas, 2) blur it a hair so neighboring tracks melt
    // into one glowing band, 3) color each pixel by how much light it got.
    const dens = this.dens || (this.dens = document.createElement("canvas"));
    dens.width = w; dens.height = h;
    const dx = dens.getContext("2d");
    dx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dx.lineCap = "butt"; // round ends would add light twice where pieces meet: beads
    dx.globalCompositeOperation = "lighter";
    const bounds = map.getBounds().pad(0.1), z = map.getZoom();
    const width = Math.max(1, Math.min(3, (z - 10) * 0.5)); // a touch wider zoomed in
    const perPass = z >= 13 ? 0.09 : 0.06; // zoomed out, more tracks share each pixel
    const ctx = c.getContext("2d", { willReadFrequently: true });
    dx.lineWidth = width;
    let drawn = 0;
    for (const s of this.segs) {
      if (!bounds.contains([s[0], s[1]]) && !bounds.contains([s[2], s[3]])) continue;
      const p = map.latLngToContainerPoint([s[0], s[1]]), q = map.latLngToContainerPoint([s[2], s[3]]);
      // each piece its own stroke: one path never adds light to itself, so overlaps wouldn't count
      dx.strokeStyle = `rgba(255,255,255,${Math.min(1, perPass * s[4])})`;
      dx.beginPath(); dx.moveTo(p.x, p.y); dx.lineTo(q.x, q.y); dx.stroke();
      drawn++;
    }
    if (!drawn) return;
    ctx.filter = `blur(${0.7 * dpr}px)`;
    ctx.drawImage(dens, 0, 0);
    ctx.filter = "none";
    const img = ctx.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = d[i + 3] * 4; // the alpha channel holds how much light piled up
      d[i] = HEAT_LUT[v]; d[i + 1] = HEAT_LUT[v + 1]; d[i + 2] = HEAT_LUT[v + 2]; d[i + 3] = HEAT_LUT[v + 3];
    }
    ctx.putImageData(img, 0, 0);
  },
});
async function showHeat() {
  const r = await fetch(`${WORKER_URL}/api/heat`).then((x) => x.json()).catch(() => null);
  if (!r || !layerState.overlays.includes("heat")) return null;
  // its own pane above the lakes (their fill would hide it), below the markers
  if (!map.getPane("heat")) { map.createPane("heat"); map.getPane("heat").style.zIndex = 450; map.getPane("heat").style.pointerEvents = "none"; }
  const segs = r.segs || [];
  if (!segs.length) showMsg("No tracks yet.");
  return new HeatLines(segs);
}

// --- map layers: base maps and overlays (Layers button) ---
const LAYERS_KEY = "wildice.layers";
// v2 (Dec 2026): the color map became the default. Dark was saved for everyone before
// then, picked or not, so a saved Dark from before v2 moves to Streets once.
const LAYERS_V = 2;
const layerState = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(LAYERS_KEY));
    if (v.v !== LAYERS_V && v.base === "dark") v.base = "streets";
    return { base: BASES.some((b) => b.id === v.base) ? v.base : "streets",
      overlays: (v.overlays || []).filter((o) => OVERLAYS.some((x) => x.id === o)), areas: v.areas !== false, sunHour: null };
  } catch { return { base: "streets", overlays: [], areas: true, sunHour: null }; }
})();
const live = { base: null, overlays: new Map() };
function saveLayers() {
  try { localStorage.setItem(LAYERS_KEY, JSON.stringify({ v: LAYERS_V, base: layerState.base, overlays: layerState.overlays, areas: layerState.areas })); } catch { /* fine */ }
}
function sunTime() {
  const d = new Date();
  if (layerState.sunHour != null) d.setHours(layerState.sunHour, 0, 0, 0);
  return d;
}
function setBase(id) {
  layerState.base = id;
  if (live.base) map.removeLayer(live.base);
  live.base = baseLayer(L, BASES.find((b) => b.id === id)).addTo(map);
  live.base.bringToBack();
  document.body.dataset.base = id;
  saveLayers();
}
async function setOverlay(id, on) {
  layerState.overlays = on ? [...new Set([...layerState.overlays, id])] : layerState.overlays.filter((x) => x !== id);
  saveLayers();
  const old = live.overlays.get(id);
  if (old) { map.removeLayer(old); live.overlays.delete(id); }
  if (!on) return;
  let layer = null;
  try {
    if (id === "slope" || id === "hillshade" || id === "sun") layer = terrainLayer(L, id, sunTime);
    else if (id === "radar") layer = await radarLayer(L);
    else if (id === "heat") layer = await showHeat();
  } catch { showMsg("That layer didn't load. Try again later."); }
  if (layer && layerState.overlays.includes(id)) { live.overlays.set(id, layer.addTo(map)); }
  if (id === "slope" && map.getZoom() < 9) showMsg("Zoom in to see slope angles.");
}

function drawLayerSheet() {
  const sheet = $("layer-sheet");
  const sunOn = layerState.overlays.includes("sun");
  const hour = layerState.sunHour ?? new Date().getHours();
  const hourLabel = (h) => new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: "numeric" });
  const slider = el("input", { type: "range", min: "0", max: "23", step: "1", value: String(hour), "aria-label": "Time of day for sun and shade" });
  const hourText = el("b", { text: hourLabel(hour) });
  slider.addEventListener("input", () => { hourText.textContent = hourLabel(+slider.value); });
  slider.addEventListener("change", () => { layerState.sunHour = +slider.value; setOverlay("sun", true); drawLayerSheet(); });
  sheet.replaceChildren(...[
    el("div", { class: "fhead" }, el("b", { text: "Map layers" }),
      el("button", { type: "button", class: "fclose", "aria-label": "Close", text: "✕", onclick: closeTool })),
    el("h4", { text: "Map" }),
    el("div", { class: "base-grid" }, ...BASES.map((b) => el("button", { type: "button",
      class: "base-opt base-" + b.id + (layerState.base === b.id ? " on" : ""), "aria-pressed": String(layerState.base === b.id),
      onclick: () => { setBase(b.id); drawLayerSheet(); } },
      el("span", { class: "swatch", style: `background-image:url("${previewTile(b)}")` }), b.name)),
      el("button", { type: "button", class: "base-opt base-areas" + (layerState.areas ? " on" : ""), "aria-pressed": String(layerState.areas),
        title: "Colored areas when zoomed out", onclick: () => { layerState.areas = !layerState.areas; saveLayers(); calmByZoom(); drawLayerSheet(); } },
        el("span", { class: "swatch" }), layerState.areas ? "Areas on" : "Areas off")),
    el("h4", { text: "On top" }),
    el("div", { class: "overlay-list" }, ...OVERLAYS.filter((o) => o.id !== "heat" || WORKER_URL).map((o) => {
      const cb = el("input", { type: "checkbox", checked: layerState.overlays.includes(o.id) });
      cb.addEventListener("change", () => { setOverlay(o.id, cb.checked); drawLayerSheet(); });
      return el("label", { class: "overlay-opt" }, cb, el("span", {}, el("b", { text: o.name })));
    })),
    sunOn ? el("div", { class: "sun-time" }, el("span", { class: "meta" }, "Sun and shade at ", hourText, " today"), slider) : null,
    layerState.overlays.includes("slope") ? el("div", { class: "slope-key" }, ...[["27°", "#f2e650"], ["30°", "#f5be3c"], ["32°", "#f08728"], ["35°", "#e1321e"], ["40°", "#a01e7d"], ["46°", "#502d8c"], ["51°+", "#1e1e1e"]]
      .map(([t, c]) => el("span", { style: `--c:${c}` }, t))) : null].filter(Boolean));
}

function closeTool() {
  for (const id of ["filter-sheet", "search-sheet", "layer-sheet"]) { const n = $(id); if (n) n.hidden = true; }
  for (const b of document.querySelectorAll(".map-tools button")) b.setAttribute("aria-expanded", "false");
}

function toggleTool(id, btn) {
  const open = $(id).hidden;
  closeTool();
  if (!open) return;
  $(id).hidden = false;
  btn.setAttribute("aria-expanded", "true");
  if (id === "filter-sheet") drawFilterSheet(); else if (id === "search-sheet") $("q").focus();
}

function paintFilterButton() {
  const n = activeCount(mapFilter);
  const b = $("filter-btn");
  if (!b) return;
  b.classList.toggle("on", n > 0);
  b.querySelector(".badge-n")?.remove();
  if (n) b.append(el("span", { class: "badge-n", text: String(n) }));
}

function drawFilterSheet() {
  const f = mapFilter;
  const sheet = $("filter-sheet");
  const choice = (name, opts, value, set) => el("div", { class: "fchips", role: "radiogroup", "aria-label": name },
    ...opts.map(([v, t]) => el("button", { type: "button", class: "fchip" + (v === value ? " on" : ""), role: "radio",
      "aria-checked": String(v === value), text: t, onclick: () => setFilter(set(v)) })));
  const shown = mapFilter.labels;
  const conds = el("div", { class: "fchips" }, ...LABELS.map((l) => {
    const st = STYLE[l];
    const sw = el("i", { class: "sw" }); sw.style.background = st.fill; sw.style.borderColor = st.line;
    return el("button", { type: "button", class: "fchip" + (shown.includes(l) ? " on" : ""), "aria-pressed": String(shown.includes(l)),
      onclick: () => setFilter({ ...f, labels: shown.includes(l) ? shown.filter((x) => x !== l) : [...shown, l] }) }, sw, st.text);
  }));
  const count = [...layers.keys()].filter(visible).length;
  const justIn = el("input", { type: "checkbox", onchange: (e) => setFilter({ ...f, justIn: e.target.checked }) });
  justIn.checked = f.justIn;
  sheet.replaceChildren(...[
    el("div", { class: "fhead" }, el("b", { text: `Filter · ${count} lakes` }),
      el("button", { type: "button", class: "fclose", "aria-label": "Close", text: "✕", onclick: closeTool })),
    el("h4", { text: "Conditions" }),
    el("div", { class: "fquick" },
      el("button", { type: "button", class: "linkish", text: "All", onclick: () => setFilter({ ...f, labels: [...LABELS] }) }),
      el("button", { type: "button", class: "linkish", text: "None", onclick: () => setFilter({ ...f, labels: [] }) })),
    conds,
    el("h4", { text: "Lake size" }), choice("Lake size", SIZES, f.minAcres, (v) => ({ ...f, minAcres: v })),
    el("h4", { text: "Access" }), choice("Access", ACCESS, f.access, (v) => ({ ...f, access: v })),
    el("label", { class: "fcheck" }, justIn, " Just in (came in the last 3 days)"),
    activeCount(f) ? el("button", { type: "button", class: "act small", text: "Clear filters", onclick: () => setFilter(defaults()) }) : null,
  ].filter(Boolean));
}

function addMapTools() {
  const ctl = L.control({ position: "topleft" });
  ctl.onAdd = () => {
    const box = el("div", { class: "leaflet-bar map-tools" });
    if (VIEW_ONLY) {
      const sb = el("button", { type: "button", title: "Find a lake", "aria-label": "Find a lake", "aria-expanded": "false" });
      sb.innerHTML = ICON.search;
      sb.addEventListener("click", () => toggleTool("search-sheet", sb));
      box.append(sb);
    }
    const fb = el("button", { type: "button", id: "filter-btn", title: "Filter lakes", "aria-label": "Filter lakes", "aria-expanded": "false" });
    fb.innerHTML = ICON.filter;
    fb.addEventListener("click", () => toggleTool("filter-sheet", fb));
    box.append(fb);
    const lb = el("button", { type: "button", id: "layers-btn", title: "Map layers", "aria-label": "Map layers", "aria-expanded": "false" });
    lb.innerHTML = ICON.layers;
    lb.addEventListener("click", () => { drawLayerSheet(); toggleTool("layer-sheet", lb); });
    box.append(lb);
    L.DomEvent.disableClickPropagation(box);
    return box;
  };
  ctl.addTo(map);
  const holder = map.getContainer();
  const sheet = el("div", { id: "filter-sheet", class: "map-sheet", hidden: true });
  holder.append(sheet);
  holder.append(el("div", { id: "layer-sheet", class: "map-sheet", hidden: true }));
  if (VIEW_ONLY) {
    const ss = el("div", { id: "search-sheet", class: "map-sheet search-sheet", hidden: true });
    ss.append(document.querySelector(".search")); // the embedded map's search lives under the button
    holder.append(ss);
  }
  for (const n of holder.querySelectorAll(".map-sheet")) {
    L.DomEvent.disableClickPropagation(n);
    L.DomEvent.disableScrollPropagation(n);
  }
  // A tap on a chip redraws the sheet, detaching the chip; Leaflet then sees a map click. Ignore those.
  map.on("click", (e) => { if (e.originalEvent?.target?.isConnected !== false) closeTool(); });
  map.on("contextmenu", (e) => { if (isOwner()) ownerAddSpot(e.latlng); });
  paintFilterButton();
}

function applyFilter() {
  for (const [id, { group }] of layers) {
    if (visible(id)) group.addTo(map); else group.remove();
  }
  drawZones(); placeZoneNames();
}

function zoomTo(id) {
  const rec = layers.get(id);
  const own = info(id);
  if (!rec && own?.private) map.setView([own.lat, own.lon], 14); // not on the map: just go there
  if (!rec) return;
  const f = rec.feature;
  // leave room for the docked lake page on the left
  const pad = document.body.classList.contains("side-open") ? { paddingTopLeft: [500, 40], paddingBottomRight: [40, 40] } : { padding: [40, 40] };
  const fit = () => { map.invalidateSize(); map.fitBounds(L.geoJSON(f).getBounds(), { maxZoom: 14, ...pad }); };
  if (f.geometry) fit();
  else if (f.properties.tile) {
    // Outline not fetched yet: go to the lake now, fit it once its tile is in.
    map.setView([f.properties.lat, f.properties.lon], 12);
    outlineOf(id).then((g) => { if (g) fit(); });
  } else {
    map.setView([f.properties.lat, f.properties.lon], 15);
  }
}

// A small live map of the lake in its surroundings (zoomed out to show roads and towns),
// under a row of links: any passed in, then Directions.
let miniMap = null;
function locator(id, d, links = []) {
  const rec = layers.get(id);
  const f = rec?.feature || features.find((x) => x.properties.id === id);
  const p = f?.properties || {};
  if (p.lat == null && !f?.geometry) return null;
  const mount = el("div", { class: "mini-map", role: "region", "aria-label": `Map of ${d.name || "the lake"}` });
  const where = f?.geometry ? L.geoJSON(f).getBounds().getCenter() : L.latLng(p.lat, p.lon);
  const box = el("section", { class: "locator" },
    el("div", { class: "locator-links" }, ...links,
      el("a", { class: "linkish directions", target: "_blank", rel: "noopener",
        href: `https://www.google.com/maps/dir/?api=1&destination=${where.lat.toFixed(5)},${where.lng.toFixed(5)}`, text: "Directions ↗" })),
    mount);
  // Leaflet needs the box in the page and sized: build it on the next frame.
  requestAnimationFrame(async () => {
    if (!mount.isConnected) return;
    if (f && !f.geometry && p.tile) await outlineOf(id); // its tile may not be in yet
    if (!mount.isConnected) return;
    if (miniMap) { miniMap.remove(); miniMap = null; }
    miniMap = L.map(mount, { scrollWheelZoom: false, attributionControl: false, zoomSnap: 0.5 });
    baseLayer(L, BASES.find((b) => b.id === layerState.base) || BASES[0]).addTo(miniMap); // same map style as the main map
    const st = lakeStyle(id);
    if (f?.geometry) {
      const shape = L.geoJSON(f, { style: { ...st, weight: 2.5, fillOpacity: 0.6, opacity: 1 } }).addTo(miniMap);
      // far enough out to see the nearest roads and town
      miniMap.fitBounds(shape.getBounds(), { maxZoom: 11, padding: [30, 30] });
      if (miniMap.getZoom() > 10) miniMap.setZoom(10);
    } else {
      miniMap.setView(where, 10);
    }
    L.circleMarker(where, { radius: 6, color: "#fff", weight: 2, fillColor: st.fillColor || "#2bb0c8", fillOpacity: 1 }).addTo(miniMap);
  });
  return box;
}

function closePanel() {
  commitReport();
  const panel = $("panel");
  panel.hidden = true;
  panel.classList.remove("full", "side");
  document.body.classList.remove("full-open");
  const wasSide = document.body.classList.contains("side-open");
  document.body.classList.remove("side-open"); // like Google Maps: the map stays
  if (wasSide) mapResized(); // the feed column is back beside the map
  if (/^#(lake|skater|forum)[=-]/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
  if (tab === "forum") renderTab(); // replies and votes from the topic show in the list
}

// Lake, spot and skater pages fill the screen between the header and the tabs,
// and get a history entry so the phone's Back button returns to where you were.
// Wide screens: a lake page docks on the left with the live map behind it (like Google
// Maps); closing it leaves you on the map. Phones: a full page.
const wide = () => window.matchMedia("(min-width: 900px)").matches;
function asFullPage(hash) {
  const panel = $("panel");
  const side = wide() && /^#lake=/.test(hash) && !VIEW_ONLY;
  panel.classList.add("page");
  panel.classList.toggle("full", !side);
  panel.classList.toggle("side", side);
  document.body.classList.toggle("full-open", !side);
  const wasSide = document.body.classList.contains("side-open");
  document.body.classList.toggle("side-open", side);
  if (side !== wasSide) mapResized(); // the feed column hid or came back: the map changed width
  if (side && tab !== "home") showTab("home");
  panel.scrollTop = 0;
  if (location.hash !== hash) history.pushState(null, "", hash);
}

function openLake(id, zoom) {
  if (!info(id)) return;
  if (pendingReport && pendingReport.id !== id) commitReport();
  renderPanel(id);
  asFullPage("#lake=" + encodeURIComponent(id));
  if (zoom || document.body.classList.contains("side-open")) zoomTo(id);
}

// From the Report tab: the lake's page, scrolled to its grade picker (they sit below
// the photo, the ice line and the map). The graph and photos load after, pushing them
// down, so keep them in view for a moment, unless the skater scrolls first.
function reportOn(id) {
  openLake(id, true);
  const panel = $("panel"), box = panel.querySelector(".report");
  if (!box) return;
  const keep = () => box.scrollIntoView({ block: "center" });
  keep();
  box.querySelector("select, button")?.focus({ preventScroll: true });
  const ro = new ResizeObserver(keep);
  for (const c of panel.children) ro.observe(c);
  const stop = () => { ro.disconnect(); panel.removeEventListener("wheel", stop); panel.removeEventListener("touchstart", stop); };
  panel.addEventListener("wheel", stop, { passive: true });
  panel.addEventListener("touchstart", stop, { passive: true });
  setTimeout(stop, 2500);
}

// Made once: building a date formatter is slow, and the map asks for today once per lake
// (2,000+) every time it draws. A new one each call took 1.7 s of a phone's startup.
const ALASKA_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Anchorage", year: "numeric", month: "2-digit", day: "2-digit",
});
function todayLocal() {
  return ALASKA_DAY.format(new Date());
}

function readReported() {
  try { return JSON.parse(store.getItem(REPORTED_KEY) || "{}") || {}; } catch { return {}; }
}

// Show my own reports until a daily run newer than the report has picked them up.
function applyReported(id, rep) {
  const d = info(id);
  if (!d || !rep) return;
  const r = REPORT[rep.rating];
  if (r && r.label) d.label = r.label;
  if (rep.rating === "water") d.thickness_cm = 0;
  d.reported = rep;
}

function overlayReported() {
  const all = readReported();
  for (const [id, rep] of Object.entries(all)) {
    if (status.run_date && rep.day < status.run_date) { delete all[id]; continue; }
    applyReported(id, rep);
  }
  try { store.setItem(REPORTED_KEY, JSON.stringify(all)); } catch { /* storage blocked */ }
}

// Sending anything (a report, reply, kudos, sign-in) drops the shared Home feed load, before
// and after, so the next look at Home shows it (homeFeed).
const ICELOG = { storage: store, base: WORKER_URL, fetch: (url, opts) => {
  if (!opts?.method || opts.method === "GET") return fetch(url, opts);
  feedLoad = null;
  return fetch(url, opts).finally(() => { feedLoad = null; });
} };

function canLog() { return !VIEW_ONLY && WORKER_URL && getDevice(store); }

function reportSection(id) {
  const d = info(id);
  const box = el("div", { class: "report" });
  const p = pendingReport && pendingReport.id === id ? pendingReport : null;
  if (p) {
    const what = "Grade " + p.grade;
    if (p.timer) {
      box.append(el("p", { class: "report-msg", text: "Logging " + what + " for today" }),
        el("div", { class: "row" },
          el("button", { class: "act", text: "Undo", onclick: undoReport }),
          el("button", { class: "act", text: "Add details", onclick: () => {
            clearTimeout(p.timer); p.timer = null; p.noting = true; renderPanel(id);
          } })));
    } else if (p.noting) {
      box.append(el("p", { class: "report-msg", text: what }), detailsForm(id, p));
    }
    return box;
  }
  const mine = d.reported && d.reported.day === todayLocal() ? d.reported : null;
  box.append(el("p", { class: "report-head", text: mine
    ? "You logged " + reportSummary(mine) + " today. Changed?"
    : "How's the ice? Pick a grade." }),
    gradePicker(el, mine && mine.grade, (g) => startReport(id, g), { submit: "Log grade" }),
    el("button", { type: "button", class: "linkish grade-help", text: "What do the grades mean?", onclick: showGradeGuide }),
        el("button", { type: "button", class: "act small", text: "⇪ Upload a track", onclick: () => { closePanel(); showTab("report"); } }));
  return box;
}

// Hazards seen on the ice, any number, alongside the grade.
function hazardToggles(on, onToggle) {
  const row = el("div", { class: "hazard-picks", role: "group", "aria-label": "Hazards" });
  for (const [k, name] of HAZARDS) {
    const sel = on.includes(k);
    row.append(el("button", { type: "button", class: "grade" + (sel ? " sel" : ""), "aria-pressed": String(sel),
      text: name, onclick: () => onToggle(k) }));
  }
  return row;
}

// What A to F mean (tap any grade letter, or "What do the grades mean?").
function showGradeGuide() {
  document.querySelector(".grade-guide")?.remove();
  const close = () => { box.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  const sheet = el("div", { class: "sheet" },
    el("button", { type: "button", class: "close", "aria-label": "Close", text: "×", onclick: close }),
    el("h3", { text: "Ice grades" }),
    el("dl", { class: "grade-list" }, ...GRADE_GUIDE.flatMap(([g, text]) => [el("dt", { text: g }), el("dd", { text })])),
    el("p", { class: "meta", text: "+ and − fine-tune within a letter. Hazards like cracks, pressure ridges or open water are flagged separately." }),
    el("p", { class: "disc", text: "A grade rates the skating, not how thick the ice is." }),
    el("a", { class: "linkish", href: "#learn", text: "Learn more", onclick: () => close() }));
  const box = el("div", { class: "grade-guide", role: "dialog", "aria-modal": "true", "aria-label": "Ice grades",
    onclick: (e) => { if (e.target === box) close(); } }, sheet);
  document.addEventListener("keydown", onKey);
  document.body.append(box);
  sheet.querySelector(".close").focus();
}

// Grade, hazards, note, photo and location for the pending report.
function detailsForm(id, p) {
  const form = el("form", { class: "details" });
  form.append(gradePicker(el, p.grade, (g) => { p.grade = g; applyPending(p); renderPanel(id); }),
    el("p", { class: "meta", text: "Hazards (optional)" }),
    hazardToggles(p.hazards, (k) => {
      p.hazards = p.hazards.includes(k) ? p.hazards.filter((h) => h !== k) : [...p.hazards, k];
      applyPending(p);
      renderPanel(id);
    }));
  const note = el("textarea", { placeholder: "How was it?",
    "aria-label": "Trip report", maxlength: "1000", rows: "4" });
  note.value = p.story || "";
  note.addEventListener("input", () => { p.story = note.value; });
  const photo = el("input", { type: "file", accept: "image/jpeg,image/*", "aria-label": "Photo", class: "file-in", id: "rep-photo" });
  const photoMsg = el("p", { class: "meta", text: p.photo ? "Photo ready" + (p.photo.gps ? " (with its location)" : "") : "" });
  photo.addEventListener("change", async () => {
    const file = photo.files && photo.files[0];
    if (!file) return;
    photoMsg.textContent = "Preparing photo…";
    try {
      await loadScript("https://cdn.jsdelivr.net/npm/exifr@7.1.3/dist/lite.umd.js");
      p.photo = await prepPhoto(file);
      renderPanel(id);
    } catch {
      photoMsg.textContent = "Couldn't read that photo";
    }
  });
  form.append(note, measuresBox(p, () => renderPanel(id)),
    el("label", { class: "act file-label", for: "rep-photo", text: p.photo ? "📷 Change photo" : "📷 Add photo" }), photo, photoMsg);
  if (!(p.photo && p.photo.gps)) {
    const where = el("button", { type: "button", class: "act", text: p.gps ? "Location added ✓" : "Use my location" });
    where.addEventListener("click", () => {
      if (!navigator.geolocation) return;
      where.textContent = "Finding you…";
      navigator.geolocation.getCurrentPosition(
        (pos) => { p.gps = { lat: pos.coords.latitude, lon: pos.coords.longitude, source: "device" }; renderPanel(id); },
        () => { where.textContent = "Location not available"; },
        { enableHighAccuracy: true, timeout: 15000 });
    });
    form.append(where);
  }
  form.append(el("button", { class: "act", type: "submit", text: "Post trip report" }));
  form.addEventListener("submit", (e) => { e.preventDefault(); p.story = note.value.trim(); commitReport(); });
  return form;
}

const scripts = new Map();
function loadScript(src) {
  if (!scripts.has(src)) {
    scripts.set(src, new Promise((resolve, reject) => {
      const tag = el("script", { src, async: "" });
      tag.onload = resolve;
      tag.onerror = () => { scripts.delete(src); reject(new Error("load failed")); };
      document.head.append(tag);
    }));
  }
  return scripts.get(src);
}

function startReport(id, grade) {
  if (pendingReport) commitReport();
  const d = info(id);
  pendingReport = { id, grade, hazards: [], note: "", photo: null, gps: null,
    before: { label: d.label, reported: d.reported, thickness_cm: d.thickness_cm } };
  applyPending(pendingReport);
  build();
  pendingReport.timer = setTimeout(commitReport, UNDO_MS);
  renderPanel(id);
}

// Show the pending report on the map; the grade and hazards decide the condition.
function applyPending(p) {
  const d = info(p.id);
  const was = [d.label, d.thickness_cm];
  d.label = p.before.label;
  d.thickness_cm = p.before.thickness_cm;
  p.rating = ratingFor(p.grade, p.hazards);
  applyReported(p.id, { day: todayLocal(), rating: p.rating, grade: p.grade, hazards: p.hazards, note: "" });
  if (d.label !== was[0] || d.thickness_cm !== was[1]) build(); // redraw the map only on a color change
}

function undoReport() {
  const p = pendingReport;
  if (!p) return;
  clearTimeout(p.timer);
  pendingReport = null;
  const d = info(p.id);
  d.label = p.before.label;
  d.reported = p.before.reported;
  d.thickness_cm = p.before.thickness_cm;
  build();
  renderPanel(p.id, "Undone");
}

// Queue the pending report and try to send it (also called when the panel closes,
// another lake opens or the page is left during the undo window).
function commitReport() {
  const p = pendingReport;
  if (!p) return;
  clearTimeout(p.timer);
  pendingReport = null;
  const rep = { day: todayLocal(), rating: ratingFor(p.grade, p.hazards), grade: p.grade, hazards: p.hazards, note: p.note };
  const all = readReported();
  all[p.id] = rep;
  try { store.setItem(REPORTED_KEY, JSON.stringify(all)); } catch { /* storage blocked */ }
  applyReported(p.id, rep);
  queueReport(store, makeReport({ lakeId: p.id, rating: rep.rating, grade: p.grade, hazards: p.hazards, note: p.note, story: p.story,
    photo: p.photo, gps: p.gps, day: rep.day, measures: p.measures }));
  if (currentId === p.id && !$("panel").hidden) renderPanel(p.id, "Logging…");
  sendQueue();
}

// After the server stops taking this phone's login. Unsent reports stay queued.
function loggedOutMsg() {
  const n = queuedReports(store).length;
  return n ? `You've been logged out. Log in again to send your ${n === 1 ? "unsent report" : `${n} unsent reports`}.`
    : "You've been logged out. Log in again to post.";
}

async function sendQueue() {
  if (!WORKER_URL) return;
  const r = await flushReports(ICELOG).catch(() => null);
  if (!r) return;
  if (r.revoked) {
    showMsg(loggedOutMsg());
    if (currentId && !$("panel").hidden) renderPanel(currentId);
    return;
  }
  let msg = r.sent ? "Logged" + (r.left ? ", " + r.left + " waiting to send" : "") : r.left ? r.left + " waiting to send (will retry)" : "";
  if (r.rejected) msg = "Not saved: " + r.rejected.join("; ");
  setStatus(msg);
}

// Field Notes (public part): featured photos and comments, for everyone.
function iceLogSection(id, photos = el("div", { class: "featured" }), hero = null) {
  const box = el("section", { class: "icelog", "aria-label": "Field Notes" });
  const trips = el("ol", { class: "trips" });
  const tripsHead = el("h4", { text: "Trip reports" });
  const quiet = !!info(id)?.private; // no reports are taken here: show the heading only for old ones
  tripsHead.hidden = quiet;
  const list = el("ol", { class: "comments" });
  if (!photos.isConnected) box.append(photos);
  const topics = el("div", { class: "lake-topics" }); // forum topics about this lake
  box.append(tripsHead, trips, topics, el("h4", { text: "Comments" }), list, commentForm(id, list));
  if (WORKER_URL && !VIEW_ONLY) renderLakeTopics(topics, id, forumOpts());
  if (!VIEW_ONLY && WORKER_URL && !getDevice(store)) box.append(joinPrompt(quiet ? "Join Wild Ice to join the discussion" : "Join Wild Ice to post ice reports and photos"));
  loadLake(id, ICELOG).catch(() => null).then((got) => {
    if (!box.isConnected) return;
    if (!got) { // no signal, or the server is down
      for (const l of quiet ? [list] : [trips, list]) l.replaceChildren(el("li", { class: "meta", text: "Couldn't load. Try again later." }));
      return;
    }
    const { comments, photos: ph, reports = [] } = got;
    // The newest skater photo leads the page right away (the daily run catches up later).
    if (hero && ph && ph.length) {
      const d = info(id) || {};
      const lead = leadPicture({ ...d, cover: ph.some((p) => p.public_id === lakeEdits[id]?.cover) ? lakeEdits[id].cover : null },
        { public_id: ph[0].public_id, day: String(ph[0].created_at || "").slice(0, 10) || null });
      const src = pictureSrc(lead, id);
      let img = hero.querySelector(".hero-photo");
      if (!img) { img = el("img", { class: "hero-photo", alt: "" }); hero.prepend(img); hero.classList.add("has-photo"); }
      if (img.getAttribute("src") !== src) img.src = src;
      hero.querySelector(".hero-cap")?.remove();
      const cap = heroCaption(lead);
      if (cap) img.after(el("span", { class: "hero-cap", text: cap }));
    }
    if (ph && ph.length) photos.before(el("h4", { class: "strip-head", text: "Photos" }));
    // This season first; older trips under their own heading.
    const now = new Date();
    const seasonStart = `${now.getFullYear() - (now.getMonth() < 7 ? 1 : 0)}-08-01`;
    const current = reports.filter((r) => r.day >= seasonStart), past = reports.filter((r) => r.day < seasonStart);
    if (reports.length) tripsHead.hidden = false;
    if (!current.length && !tripsHead.hidden) trips.append(el("li", { class: "meta", text: past.length ? "None this season yet." : "None yet." }));
    for (const r of current) trips.append(tripCard(r, tripOpts(false)));
    if (past.length) {
      // Folded: years of old reports would bury this season's.
      const pastList = el("ol", { class: "trips" }, ...past.map((r) => tripCard(r, tripOpts(false))));
      trips.after(el("details", { class: "past-seasons" },
        el("summary", { text: `Past seasons (${past.length} ${past.length === 1 ? "report" : "reports"})` }), pastList));
    }
    for (const p of ph || []) {
      const fig = el("figure", {},
        el("img", { src: photoThumb(p.public_id), alt: "Photo of the lake", loading: "lazy" }),
        el("figcaption", {}, avatarEl(avatarUrl(WORKER_URL, p.avatar), p.credit || "A skater", 20),
          document.createTextNode(" " + (p.credit || "A skater") + ", " + photoDay(p.created_at))));
      if (isOwner()) {
        const isCover = lakeEdits[id]?.cover === p.public_id;
        fig.append(el("div", { class: "owner-row" },
          ownerBtn(isCover ? "★ Cover" : "Make cover", async () => {
            if (await saveLakeEdit(id, { cover: isCover ? null : p.public_id })) openLake(id, false);
          }),
          ownerBtn("Delete", async () => {
            if (await ownerDelete(`/api/owner/photos/${encodeURIComponent(p.public_id)}`, "photo", fig) && isCover) {
              lakeEdits[id].cover = null;
            }
          })));
      }
      photos.append(fig);
    }
    if (!comments.length) list.append(el("li", { class: "meta", text: "None yet." }));
    for (const c of comments) {
      const li = el("li", { class: "comment" }, avatarEl(avatarUrl(WORKER_URL, c.avatar), c.name, 32),
        el("div", {}, el("b", { text: c.name }), el("span", { class: "meta", text: " · " + shortDay(c.created_at.slice(0, 10)) }), el("p", { text: c.text }),
          isOwner() && c.id ? ownerBtn("Delete", () => ownerDelete(`/api/owner/comments/${encodeURIComponent(c.id)}`, "comment", li)) : null));
      list.append(li);
    }
  });
  return box;
}

// A member-added spot: no satellite or model, just what members report.
function renderSpot(id, d) {
  const panel = $("panel");
  const s = d.last_report ? (STYLE[d.label] || STYLE.unknown) : { ...STYLE.unknown, text: "No recent reports" };
  const chip = el("span", { class: "chip", text: s.text });
  chip.style.background = s.fill;
  chip.style.borderColor = s.line;
  chip.style.color = ["snow_covered", "unknown", "likely_black_ice"].includes(d.label) ? "#04090c" : "#fff";
  const last = d.last_report ? `${reportSummary(d.last_report)}, ${shortDay(d.last_report.day)}.` : "No recent reports.";
  panel.replaceChildren(
    el("button", { class: "close", "aria-label": "Close", text: "×", onclick: closePanel }),
    heroSection({ d, photo: null, chip, art: null, badges: [SPOT_KIND[d.kind] || "Place"], saved: savedIds.has(id),
      onSave: VIEW_ONLY ? null : () => toggleSave(id) }),
    el("p", { class: "meta" }, `${last} Added by `, skaterName(d.added_by, d.added_by_id, (w) => { location.hash = "#skater=" + w; }), "."));
  panel.classList.add("page");
  if (isOwner()) panel.append(el("div", { class: "row owner-tools" }, el("button", { class: "act", text: "Delete place", onclick: async () => {
    if (await ownerDelete(`/api/spots/${id}/hide`, "spot", null)) { location.hash = ""; location.reload(); }
  } })));
  const loc = locator(id, d);
  if (loc) panel.append(loc);
  if (canLog()) panel.append(reportSection(id));
  if (WORKER_URL) panel.append(iceLogSection(id));
  panel.hidden = false;
}

// --- install as an app: one button where the browser allows it (Android, desktop
// Chrome/Edge), a short how-to on iPhone (Safari has no install button for sites) ---
let installPrompt = null;
const installed = () => window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; paintInstall(); });
window.addEventListener("appinstalled", () => { installPrompt = null; paintInstall(); showMsg("Wild Ice is on your home screen"); });

function canOfferInstall() { return !VIEW_ONLY && !installed() && (installPrompt || isIOS()); }

async function doInstall() {
  if (installPrompt) {
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => null);
    installPrompt = null;
    paintInstall();
    return;
  }
  openPage("Install Wild Ice",
    el("ol", { class: "how" },
      el("li", { text: "Tap Share in Safari." }),
      el("li", { text: "Tap Add to Home Screen." }),
      el("li", { text: "Tap Add." })),
    );
}

function paintInstall() {
  const old = $("install-btn");
  if (!canOfferInstall()) { old?.remove(); return; }
  if (old) return;
  $("bar").append(el("button", { type: "button", id: "install-btn", class: "install-btn", text: "⤓ Install app", onclick: doInstall }));
}

// Connect Strava: off to Strava's consent page (its app on phones), back here with ?code.
function stravaAuthorize() {
  const state = crypto.randomUUID();
  try { sessionStorage.setItem("wildice.stravaState", state); } catch { /* fine */ }
  const back = location.origin + location.pathname;
  const mobile = /Android|iPhone|iPad/.test(navigator.userAgent);
  location.href = `https://www.strava.com/oauth/${mobile ? "mobile/" : ""}authorize?client_id=${encodeURIComponent(STRAVA_CLIENT_ID)}`
    + `&redirect_uri=${encodeURIComponent(back)}&response_type=code&approval_prompt=auto&scope=activity:read_all&state=${state}`;
}

// Back from Strava: finish connecting, then show the Upload tab.
async function stravaReturn() {
  const q = new URLSearchParams(location.search);
  if (!q.has("code") || !q.has("scope") || !STRAVA_CLIENT_ID) return false;
  history.replaceState(null, "", location.pathname + "#tab=report");
  let want = null;
  try { want = sessionStorage.getItem("wildice.stravaState"); } catch { /* fine */ }
  if (want && q.get("state") !== want) { showMsg("Strava sign-in didn't match, try Connect again."); return true; }
  if (!getDevice(store)) { showMsg("Join Wild Ice first, then connect Strava."); return true; }
  const r = await strava.connect(q.get("code"), q.get("scope"), ICELOG).catch(() => null);
  showMsg(r && r.status === 200 ? "Strava connected" : (r && r.data.error) || "Couldn't connect Strava, try again");
  return true;
}

// "Share -> Wild Ice" on Android (manifest share_target) opens the app with the link in
// the address: hand it to the Upload tab once, then tidy the address.
let sharedLink = sharedText(location.search) || null;
function takeShared() { return sharedLink; } // kept across redraws until the tab changes

// "Feb 14", or "Feb 14, 2021" when it's not this year. Alaska day, not UTC.
function photoDay(iso) {
  const d = new Date(iso);
  const opts = { month: "short", day: "numeric", timeZone: "America/Anchorage" };
  if (d.getUTCFullYear() !== new Date().getUTCFullYear()) opts.year = "numeric";
  return d.toLocaleDateString("en-US", opts);
}

// --- photo viewer: tap a photo to see it full screen; step through the row it's in ---
const VIEWABLE = "#panel .featured img, #panel img.hero-photo, #panel .trip-photo, #feed-body .trip-photo";

function openViewer(items, start) {
  let i = start;
  const img = el("img", { class: "viewer-img", alt: "" });
  const cap = el("p", { class: "viewer-cap" });
  const count = el("span", { class: "viewer-count" });
  const show = () => {
    img.src = items[i].src;
    img.alt = items[i].alt || "";
    cap.textContent = items[i].caption || "";
    count.textContent = items.length > 1 ? `${i + 1} / ${items.length}` : "";
    prev.hidden = next.hidden = items.length < 2;
  };
  const step = (d) => { i = (i + d + items.length) % items.length; show(); };
  const close = () => { box.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") step(-1);
    else if (e.key === "ArrowRight") step(1);
  };
  const prev = el("button", { type: "button", class: "viewer-nav prev", "aria-label": "Previous photo", text: "‹", onclick: (e) => { e.stopPropagation(); step(-1); } });
  const next = el("button", { type: "button", class: "viewer-nav next", "aria-label": "Next photo", text: "›", onclick: (e) => { e.stopPropagation(); step(1); } });
  const box = el("div", { class: "viewer", role: "dialog", "aria-modal": "true", "aria-label": "Photo",
    onclick: (e) => { if (e.target === box) close(); } },
    el("button", { type: "button", class: "viewer-close", "aria-label": "Close", text: "✕", onclick: close }),
    prev, img, next, el("div", { class: "viewer-foot" }, cap, count));
  let x0 = null;
  box.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  box.addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
  });
  document.addEventListener("keydown", onKey);
  document.body.append(box);
  show();
  box.querySelector(".viewer-close").focus();
}

function captionOf(imgEl) {
  const fig = imgEl.closest("figure");
  if (fig) return fig.querySelector("figcaption")?.textContent.trim() || "";
  return imgEl.parentElement?.querySelector(".hero-cap")?.textContent.trim() || "";
}

document.addEventListener("click", (e) => {
  const hit = e.target.closest?.(VIEWABLE);
  if (!hit) return;
  e.preventDefault();
  // the row it's in (a Photos or Satellite strip), or just this one
  const row = hit.closest(".featured");
  const imgs = row ? [...row.querySelectorAll("img")] : [hit];
  openViewer(imgs.map((m) => ({ src: fullPhoto(m.currentSrc || m.src), alt: m.alt, caption: captionOf(m) })), Math.max(0, imgs.indexOf(hit)));
});

// --- owner tools: rename or remove a lake, pick its cover, delete photos, comments,
// trip reports and spots, add a spot anywhere (long-press the map). Owner's device only.
let lakeEdits = {};       // {lakeId: {name, cover, hidden}} from the server
const catalogName = {};   // names before any owner rename

function applyEdits(edits) {
  lakeEdits = edits || {};
  const owner = isOwner();
  for (const [id, e] of Object.entries(lakeEdits)) {
    const d = status.lakes[id];
    if (!d) continue;
    if (!(id in catalogName)) catalogName[id] = d.name;
    if (e.name) setLakeName(id, e.name);
    if (e.cover) d.cover = e.cover;
    if (e.hidden) {
      if (owner) d.hidden = true;
      else delete status.lakes[id];
    }
  }
  // Removed lakes are gone for everyone but the owner (who sees them faded).
  if (!owner) features = features.filter((f) => !lakeEdits[f.properties.id]?.hidden);
}

function setLakeName(id, name) {
  const d = status.lakes[id];
  if (d) d.name = name;
  const f = features.find((x) => x.properties.id === id);
  if (f) f.properties.name = name;
}

async function saveLakeEdit(id, body) {
  const r = await ownerCall(`/api/owner/lakes/${encodeURIComponent(id)}`, { ...ICELOG, method: "PUT", body }).catch(() => null);
  if (!r || r.status !== 200) { showMsg(r?.data?.error || "Couldn't save, try again"); return null; }
  const d = info(id);
  if (!(id in catalogName) && d) catalogName[id] = d.name;
  lakeEdits[id] = r.data;
  if ("name" in body) setLakeName(id, r.data.name || catalogName[id]);
  if ("cover" in body && d) d.cover = r.data.cover || null;
  return r.data;
}

function lakeOwnerTools(id, d) {
  const removed = !!lakeEdits[id]?.hidden;
  return el("div", { class: "row owner-tools" },
    el("button", { class: "act", text: "Rename", onclick: async () => {
      const n = prompt("Name (leave blank for the map's own name)", lakeEdits[id]?.name || d.name || "");
      if (n === null) return;
      if (await saveLakeEdit(id, { name: n })) { build(); openLake(id, false); }
    } }),
    el("button", { class: "act" + (removed ? " on" : ""), text: removed ? "Removed · restore" : "Remove lake", onclick: async () => {
      if (!removed && !confirm("Remove this lake from the app for everyone?")) return;
      if (!(await saveLakeEdit(id, { hidden: !removed }))) return;
      setPref(id, removed ? "unhide" : "hide"); // the daily run skips it too
    } }));
}

// Small owner buttons under a photo, comment, trip report or spot.
function ownerBtn(text, onclick) {
  return el("button", { type: "button", class: "owner-btn", text, onclick });
}

async function ownerDelete(path, what, node) {
  if (!confirm(`Delete this ${what}?`)) return false;
  const method = path.startsWith("/api/owner/") ? "DELETE" : "POST";
  const r = await ownerCall(path, { ...ICELOG, method, body: method === "POST" ? { action: "remove" } : undefined }).catch(() => null);
  if (!r || r.status !== 200) { showMsg(r?.data?.error || "Couldn't delete, try again"); return false; }
  node?.remove();
  return true;
}

// Long-press (or right-click) the map: add a spot there.
function ownerAddSpot(latlng) {
  const name = el("input", { type: "text", maxlength: "60", placeholder: "Name", "aria-label": "Place name" });
  const kind = el("select", { "aria-label": "Kind" },
    ...Object.entries(SPOT_KIND).map(([v, t]) => el("option", { value: v, text: t })));
  const save = el("button", { class: "act", text: "Add place", onclick: async () => {
    const r = await ownerCall("/api/owner/spots", { ...ICELOG, method: "POST",
      body: { name: name.value, kind: kind.value, lat: +latlng.lat.toFixed(5), lon: +latlng.lng.toFixed(5) } }).catch(() => null);
    if (!r || r.status !== 200) { showMsg(r?.data?.error || "Couldn't add, try again"); return; }
    location.hash = "#lake=" + r.data.id;
    location.reload();
  } });
  openPage("Add a place", el("p", { class: "meta", text: `${latlng.lat.toFixed(4)}, ${latlng.lng.toFixed(4)}` }),
    el("div", { class: "owner-form" }, name, kind, save));
  name.focus();
}

// A report with its photo, video and track: my own, or anyone's for the owner.
async function deleteTrip(r, node) {
  const extras = [r.photo && "photo", r.video && "video", r.track_minutes && "track"].filter(Boolean);
  const what = `${r.own ? "your" : `${r.name || "this skater"}'s`} report${extras.length ? ` and its ${extras.join(", ")}` : ""}`;
  if (!confirm(`Delete ${what}? This can't be undone.`)) return;
  const res = r.own ? await account.deleteReport(r.id, ICELOG)
    : await ownerCall(`/api/review/reports/${encodeURIComponent(r.id)}`, { ...ICELOG, method: "POST", body: { action: "remove" } }).catch(() => null);
  if (res?.status === 200) node.remove(); else showMsg(res?.data?.error || "Couldn't delete, try again");
}

// Only the photo or the video: the rest of the report stays.
async function deleteTripMedia(r, kind, nodes) {
  if (!confirm(`Delete this ${kind}? The report stays. This can't be undone.`)) return;
  const res = await account.deleteMedia(r.id, kind, ICELOG);
  if (res.status !== 200) { showMsg(res.data.error || "Couldn't delete, try again"); return; }
  r[kind] = null;
  for (const n of nodes) n.remove();
}

// Shared options for trip report cards (feed and lake pages).
function tripOpts(withLake) {
  return {
    lakeName: (id) => info(id)?.name || "A lake",
    openLake: withLake ? (id) => openLake(id, true) : null,
    photoUrl: photoThumb,
    videoUrl: (vid) => `${WORKER_URL}/api/videos/${encodeURIComponent(vid)}`,
    avatar: (r) => avatarEl(avatarUrl(WORKER_URL, r.avatar), r.name, 36),
    canKudos: !!getDevice(store),
    onKudos: (r) => giveKudos(r.id, ICELOG),
    openSkater: (who) => { location.hash = "#skater=" + who; },
    onGrade: showGradeGuide,
    // My own reports on any phone I'm signed in on; the owner can remove anyone's.
    canDelete: (r) => r.own || isOwner(),
    onDelete: deleteTrip,
    onDeleteMedia: deleteTripMedia,
  };
}

// A skater's public page: who they are, where they've skated, every trip report.
async function showSkater(who) {
  if (!WORKER_URL) return;
  const body = el("div", { class: "skater" }, el("p", { class: "meta", text: "Loading…" }));
  openPage("", body);
  asFullPage("#skater=" + who);
  const p = await loadSkater(ICELOG, who).catch(() => null);
  if (!p) { body.replaceChildren(el("p", { class: "meta", text: "Couldn't find that skater." })); return; }
  const facts = [`${p.reports_count} trip${p.reports_count === 1 ? "" : "s"}`, `${p.places} place${p.places === 1 ? "" : "s"}`,
    p.spots_added ? `${p.spots_added} place${p.spots_added === 1 ? "" : "s"} added` : "",
    "since " + new Date(p.joined + "-01T12:00:00").toLocaleDateString("en-US", { month: "short", year: "numeric" })].filter(Boolean);
  const opts = { ...tripOpts(true), openSkater: null, hideWho: true };
  body.replaceChildren(
    el("div", { class: "skater-head" }, avatarEl(avatarUrl(WORKER_URL, p.avatar), p.name, 64),
      el("div", {}, el("h2", { text: p.name }), el("p", { class: "meta", text: facts.join(" · ") }))),
    p.reports.length ? el("ol", { class: "trips" }, ...p.reports.map((r) => tripCard(r, opts)))
      : el("p", { class: "meta", text: "No trip reports yet." }));
  $("panel").querySelector("h2").remove(); // openPage's empty title
}

// Embedded on a phone: one finger scrolls the host page, two fingers move and zoom the map.
function twoFingerMap() {
  if (!window.matchMedia?.("(pointer: coarse)").matches) return;
  map.dragging.disable();
  const hint = el("div", { class: "map-hint", text: "Two fingers to move the map" });
  hint.hidden = true;
  map.getContainer().append(hint);
  let timer = null;
  const box = map.getContainer();
  box.addEventListener("touchmove", (e) => {
    if (e.touches.length !== 1) { hint.hidden = true; return; }
    hint.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { hint.hidden = true; }, 1800);
  }, { passive: true });
}

// --- anonymous usage counts (owner sees them on Review) ---
function platformName() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/.test(ua)) return "android";
  if (/Windows|Macintosh|Linux|CrOS/.test(ua)) return "desktop";
  return "other";
}

function countUse(path, body) {
  if (!WORKER_URL) return;
  fetch(WORKER_URL + path, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body) }).catch(() => { /* counts are best-effort */ });
}

// An installed copy (opened from the home screen) says hello once a day with a random id.
function pingInstall() {
  const installed = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
  if (!installed) return;
  try {
    let id = store.getItem("wildice.installId");
    if (!id) { id = crypto.randomUUID(); store.setItem("wildice.installId", id); }
    const today = new Date().toISOString().slice(0, 10);
    if (store.getItem("wildice.pingDay") === today) return;
    store.setItem("wildice.pingDay", today);
    countUse("/api/ping", { id, platform: platformName() });
  } catch { /* storage blocked: don't count */ }
}

// A button that opens the sign-up page.
function joinPrompt(text) {
  return el("div", { class: "join-prompt" }, el("p", { class: "meta", text }),
    el("div", { class: "row" }, el("a", { class: "act join-btn", href: "#join", text: "Sign up" }),
      el("a", { class: "act", href: "#login", text: "Log in" })));
}

// Sign up (username, email, password) or log in.
function showJoin(mode = "signup") {
  if (!WORKER_URL) { showMsg("Sign-up isn't set up yet."); return; }
  if (getDevice(store)) { location.hash = "#account"; return; }
  const msg = el("p", { class: "status" });
  const input = (type, label, auto, extra = {}) => el("input", { type, placeholder: label, "aria-label": label, autocomplete: auto, ...extra });
  const welcome = (r) => {
    savedIds = new Set(); markSaved(); loadMine(); paintMe(); sendQueue();
    if (canOfferInstall()) openPage(`Welcome, ${r.name}`, el("button", { type: "button", class: "act on", text: "⤓ Install app", onclick: doInstall }));
    else { closePanel(); showMsg(`Welcome, ${r.name}`); }
  };
  const tabs = el("div", { class: "fchips seg-tabs" },
    el("button", { type: "button", class: "fchip" + (mode === "signup" ? " on" : ""), text: "Sign up", onclick: () => showJoin("signup") }),
    el("button", { type: "button", class: "fchip" + (mode === "login" ? " on" : ""), text: "Log in", onclick: () => showJoin("login") }));
  let form;
  if (mode === "signup") {
    const user = input("text", "Username", "username", { maxlength: "30", autocapitalize: "off", required: "",
      minlength: "3", pattern: "[A-Za-z0-9_.\\-]{3,30}", title: "3-30 letters, numbers, . _ or -" });
    const email = input("email", "Email", "email", { required: "" });
    const pass = input("password", "Password (8+ characters)", "new-password", { required: "", minlength: "8", maxlength: "200" });
    const human = el("div", { class: "turnstile" });
    let token = null;
    form = el("form", { class: "comment-form" }, user, email, pass, human,
      el("p", { class: "disc", text: "Conditions are estimates. Check the ice yourself." }),
      el("button", { class: "act on", type: "submit", text: "Create account" }), msg);
    if (TURNSTILE_SITEKEY) {
      loadScript("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit").then(() => {
        if (window.turnstile && human.isConnected) window.turnstile.render(human, { sitekey: TURNSTILE_SITEKEY,
          callback: (t) => { token = t; if (msg.textContent.startsWith("One moment")) msg.textContent = ""; },
          "expired-callback": () => { token = null; },
          "error-callback": () => { token = null; msg.textContent = "The human check couldn't load. Reload the page and try again."; } });
      }).catch(() => { msg.textContent = "Couldn't load the check; try again later."; });
    }
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (TURNSTILE_SITEKEY && !token) {
        if (!msg.textContent.startsWith("The human check")) msg.textContent = "One moment: the human check is still running.";
        return;
      }
      msg.textContent = "Creating…";
      const r = await signup({ username: user.value.trim(), email: email.value.trim(), password: pass.value, turnstile_token: token }, ICELOG);
      if (!r.ok) { msg.textContent = r.error; if (window.turnstile) { window.turnstile.reset(human); token = null; } return; }
      welcome(r);
    });
    openPage("Join Wild Ice", tabs, form);
    user.focus();
  } else {
    const who = input("text", "Username or email", "username", { autocapitalize: "off", required: "" });
    const pass = input("password", "Password", "current-password", { required: "" });
    form = el("form", { class: "comment-form" }, who, pass, el("button", { class: "act on", type: "submit", text: "Log in" }), msg,
      el("button", { type: "button", class: "linkish", text: "Forgot password?", onclick: () => showForgot() }));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      msg.textContent = "Logging in…";
      const r = await login({ login: who.value.trim(), password: pass.value }, ICELOG);
      if (!r.ok) { msg.textContent = r.error; return; }
      welcome(r);
    });
    openPage("Log in", tabs, form);
    who.focus();
  }
}

function showForgot() {
  const email = el("input", { type: "email", placeholder: "Your account's email", "aria-label": "Email", autocomplete: "email" });
  const msg = el("p", { class: "status" });
  const form = el("form", { class: "comment-form" }, email, el("button", { class: "act on", type: "submit", text: "Send reset link" }), msg);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const r = await forgotPassword(email.value.trim(), ICELOG).catch(() => null);
    msg.textContent = !r ? "No connection, try again"
      : r.data.email_enabled ? "If that email has an account, a link is on its way." : "Email isn't set up yet: ask the owner for a reset link.";
  });
  openPage("Reset password", form);
  email.focus();
}

// A reset link (#reset=token): pick a new password, then you're logged in.
function showReset(token) {
  const pass = el("input", { type: "password", placeholder: "New password (8+ characters)", "aria-label": "New password", autocomplete: "new-password" });
  const msg = el("p", { class: "status" });
  const form = el("form", { class: "comment-form" }, pass, el("button", { class: "act on", type: "submit", text: "Save and log in" }), msg);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const r = await resetPassword(token, pass.value, ICELOG);
    if (!r.ok) { msg.textContent = r.error; return; }
    history.replaceState(null, "", location.pathname);
    savedIds = new Set(); markSaved(); loadMine(); paintMe(); closePanel(); showMsg(`Welcome back, ${r.name}`);
  });
  openPage("New password", form);
  pass.focus();
}

// "Have an invite?": paste the link here when the app can't open it (home-screen app).
function pasteInvite() {
  const input = el("input", { type: "text", placeholder: "Paste your invite link", "aria-label": "Invite link", autocomplete: "off" });
  const msg = el("p", { class: "status" });
  const form = el("form", { class: "comment-form" }, input, el("button", { class: "act", type: "submit", text: "Join" }), msg);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = inviteCodeFromText(input.value);
    if (!code) { msg.textContent = "That doesn't look like an invite link."; return; }
    input.value = "";
    showInvite(code);
  });
  return el("details", { class: "invite-paste" }, el("summary", { text: "Have a link from your other phone?" }), form);
}

function commentForm(id, list) {
  const device = getDevice(store);
  const form = el("form", { class: "comment-form" });
  const name = el("input", { type: "text", placeholder: "Your name", "aria-label": "Your name", maxlength: "40", required: "" });
  if (device) { name.value = device.name; name.hidden = true; } // members post under their name
  const text = el("textarea", { placeholder: "Add a comment", "aria-label": "Comment", maxlength: "500", rows: "3", required: "" });
  const msg = el("p", { class: "status" });
  const human = el("div", { class: "turnstile" });
  let token = null;
  form.append(name, text);
  if (!device) {
    form.append(human, el("p", { class: "meta", text: "Checked before posting." }));
    if (TURNSTILE_SITEKEY) {
      loadScript("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit").then(() => {
        if (window.turnstile && human.isConnected) {
          window.turnstile.render(human, { sitekey: TURNSTILE_SITEKEY, callback: (t) => { token = t; } });
        }
      }).catch(() => { msg.textContent = "Couldn't load the check; try again later."; });
    }
  }
  form.append(el("button", { class: "act", type: "submit", text: "Post comment" }), msg);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    msg.textContent = "Posting…";
    const r = await postComment({ lake_id: id, name: name.value.trim(), text: text.value.trim(), turnstile_token: token }, ICELOG);
    if (!r.ok) { msg.textContent = r.error; return; }
    text.value = "";
    if (r.status === "published") {
      renderPanel(id, "Comment posted"); // reloads the list from the worker
    } else {
      msg.textContent = "Thanks! It will appear once it's checked.";
    }
    if (!device && window.turnstile) { window.turnstile.reset(human); token = null; }
  });
  return form;
}

// The Muni's line, linked to its page.
function muniBox(text, tone, stale, muni = true) {
  const box = el("div", { class: "muni-box tone-" + tone + (stale ? " faded" : "") },
    el("b", { text }),
    muni ? el("p", { class: "meta" },
      el("a", { href: MUNI_URL, target: "_blank", rel: "noopener", text: "Muni ice status ↗" })) : null);
  return box;
}

// A place the Muni maintains: its status, facts and the usual reports, photos and notes.
function renderMaintained(id, d) {
  const panel = $("panel");
  const now = maintainedNow(d);
  const chip = el("span", { class: "chip", text: now.tone === "open" ? "Open" : now.tone === "fair" ? "Fair" : now.tone === "closed" ? "Closed" : "No update" });
  chip.style.background = TONE_COLOR[now.tone];
  chip.style.borderColor = TONE_COLOR[now.tone];
  chip.style.color = "#fff";
  panel.replaceChildren(
    el("button", { class: "close", "aria-label": "Close", text: "×", onclick: closePanel }),
    heroSection({ d, photo: null, chip, art: null, badges: [MAINTAINED_TYPE[d.type] || "Place", "Maintained by " + (d.by || "the city")], saved: savedIds.has(id),
      onSave: VIEW_ONLY ? null : () => toggleSave(id) }),
    muniBox(now.text, now.tone, now.stale, d.onMuni || !!d.muni));
  if (d.facts) panel.append(el("p", { class: "meta facts", text: d.facts }));
  if (d.pilot) panel.append(el("p", { class: "meta pilot", text: "Pilot this winter: it may not be back next year." }));
  panel.classList.add("page");
  const loc = locator(id, d);
  if (loc) panel.append(loc);
  if (canLog()) panel.append(reportSection(id));
  if (WORKER_URL) panel.append(iceLogSection(id));
  panel.hidden = false;
}

// Under the lake's name: the estimated ice, what the forecast is based on, size and depth,
// then the links and the small map.
function lakeSummary(id, d, props) {
  const out = [];
  // Marshes and rivers have no ice model.
  const model = !(d.kind === "marsh" || d.kind === "river");
  const hasEstimate = model && typeof d.thickness_cm === "number";
  const { enough, facts, headsUp } = lakeFacts(model ? d.reason : null, hasEstimate);
  const rows = facts.map((w) => [w.label, w.text]);
  // What we last saw and when, unless it's the satellite's look and that has its own row.
  const seen = evidenceLine(d, status.run_date).text;
  if (seen === "No reports yet") rows.push(["Skaters", seen]);
  else if (!(/^(Satellite|No clear image)/.test(seen) && facts.some((w) => w.label === "Satellite"))) rows.push(["Last seen", seen]);
  // An averaged area's acres and depth are its typical lake's: its own note says what it covers.
  const size = props.kind === "lakes" ? [] : [
    props.area_acres ? Math.round(props.area_acres).toLocaleString() + " ac" : null,
    props.depth_m ? Math.round(props.depth_m * 3.281) + " ft deep" : null].filter(Boolean);
  if (size.length) rows.push(["Size", size.join(" · ")]);
  const card = el("section", { class: "lake-facts", "aria-label": "Ice summary" });
  if (hasEstimate) {
    const ice = d.thickness_cm > 0;
    card.append(el("div", { class: "ice-now" },
      el("b", { text: ice ? `${Math.round(d.thickness_cm / 2.54)} in` : "No ice yet" }),
      // "Thick enough to skate" only once something backs the estimate: with the label
      // unknown (no clear look since freeze-up), the lake may not have frozen at all
      // (Portage Lake, Jan 2027: 21 in on the page, open water on the FAA webcam).
      ice ? el("span", { text: "Estimated ice" + (!enough ? "" : d.label === "unknown" ? ", not confirmed" : ", thick enough to skate") }) : null));
  }
  card.append(el("dl", {}, ...rows.map(([label, text]) => el("div", {}, el("dt", { text: label }), el("dd", { text })))));
  for (const text of headsUp) card.append(el("p", { class: "heads-up", text }));
  out.push(card);
  if (props.kind === "lakes" && props.warning && !d.warning) out.push(el("p", { class: "meta", text: props.warning }));

  const links = [];
  if (typeof d.browser_url === "string" && d.browser_url.startsWith("https://")) {
    links.push(el("a", { class: "linkish", href: d.browser_url, target: "_blank", rel: "noopener", text: "Copernicus ↗" }));
  }
  // Turn this lake's colored fill off to see the map under it (outline stays).
  if (layers.get(id)?.outlines?.length) {
    const shade = el("button", { type: "button", class: "linkish shade-toggle", "aria-pressed": String(!unshaded.has(id)),
      text: unshaded.has(id) ? "Show shading" : "Hide shading" });
    shade.onclick = () => {
      toggleShade(id);
      shade.textContent = unshaded.has(id) ? "Show shading" : "Hide shading";
      shade.setAttribute("aria-pressed", String(!unshaded.has(id)));
    };
    links.push(shade);
  }
  const loc = locator(id, d, links);
  if (loc) out.push(loc);
  else if (links.length) out.push(el("div", { class: "locator-links" }, ...links));
  return out;
}

function renderPanel(id, statusText) {
  currentId = id;
  const d = info(id);
  if (d.spot) { renderSpot(id, d); return; }
  if (d.maintained) { renderMaintained(id, d); return; }
  if (d.no_skating) { renderNoSkating(id, d); return; }
  if (d.private) { renderPrivate(id, d); return; }
  const s = STYLE[d.label] || STYLE.unknown;
  const panel = $("panel");
  panel.replaceChildren();
  const props = (layers.get(id) || {}).feature?.properties || {};
  // Maintained lakes (Westchester, Cheney...): the Muni's own status and measured depth first.
  if (d.muni) { const m = muniLine(d.muni, todayLocal()); panel.append(muniBox(m.text, m.tone, m.stale)); }
  panel.append(...lakeSummary(id, d, props));
  if (d.land_permits) panel.append(...d.land_permits.map(permitNote));
  if (d.awaiting) panel.append(el("p", { class: "warn", text: "New on the map: its first forecast comes with the next daily run (each morning)." }));
  // The feed's post box, for this lake: joined skaters jump to the grade picker below.
  if (!VIEW_ONLY && WORKER_URL) {
    panel.append(el("button", { type: "button", class: "post-box", onclick: () => (canLog() ? reportOn(id) : showTab("report")) },
      el("span", { text: `What's the ice like at ${d.name || "this lake"}?` }), el("b", { text: "Post" })));
  }
  const photoStrip = el("div", { class: "featured" }); // skaters' photos, filled by the Field Notes load
  panel.append(photoStrip);
  const cams = webcamSection(id);
  if (cams) panel.append(cams);
  const satStrip = satelliteStrip(id, d);
  if (satStrip) panel.append(satStrip);
  const passMount = el("p", { class: "meta next-pass", hidden: true }); // filled from the series file
  panel.append(passMount);
  const fcMount = el("section", { class: "ice-forecast", hidden: true }); // ditto
  panel.append(fcMount);
  // The color chip opens why the lake has its color and its colors this season.
  const chip = el("button", { type: "button", class: "chip chip-why", "aria-expanded": "false", "aria-controls": "color-why",
    title: "Why this color?" }, s.text, el("span", { class: "chip-caret", "aria-hidden": "true", text: "▾" }));
  chip.style.background = s.fill;
  chip.style.borderColor = s.line;
  chip.style.color = ["snow_covered", "unknown", "likely_black_ice"].includes(d.label) ? "#04090c" : "#fff";
  const whyBox = el("section", { class: "color-why", id: "color-why", hidden: true });
  chip.onclick = () => {
    const open = whyBox.hidden;
    whyBox.hidden = !open;
    chip.setAttribute("aria-expanded", String(open));
    if (open) fillColorWhy(id, d, whyBox);
  };
  const lead = leadPicture(d);
  const hero = heroSection({ d, photo: pictureSrc(lead, id), caption: heroCaption(lead), chip,
    art: lead ? null : heroArt(id, d, s),
    badges: badges({ id, ...d }, { [id]: props }, { runDate: status.run_date, skated, snowWarnCm: status.snow_warn_cm }).filter((b) => !/ ac$/.test(b)),
    saved: savedIds.has(id), onSave: VIEW_ONLY ? null : () => toggleSave(id) });
  panel.prepend(hero);
  hero.after(whyBox);
  panel.prepend(el("button", { class: "close", "aria-label": "Close", text: "×", onclick: closePanel }));
  panel.classList.add("page");
  // Hazards as short chips; tap one for the full note.
  const hazards = (d.hazards || []).filter((h) => h.label !== "Big ice");
  if (hazards.length) {
    panel.append(el("div", { class: "hazards" }, ...hazards.map((h) =>
      el("details", { class: "hazard" }, el("summary", { text: "⚠ " + h.label }), el("p", { text: h.text })))));
  }
  // The graph tells the story: weather, water, ice, snow, and the clear images and reports.
  // Marshes and rivers: no ice model or satellite reading, so no graph.
  if (!(d.kind === "marsh" || d.kind === "river")) {
    const chart = el("div", { class: "wx-mount" });
    panel.append(chart);
    loadChart(id, chart, passMount, fcMount);
  }
  if (d.warning) panel.append(el("p", { class: "warn", text: d.warning }));
  if (canLog()) panel.append(reportSection(id));
  if (WORKER_URL) panel.append(iceLogSection(id, photoStrip, panel.querySelector(".hero")));
  if (d.patch_thumb) {
    // Grey ice next to black patches: shade the black part (open water or newer, thinner ice).
    panel.append(el("figure", { class: "patch" },
      el("img", { class: "thumb", src: "data/" + d.patch_thumb, alt: d.name + " satellite image with black patches shaded orange", loading: "lazy" }),
      el("figcaption", { text: "Orange: dark patches, maybe open water."
        + (d.patch_low_sun ? " Low sun: some may be mountain shadow." : "") })));
  }
  if (VIEW_ONLY) {
    panel.hidden = false;
    return;
  }

  if (isOwner()) panel.append(lakeOwnerTools(id, d));
  panel.append(el("div", { class: "status", id: "status", text: statusText || (pending() ? pending() + " waiting to send" : "") }));
  panel.hidden = false;
}

// A lake on Native corporation land: whose it is, and where to get a permit or ask.
function permitNote(p) {
  const phone = /^tel:\+1(\d{3})(\d{3})(\d{4})$/.exec(p.url || "");
  const text = p.permit ? "Get a permit ↗" : phone ? `Call (${phone[1]}) ${phone[2]}-${phone[3]}` : "Contact them ↗";
  return el("p", { class: "permit-note" },
    `Private land: ${p.name.replace(/\.$/, "")}. ${p.permit ? "You need a permit to go here." : "Ask for permission before you go."} `,
    p.url ? el("a", phone ? { href: p.url, text } : { href: p.url, target: "_blank", rel: "noopener", text }) : null);
}

// A lake where skating isn't allowed (config.yaml no_skating): why, and nothing that invites a trip.
function renderNoSkating(id, d) {
  const s = STYLE.no_skating;
  const panel = $("panel");
  panel.replaceChildren();
  const props = (layers.get(id) || {}).feature?.properties || {};
  const chip = el("span", { class: "chip", text: s.text });
  chip.style.background = s.line;
  chip.style.borderColor = s.line;
  chip.style.color = "#fff";
  panel.append(el("button", { class: "close", "aria-label": "Close", text: "×", onclick: closePanel }),
    heroSection({ d, photo: null, chip, art: heroArt(id, d, s), badges: [], saved: false, onSave: null }),
    el("p", { class: "warn", text: d.no_skating }));
  if (props.area_acres) panel.append(el("p", { class: "meta size-line", text: Math.round(props.area_acres).toLocaleString() + " ac" }));
  panel.classList.add("page");
  if (!VIEW_ONLY && isOwner()) panel.append(lakeOwnerTools(id, d));
  panel.hidden = false;
}

// A lake with no public access: its shoreline, the property lines around it and what people
// say. No forecast, no satellite, no ice reports.
function renderPrivate(id, d) {
  const s = STYLE.private;
  const panel = $("panel");
  const chip = el("span", { class: "chip", text: s.text });
  chip.style.background = s.fill;
  chip.style.borderColor = s.line;
  chip.style.color = "#fff";
  panel.replaceChildren(
    el("button", { class: "close", "aria-label": "Close", text: "×", onclick: closePanel }),
    heroSection({ d, photo: null, chip, art: null, badges: d.acres ? [`${d.acres.toLocaleString()} ac`] : [], saved: savedIds.has(id),
      onSave: VIEW_ONLY ? null : () => toggleSave(id) }),
    el("p", { class: "meta", text: "Private land all around, with no public access on record. Wild Ice doesn't track the ice here." }),
    landMap(id, d));
  panel.classList.add("page");
  if (WORKER_URL) panel.append(iceLogSection(id));
  panel.hidden = false;
}

// The lake and the property lines around it, colored by kind of owner.
function landMap(id, d) {
  const mount = el("div", { class: "mini-map land-map", role: "region", "aria-label": `Property lines around ${d.name}` });
  const key = el("p", { class: "meta land-key" });
  requestAnimationFrame(async () => {
    const land = await fetch("data/private/" + encodeURIComponent(id) + ".json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!mount.isConnected) return;
    if (miniMap) { miniMap.remove(); miniMap = null; }
    miniMap = L.map(mount, { scrollWheelZoom: false, attributionControl: false, zoomSnap: 0.5 }).setView([d.lat, d.lon], 14);
    baseLayer(L, BASES.find((b) => b.id === "satellite") || BASES[0]).addTo(miniMap); // lots are easiest to place on a photo
    if (!land) { key.textContent = "Couldn't load the property lines. Try again later."; return; }
    for (const [kind, geometry] of land.parcels) {
      L.geoJSON(geometry, { interactive: false, style: { color: "#fff", weight: 1, opacity: 0.9, fillColor: (LAND[kind] || LAND.unclear).fill, fillOpacity: 0.38 } }).addTo(miniMap);
    }
    const shore = L.geoJSON(land.shore, { interactive: false, style: { color: "#38bdf8", weight: 3, fillColor: "#38bdf8", fillOpacity: 0.15 } }).addTo(miniMap);
    miniMap.fitBounds(shore.getBounds().pad(0.35));
    key.replaceChildren(...landKinds(land.parcels).map((k) => {
      const sw = el("i", { class: "sw" });
      sw.style.background = LAND[k].fill;
      return el("span", {}, sw, LAND[k].text);
    }), el("span", { text: "Borough records; lines are approximate." }));
  });
  return el("section", { class: "locator" }, el("div", { class: "row-head" }, el("h4", { text: "Property lines" })), mount, key);
}

// Weather chart data is one small file per lake, fetched when its panel opens.
const seriesCache = new Map();
function loadChart(id, mount, passMount, fcMount) {
  if (!seriesCache.has(id)) {
    seriesCache.set(id, fetch("data/series/" + encodeURIComponent(id) + ".json")
      .then((r) => (r.ok ? r.json() : null)).catch(() => null));
  }
  seriesCache.get(id).then((s) => {
    if (s && s.day && mount.isConnected) renderWeatherChart(s, mount, chartMarkers(s.timeline || info(id)?.timeline));
    // The pass forecast is the owner's until config.yaml's site.pass_forecast_public is on.
    const lines = s && (isOwner() || status.pass_forecast_public) ? passLines(s.passes) : [];
    if (passMount && lines.length) {
      passMount.replaceChildren(...lines.flatMap((t, i) => (i ? [" ", el("br"), t] : [t])));
      passMount.hidden = false;
    }
    // The ice forecast is the owner's until config.yaml's site.ice_forecast_public is on.
    if (fcMount && s && (isOwner() || status.ice_forecast_public)) fillForecast(fcMount, info(id)?.fc, s.odds);
  });
}

// The tapped color chip: the rule that gave today's color, then the season's colors as a
// strip (tap a band) and a list, newest first, each with its last day's reasons.
function fillColorWhy(id, d, box) {
  const s = STYLE[d.label] || STYLE.unknown;
  box.replaceChildren(el("p", { class: "meta", text: "Loading…" }));
  if (!seriesCache.has(id)) {
    seriesCache.set(id, fetch("data/series/" + encodeURIComponent(id) + ".json")
      .then((r) => (r.ok ? r.json() : null)).catch(() => null));
  }
  seriesCache.get(id).then((series) => {
    const season = series?.season;
    const parts = [el("h4", { text: `Why it's ${s.text}` })];
    const meaning = KEY.find(([k]) => k === d.label)?.[1];
    if (meaning) parts.push(el("p", { class: "meta", text: meaning + "." }));
    const runs = Array.isArray(season) ? season : [];
    const daily = runs.length ? runs[runs.length - 1].label : null;
    if (daily && daily !== d.label) {
      // A report posted on this device sets the map color right away (REPORT above).
      parts.push(el("p", { class: "heads-up", text: `A report just set this color. The daily run had it as ${(STYLE[daily] || STYLE.unknown).text}, and tomorrow's run takes the report in.` }));
    }
    let lines = todayWhy(season, status.run_date);
    if (!lines.length) lines = whyLines(d.reason).map((w) => `${w.label}: ${w.text}`); // series from before reasons were kept
    if (lines.length) parts.push(el("ul", { class: "why-list" }, ...lines.map((t) => el("li", { text: t }))));
    const list = seasonList(season, status.run_date);
    if (list.length) {
      parts.push(el("h4", { text: "This season" }));
      const rows = new Map();
      const strip = el("div", { class: "season-strip", role: "list" }, ...[...list].reverse().map((b) => {
        const bs = STYLE[b.label] || STYLE.unknown;
        const band = el("button", { type: "button", class: "season-band", role: "listitem", title: `${bs.text}: ${b.dates}`,
          "aria-label": `${bs.text}, ${b.dates}`, onclick: () => { const r = rows.get(b.from); if (r) { r.open = true; r.scrollIntoView({ block: "nearest", behavior: "smooth" }); } } });
        band.style.flexGrow = String(b.frac);
        band.style.background = bs.fill;
        return band;
      }));
      parts.push(strip);
      parts.push(el("div", { class: "season-axis" }, el("span", { text: list[list.length - 1].dates.split(" to ")[0] }), el("span", { text: "Today" })));
      parts.push(el("div", { class: "season-runs" }, ...list.map((b) => {
        const bs = STYLE[b.label] || STYLE.unknown;
        const dot = el("span", { class: "season-dot" });
        dot.style.background = bs.fill;
        dot.style.borderColor = bs.line;
        const row = el("details", { class: "season-run" + (b.current ? " now" : "") },
          el("summary", {}, dot, el("b", { text: bs.text }), el("span", { class: "meta", text: ` ${b.dates} · ${b.days} day${b.days === 1 ? "" : "s"}` })),
          (Array.isArray(b.why) && b.why.length)
            ? el("ul", { class: "why-list" }, ...b.why.map((t) => el("li", { text: t })))
            : el("p", { class: "meta", text: "Only the color was saved for these days, not the reasons." }));
        rows.set(b.from, row);
        return row;
      })));
    } else {
      parts.push(el("p", { class: "meta", text: "The season's colors show here after the next daily run." }));
    }
    if (box.isConnected) box.replaceChildren(...parts);
  });
}

function fillForecast(mount, fc, odds) {
  const lines = forecastLines(fc, odds);
  const strip = oddsStrip(odds);
  if (!lines.length && !strip.length) return;
  const parts = [el("div", { class: "row-head" }, el("h4", { text: "Ice forecast (experimental)" }))];
  if (lines.length) parts.push(el("p", { class: "meta" }, ...lines.flatMap((t, i) => (i ? [el("br"), t] : [t]))));
  if (strip.length) {
    parts.push(el("p", { class: "meta", text: "Chance of skateable ice, by day:" }));
    parts.push(el("div", { class: "fc-strip", role: "list" }, ...strip.map((c) => {
      const cell = el("span", { class: "fc-day", role: "listitem", title: fcDay(c.day) },
        el("small", { text: fcDay(c.day).split(",")[0] }), el("b", { text: c.pct + "%" }));
      cell.style.setProperty("--p", String(c.pct / 100));
      return cell;
    })));
    const later = laterLine(odds);
    if (later) parts.push(el("p", { class: "meta", text: later }));
  }
  parts.push(el("p", { class: "meta fc-note", text: "From the weather forecast, run through the ice model. A forecast can't see the surface: only a satellite look or a skater's report shows bare ice." }));
  mount.replaceChildren(...parts);
  mount.hidden = false;
}

function setStatus(t) {
  const s = $("status");
  if (s) s.textContent = t;
}

// Everyone sees when the data is old; only the owner is told a job failed.
function showBanner() {
  const b = $("banner");
  if (status.stale_since) {
    b.textContent = isOwner()
      ? "Data from " + status.stale_since + ". The daily job failed."
      : "Last updated " + shortDate(status.stale_since) + ".";
    b.hidden = false;
  } else {
    b.hidden = true;
  }
}

function shortDay(iso) {
  const [y, m, dd] = iso.split("-").map(Number);
  return new Date(y, m - 1, dd).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function setupSearch() {
  const input = $("q");
  const list = $("results");
  let hits = [];
  let active = 0;
  const close = () => { list.hidden = true; list.replaceChildren(); input.setAttribute("aria-expanded", "false"); };
  const choose = (id) => {
    input.value = "";
    close();
    input.blur();
    if (!info(id).private && !visible(id)) setFilter(defaults());
    closeTool();
    openLake(id, true);
  };
  const draw = () => {
    list.replaceChildren();
    if (!hits.length) {
      list.append(el("li", { class: "none", text: "No lake by that name" }));
    }
    hits.forEach((h, i) => {
      const d = info(h.id);
      const st = STYLE[d.label] || STYLE.unknown;
      const sw = el("i", { class: "sw" });
      sw.style.background = st.fill;
      sw.style.borderColor = st.line;
      const li = el("li", { role: "option", id: "opt-" + i, "aria-selected": String(i === active) },
        sw, el("span", { class: "nm", text: d.name }),
        el("span", { class: "sub", text: `${st.text} · ${evidenceLine(d, status.run_date).text}` }));
      li.addEventListener("mousedown", (e) => { e.preventDefault(); choose(h.id); });
      list.append(li);
    });
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-activedescendant", hits.length ? "opt-" + active : "");
  };
  const sizes = {};
  for (const f of features) sizes[f.properties.id] = f.properties.area_acres;
  input.addEventListener("input", () => {
    const pool = {};
    for (const [id, d] of Object.entries(status.lakes)) {
      if (VIEW_ONLY && d.hidden) continue;
      pool[id] = { name: d.name, area_acres: sizes[id] };
    }
    hits = searchLakes(pool, input.value);
    active = 0;
    if (input.value.trim()) draw(); else close();
  });
  input.addEventListener("keydown", (e) => {
    if (list.hidden) return;
    if (e.key === "ArrowDown") { active = Math.min(active + 1, hits.length - 1); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(active - 1, 0); draw(); e.preventDefault(); }
    else if (e.key === "Enter" && hits[active]) { choose(hits[active].id); e.preventDefault(); }
    else if (e.key === "Escape") close();
  });
  input.addEventListener("blur", close);
}

function addKey() {
  const KEY_OPEN = "wildice.keyOpen";
  const ctl = L.control({ position: "topright" });
  ctl.onAdd = () => {
    const box = el("details", { class: "key" });
    let open = null;
    try { open = store.getItem(KEY_OPEN); } catch { /* storage blocked */ }
    box.open = open === null ? window.innerWidth >= 700 : open === "1";
    box.addEventListener("toggle", () => {
      try { store.setItem(KEY_OPEN, box.open ? "1" : "0"); } catch { /* storage blocked */ }
    });
    box.append(el("summary", { text: "Key" }));
    for (const [label] of KEY) {
      const s = STYLE[label];
      const sw = el("i", { class: "sw" });
      sw.style.background = s.fill;
      sw.style.borderColor = s.line;
      if (label === "likely_black_ice") sw.style.borderWidth = "3px";
      const row = el("div", { class: "key-row" });
      row.append(sw, el("b", { text: s.text })); // names only; the glossary explains each
      box.append(row);
    }
    const rink = el("div", { class: "key-row" });
    rink.append(el("i", { class: "sw rink" }), el("b", { text: "Maintained" }));
    box.append(rink);
    if (!VIEW_ONLY) box.append(el("a", { class: "key-more", href: "#learn", text: "Learn more" }));
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);
    return box;
  };
  ctl.addTo(map);
}

function routeHash() {
  const code = inviteCodeFromHash(location.hash);
  if (code) {
    // Take the code out of the address bar and history straight away.
    history.replaceState(null, "", location.pathname + location.search);
    showInvite(code);
    return;
  }
  if (location.hash === "#review") { showReview(); return; }
  if (location.hash === "#muni") { showMuniUpdate(); return; }
  if (location.hash === "#learn" || location.hash === "#glossary") { showLearn(); return; }
  if (location.hash === "#account") { showAccount(); return; }
  if (location.hash === "#join") { showJoin(); return; }
  if (location.hash === "#login") { showJoin("login"); return; }
  if (location.hash.startsWith("#reset=")) { showReset(location.hash.slice(7)); return; }
  const sk = location.hash.match(/^#skater=([0-9a-f]{10})$/);
  if (sk) { showSkater(sk[1]); return; }
  const th = location.hash.match(/^#(?:forum|talk)=([0-9a-f]{12})$/);
  if (th) { if (tab !== "forum") showTab("forum"); showThread(th[1]); return; }
  if (location.hash === "#forum-new") { showTab("forum"); showCompose(forumState.cat); return; }
  if (location.hash === "#forum") { closePanel(); showTab("forum"); return; }
  if (location.hash === "#skateable") { showTab("home"); return; }
  const t = location.hash.match(/^#tab=(\w+)$/);
  if (t) { closePanel(); showTab(t[1]); return; }
  const m = location.hash.match(/^#lake=(.+)$/);
  if (!m) { if ($("panel").classList.contains("full") || $("panel").classList.contains("side")) closePanel(); return; }
  const id = decodeURIComponent(m[1]);
  if (info(id)) openLake(id, true);
}

function propsById() {
  const out = {};
  for (const f of features) out[f.properties.id] = f.properties;
  return out;
}

const TABS = ["home", "report", "forum", "mine"];
const OLD_TABS = { explore: "home", map: "home", upload: "report" }; // old links and bookmarks
let tab = "home"; // the app opens on the map with its feed (owner, Dec 2026)
let skated = null; // Set of lake ids this phone's skater has skated, or null (not joined / not loaded)
let skatedRows = null;
let savedIds = new Set();

async function loadMine() {
  const [sv, sk] = await Promise.all([getSaved(ICELOG), getDevice(store) ? getSkated(ICELOG) : Promise.resolve(null)]);
  savedIds = new Set(sv);
  markSaved();
  skatedRows = sk;
  skated = sk ? new Set(sk.map((r) => r.lake_id)) : null;
  renderTab();
}

// Flip just the Save button: re-rendering the page would reload Field Notes and lose
// the scroll position.
function paintSave(id) {
  const b = currentId === id ? $("panel").querySelector("button.save") : null;
  if (!b) return;
  const on = savedIds.has(id);
  b.classList.toggle("on", on);
  b.setAttribute("aria-pressed", String(on));
  b.textContent = on ? "♥ Saved" : "♡ Save";
}

// This viewer's own saved lakes come first in Explore (no stars anywhere).
// Saved lakes only sort the lists (explore.js); the map draws them like any other, so it
// isn't rebuilt (a rebuild of every lake held up a phone's startup).
function markSaved() {
  for (const [id, d] of Object.entries(status.lakes)) d.pinned = !VIEW_ONLY && savedIds.has(id);
}

async function toggleSave(id) {
  const on = !savedIds.has(id);
  on ? savedIds.add(id) : savedIds.delete(id);
  markSaved();
  paintSave(id);
  const ok = await setSaved(id, on, ICELOG);
  if (!ok) {
    on ? savedIds.delete(id) : savedIds.add(id);
    markSaved();
    paintSave(id);
    showMsg("Couldn't save, try again");
  }
  if (tab === "mine") renderTab();
}


// Skater photos come in two sizes: a small copy (~640 px wide) for cards, strips and the
// feed, and the full upload for the photo viewer and a lake's header.
function photoThumb(pid) {
  return `${WORKER_URL}/api/photos/${encodeURIComponent(pid)}/thumb`;
}
const fullPhoto = (src) => String(src).replace(/(\/api\/photos\/[\w-]+)\/thumb$/, "$1");
// A small copy that won't load (e.g. a worker without /thumb yet) falls back to the full photo.
document.addEventListener("error", (e) => {
  const t = e.target;
  if (t instanceof HTMLImageElement && /\/api\/photos\/[\w-]+\/thumb$/.test(t.src)) t.src = fullPhoto(t.src);
}, true);

// Where a lead picture lives: skater photos on the worker, satellite pictures in data/sat/.
function pictureSrc(pic, id, small = false) {
  if (!pic) return "";
  if (pic.kind === "photo") return !WORKER_URL ? "" : small ? photoThumb(pic.id) : `${WORKER_URL}/api/photos/${encodeURIComponent(pic.id)}`;
  return `data/sat/${encodeURIComponent(id)}/${pic.day}.jpg`;
}

// The hero with no photo or clear pass: the cloudy best look with the outline on top
// (badged), or just the outline.
function heroArt(id, d, st) {
  const geom = layers.get(id)?.feature.geometry || null;
  const best = bestAvailable(d);
  const draw = (g) => (best ? hybridArt(best.src, best.box, g, st) : outlineArt(g, st));
  const art = draw(geom);
  // outline not fetched yet (it comes in a tile): swap it in when it lands
  if (!geom) outlineOf(id).then((g) => { if (g && art.isConnected) art.replaceWith(draw(g)); });
  if (!best) return art;
  return el("div", { class: "hybrid-wrap" }, art,
    best.when ? el("span", { class: "hero-cap", text: "Satellite · " + whenText(best.when) }) : null);
}

// "2026-11-22" → "Nov 22"; "2026-11" (a month's clearest look) → "Nov 2026".
function whenText(when) {
  if (/^\d{4}-\d{2}$/.test(when)) {
    const [y, m] = when.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  }
  return shortDate(when);
}

function heroCaption(pic) {
  if (!pic || !pic.day) return "";
  return (pic.kind === "sat" ? "Satellite · " : "Photo · ") + shortDate(pic.day);
}

// Links to webcams that show this lake; null when there are none.
function webcamSection(id) {
  const cams = webcamsFor(id);
  if (!cams.length) return null;
  return el("div", { class: "webcams" }, el("h4", { class: "strip-head", text: "Webcams" }),
    ...cams.flatMap((c) => [
      el("a", { href: c.url, target: "_blank", rel: "noopener", text: c.name + " ↗" }),
      el("p", { class: "meta", text: c.note })]));
}

// A lake's clear-day satellite pictures, newest first, each with its date.
function satelliteStrip(id, d) {
  // A stand-in member has no pictures of its own: show its neighbour's, named.
  let srcId = id, src = d, title = "Satellite";
  if (!(d.sat && d.sat.length) && d.via && info(d.via.id)) {
    srcId = d.via.id; src = info(srcId); title = `Satellite · via ${d.via.name}`;
  }
  if (!Array.isArray(src.sat) || !src.sat.length) return null;
  return el("div", {}, el("h4", { class: "strip-head", text: title }),
    el("div", { class: "featured sat-strip" }, ...src.sat.map((day) => el("figure", {},
      el("img", { src: `data/sat/${encodeURIComponent(srcId)}/${day}.jpg`, alt: `Satellite picture, ${shortDate(day)}`, loading: "lazy" }),
      el("figcaption", { text: shortDate(day) })))));
}

// No photo and no clear pass: the month's clearest (often cloudy) look, if any, for the
// outline-on-picture hybrid.
function bestAvailable(d) {
  return d && d.photo && Array.isArray(d.photo_box) ? { src: "data/" + d.photo, box: d.photo_box, when: d.photo_when || null } : null;
}

// Cards: the newest skater photo or clear satellite picture; "" shows the lake's outline.
function photoUrl(d) {
  return pictureSrc(leadPicture(d), d.id, true);
}

// --- Forum (Mountain Project style) ---
const forumState = { cat: null, sort: "active", q: "" };
function forumOpts() {
  return {
    state: forumState,
    member: !!getDevice(store) && WORKER_URL !== "",
    owner: isOwner(),
    join: () => { location.hash = "#join"; },
    sections: () => forum.sections(ICELOG),
    load: (q) => forum.list(ICELOG, q),
    get: (id) => forum.get(ICELOG, id),
    vote: (id) => forum.vote(ICELOG, id),
    flag: (id, reason) => forum.flag(ICELOG, id, reason),
    reply: (id, body) => forum.reply(ICELOG, id, body),
    mod: (id, action) => ownerCall(`/api/forum/${id}/mod`, { ...ICELOG, method: "POST", body: { action } }),
    hidePost: (id) => ownerCall(`/api/forum/posts/${id}/hide`, { ...ICELOG, method: "POST", body: {} }),
    avatar: (item, size) => avatarEl(avatarUrl(WORKER_URL, item.avatar), item.author || "A skater", size),
    lakeName: (id) => info(id)?.name || null,
    open: (id) => { location.hash = "#forum=" + id; },
    openLake: (id) => { closePanel(); openLake(id, true); },
    back: () => { if (/^#forum=/.test(location.hash)) history.back(); else closePanel(); },
    toSection: (cat) => { forumState.cat = cat; forumState.q = ""; closePanel(); showTab("forum"); },
    rerender: () => renderTab(),
    compose: (cat, lakeId) => showCompose(cat, lakeId),
  };
}

function showThread(id) {
  const box = el("div", { class: "forum-page" });
  openPage("", box);
  $("panel").querySelector("h2")?.remove();
  asFullPage("#forum=" + id);
  renderThread(box, id, forumOpts());
}

function showCompose(cat, lakeId) {
  const box = el("div", { class: "forum-page" });
  openPage("New topic", box);
  asFullPage("#forum-new");
  const lakes = Object.entries(status.lakes).filter(([, d]) => d.name && !d.removed)
    .map(([id, d]) => [id, d.name]).sort((a, b) => a[1].localeCompare(b[1]));
  box.append(composeForm({ cat, lakeId, lakes, submit: (b) => forum.post(ICELOG, b),
    done: (id) => { history.replaceState(null, "", "#forum=" + id); showThread(id); } }));
}

// The Home feed's three lists. The tab renders twice as the app starts (again once the
// saved lakes arrive): renders within FEED_REUSE_MS share one load, which keeps the free
// plan's daily worker requests for visitors, not repeats.
const FEED_REUSE_MS = 10000;
let feedLoad = null;
function homeFeed() {
  if (feedLoad && Date.now() - feedLoad.at < FEED_REUSE_MS) return feedLoad.p;
  const p = (WORKER_URL ? Promise.all([
    loadFeed(ICELOG).catch(() => null),
    fetch(`${WORKER_URL}/api/photos-recent`).then((r) => r.json()).then((d) => d.photos || []).catch(() => []),
    forum.list(ICELOG, { sort: "active" }).then((d) => d?.threads || []).catch(() => []),
  ]) : Promise.resolve([null, [], []])).then(([feed, photos, threads]) =>
    ({ reports: feed ? feed.reports : null, comments: feed ? feed.comments : [], replies: feed ? feed.replies : {}, photos, threads }));
  feedLoad = { at: Date.now(), p };
  p.then((d) => { if (!d || d.reports === null) feedLoad = null; }); // a failed load is tried again next time
  return p;
}

function renderTab() {
  if (tab === "home") {
    const props = propsById();
    home = renderHome($("feed-body"), {
      status, props, ctx: { runDate: status.run_date, skated },
      onReport: () => showTab("report"),
      trip: tripOpts(true),
      photoSrc: photoThumb,
      loadFeed: homeFeed,
      openThread: (id) => { location.hash = "#forum=" + id; },
      openForum: () => showTab("forum"),
      openLake: (id) => openLake(id, true), photoUrl, bestAvailable,
      styleOf: (l) => STYLE[l] || STYLE.unknown,
      geometry: (id) => layers.get(id)?.feature.geometry || null, outlineOf,
      pointOf: (id) => {
        const p = layers.get(id)?.feature.properties || props[id] || status.lakes[id];
        return p && p.lon != null ? [p.lon, p.lat] : null;
      },
      onZoomOut: () => map.zoomOut(2),
      isFollowed: (id) => savedIds.has(id),
      onFollow: (id) => toggleSave(id),
      pickLake: (id) => openLake(id, true),
      onFocusPost: (id) => { highlightLake(id); home.focus(id); },
      replies: WORKER_URL ? { list: (t) => replies.list(ICELOG, t), post: (t, text) => replies.post(ICELOG, t, text),
        hide: (id) => replies.hide(ICELOG, id) } : null,
      canReply: !!getDevice(store), canHide: isOwner(),
      onDeletePhoto: isOwner() ? (id, node) => ownerDelete(`/api/owner/photos/${encodeURIComponent(id)}`, "photo", node) : null,
      onDeleteComment: isOwner() ? (id, node) => ownerDelete(`/api/owner/comments/${encodeURIComponent(id)}`, "comment", node) : null,
    });
    home.setArea(viewArea());
  } else if (tab === "forum") {
    if (WORKER_URL) renderForum($("forum-view"), forumOpts());
  } else if (tab === "mine") {
    renderMine($("mine-view"), { glossaryHref: "#learn", status, saved: [...savedIds], skated: skatedRows, joined: !!getDevice(store),
      openLake: (id) => openLake(id, true), photoUrl, bestAvailable, styleOf: (l) => STYLE[l] || STYLE.unknown,
      geometry: (id) => layers.get(id)?.feature.geometry || null, outlineOf });
  } else if (tab === "report") {
    renderUpload($("upload-view"), { joined: canLog(),
      lakes: Object.fromEntries(Object.entries(status.lakes).filter(([, d]) => d.name && !d.hidden && !d.removed && !d.private)),
      openLake: reportOn, features: [...features, ...spotFeatures], storage: store, outlinesFor,
      sharedLink: takeShared(),
      page: WORKER_URL ? {
        lakes: () => {
          const sizes = {};
          for (const f of features) sizes[f.properties.id] = f.properties.area_acres;
          const pool = {};
          for (const [id, d] of Object.entries(status.lakes)) if (!d.private) pool[id] = { name: d.name, area_acres: sizes[id] };
          return pool;
        },
        prepPhoto, readPage: (photo) => readPage(photo, ICELOG), today: todayLocal,
      } : null,
      strava: STRAVA_CLIENT_ID ? {
        status: () => strava.status(ICELOG), activities: () => strava.activities(ICELOG),
        points: (id) => strava.points(id, ICELOG), disconnect: () => strava.disconnect(ICELOG),
        authorize: stravaAuthorize,
      } : null,
      resolveLink: async (url) => {
        const r = await fetch(`${WORKER_URL}/api/resolve-link?url=${encodeURIComponent(url)}`);
        return r.ok ? (await r.json()).url : null;
      },
      addSpot: async (sp) => {
        const r = await addSpot(sp, ICELOG);
        if (r.ok && !status.lakes[r.id]) {
          addSpots([{ id: r.id, name: r.name, kind: r.kind, lat: sp.lat, lon: sp.lon, bbox: sp.bbox, added_by: getDevice(store)?.name, last_report: null }]);
          build();
        }
        return r;
      },
      queue: (r) => { queueReport(store, r); sendQueue(); setTimeout(loadMine, 4000); },
      onJoin: () => { location.hash = "#join"; } });
  }
}

// Phone: the feed sheet has three stops. Tap the handle to step up (and back down from
// the top); drag it to the nearest stop.
const SHEET_STOPS = ["peek", "half", "full"];
function setSheet(stop) {
  document.body.dataset.sheet = stop;
  setTimeout(() => map && map.invalidateSize(), 300);
}
function setupSheet() {
  const panel = $("feed-panel"), handle = panel.querySelector(".sheet-handle");
  setSheet("peek");
  let startY = null, startH = 0, moved = false;
  handle.addEventListener("pointerdown", (e) => {
    startY = e.clientY; startH = panel.getBoundingClientRect().height; moved = false;
    handle.setPointerCapture(e.pointerId); panel.classList.add("dragging");
  });
  handle.addEventListener("pointermove", (e) => {
    if (startY == null) return;
    const dy = startY - e.clientY;
    if (Math.abs(dy) > 6) moved = true;
    if (moved) panel.style.height = Math.max(60, Math.min($("views").clientHeight, startH + dy)) + "px";
  });
  // Keyboard (Enter/Space) sends a click with no pointer: step up a stop like a tap.
  handle.addEventListener("click", (e) => {
    if (e.detail !== 0) return; // a pointer tap, handled on pointerup
    const i = SHEET_STOPS.indexOf(document.body.dataset.sheet);
    setSheet(SHEET_STOPS[i === SHEET_STOPS.length - 1 ? 0 : i + 1]);
  });
  handle.addEventListener("pointerup", () => {
    if (startY == null) return;
    panel.classList.remove("dragging");
    const h = panel.getBoundingClientRect().height, full = $("views").clientHeight;
    panel.style.height = "";
    startY = null;
    if (!moved) {
      const i = SHEET_STOPS.indexOf(document.body.dataset.sheet);
      setSheet(SHEET_STOPS[i === SHEET_STOPS.length - 1 ? 0 : i + 1]);
      return;
    }
    const at = { peek: 96, half: full / 2, full };
    setSheet(SHEET_STOPS.reduce((a, b) => (Math.abs(at[b] - h) < Math.abs(at[a] - h) ? b : a)));
  });
}

// The map's box changed (the feed column hid or came back): keep the same center, then
// let the feed count what's really on screen.
function mapResized() {
  if (!map) return;
  const c = map.getCenter();
  map.invalidateSize({ pan: false });
  map.setView(c, map.getZoom(), { animate: false });
  if (home && tab === "home") home.setArea(viewArea());
}

// Home feed: the map's view as {west, south, east, north}, a little padded.
let home = null, hotLake = null;
// The lake a post is about lights up on the map: thicker outline in the accent color.
function highlightLake(id) {
  if (id === hotLake) return;
  const paint = (lakeId, on) => {
    const l = layers.get(lakeId);
    if (!l) return;
    for (const o of [...l.outlines, ...(l.pin && l.pin.setStyle ? [l.pin] : [])]) {
      if (on) { o._wasStyle = { color: o.options.color, weight: o.options.weight }; o.setStyle({ color: "#6cc3da", weight: 4 }); o.bringToFront?.(); }
      else if (o._wasStyle) { o.setStyle(o._wasStyle); o._wasStyle = null; }
    }
    l.pin?.getElement?.()?.classList.toggle("pin-hot", on);
  };
  if (hotLake) paint(hotLake, false);
  hotLake = id;
  if (id) paint(id, true);
}
function viewArea() {
  const b = map.getBounds().pad(0.1);
  return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
}

function showTab(name) {
  name = OLD_TABS[name] || name;
  tab = TABS.includes(name) ? name : "home";
  if (tab !== "report") sharedLink = null;
  $("mine-view").hidden = tab !== "mine";
  $("upload-view").hidden = tab !== "report";
  $("forum-view").hidden = tab !== "forum";
  $("map").classList.toggle("off", tab !== "home");
  $("feed-panel").hidden = tab !== "home";
  document.body.dataset.tab = tab;
  for (const b of document.querySelectorAll("#tabs button")) b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false");
  if (tab === "home") map.invalidateSize();
  renderTab();
}

function isOwner() { return !VIEW_ONLY && WORKER_URL && getDevice(store)?.role === "owner"; }

async function setPref(id, action) {
  const d = info(id);
  const before = { pinned: d.pinned, hidden: d.hidden };
  if (action === "pin" || action === "unpin") d.pinned = action === "pin";
  else d.hidden = action === "hide";
  build();
  renderPanel(id, "Saving…");
  const r = await ownerCall("/api/prefs", { ...ICELOG, method: "POST", body: { lake_id: id, action } }).catch(() => null);
  if (!r || r.status !== 200) {
    Object.assign(d, before);
    build();
  }
  if (currentId === id) renderPanel(id, r && r.status === 200 ? "Saved: the map updates after the next daily run" : "Couldn't save, try again");
}

function showAccount() {
  const page = openPage("Account", el("p", { class: "meta", text: "Loading…" }));
  page.classList.add("page");
  const body = el("div");
  page.lastChild.replaceWith(body);
  renderAccount(body, {
    ICELOG, lakeName: (id) => info(id)?.name || id, joinSection: joinPrompt("Join to post reports, comments and photos."),
    openLake: (id) => openLake(id, true),
    onChanged: () => paintMe(),
    onSignedOut: () => { savedIds = new Set(); skated = null; markSaved(); paintMe(); closePanel(); showMsg("Signed out on this phone."); renderTab(); },
  });
}

// The round picture at the top right: your photo or initial; opens the account page.
async function paintMe() {
  const btn = $("me-btn");
  if (!btn) return;
  const d = getDevice(store);
  let avatar = null;
  if (d && WORKER_URL) {
    const r = await account.me(ICELOG).catch(() => null);
    if (r && r.status === 200) {
      avatar = r.data.avatar;
      // A phone that signed in before its account became the owner's still has the old role saved.
      if (r.data.role && r.data.role !== d.role) setDevice(store, { ...d, role: r.data.role });
    }
  }
  // Logged out: a person outline, not "?", which reads as help.
  if (d) btn.replaceChildren(avatarEl(avatarUrl(WORKER_URL, avatar), d.name, 28));
  else {
    const box = el("span", { class: "avatar avatar-none", style: "width:28px;height:28px" });
    box.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" '
      + 'stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>';
    btn.replaceChildren(box);
  }
  btn.setAttribute("aria-label", d ? `Account: ${d.name}` : "Log in or sign up");
}

// Learn more: the grade scale, how the forecast works, field logs, the glossary and
// where the data comes from. One collapsible section per topic; the first starts open.
// Each term shows how it looks in the app: a lake color, a badge, a chip or a marker.
function learnExample(i) {
  if (i.color) {
    const s = STYLE[i.color];
    const sw = el("i", { class: "sw" });
    sw.style.background = s.fill;
    sw.style.borderColor = s.line;
    if (i.color === "likely_black_ice") sw.style.borderWidth = "3px";
    return sw;
  }
  if (i.badge) return el("span", { class: "badge", text: i.badge });
  if (i.warning) return el("span", { class: "learn-warn", text: "⚠ " + i.term });
  if (i.mark) return el("span", { class: "wx-key" }, el("i", { class: "k-mark " + i.mark }));
  return null;
}

// Ashton's equation as a card: the formula, what each symbol is, why thin ice grows
// slowly, and a worked example. The MathML is a fixed string from learn.js.
function ashtonCard() {
  const math = el("div", { class: "eq-math" });
  math.innerHTML = ASHTON.mathml;
  return el("figure", { class: "learn-eq" }, math,
    el("dl", { class: "eq-key" }, ...ASHTON.key.flatMap(([sym, what]) => [el("dt", { text: sym }), el("dd", { text: what })])),
    el("p", { text: ASHTON.why }),
    el("p", { class: "eq-example", text: ASHTON.example }),
    el("figcaption", { text: ASHTON.source }));
}

// A real photo with its caption, in the Learn more page.
const shot = (p) => el("figure", { class: "learn-shot" }, el("img", { src: p.src, alt: p.alt, loading: "lazy" }),
  el("figcaption", { text: p.caption }));

// Open a Learn more section by its id and scroll to it.
function openSection(id) {
  const d = document.getElementById("learn-" + id);
  if (!d) return;
  d.open = true;
  d.scrollIntoView({ behavior: "smooth", block: "start" });
}

function showLearn() {
  const terms = (items) => el("dl", { class: "learn-terms" }, ...items.flatMap((i) => {
    const ex = learnExample(i);
    // A badge or warning chip already spells out the term.
    const chipOnly = i.badge || i.warning;
    return [el("dt", {}, ...(ex ? [ex] : []), chipOnly ? null : i.term),
      el("dd", {}, i.text, i.equation ? ashtonCard() : null,
        i.photos ? el("div", { class: "learn-shots" }, ...i.photos.map(shot)) : null,
        ...(i.more || []).map((t) => el("p", { class: "learn-more-p", text: t })),
        i.link ? el("p", {}, el("a", { href: "#learn", class: "learn-jump", text: i.link.text + " →",
          onclick: (e) => { e.preventDefault(); openSection(i.link.section); } })) : null)];
  }));
  const sec = (title, open, ...kids) => {
    const d = el("details", { class: "learn-sec glossary", id: "learn-" + title.toLowerCase().replace(/[^a-z]+/g, "-") },
      el("summary", { text: title }), ...kids);
    d.open = open;
    return d;
  };
  const pin = (g, hz) => el("span", { class: "grade-pin learn-pin " + gradeClass(g) }, el("b", { text: g }),
    hz ? el("i", { class: "hz", "aria-hidden": "true", text: "!" }) : null);
  const graph = el("div", { class: "wx-mount learn-graph" });
  renderWeatherChart(exampleSeries(), graph, EXAMPLE_MARKERS);
  const sections = GLOSSARY.map((g) => el("section", {}, el("h3", { text: g.title }), terms(g.items),
    g.title === "The graph" ? graph : null, g.title === "The graph" ? el("p", { class: "meta", text: EXAMPLE_STORY }) : null));
  openPage("Learn more",
    sec(CRACKS.title, true,
      el("div", { class: "learn-origin" }, el("img", { src: "icons/icon-192.png", alt: "The Wild Ice logo: a glowing crack in black ice", width: "72", height: "72" }),
        el("p", { text: CRACKS.paras[0] })),
      ...CRACKS.paras.slice(1).map((t) => el("p", { text: t })),
      el("div", { class: "learn-sat" }, ...CRACKS.photos.map((p, i) => el("figure", { class: i ? "" : "hero" },
        el("img", { src: p.src, alt: p.alt, loading: "lazy" }),
        el("figcaption", {}, el("b", { text: p.label }), " " + p.day)))),
      el("p", { class: "meta", text: CRACKS.credit })),
    sec("Ice grades", true,
      el("dl", { class: "grade-list" }, ...GRADE_GUIDE.flatMap(([g, text]) => [el("dt", {}, pin(g)), el("dd", { text })])),
      el("h3", { text: "Hazards" }),
      el("p", { class: "learn-pins" }, pin("B+", true), " A ! on the pin means the skater flagged a hazard."),
      el("p", { class: "meta", text: "Hazards a skater can flag: " + HAZARDS.map(([, n]) => n.toLowerCase()).join(", ") + "." })),
    sec("How the forecast works", false, el("img", { class: "learn-diagram", src: "learn/forecast.svg",
      alt: "Weather and lake size feed the ice and snow estimates. Satellite images and skater reports check them. Together they set the lake's color." }),
      terms(METHOD), el("h3", { text: "What it can't see" }), el("ul", {}, ...METHOD_LIMITS.map((t) => (typeof t === "string" ? el("li", { text: t }) : el("li", {}, t.text, shot(t.photo)))))),
    sec("Field logs", false,
      el("p", { text: FIELD_LOG.intro }),
      el("div", { class: "learn-pages" }, ...FIELD_LOG_PAGES.map((p) =>
        el("a", { href: FIELD_LOG.prints[1].href, target: "_blank", rel: "noopener" },
          el("img", { src: p.src, alt: p.alt, loading: "lazy" })))),
      el("ul", { class: "learn-prints" }, ...FIELD_LOG.prints.map((p) =>
        el("li", {}, el("a", { href: p.href, target: "_blank", rel: "noopener", text: p.label }), " ", p.text))),
      el("h3", { text: "Post a page" }),
      el("ol", {}, ...FIELD_LOG.steps.map((t) => el("li", { text: t }))),
      el("p", { class: "meta", text: FIELD_LOG.note })),
    sec("Glossary", false, ...sections),
    sec("Data sources", false, el("dl", { class: "learn-terms learn-sources" }, ...SOURCES.flatMap((src) => [el("dt", { text: src.term }),
      el("dd", {}, ...src.links.flatMap(([text, href], i) => [i ? " · " : null,
        el("a", { href, target: "_blank", rel: "noopener", text })]).filter(Boolean))]))));
}

function openPage(title, ...kids) {
  currentId = null;
  const panel = $("panel");
  panel.classList.remove("page", "full", "side");
  document.body.classList.remove("full-open", "side-open");
  panel.replaceChildren(
    el("button", { class: "close", "aria-label": "Close", text: "×", onclick: closePanel }),
    el("h2", { text: title }), ...kids.filter(Boolean));
  panel.hidden = false;
  return panel;
}

function showInvite(code) {
  if (!WORKER_URL) { showMsg("Reports aren't set up yet."); return; }
  const decision = inviteDecision(getDevice(store));
  if (decision === "refuse") {
    // Never let an invite (e.g. one being tested) replace the owner's key on this phone.
    openPage("Invite link", el("p", { text: "This phone is the owner's. Send the link to someone else." }));
    return;
  }
  if (decision === "confirm" && !confirm("This phone is already signed in to Wild Ice. Join again with this new link?")) return;
  const name = el("input", { type: "text", maxlength: "40", placeholder: "Your name", "aria-label": "Your name" });
  const msg = el("p", { class: "status" });
  const form = el("form", { class: "comment-form" },
    el("p", { class: "meta", text: "You're invited to Wild Ice." }),
    el("p", { class: "disc", text: "Conditions are estimates. Check the ice yourself." }),
    name, el("button", { class: "act", type: "submit", text: "Join" }), msg);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    msg.textContent = "Joining…";
    const r = await redeemInvite(code, name.value.trim(), ICELOG);
    if (!r.ok) { msg.textContent = r.error; return; }
    openPage("You're in", el("p", { text: `Welcome, ${r.name}. Tap a lake to log the ice.` }));
  });
  openPage("Join Wild Ice", form);
  name.focus();
}

// Owner: paste the Muni's winter maintenance page; preview what it says for each place, then save.
// (The Muni site blocks automated downloads, so this paste is how its status gets in.)
function showMuniUpdate() {
  if (!isOwner()) { showMsg("Muni update is for the owner's phone."); return; }
  if (!maintained) { showMsg("Couldn't load the maintained places."); return; }
  const places = [...maintained.features.map((f) => f.properties),
    ...Object.entries(maintained.lake_links || {}).map(([id, muni_names]) => ({ id, muni_names, lake: true }))];
  const nameOf = (id) => info(id)?.name || id;
  const paste = el("textarea", { rows: 6, placeholder: "Paste the whole Muni page here", "aria-label": "Muni page text" });
  const preview = el("div", { class: "muni-preview" });
  const msg = el("p", { class: "status", role: "status" });
  const save = el("button", { class: "act", text: "Save", disabled: true });
  let rows = [];
  const draw = () => {
    const parsed = parseMuniPage(paste.value);
    const m = matchRows(parsed, places);
    const today = todayLocal();
    rows = m.matched.map((r) => ({ ...r, source: "muni", facts: info(r.place_id)?.maintained ? info(r.place_id).facts : null }));
    preview.replaceChildren();
    if (!paste.value.trim()) { save.disabled = true; return; }
    if (!rows.length) preview.append(el("p", { class: "meta", text: "Nothing recognized. Copy the whole page, both tables included." }));
    for (const r of rows) {
      const row = el("div", { class: "muni-row" }, el("b", { text: nameOf(r.place_id) }), el("span", { class: "meta", text: " " + muniLine(r, today).text }));
      if (info(r.place_id)?.maintained) {
        const facts = el("input", { type: "text", value: r.facts || "", maxlength: 120, placeholder: "Facts: hours, lights, cost", "aria-label": "Facts for " + nameOf(r.place_id) });
        facts.addEventListener("input", () => { r.facts = facts.value; });
        row.append(facts);
      }
      preview.append(row);
    }
    // Places with no Muni row (the forest trail): the owner can set a status by hand.
    for (const p of places.filter((pl) => !pl.lake && !rows.some((r) => r.place_id === pl.id) && pl.type === "trail")) {
      const pick = el("select", { "aria-label": "Status for " + p.name },
        ...["", "Good", "Fair", "Closed"].map((v) => el("option", { value: v, text: v || "No change" })));
      const facts = el("input", { type: "text", value: info(p.id)?.facts || "", maxlength: 120, "aria-label": "Facts for " + p.name });
      const entry = { place_id: p.id, condition: null, depth_in: null, muni_day: today, source: "owner", facts: facts.value };
      pick.addEventListener("change", () => {
        entry.condition = pick.value || null;
        rows = rows.filter((r) => r !== entry);
        if (entry.condition) rows.push(entry);
      });
      facts.addEventListener("input", () => { entry.facts = facts.value; });
      preview.append(el("div", { class: "muni-row" }, el("b", { text: p.name }), el("span", { class: "meta", text: " not on the Muni page: set it yourself" }), pick, facts));
    }
    if (m.unmatched.length) preview.append(el("p", { class: "meta", text: "Not matched: " + m.unmatched.join(", ") }));
    save.disabled = !rows.length;
  };
  paste.addEventListener("input", draw);
  save.addEventListener("click", async () => {
    save.disabled = true;
    const out = rows.map(({ place_id, condition, depth_in, muni_day, source, facts }) => ({ place_id, condition, depth_in, muni_day, source, facts: facts || null }));
    const r = await saveMuni(out, ICELOG);
    msg.textContent = r.ok ? `Saved ${r.saved}${r.kept ? `, kept ${r.kept} newer` : ""}. Reload to see it on the map.` : r.error;
    save.disabled = false;
  });
  openPage("Muni update",
    el("p", { class: "meta" }, "Open the ",
      el("a", { href: MUNI_URL, target: "_blank", rel: "noopener", text: "Muni winter maintenance page ↗" }),
      ", open both status sections, select all, copy, and paste it here."),
    paste, preview, el("div", { class: "row" }, save), msg);
}

async function showReview() {
  if (!isOwner()) { showMsg("Review is for the owner's phone."); return; }
  const body = el("div", { class: "review" });
  openPage("Review", body);
  const r = await ownerCall("/api/review", ICELOG).catch(() => null);
  if (!r || r.status !== 200) { body.append(el("p", { class: "status", text: "Couldn't load the review list." })); return; }
  const { comments, photos, friends } = r.data;
  const stats = el("section", { class: "stats" });
  body.append(stats);
  ownerCall("/api/stats", ICELOG).then((sr) => {
    if (!sr || sr.status !== 200) return;
    const d = sr.data;
    const plat = Object.entries(d.installs.by_platform).map(([k, v]) => `${v} ${({ ios: "iPhone", android: "Android", desktop: "computer", other: "other" })[k] || k}`).join(" · ");
    const tile = (n, t) => el("div", { class: "stat" }, el("b", { text: String(n) }), el("span", { text: t }));
    stats.append(el("h3", { text: "Numbers" }),
      el("div", { class: "stat-row" },
        tile(d.installs.total, "installed"), tile(d.installs.active_7d, "opened this week"),
        tile(d.members.total, "members"), tile(d.get_app_clicks.d30, "Get the app taps, 30 days")),
      el("p", { class: "meta", text: [plat, `${d.installs.new_7d} new installs and ${d.members.new_7d} new members this week`,
        `${d.reports_30d} reports in 30 days`].filter(Boolean).join(" · ") }),
      el("p", { class: "meta", text: "Anonymous." }));
  }).catch(() => {});
  // Forum posts members flagged.
  const flagged = el("section", { class: "calib" });
  body.append(flagged);
  ownerCall("/api/forum/flags", ICELOG).then((fr) => {
    if (!fr || fr.status !== 200 || !fr.data.flags.length) return;
    flagged.append(el("h3", { text: `Flagged forum posts (${fr.data.flags.length})` }),
      el("ol", { class: "calib-list" }, ...fr.data.flags.map((f) => el("li", { class: "miss" },
        el("button", { type: "button", class: "linkish", text: f.title || "(topic)", onclick: () => { location.hash = "#forum=" + f.topic_id; } }),
        el("span", { class: "meta", text: ` · ${f.kind} · ${f.flags} flag${f.flags === 1 ? "" : "s"}${f.reasons ? ": " + f.reasons : ""}` }),
        el("p", { class: "meta", text: f.excerpt })))));
  }).catch(() => {});
  // How the satellite check did on your own trips (run by hand: calibrate-trips job).
  const calib = el("section", { class: "calib" });
  body.append(calib);
  ownerCall("/api/calibration", ICELOG).then((cr) => {
    if (!cr || cr.status !== 200 || !cr.data.rows.length) return;
    const rows = cr.data.rows.filter((x) => !x.error);
    const sk = rows.filter((x) => x.observed === "skated");
    const label = (l) => (STYLE[l] || STYLE.unknown).text;
    const list = el("ol", { class: "calib-list" }, ...rows
      .sort((a, b) => Number(a.match) - Number(b.match) || b.day.localeCompare(a.day))
      .map((x) => el("li", { class: x.match ? "ok" : "miss" },
        el("b", { text: info(x.lake_id)?.name || x.lake_id }),
        el("span", { class: "meta", text: ` ${shortDate(x.day)} · you: ${x.observed} · app: ${label(x.predicted)}` }))));
    calib.append(el("h3", { text: "Satellite vs your trips" }),
      el("p", { class: "meta", text: `Skated days called skateable: ${sk.filter((x) => x.match).length}/${sk.length} · run ${shortDate(cr.data.run_at)}` }),
      el("details", {}, el("summary", { text: "Each trip" }), list));
  }).catch(() => {});
  const decide = (path, action, row) => async () => {
    row.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    const res = await ownerCall(path, { ...ICELOG, method: "POST", body: { action } }).catch(() => null);
    row.replaceChildren(el("p", { class: "meta", text: res && res.status === 200 ? "Done: " + action : "Failed, try again" }));
  };
  const lakeName = (id) => (info(id) ? info(id).name : id);
  body.append(el("h3", { text: `Waiting comments (${comments.length})` }));
  for (const c of comments) {
    const row = el("div", { class: "review-row" });
    row.append(el("p", {}, el("b", { text: c.name }), el("span", { class: "meta", text: " on " + lakeName(c.lake_id) })),
      el("p", { text: c.text }),
      el("div", { class: "row" },
        el("button", { class: "act", text: "Approve", onclick: decide(`/api/review/comments/${c.id}`, "approve", row) }),
        el("button", { class: "act", text: "Reject", onclick: decide(`/api/review/comments/${c.id}`, "reject", row) })));
    body.append(row);
  }
  const spots = Object.entries(status.lakes).filter(([, d]) => d.spot);
  if (spots.length) {
    body.append(el("h3", { text: `Places (${spots.length})` }));
    for (const [sid, d] of spots) {
      const row = el("div", { class: "review-row" });
      row.append(el("p", {}, el("b", { text: d.name }), el("span", { class: "meta", text: ` · ${SPOT_KIND[d.kind] || "Place"} · added by ${d.added_by || "?"}` })),
        el("div", { class: "row" },
          el("button", { class: "act", text: "Open", onclick: () => openLake(sid, true) }),
          el("button", { class: "act", text: "Hide (spam or duplicate)", onclick: decide(`/api/spots/${sid}/hide`, "hide", row) })));
      body.append(row);
    }
  }
  body.append(el("h3", { text: `New photos (${photos.length})` }),
    el("p", { class: "meta", text: "Already public." }));
  for (const p of photos) {
    const row = el("div", { class: "review-row" });
    const img = el("img", { class: "thumb", alt: "Photo from " + (p.credit || "a friend") });
    // <img> can't send the owner key, so fetch the waiting photo and show it from memory.
    fetch(`${WORKER_URL}/api/photos/${encodeURIComponent(p.public_id)}`, { headers: { Authorization: `Bearer ${getDevice(store).key}` } })
      .then((res) => (res.ok ? res.blob() : null)).then((b) => { if (b) img.src = URL.createObjectURL(b); }).catch(() => {});
    row.append(img, el("p", { class: "meta", text: `${p.credit || "A friend"} · ${lakeName(p.lake_id)} · ${shortDay(p.created_at.slice(0, 10))}` }),
      el("div", { class: "row" },
        el("button", { class: "act", text: "Feature", onclick: decide(`/api/review/photos/${p.id}`, "feature", row) }),
        el("button", { class: "act", text: "Remove", onclick: decide(`/api/review/photos/${p.id}`, "reject", row) })));
    body.append(row);
  }
  const out = el("div", {});
  const { reports = [], published = [], featured = [] } = r.data;
  body.append(el("h3", { text: `Recent reports (${reports.length})` }));
  for (const rep of reports) {
    const row = el("div", { class: "review-row" });
    row.append(el("p", {}, el("b", { text: rep.credit || "Someone" }),
        el("span", { class: "meta", text: ` · ${lakeName(rep.lake_id)} · ${shortDay(rep.day)}` })),
      el("p", { text: reportSummary(rep) + (rep.note ? ": " + rep.note : "") }),
      el("button", { class: "act", text: "Remove", onclick: decide(`/api/review/reports/${rep.id}`, "remove", row) }));
    body.append(row);
  }
  body.append(el("h3", { text: `Published comments (${published.length})` }));
  for (const c of published) {
    const row = el("div", { class: "review-row" });
    row.append(el("p", {}, el("b", { text: c.name }), el("span", { class: "meta", text: " on " + lakeName(c.lake_id) })),
      el("p", { text: c.text }),
      el("button", { class: "act", text: "Take down", onclick: decide(`/api/review/comments/${c.id}`, "remove", row) }));
    body.append(row);
  }
  body.append(el("h3", { text: `Featured photos (${featured.length})` }));
  for (const p of featured) {
    const row = el("div", { class: "review-row" });
    row.append(el("img", { class: "thumb", src: `${WORKER_URL}/api/photos/${encodeURIComponent(p.public_id)}`, alt: "Featured photo", loading: "lazy" }),
      el("p", { class: "meta", text: `${p.credit || "A friend"} · ${lakeName(p.lake_id)}` }),
      el("button", { class: "act", text: "Take down", onclick: decide(`/api/review/photos/${p.id}`, "remove", row) }));
    body.append(row);
  }
  body.append(el("h3", { text: "Friends" }));
  for (const f of friends) {
    const row = el("div", { class: "review-row friend" });
    row.append(el("span", { text: f.name + (f.role === "owner" ? " (you)" : "") + (f.revoked ? " (switched off)" : "") }));
    if (f.role !== "owner" && !f.revoked) {
      row.append(el("button", { class: "act", text: "Reset link", onclick: async () => {
        const res = await ownerCall(`/api/friends/${f.id}/reset-link`, { ...ICELOG, method: "POST", body: {} }).catch(() => null);
        if (res && res.status === 200) showInviteLink(out, res.data.reset_url, `Password reset link for ${f.name}. Works once, for 2 hours.`);
      } }));
      row.append(el("button", { class: "act", text: "Switch off", onclick: async () => {
        if (!confirm(`Switch off ${f.name}'s invite? Their phone stops working; past reports stay.`)) return;
        const res = await ownerCall(`/api/friends/${f.id}/revoke`, { ...ICELOG, method: "POST", body: {} }).catch(() => null);
        row.replaceChildren(el("span", { text: res && res.status === 200 ? f.name + " (switched off)" : "Failed, try again" }));
      } }));
    }
    body.append(row);
  }
  body.append(out);
}

function showInviteLink(out, url, text) {
  const link = el("input", { type: "text", readonly: "", value: url, "aria-label": "Invite link" });
  out.replaceChildren(el("p", { class: "meta", text }), link,
    el("button", { class: "act", text: "Copy", onclick: () => navigator.clipboard?.writeText(url) }));
  out.scrollIntoView({ block: "nearest" });
}

async function load() {
  const [g, s, shut] = await Promise.all([
    // The map's copy of the catalog (rounded, outlines simplified ~1 m): a sixth of the download.
    // Every lake's point and facts, no outlines: those come in tiles as you zoom in (outlines.js).
    fetch("data/lakes.points.json").then((r) => { if (!r.ok) throw new Error("lakes"); return r.json(); }),
    fetch("data/status.json").then((r) => { if (!r.ok) throw new Error("status"); return r.json(); }),
    fetch("data/private/index.json").then((r) => (r.ok ? r.json() : [])).catch(() => []), // lakes with no public access
  ]);
  status = s;
  features = addPrivate(status, g.features, shut);
  // A lake new to the catalog has no forecast until the next daily run: show it by its
  // map name, marked as waiting, instead of a nameless page.
  for (const f of features) {
    const p = f.properties;
    if (!status.lakes[p.id]) status.lakes[p.id] = { name: p.name || "Unnamed lake", label: "unknown", awaiting: true, kind: p.kind || null };
  }
  // Pins are personal: the public map shows every lake the same way.
  if (VIEW_ONLY) for (const d of Object.values(status.lakes)) d.pinned = false;
}

async function main() {
  // One canvas for every lake outline and dot: ~2,500 separate SVG shapes held up the page for seconds on a phone.
  map = L.map("map", { preferCanvas: true }).setView([61.2, -149.5], 8);
  map.on("moveend", () => { if (home && tab === "home") home.setArea(viewArea()); outlinesInView(); });
  map.on("zoomend moveend", calmByZoom);
  map.attributionControl.addAttribution("lake depths: <a href=\"https://www.hydrosheds.org/products/hydrolakes\">HydroLAKES</a> (CC BY 4.0)");
  setBase(layerState.base);
  for (const o of layerState.overlays) setOverlay(o, true);
  addKey();
  addMapTools();
  window.addEventListener("hashchange", routeHash);
  const barH = () => document.documentElement.style.setProperty("--bar-h", $("bar").offsetHeight + "px");
  barH();
  window.addEventListener("resize", barH);
  if (VIEW_ONLY) {
    document.body.classList.add("embed");
    twoFingerMap();
    // A strip under the host site's header pointing to the full app (opens outside the embed).
    const app = location.origin + location.pathname;
    $("bar").before(el("div", { id: "promo" },
      el("a", { class: "promo-brand", href: app, target: "_blank", rel: "noopener" },
        el("img", { src: "icons/icon-192.png", alt: "", width: "44", height: "44" }),
        el("span", { class: "promo-text" }, el("b", { text: "Wild Ice" }),
          el("span", { text: "Lake ice, mapped by skaters." }))),
      el("a", { class: "promo-btn", href: app + "#join", target: "_blank", rel: "noopener", text: "Get the app",
        onclick: () => countUse("/api/tally", { name: "get_app_click" }) })));
  } else {
    window.addEventListener("pagehide", commitReport); // don't lose a report in its undo window
    pingInstall();
  window.addEventListener("online", sendQueue);
  const dropped = clearLegacy(store); // the old GitHub token never stays on a phone
  if (dropped) showMsg(`${dropped} old unsent change(s) from an older version were dropped.`);
  if (WORKER_URL) {
    checkDevice(ICELOG).then((state) => {
      if (state === "revoked") {
        showMsg(loggedOutMsg());
        build();
        if (currentId && !$("panel").hidden) renderPanel(currentId);
      } else {
        sendQueue(); // reports logged without signal go out now
      }
    });
  }
  }
  // The extras start with the lake data instead of after it, but are applied in the same order.
  const extras = Promise.all([
    WORKER_URL ? loadSpots(ICELOG).then((v) => ({ v })).catch(() => null) : null, // spots are extra
    fetch("data/maintained.geojson").then((r) => r.json()).catch(() => null),
    WORKER_URL ? loadMuni(ICELOG).catch(() => []) : [],
    WORKER_URL ? loadLakeEdits(ICELOG).then((v) => ({ v })).catch(() => null) : null, // without them, the catalog as is
  ]);
  try {
    await load();
  } catch {
    showMsg("Could not load lake data.");
    return;
  }
  const [spots, places, rows, edits] = await extras;
  if (spots) { try { addSpots(spots.v); } catch { /* spots are extra */ } }
  if (places) addMaintained(places, rows);
  if (places && WORKER_URL) maintainedReports().then(() => { build(); }).catch(() => { /* reports are extra */ });
  if (edits) { try { applyEdits(edits.v); } catch { /* catalog as is */ } }
  showBanner();
  $("msg").addEventListener("click", () => { $("msg").hidden = true; });
  if ("serviceWorker" in navigator && !VIEW_ONLY) navigator.serviceWorker.register("sw.js").catch(() => { /* still works as a site */ });
  paintInstall();
  if (!VIEW_ONLY) overlayReported();
  build();
  setupSearch();
  if (!VIEW_ONLY) {
    setupSheet();
    for (const b of document.querySelectorAll("#tabs button")) b.addEventListener("click", () => {
      closePanel();
      history.replaceState(null, "", "#tab=" + b.dataset.tab);
      showTab(b.dataset.tab);
    });
    if (sharedLink) history.replaceState(null, "", location.pathname + "#tab=report");
    const fromStrava = await stravaReturn();
    const asked = location.hash.match(/^#tab=(\w+)$/);
    showTab(sharedLink || fromStrava ? "report" : asked ? asked[1] : "home");
    loadMine();
    if (WORKER_URL) {
      const me = el("a", { id: "me-btn", href: "#account", class: "me-btn" });
      $("bar").prepend(me);
      paintMe();
    }
  }
  routeHash();
}

main();
