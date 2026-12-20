// Map filter: which lakes show on the map. Pure functions so tests can check them.
import { isHikeIn, isJustIn } from "./explore.js";

export const LABELS = ["likely_black_ice", "rough_ice", "freezing", "unknown", "snow_covered", "open_water"];
export const SKATE = ["likely_black_ice", "rough_ice", "freezing"];

export const SIZES = [[0, "Any"], [10, "10+ ac"], [50, "50+ ac"], [250, "250+ ac"], [1000, "1,000+ ac"]];
export const ACCESS = [["any", "Any"], ["road", "By the road"], ["approach", "Approach (hike in)"]];

export function defaults() {
  return { labels: [...LABELS], minAcres: 0, access: "any", justIn: false };
}

// A stored or hand-made filter, with anything unknown replaced by the default.
export function clean(f) {
  const d = defaults();
  if (!f || typeof f !== "object") return d;
  const labels = Array.isArray(f.labels) ? f.labels.filter((l) => LABELS.includes(l)) : d.labels;
  return {
    labels,
    minAcres: SIZES.some(([v]) => v === f.minAcres) ? f.minAcres : 0,
    access: ACCESS.some(([v]) => v === f.access) ? f.access : "any",
    justIn: f.justIn === true,
  };
}

// How many settings differ from "show everything" (for the badge on the button).
export function activeCount(f) {
  return (f.labels.length < LABELS.length ? 1 : 0) + (f.minAcres ? 1 : 0)
    + (f.access !== "any" ? 1 : 0) + (f.justIn ? 1 : 0);
}

// f: filter; p: lake properties (id, area_acres, road_mi, trail_mi);
// d: the lake's status entry (label, came_in, last_report);
// ctx: {runDate}
export function passes(f, p, d, ctx = {}) {
  if (!d) return f.labels.length === LABELS.length && !f.justIn;
  // Off-limits lakes (no_skating) have no ice label: shown only while no label is filtered out.
  if (d.no_skating) return f.labels.length === LABELS.length && !f.justIn;
  if (!f.labels.includes(d.label)) return false;
  if (f.minAcres && !(p && p.area_acres >= f.minAcres)) return false;
  if (f.access === "road" && !(p && p.road_mi != null && p.road_mi <= 0.5)) return false;
  if (f.access === "approach" && !isHikeIn(p)) return false;
  if (f.justIn && !isJustIn(d, ctx.runDate)) return false;
  return true;
}
