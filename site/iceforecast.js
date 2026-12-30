// The lake page's ice forecast (wildice/forecast.py), experimental:
// - status.lakes[id].fc: dates from the 16-day forecast run, each only when it applies:
//   freeze (open today: first day with ice), skate (thin today: first 2-in day),
//   bare_until (bare today: last day it holds; null = holds all 16 days) and
//   bare_ends_by (what ends it), thaw (first thaw-weakened day), big (freeze-up dates on a
//   lake too big to time: a rough guess), clearing (snow-covered
//   today: a thaw then a freeze, which may crust or clear the snow). null = not within 16 days.
// - data/series/<lake>.json "odds": the ensemble's daily shares (0-1) out to 35 days.

const DAY_FMT = { weekday: "short", month: "short", day: "numeric" };

function asDate(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function fcDay(iso) {
  return asDate(iso).toLocaleDateString("en-US", DAY_FMT);
}

// First day the share reaches `p`, or null.
export function firstDay(odds, key, p) {
  if (!odds || !Array.isArray(odds.day) || !Array.isArray(odds[key])) return null;
  const i = odds[key].findIndex((v) => Number.isFinite(v) && v >= p);
  return i < 0 ? null : odds.day[i];
}

function pct(v) {
  return Math.round(v * 100) + "%";
}

// "(even odds by Dec 30, 80% by Jan 4)", or "" without the ensemble.
function oddsNote(odds, key) {
  const half = firstDay(odds, key, 0.5);
  const most = firstDay(odds, key, 0.8);
  if (!half) return odds && odds[key] ? ` (under even odds in the next ${odds.day.length} days)` : "";
  const parts = [`even odds by ${fcDay(half)}`];
  if (most && most !== half) parts.push(`80% by ${fcDay(most)}`);
  return ` (${parts.join(", ")})`;
}

// The lines to show, or [] when there's nothing to say.
export function forecastLines(fc, odds) {
  const lines = [];
  fc = fc || {};
  if ("freeze" in fc) {
    lines.push((fc.freeze ? `Ice should form about ${fcDay(fc.freeze)}` : "No ice in the 16-day forecast")
      + oddsNote(odds, "p_ice") + ".");
  }
  if ("skate" in fc) {
    lines.push((fc.skate ? `2 in of ice about ${fcDay(fc.skate)}` : "Not 2 in thick within 16 days")
      + oddsNote(odds, "p_thick") + ".");
  }
  if (fc.big) {
    lines.push("This lake is too big for the model to time: big lakes freeze in patches over weeks, so treat these dates as a rough guess.");
  }
  if ("bare_until" in fc) {
    if (fc.bare_until === null) lines.push("Bare ice should last through the 16-day forecast.");
    else {
      const why = fc.bare_ends_by === "snow_covered" ? "when snow is forecast"
        : fc.bare_ends_by === "thaw_weakened" ? "when a thaw weakens it" : "";
      lines.push(`Bare ice should last until about ${fcDay(fc.bare_until)}` + (why ? `, ${why}` : "") + ".");
    }
  }
  if (fc.thaw) lines.push(`Thaw-weakened ice from about ${fcDay(fc.thaw)}.`);
  if (fc.clearing) lines.push(`A thaw, then a freeze about ${fcDay(fc.clearing)}: the snow may crust or clear. Only a satellite look can tell.`);
  return lines;
}

// The ensemble's daily chance of skateable ice (bare, or new ice with no snow on it),
// for the next `days` days: [{ day, pct }].
export function oddsStrip(odds, days = 14) {
  if (!odds || !Array.isArray(odds.day) || !Array.isArray(odds.p_skate)) return [];
  return odds.day.slice(0, days).map((day, i) => ({ day, pct: Math.round((odds.p_skate[i] || 0) * 100) }));
}

// One line on the odds further out, from the ensemble: the best day after the strip.
export function laterLine(odds, from = 14) {
  if (!odds || !Array.isArray(odds.p_skate) || odds.p_skate.length <= from) return "";
  let best = from;
  for (let i = from; i < odds.p_skate.length; i++) if (odds.p_skate[i] > odds.p_skate[best]) best = i;
  return `Weeks 3 to 5: best chance ${pct(odds.p_skate[best])} on ${fcDay(odds.day[best])}.`;
}
