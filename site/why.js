// "Why this color?": the daily run's reason ("2+ in of ice (est.); 1 in snow since Dec 17;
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

// The big-ice note carries its own "; " ("big ice (6.7 mi): expect leads...; want 2 in more
// ice than on a small pond; windy: ..."): its tail stays on the Heads up line, not a stray row.
const BIG_ICE_TAIL = /^(want .* than on a small pond|windy: sheets can shift)/;

export function whyLines(reason) {
  const parts = [];
  for (const raw of String(reason || "").split("; ")) {
    const p = raw.trim();
    if (!p) continue;
    const last = parts.length ? parts[parts.length - 1] : "";
    if (BIG_ICE_TAIL.test(p) && /^big ice /.test(last)) parts[parts.length - 1] = `${last}. ${cap(p)}`;
    else parts.push(p);
  }
  return parts.map(whyLine);
}

// For the lake page: the ice rows say what the headline ("Ice about 13 in") already does,
// so the skate check becomes a short note under it and the rest stay as rows.
export function whyBlock(reason, hasThickness) {
  const lines = whyLines(reason);
  const ice = lines.filter((w) => w.label === "Ice");
  const rest = lines.filter((w) => w.label !== "Ice");
  const skate = ice.find((w) => /^Thick enough to skate/.test(w.text));
  const note = skate ? "Thick enough to skate" : null;
  // With no thickness in the headline, an "About 1.2 in" row is the only number: keep it.
  const keep = hasThickness ? ice.filter((w) => w !== skate && !/^About /.test(w.text)) : ice.filter((w) => w !== skate);
  return { note, rows: [...keep, ...rest] };
}
