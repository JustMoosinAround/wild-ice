// A field log page, as read from its photo by the worker (POST /api/read-page),
// turned into the report form for the skater to check. ES module, no DOM; node-tested.
import { searchLakes } from "./search.js";

const PAPER_MAX_DAYS = 3653; // worker/src/reports.js MAX_HISTORY_DAYS
const DEPTHS = { ice_in: "clear_in", white_in: "white_in", snow_in: "snow_in" };

// Mean of the sites' values for key, one decimal; null when none has one.
export function averageSites(sites, key) {
  const vals = (sites || []).map((s) => s && s[key]).filter((v) => typeof v === "number" && Number.isFinite(v));
  if (!vals.length) return null;
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
}

// The page's day if it's a real day from the last 10 years, else null.
function pageDay(date, today) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const t = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== date) return null;
  const age = (Date.parse(`${today}T00:00:00Z`) - t) / 86400e3;
  return age >= 0 && age <= PAPER_MAX_DAYS ? date : null;
}

function lakeHits(lakes, q) {
  let hits = searchLakes(lakes, q, 4);
  if (!hits.length) {
    const bare = q.replace(/\s+(lake|pond)$/i, "");
    if (bare !== q) hits = searchLakes(lakes, bare, 4);
  }
  return hits;
}

// Up to 4 lakes for the name on the page. "Bergan / Little Campbell" (or a comma, "&", "and")
// names two lakes: each one's best match comes first, in the order written.
function lakeChoices(lakes, name) {
  const parts = (name || "").split(/\s*(?:\/|,|&|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean);
  const lists = parts.map((q) => lakeHits(lakes, q));
  const out = [];
  for (let i = 0; out.length < 4 && lists.some((l) => l[i]); i++) {
    for (const l of lists) {
      const h = l[i];
      if (h && out.length < 4 && !out.some((o) => o.id === h.id)) out.push({ id: h.id, name: h.name });
    }
  }
  return out;
}

// The trip report text: everything on the page that has no form field of its own.
export function buildStory(read) {
  if (!read) return "";
  const parts = [];
  if (read.surface?.length) parts.push(`Surface: ${read.surface.join(", ")}.`);
  const wind = read.wind != null ? `Wind ${read.wind}` : "";
  const air = read.air_f != null ? `${wind ? "air" : "Air"} ${read.air_f}°F` : "";
  if (wind || air) parts.push(`${[wind, air].filter(Boolean).join(", ")}.`);
  const total = averageSites(read.sites, "total_in");
  if (total != null) parts.push(`Total ice ${total} in.`);
  const est = read.estimate || {};
  const guesses = [["total", est.total_in], ["clear", est.clear_in], ["white", est.white_in], ["snow", est.snow_in]]
    .filter(([, v]) => v != null).map(([k, v]) => `${k} ${v} in`);
  if (guesses.length) parts.push(`Estimated: ${guesses.join(", ")}.`);
  if (read.shore_snow_in != null) parts.push(`Snow on shore ${read.shore_snow_in} in.`);
  const sentence = (label, t) => {
    const s = (t || "").trim();
    if (s) parts.push(`${label}: ${s}${/[.!?]$/.test(s) ? "" : "."}`);
  };
  sentence("Rough because", read.rough_cause);
  sentence("Since last visit", read.since_last);
  const notes = (read.notes || "").trim();
  if (notes) parts.push(notes);
  return parts.join(" ").slice(0, 1000);
}

// read: the worker's cleaned read, or null when reading failed (an empty form to type).
export function readToForm(read, lakes, today) {
  const r = read || {};
  const unsure = new Set(Array.isArray(r.unsure) ? r.unsure : []);
  const day = pageDay(r.date, today);
  if (read && !day) unsure.add("date");
  const choices = lakeChoices(lakes, r.lake);
  if (read && !choices.length) unsure.add("lake");
  const rating = r.condition || null;
  const measures = { stage: r.stage || null };
  for (const [to, from] of Object.entries(DEPTHS)) {
    measures[to] = averageSites(r.sites, from);
  }
  measures.water_f = r.water_f ?? null;
  return {
    lakeChoices: choices,
    lakeQuery: r.lake || "",
    day: day || today,
    rating,
    grade: rating === "skated" || rating === "rough" ? r.grade || null : null,
    measures,
    story: buildStory(read),
    unsure,
    notPage: !!read && r.page !== "lake_visit_v2",
  };
}
