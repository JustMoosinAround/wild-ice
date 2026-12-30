// The grade picker on the lake page and the Report tab: a letter dropdown (A to F) with
// + and - beside it. Grades are stored as "A+", "A", "A-" ... "F-" (a plain hyphen).
import { GRADE_GUIDE } from "./icelog.js";

// "B-" -> { letter: "B", mod: "-" }; no grade -> both empty.
export function splitGrade(grade) {
  const m = /^([ABCDF])([+-]?)$/.exec(grade || "");
  return m ? { letter: m[1], mod: m[2] } : { letter: "", mod: "" };
}

// el is the page's own element helper. With `submit`, a button of that name picks the
// grade; without, each change does. With `none` (the words for no grade), the dropdown
// can be set back to it, which picks null.
export function gradePicker(el, selected, onPick, { submit, none } = {}) {
  let { letter, mod } = splitGrade(selected);
  const sel = el("select", { class: "grade-sel", "aria-label": "Ice grade" },
    el("option", { value: "", text: none || "Grade", disabled: !none }),
    ...GRADE_GUIDE.map(([g]) => el("option", { value: g, text: g })));
  const mods = [["+", "Plus"], ["-", "Minus"]].map(([m, name]) => el("button", { type: "button", class: "grade",
    "aria-label": name, text: m === "-" ? "−" : m, onclick: () => { mod = mod === m ? "" : m; changed(); } }));
  const pick = () => onPick(letter ? letter + mod : null);
  const send = submit ? el("button", { type: "button", class: "act on", onclick: pick }) : null;
  const draw = () => {
    sel.value = letter;
    mods.forEach((b, i) => {
      const on = mod === "+-"[i];
      b.disabled = !letter;
      b.classList.toggle("sel", on);
      b.setAttribute("aria-pressed", String(on));
    });
    if (send) { send.disabled = !letter; send.textContent = letter ? `${submit} ${letter}${mod.replace("-", "−")}` : submit; }
  };
  const changed = () => { draw(); if (!submit) pick(); };
  sel.addEventListener("change", () => { letter = sel.value; if (!letter) mod = ""; changed(); });
  draw();
  return el("div", { class: "grade-pick", role: "group", "aria-label": "Ice grade" }, sel, ...mods, send);
}
