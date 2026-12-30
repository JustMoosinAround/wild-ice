// Pieces of the Home feed (views/home-feed.js): lake cards and art, and one renderer per
// kind of post (trip report, photo post, lake comment), the forum card and the report nudge.
import { dayInAlaska } from "../feed.js";
import { tripCard } from "./trips-view.js";
import { outlinePath, shortDate } from "../explore.js";

const SVG = "http://www.w3.org/2000/svg";

export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
  }
  n.append(...kids.filter(Boolean));
  return n;
}

// No photo yet: the lake's own shape in its color, on night ice.
export function outlineArt(geometry, st) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 160 100");
  svg.setAttribute("class", "card-art");
  svg.setAttribute("aria-hidden", "true");
  const d = outlinePath(geometry, 160, 100, 14);
  const path = document.createElementNS(SVG, d ? "path" : "circle");
  if (d) path.setAttribute("d", d);
  else { path.setAttribute("cx", "80"); path.setAttribute("cy", "50"); path.setAttribute("r", "18"); } // no mapped outline
  path.setAttribute("fill", st.fill);
  path.setAttribute("fill-opacity", "0.85");
  path.setAttribute("stroke", st.line);
  path.setAttribute("stroke-width", "1.5");
  svg.append(path);
  return svg;
}

// Card pictures load once the card is near the screen. loading="lazy" isn't enough: Chrome
// counts ~1,250 px as near, so a folded feed fetched ~1 MB of them at startup, and an SVG
// picture has no lazy loading at all. The observer also sees what a folded panel clips.
const lazyArt = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const t = e.target;
    const img = t.matches("img") ? t : t.querySelector("image[data-href]");
    if (img) {
      const key = img.matches("img") ? "src" : "href";
      img.setAttribute(key, img.getAttribute("data-" + key)); img.removeAttribute("data-" + key);
    }
    lazyArt.unobserve(t);
  }
}, { rootMargin: "200px" }) : null;

// A cloudy "best available" satellite picture with the lake's outline drawn on top in
// its condition color, so the lake shows even where cloud hides the shore.
// box: [west, south, east, north] the picture covers.
export function hybridArt(src, box, geometry, st, cls = "card-art") {
  const svg = document.createElementNS(SVG, "svg");
  const k = Math.cos(((box[1] + box[3]) / 2) * Math.PI / 180);
  const W = 1000, H = Math.round(W * (box[3] - box[1]) / ((box[2] - box[0]) * k));
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  svg.setAttribute("class", cls + " hybrid");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Best available satellite picture, with the lake outlined");
  const img = document.createElementNS(SVG, "image");
  if (lazyArt) { img.setAttribute("data-href", src); lazyArt.observe(svg); } else img.setAttribute("href", src);
  img.setAttribute("width", W); img.setAttribute("height", H);
  img.setAttribute("preserveAspectRatio", "none");
  svg.append(img);
  const polys = !geometry ? [] : geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  const pt = ([lon, lat]) => `${((lon - box[0]) / (box[2] - box[0]) * W).toFixed(1)},${((box[3] - lat) / (box[3] - box[1]) * H).toFixed(1)}`;
  const d = polys.flatMap((rings) => rings.map((r) => "M" + r.map(pt).join("L") + "Z")).join("");
  if (d) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", st.fill);
    path.setAttribute("fill-opacity", "0.18");
    path.setAttribute("stroke", st.line === "#fff" || st.line === "#ffffff" ? st.fill : st.line);
    path.setAttribute("stroke-width", "5");
    path.setAttribute("vector-effect", "non-scaling-stroke");
    path.style.strokeWidth = "2.5px";
    svg.append(path);
  }
  return svg;
}

function lazyImg(img, src) {
  if (lazyArt) { img.setAttribute("data-src", src); lazyArt.observe(img); } else img.src = src;
  return img;
}

export function lakeCard(d, opts, sub) {
  const st = opts.styleOf(d.label);
  const src = opts.photoUrl(d);
  const best = !src && opts.bestAvailable ? opts.bestAvailable(d) : null;
  const art = src ? lazyImg(el("img", { class: "card-photo", alt: "", loading: "lazy" }), src)
    : best ? hybridArt(best.src, best.box, opts.geometry(d.id), st) : outlineArt(opts.geometry(d.id), st);
  if (src) art.addEventListener("error", () => art.replaceWith(outlineArt(opts.geometry(d.id), st)), { once: true });
  // Outlines come in tiles (outlines.js): a card drawn before its tile is in gets it when it lands.
  if (!src && !opts.geometry(d.id) && opts.outlineOf) {
    opts.outlineOf(d.id).then((g) => {
      if (g && art.isConnected) art.replaceWith(best ? hybridArt(best.src, best.box, g, st) : outlineArt(g, st));
    });
  }
  const chip = el("span", { class: "dot-chip" }, el("i", { style: `background:${st.fill};border-color:${st.line}` }), st.text);
  return el("li", {}, el("button", { type: "button", class: "card", onclick: () => opts.openLake(d.id) },
    art, el("span", { class: "card-body" }, el("b", { class: "card-name", text: d.name }), chip,
      sub == null ? null : typeof sub === "string" ? el("span", { class: "card-sub", text: sub }) : sub)));
}

