// The lake page's color chip, tapped: why the lake has its color, and its colors through
// the season. Both come from the lake's series file (data/series/<lake>.json) "season":
// [{ from, to, label, why }] oldest first, one entry per run of days with the same color
// (wildice/publish.py). "why" is the run's last day's reasons; runs rebuilt from the daily
// label files before reasons were kept (Jan 2027) have none.

function asDate(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, m - 1, d);
}

const dayMs = 86400000;
const daysBetween = (a, b) => Math.round((asDate(b) - asDate(a)) / dayMs);

export function monthDay(iso) {
  return asDate(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// Runs that make sense to draw: well-formed and in date order.
function clean(season) {
  return (Array.isArray(season) ? season : [])
    .filter((r) => r && typeof r.from === "string" && typeof r.to === "string" && typeof r.label === "string" && r.from <= r.to)
    .sort((a, b) => (a.from < b.from ? -1 : 1));
}

// The season as bands for a color strip: each run stretched to the next run's start, so
// a missed daily run doesn't leave a hole. frac is the band's share of the strip's width.
export function seasonBands(season, runDate) {
  const runs = clean(season);
  if (!runs.length) return [];
  const last = runDate && runDate > runs[runs.length - 1].to ? runDate : runs[runs.length - 1].to;
  const total = daysBetween(runs[0].from, last) + 1;
  return runs.map((r, i) => {
    const end = i + 1 < runs.length ? runs[i + 1].from : null; // day after this band
    const days = end ? daysBetween(r.from, end) : daysBetween(r.from, last) + 1;
    return { ...r, days, frac: days / total, current: !end && r.to === runDate };
  });
}

// "Dec 20 to today", "Nov 24 to 25", "Nov 23" for one run.
export function runDates(run, runDate) {
  const from = monthDay(run.from);
  if (run.to === runDate) return run.from === runDate ? "Today" : `${from} to today`;
  if (run.from === run.to) return from;
  const to = monthDay(run.to);
  return to.split(" ")[0] === from.split(" ")[0] ? `${from} to ${to.split(" ")[1]}` : `${from} to ${to}`;
}

// Today's reasons: the newest run's, when it reaches today's run date.
export function todayWhy(season, runDate) {
  const runs = clean(season);
  const last = runs[runs.length - 1];
  return last && last.to === runDate && Array.isArray(last.why) ? last.why : [];
}

// Newest first, for the list under the strip.
export function seasonList(season, runDate) {
  return seasonBands(season, runDate).reverse().map((b) => ({ ...b, dates: runDates(b, runDate) }));
}
