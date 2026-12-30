// Why the lake has its color: the daily run's reason ("2+ in of ice (est.); 1 in snow since Dec 17;
// cracks seen on Nov 22 image; measured 0.2 in new snow at ...") as short labeled lines.

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// One part of the reason -> { label, text }.
export function whyLine(part) {
  const p = part.trim();
  let m;
  if ((m = p.match(/^(.+?) of ice \(est\.\)$/))) return { label: "Ice", text: `Thick enough to skate (${m[1]})` };
  if ((m = p.match(/^~(.+?) est\.$/))) return { label: "Ice", text: `About ${m[1]}` };
  if (/^want .* ice/.test(p)) return { label: "Ice", text: cap(p) };
  if ((m = p.match(/^measured (.+?) new snow at (.+?) \((\w+)\), (\w{3} \d{1,2})$/)))
    return { label: "Snow gauge", text: `${m[1]} new snow, ${m[4]} (${m[2]}, ${m[3]})` };
  if (/^measured /.test(p)) return { label: "Snow gauge", text: cap(p.replace(/^measured /, "")) };
  if ((m = p.match(/^(.+?) in snow(.*)$/)) && !/:/.test(p)) return { label: "Snow", text: `${m[1]} in${m[2]}` };
  if (/^no snow/.test(p)) return { label: "Snow", text: cap(p) };
  if ((m = p.match(/^satellite via (.+)$/))) return { label: "Satellite", text: `Read from ${m[1]}, nearby` };
  if ((m = p.match(/^(.+?) on (\w{3} \d{1,2})( Landsat)? image(?:[:,] (.+))?$/)))
    return { label: "Satellite", text: `${cap(m[1])}, ${m[2]}${m[3] ? " (Landsat)" : ""}${m[4] ? ": " + m[4] : ""}` };
  if (/clear image|^radar /.test(p)) return { label: "Satellite", text: cap(p) };
  if (/^(you reported|reported) |reports this week$/i.test(p)) return { label: "Skaters", text: cap(p) };
  return { label: "Heads up", text: cap(p) };
}

export function whyLines(reason) {
  return String(reason || "").split("; ").filter((s) => s.trim()).map(whyLine);
}

// The lake page's facts, under its headline ice estimate. The Ice line repeats that
// estimate, so with a headline it goes, leaving only whether it's thick enough to skate.
// The big-lake "want 2 in more" line isn't shown (owner, Dec 2026).
export function lakeFacts(reason, hasEstimate) {
  const lines = whyLines(reason).filter((w) => !/^Want .* ice/.test(w.text));
  return {
    enough: lines.some((w) => w.label === "Ice" && w.text.startsWith("Thick enough")),
    facts: lines.filter((w) => w.label !== "Heads up" && !(hasEstimate && w.label === "Ice")),
    headsUp: lines.filter((w) => w.label === "Heads up").map((w) => w.text),
  };
}