export function lakeLink(id, opts) {
  return el("button", { type: "button", class: "linkish", text: opts.status.lakes[id]?.name || "A lake", onclick: () => opts.openLake(id) });
}

// Featured photos one person added at a lake on one day.
export function photosPost(it, opts) {
  const n = it.ids.length;
  const tiles = it.ids.map((id) => {
    const img = el("img", { src: opts.photoSrc(id), alt: "", loading: "lazy" });
    img.addEventListener("error", () => img.remove(), { once: true });
    return el("button", { type: "button", "aria-label": "Open the lake", onclick: () => opts.openLake(it.lake_id) }, img);
  });
  const grid = el("div", { class: "post-photos" }, ...tiles);
  // The owner's Delete buttons, one per photo; the post goes with its last photo.
  const dels = !opts.onDeletePhoto ? null : el("div", { class: "trip-actions" }, ...it.ids.map((id, i) => {
    const b = el("button", { type: "button", class: "owner-btn", text: n === 1 ? "Delete photo" : `Delete photo ${i + 1}`, onclick: async () => {
      if (!await opts.onDeletePhoto(id, tiles[i])) return;
      b.remove();
      if (!dels.children.length) li.remove();
    } });
    return b;
  }));
  const li = el("li", { class: "trip post" },
    el("div", { class: "trip-head" }, opts.trip.avatar({ name: it.credit, avatar: it.avatar }),
      el("span", { class: "trip-who" },
        el("span", {}, el("b", { text: it.credit || "A skater" }), ` added ${n} ${n === 1 ? "photo" : "photos"} at `, lakeLink(it.lake_id, opts)),
        el("span", { class: "meta", text: shortDate(it.day) }))),
    grid, dels);
  return li;
}

// The latest forum topics in one card: title, who started it, replies.
export function forumCard(threads, opts) {
  return el("li", { class: "trip post talk" },
    el("div", { class: "row-head" }, el("b", { text: "From the forum" }),
      el("button", { type: "button", class: "linkish", text: "All topics", onclick: opts.openForum })),
    el("ol", { class: "talk-list" }, ...threads.slice(0, 3).map((t) => {
      const n = t.replies || 0;
      return el("li", {}, el("button", { type: "button", class: "talk-body", onclick: () => opts.openThread(t.id) },
        el("b", { class: "talk-title", text: t.title }),
        t.excerpt ? el("span", { class: "talk-excerpt", text: t.excerpt }) : null,
        el("span", { class: "meta", text: `${t.author || "A skater"} · ${shortDate(dayInAlaska(t.last_at || t.created_at))} · 💬 ${n ? `${n} ${n === 1 ? "reply" : "replies"}` : "Be the first to reply"}` })));
    })));
}

// After a few posts, a nudge to add one of your own.
export function reportNudge(opts) {
  return el("li", { class: "report-prompt" },
    el("p", {}, el("b", { text: "Been out on the ice?" }),
      "Post a photo, a clip or a quick report. It tells everyone what it's really like and makes the forecast better."),
    el("button", { type: "button", class: "act on", text: "Report a trip", onclick: opts.onReport }));
}

// Something someone said on a lake's page. Answers go in the reply box under it.
export function commentPost(it, opts) {
  const c = it.comment;
  const name = c.name || "A skater";
  const li = el("li", { class: "trip post comment-post" },
    el("div", { class: "trip-head" }, opts.trip.avatar({ name, avatar: c.avatar }),
      el("span", { class: "trip-who" },
        el("span", {}, el("b", { text: name }), " on ", lakeLink(c.lake_id, opts)),
        el("span", { class: "meta", text: shortDate(it.day) }))),
    el("p", { class: "comment-text", text: c.text }),
    opts.onDeleteComment && c.id ? el("div", { class: "trip-actions" }, el("button", { type: "button", class: "owner-btn",
      text: "Delete comment", onclick: () => opts.onDeleteComment(c.id, li) })) : null);
  return li;
}

export function post(it, opts) {
  if (it.kind === "trip") return tripCard(it.report, opts.trip);
  if (it.kind === "comment") return commentPost(it, opts);
  return photosPost(it, opts);
}
