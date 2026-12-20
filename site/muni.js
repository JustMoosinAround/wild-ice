// The Municipality of Anchorage's ice status for the places it maintains. The owner pastes
// the Muni's winter maintenance page into the app; this reads its two tables (Lake Ice
// Status: depth and condition; Outdoor Ice Rink Status: condition) and decides how a
// status shows. Pure functions, no DOM.

export const MUNI_URL = "https://www.muni.org/departments/parks_and_recreation/winter_maintenance.php";
const STALE_DAYS = 3;

const HEADERS = new Set(["lake", "rink", "ice depth", "ice condition"]);
const DEPTH = /^(\d+(?:\.\d+)?)\s*in\.?$/i;
const PHONE = /^\(?\d{3}\)?[-. ]\d{3}-\d{4}$/;

function isoDay(mdy) {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(mdy);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

// text -> {lakeDay, rinkDay, rows: [{table: "lake"|"fishing"|"rink", name, depthIn, condition}]}
export function parseMuniPage(text) {
  const cells = String(text || "").replace(/[\u200b\u00a0]/g, " ").split(/[\n\t]/)
    .map((c) => c.trim().replace(/\s+/g, " ")).filter(Boolean);
  const out = { lakeDay: null, rinkDay: null, rows: [] };
  let section = null; // "lake" | "rink"
  let table = null;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    const low = c.toLowerCase();
    if (low === "lake ice status") { section = "lake"; table = "lake"; continue; }
    if (low === "outdoor ice rink status") { section = "rink"; table = "rink"; continue; }
    if (low.endsWith("status") && section && !/[-–]/.test(c) && c.split(" ").length <= 4) { section = null; continue; }
    if (!section) continue;
    if (/^updated:/i.test(c)) {
      const key = section === "lake" ? "lakeDay" : "rinkDay";
      if (!out[key]) out[key] = isoDay(c);
      continue;
    }
    if (low === "ice skating") { table = "lake"; continue; }
    if (low === "ice fishing") { table = "fishing"; continue; }
    if (HEADERS.has(low) || c.endsWith(".")) continue;
    if (section === "lake") {
      const d = DEPTH.exec(cells[i + 1] || "");
      if (!d || !cells[i + 2]) continue;
      out.rows.push({ table, name: c, depthIn: Number(d[1]), condition: cells[i + 2] });
      i += 2;
    } else {
      let cond = cells[i + 1];
      if (!cond || HEADERS.has(cond.toLowerCase())) continue;
      i += 1;
      while (cells[i + 1] && PHONE.test(cells[i + 1])) cond += " " + cells[++i];
      out.rows.push({ table, name: c, depthIn: null, condition: cond });
    }
  }
  return out;
}

// places: [{id, muni_names}] -> {matched: [{place_id, name, condition, depth_in, muni_day}], unmatched: [name]}
// Two rows on one place (Delaney hockey and figure) are joined with " · ".
export function matchRows(parsed, places) {
  const byId = new Map();
  const unmatched = [];
  for (const r of parsed.rows) {
    const low = r.name.toLowerCase();
    const p = places.find((pl) => (pl.muni_names || []).some((n) => low.includes(n.toLowerCase())));
    if (!p) { unmatched.push(r.name); continue; }
    const day = r.table === "rink" ? parsed.rinkDay : parsed.lakeDay;
    const prev = byId.get(p.id);
    if (prev) {
      prev.condition = [prev.condition, r.condition].filter(Boolean).join(" · ");
      if (prev.depth_in === null) prev.depth_in = r.depthIn;
    } else {
      byId.set(p.id, { place_id: p.id, name: r.name, condition: r.condition, depth_in: r.depthIn, muni_day: day });
    }
  }
  return { matched: [...byId.values()], unmatched };
}

// The best word in the condition decides the color.
export function muniTone(condition) {
  const c = (condition || "").toLowerCase();
  if (/excellent|good/.test(c)) return "open";
  if (/fair|poor/.test(c)) return "fair";
  if (/closed|establishing/.test(c)) return "closed";
  return "none";
}

const dayMs = (d) => Date.parse(d + "T00:00:00Z");

export function isStale(muniDay, today, days = STALE_DAYS) {
  return (dayMs(today) - dayMs(muniDay)) / 86400e3 > days;
}

// The newer of a Muni/owner status row and a skater report; a report wins a tie.
export function newestStatus(row, report) {
  if (report && (!row || report.day >= row.muni_day)) {
    return { from: "report", day: report.day, text: report.grade ? `Grade ${report.grade}` : report.rating };
  }
  if (row) return { from: "muni", day: row.muni_day, text: row.condition };
  return { from: null, day: null, text: null };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (day) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;

// One line for a status row: "Excellent · Muni, Dec 18"; past 3 days, "… · last Muni update Dec 18".
export function muniLine(row, today) {
  if (!row) return { text: "No Muni update yet", tone: "none", stale: false };
  const stale = isStale(row.muni_day, today);
  const parts = [];
  if (row.condition && !/^n\/?a$/i.test(row.condition)) parts.push(row.condition);
  if (typeof row.depth_in === "number") parts.push(`${row.depth_in} in measured`);
  const who = row.source === "owner" ? "set by owner" : "Muni";
  parts.push(stale ? `last ${who === "Muni" ? "Muni update" : "set by owner"} ${short(row.muni_day)}` : `${who}, ${short(row.muni_day)}`);
  return { text: parts.join(" · "), tone: muniTone(row.condition), stale };
}
