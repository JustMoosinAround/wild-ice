// "Next satellite passes" on a lake page, from the forecast in data/series/<lake>.json:
// passes = [[sensor, "2026-12-12T21:10+00:00"], ...], soonest first.

const NAMES = { s2: "Sentinel-2", ls: "Landsat", s1: "Radar" };
const ORDER = ["s2", "ls", "s1"]; // the photos first: radar can't show black ice by eye
const TZ = "America/Anchorage";

// The soonest pass per satellite still to come, in ORDER.
export function nextPasses(passes, now = new Date()) {
  const soonest = {};
  for (const p of Array.isArray(passes) ? passes : []) {
    if (!Array.isArray(p) || !NAMES[p[0]]) continue;
    const t = new Date(p[1]);
    if (Number.isNaN(t.getTime()) || t <= now) continue;
    if (!soonest[p[0]] || t < soonest[p[0]]) soonest[p[0]] = t;
  }
  return ORDER.filter((s) => soonest[s]).map((s) => ({ sensor: s, time: soonest[s] }));
}

export function passText({ sensor, time }) {
  const day = time.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: TZ });
  const hour = time.toLocaleTimeString("en-US", { hour: "numeric", timeZone: TZ }).toLowerCase().replace(" ", " ");
  return `${NAMES[sensor]} ${day}, about ${hour}`;
}

// One line, or "" when nothing is expected (no recent passes to go by).
export function passLine(passes, now = new Date()) {
  const next = nextPasses(passes, now);
  return next.length ? "Next satellite passes: " + next.map(passText).join(" · ") : "";
}
