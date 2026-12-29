// The grade picker: a letter dropdown (A to F) and a + / − modifier, in place of a
// grid of 15 buttons (tester feedback, Dec 2026). Grades are stored as before:
// "A+", "A", "A-" ... "F-" (a plain hyphen for minus).

export const LETTERS = [
  ["A", "Flawless"],
  ["B", "Very good"],
  ["C", "Challenging"],
  ["D", "More poling than skating"],
  ["F", "Unskateable"],
];

// "B-" -> { letter: "B", mod: "-" }; anything else -> { letter: "", mod: "" }.
export function splitGrade(grade) {
  const m = /^([ABCDF])([+-]?)$/.exec(String(grade || ""));
  return m ? { letter: m[1], mod: m[2] } : { letter: "", mod: "" };
}

// ("B", "-") -> "B-"; no letter -> null.
export function joinGrade(letter, mod) {
  if (!LETTERS.some(([l]) => l === letter)) return null;
  return letter + (mod === "+" || mod === "-" ? mod : "");
}

// Builds the picker. el is the page's own element helper.
// onChange(grade) runs on every change (null when the dropdown is set back to no letter). With submit, a
// button labeled submit sends the grade instead (the lake page logs on that press).
export function gradePicker(el, { selected = null, onChange = null, onSubmit = null, submit = null, label = "Ice grade",
  placeholder = "Pick a grade" } = {}) {
  let { letter, mod } = splitGrade(selected);
  const sel = el("select", { class: "grade-sel grade-letter", "aria-label": label },
    el("option", { value: "", text: placeholder }),
    ...LETTERS.map(([l, word]) => el("option", { value: l, text: `${l} · ${word}` })));
  sel.value = letter;
  const modBtn = (m, glyph, name) => el("button", { type: "button", class: "grade grade-mod", "data-mod": m,
    "aria-label": name, "aria-pressed": String(mod === m), text: glyph });
  const plus = modBtn("+", "+", "Plus");
  const minus = modBtn("-", "−", "Minus");
  const send = submit ? el("button", { type: "button", class: "act grade-go", text: submit }) : null;
  const sync = () => {
    for (const b of [plus, minus]) {
      const on = mod === b.dataset.mod;
      b.setAttribute("aria-pressed", String(on));
      b.classList.toggle("sel", on);
      b.disabled = !letter;
    }
    if (send) send.disabled = !letter;
  };
  const changed = () => { sync(); if (onChange) onChange(joinGrade(letter, mod)); };
  sel.addEventListener("change", () => { letter = sel.value; if (!letter) mod = ""; changed(); });
  for (const b of [plus, minus]) b.addEventListener("click", () => { mod = mod === b.dataset.mod ? "" : b.dataset.mod; changed(); });
  if (send) send.addEventListener("click", () => { const g = joinGrade(letter, mod); if (g && onSubmit) onSubmit(g); });
  sync();
  return el("div", { class: "grade-pick", role: "group", "aria-label": label }, sel,
    el("div", { class: "grade-mods" }, plus, minus), send);
}
