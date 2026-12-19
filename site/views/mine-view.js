// My lakes tab: saved lakes and lakes this skater has skated, as photo cards that say
// what was last seen and when.
import { evidenceLine, shortDate } from "../explore.js";
import { lakeCard } from "./explore-view.js";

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

// opts: {status, saved: string[], skated: [{lake_id, day}] | null, openLake(id), joined: bool,
//        photoUrl(d), styleOf(label), geometry(id)}
export function renderMine(mount, opts) {
  const { status } = opts;
  const grid = (items) => el("ol", { class: "card-grid" }, ...items.map(([d, sub]) => lakeCard(d, opts, sub)));
  const lake = (id) => (status.lakes[id] ? { id, ...status.lakes[id] } : null);
  const saved = opts.saved.map(lake).filter(Boolean).map((d) => [d, evidenceLine(d, status.run_date).text]);
  const kids = [el("h2", { text: "My lakes" }), el("h3", { text: "Saved" })];
  kids.push(saved.length ? grid(saved) : el("p", { class: "meta", text: "Tap ♡ Save on a lake." }));
  kids.push(el("h3", { text: "Skated" }));
  if (!opts.joined) {
    kids.push(el("p", { class: "meta", text: "Join to keep a list of lakes you've skated." }));
  } else {
    const sk = (opts.skated || []).map((s) => [lake(s.lake_id), s]).filter(([d]) => d)
      .map(([d, s]) => [d, `You skated ${shortDate(s.day)} · ${evidenceLine(d, status.run_date).text}`]);
    kids.push(sk.length ? grid(sk) : el("p", { class: "meta", text: "None yet." }));
  }
  kids.push(el("p", { class: "meta foot" }, el("a", { href: opts.glossaryHref || "#glossary", text: "Learn more" })));
  mount.replaceChildren(...kids);
}
