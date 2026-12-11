// "Measurements (optional)": freeze-up stage and depths for the ice model, folded away
// unless opened. Inches and °F. Used by the lake panel's report and the paper-page form.
import { STAGES } from "../icelog.js";

export const MEASURE_INPUTS = [
  ["ice_in", "Clear ice", "in", "Black ice under any white layer"],
  ["white_in", "White ice on top", "in", "Snow ice or refrozen slush"],
  ["snow_in", "Snow on the ice", "in", "Average of a few places"],
  ["water_f", "Water temp near shore", "°F", "About 4 in down"],
];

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

// p: the report being made ({measures, measOpen}); rerender() redraws after a stage tap.
// unsure: keys to flag for checking (stage, ice_in, ...).
export function measuresBox(p, rerender, unsure = new Set()) {
  const m = p.measures || (p.measures = {});
  const box = el("details", { class: "measures" });
  if (p.measOpen || Object.values(m).some((v) => v !== "" && v != null)) box.open = true;
  box.addEventListener("toggle", () => { p.measOpen = box.open; });
  box.append(el("summary", { text: "Measurements (optional)" }));
  const chips = el("div", { class: "stages" + (unsure.has("stage") ? " unsure" : ""), role: "radiogroup",
    "aria-label": "Freeze-up stage" });
  for (const [s, label] of STAGES) {
    chips.append(el("button", {
      type: "button", class: "grade" + (m.stage === s ? " sel" : ""), role: "radio",
      "aria-checked": String(m.stage === s), text: label,
      onclick: () => { m.stage = m.stage === s ? null : s; p.measOpen = true; rerender(); },
    }));
  }
  box.append(el("p", { class: "meta", text: "Freeze-up" }), chips);
  const grid = el("div", { class: "measure-grid" });
  for (const [key, label, unit, hint] of MEASURE_INPUTS) {
    const input = el("input", { type: "number", inputmode: "decimal", step: "any", min: key === "water_f" ? "30" : "0",
      "aria-label": `${label} (${unit})`, placeholder: hint });
    input.value = m[key] ?? "";
    input.addEventListener("input", () => { m[key] = input.value; });
    grid.append(el("label", { class: "measure" + (unsure.has(key) ? " unsure" : "") },
      el("span", { text: `${label} (${unit})` }), input));
  }
  box.append(grid);
  return box;
}
