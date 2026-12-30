// Trip reports: what members skated, with their story, photo, track time and kudos.
import { shortDate } from "../explore.js";
import { reportParts } from "../icelog.js";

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


// opts: {lakeName(id), openLake(id) | null, photoUrl(publicId), videoUrl(publicId), avatar(r) -> Node,
//        canDelete(r) -> bool, onDelete(r, card), onDeleteMedia(r, "photo" | "video", nodes), canKudos: bool, onKudos(r) -> Promise<{kudos, gave_kudos} | null>}
// A member's name; a link to their skater page when there is one.
export function skaterName(name, who, openSkater) {
  if (!who || !openSkater) return el("b", { text: name || "A skater" });
  return el("a", { class: "skater-link", href: "#skater=" + who, text: name || "A skater",
    onclick: (e) => { e.preventDefault(); openSkater(who); } });
}

export function tripCard(r, opts) {
  const head = el("div", { class: "trip-head" }, opts.hideWho ? null : opts.avatar(r),
    el("span", { class: "trip-who" }, opts.hideWho ? null : skaterName(r.name, r.who, opts.openSkater),
      el("span", { class: "meta" }, opts.openLake
        ? el("button", { type: "button", class: "linkish", text: opts.lakeName(r.lake_id), onclick: () => opts.openLake(r.lake_id) })
        : null, (opts.openLake ? " · " : "") + shortDate(r.day))));
  const { grade, rest } = reportParts(r);
  const facts = el("p", { class: "trip-facts" },
    grade && opts.onGrade ? el("button", { type: "button", class: "grade-tag", text: grade,
      "aria-label": `Grade ${grade}: what grades mean`, onclick: opts.onGrade })
      : grade ? el("b", { text: grade }) : null,
    rest.length ? (grade ? " · " : "") + rest.join(" · ") : null);
  const img = r.photo ? el("img", { class: "trip-photo", src: opts.photoUrl(r.photo), alt: "", loading: "lazy" }) : null;
  if (img) img.addEventListener("error", () => img.remove(), { once: true });
  // A short reel: plays inline, muted until tapped, loads only its first frame up front.
  const video = r.video && opts.videoUrl ? el("video", { class: "trip-video", src: opts.videoUrl(r.video),
    controls: true, playsinline: true, muted: true, preload: "metadata" }) : null;
  if (video) { video.muted = true; video.addEventListener("error", () => video.remove(), { once: true }); }
  const kudos = el("button", { type: "button", class: "kudos" + (r.gave_kudos ? " on" : ""), "aria-pressed": String(!!r.gave_kudos),
    title: opts.canKudos ? "Give kudos" : "Join to give kudos", text: `👏 ${r.kudos || 0}` });
  kudos.addEventListener("click", async () => {
    if (!opts.canKudos) { location.hash = "#join"; return; }
    const res = await opts.onKudos(r);
    if (!res) return;
    r.kudos = res.kudos; r.gave_kudos = res.gave_kudos;
    kudos.textContent = `👏 ${r.kudos}`;
    kudos.classList.toggle("on", r.gave_kudos);
    kudos.setAttribute("aria-pressed", String(r.gave_kudos));
  });
  const mayDelete = !!opts.canDelete?.(r);
  const del = (text, onclick) => el("button", { type: "button", class: "owner-btn", text, onclick });
  const delMedia = (kind, node) => {
    if (!node || !mayDelete) return null;
    const b = del(`Delete ${kind}`, () => opts.onDeleteMedia(r, kind, [node, b]));
    return b;
  };
  const li = el("li", { class: "trip" }, head,
    facts,
    r.story ? el("p", { class: "trip-story", text: r.story }) : null, video, img,
    el("div", { class: "trip-actions" }, kudos, delMedia("video", video), delMedia("photo", img),
      mayDelete ? del("Delete report", () => opts.onDelete(r, li)) : null));
  return li;
}

// The Trip reports feed (Explore): newest first.
export async function renderTrips(mount, opts, limit = 0) {
  mount.replaceChildren(el("p", { class: "meta", text: "Loading trip reports…" }));
  const reports = await opts.load().catch(() => null);
  if (!reports) { mount.replaceChildren(el("p", { class: "meta", text: "Couldn't load. Try again later." })); return; }
  if (!reports.length) {
    mount.replaceChildren(el("p", { class: "meta", text: "No trip reports yet." }));
    return;
  }
  mount.replaceChildren(el("ol", { class: "trips" }, ...(limit ? reports.slice(0, limit) : reports).map((r) => tripCard(r, opts))));
}
