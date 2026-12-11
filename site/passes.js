// "Next satellite passes" on a lake page, from the forecast in data/series/<lake>.json:
// passes = [[sensor, "2026-12-12T21:10+00:00", cloud % or null], ...], soonest first.
// The cloud figure is the weather model's forecast for that hour; photo passes only.

const NAMES = { s2: "Sentinel-2", ls: "Landsat", s1: "Radar" };
const ORDER = ["s2", "ls", "s1"]; // the photos first: radar can't show black ice by eye
const PHOTO = new Set(["s2", "ls"]);
export const CLEAR_PCT = 30; // at or under this forecast cloud, a photo pass is worth planning on
const TZ = "America/Anchorage";

function future(passes, now) {
  const out = [];
  for (const p of Array.isArray(passes) ? passes : []) {
    if (!Array.isArray(p) || !NAMES[p[0]]) continue;
    const time = new Date(p[1]);
    if (Number.isNaN(time.getTime()) || time <= now) continue;
    const cloud = PHOTO.has(p[0]) && Number.isFinite(p[2]) ? Math.round(p[2]) : null;
    out.push({ sensor: p[0], time, cloud });
  }
  return out.sort((a, b) => a.time - b.time);
}

// The soonest pass per satellite still to come, in ORDER.
export function nextPasses(passes, now = new Date()) {
  const soonest = {};
  for (const p of future(passes, now)) if (!soonest[p.sensor]) soonest[p.sensor] = p;
  return ORDER.filter((s) => soonest[s]).map((s) => soonest[s]);
}

// The soonest photo pass forecast clear; null if none (or no forecast at all).
export function nextClearPass(passes, now = new Date(), maxPct = CLEAR_PCT) {
  return future(passes, now).find((p) => p.cloud !== null && p.cloud <= maxPct) || null;
}

function when(time) {
  const day = time.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: TZ });
  const hour = time.toLocaleTimeString("en-US", { hour: "numeric", timeZone: TZ }).toLowerCase().replace(" ", " ");
  return `${day}, about ${hour}`;
}

export function passText({ sensor, time, cloud }) {
  return `${NAMES[sensor]} ${when(time)}` + (cloud !== null && cloud !== undefined ? `, ${cloud}% cloud` : "");
}

// The lines to show, or [] when nothing is expected (no recent passes to go by).
export function passLines(passes, now = new Date()) {
  const next = nextPasses(passes, now);
  if (!next.length) return [];
  const lines = ["Next satellite passes: " + next.map(passText).join(" · ")];
  const forecast = future(passes, now).some((p) => p.cloud !== null);
  const clear = nextClearPass(passes, now);
  if (clear) lines.push(`Next clear photo pass: ${when(clear.time)} (${NAMES[clear.sensor]}, ${clear.cloud}% cloud)`);
  else if (forecast) lines.push("No clear photo pass in the cloud forecast yet.");
  return lines;
}
