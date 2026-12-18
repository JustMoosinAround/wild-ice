// Explore (home): the lakes that are in (six, then Show all), lakes coming in, a swipeable
// strip of skaters' photos, then one "From the ice" feed of trip reports, videos, photos and
// lake comments, with the latest forum talk in one card.
import { FEED_PAGE, buildFeed, dayInAlaska } from "../feed.js";
import { tripCard } from "./trips-view.js";
import { comingIn, evidenceLine, inLakes, isJustIn, outlinePath, shortDate, snowComing, sortLakes } from "../explore.js";

const SVG = "http://www.w3.org/2000/svg";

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
  img.setAttribute("href", src);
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

export function lakeCard(d, opts, sub) {
  const st = opts.styleOf(d.label);
  const src = opts.photoUrl(d);
  const best = !src && opts.bestAvailable ? opts.bestAvailable(d) : null;
  const art = src ? el("img", { class: "card-photo", src, alt: "", loading: "lazy" })
    : best ? hybridArt(best.src, best.box, opts.geometry(d.id), st) : outlineArt(opts.geometry(d.id), st);
  if (src) art.addEventListener("error", () => art.replaceWith(outlineArt(opts.geometry(d.id), st)), { once: true });
  const chip = el("span", { class: "dot-chip" }, el("i", { style: `background:${st.fill};border-color:${st.line}` }), st.text);
  return el("li", {}, el("button", { type: "button", class: "card", onclick: () => opts.openLake(d.id) },
    art, el("span", { class: "card-body" }, el("b", { class: "card-name", text: d.name }), chip,
      sub == null ? null : typeof sub === "string" ? el("span", { class: "card-sub", text: sub }) : sub)));
}

function section(title, cls, more, ...kids) {
  return el("section", { class: "home-sec " + cls },
    el("div", { class: "row-head" }, el("h2", { text: title }), more || null), ...kids);
}

const IN_FIRST = 6;
// opts: {status, props, ctx: {runDate, skated}, openLake(id), photoUrl(d), styleOf(label),
//        geometry(id), bestAvailable(d), onMap(), onReport(),
//        loadFeed(), trip: tripCard opts, photoSrc(id), openThread(id), openForum()}
export function renderExplore(mount, opts) {
  const { status, props, ctx } = opts;
  const lakes = status.lakes;
  const acres = (d) => (props[d.id]?.area_acres ? Math.round(props[d.id].area_acres).toLocaleString("en-US") + " ac" : "");
  const kids = [];

  const inList = sortLakes(inLakes(lakes), "just_in", props, ctx);
  const snow = (d) => snowComing(d, status.snow_warn_cm);
  const snowLine = (d) => (snow(d) ? [el("br"), el("span", { class: "snow-warn", text: "❄ " + snow(d) })] : []);
  const sub = (d) => el("span", { class: "card-sub" },
    isJustIn(d, ctx.runDate) ? el("span", { class: "new", text: "Just in · no one's been yet" }) : evidenceLine(d, ctx.runDate).text,
    acres(d) ? el("br") : null, acres(d), ...snowLine(d));
  const grid = el("ol", { class: "in-grid" }, ...inList.slice(0, IN_FIRST).map((d) => lakeCard(d, opts, sub(d))));
  const showAll = inList.length > IN_FIRST ? el("button", { type: "button", class: "act small in-more",
    text: `Show all ${inList.length} lakes`, onclick: () => {
      grid.append(...inList.slice(IN_FIRST).map((d) => lakeCard(d, opts, sub(d))));
      showAll.remove();
    } }) : null;
  const inNow = section(inList.length ? `In now · ${inList.length}` : "In now", "sec-in",
    el("button", { type: "button", class: "linkish", text: "Map", onclick: opts.onMap }),
    inList.length ? grid : el("p", { class: "meta", text: "Nothing looks in today." }), showAll);

  const soon = comingIn(lakes, 5);
  const coming = soon.length ? section("Coming in", "sec-coming", null,
    el("ol", { class: "coming-list" }, ...soon.map((d) => el("li", {}, el("button", { type: "button", onclick: () => opts.openLake(d.id) },
      outlineArt(opts.geometry(d.id), opts.styleOf(d.label)),
      el("span", { class: "coming-name" }, el("b", { text: d.name }), el("span", { class: "card-sub" }, evidenceLine(d, ctx.runDate).text, ...snowLine(d))),
      d.thickness_cm ? el("span", { class: "cm", text: `~${Math.round(d.thickness_cm)} cm` }) : null))))) : null;

  // Nothing in: what's coming in is the news, so it goes first.
  kids.push(...(inList.length ? [inNow, coming] : [coming, inNow]));

  const strip = el("div", { class: "photo-strip-box" });
  kids.push(strip);
  const feed = el("div", { class: "feed" });
  kids.push(section("From the ice", "sec-latest", null, feed));
  mount.replaceChildren(...kids.filter(Boolean));
  if (opts.loadFeed) renderFeed(feed, opts, strip);
}

const PULSE = "M3 12h4l3-8 4 16 3-8h4";

function lakeLink(id, opts) {
  return el("button", { type: "button", class: "linkish", text: opts.status.lakes[id]?.name || "A lake", onclick: () => opts.openLake(id) });
}

// Featured photos one person added at a lake on one day.
function photosPost(it, opts) {
  const n = it.ids.length;
  const grid = el("div", { class: "post-photos" }, ...it.ids.map((id) => {
    const img = el("img", { src: opts.photoSrc(id), alt: "", loading: "lazy" });
    img.addEventListener("error", () => img.remove(), { once: true });
    return el("button", { type: "button", "aria-label": "Open the lake", onclick: () => opts.openLake(it.lake_id) }, img);
  }));
  return el("li", { class: "trip post" },
    el("div", { class: "trip-head" }, opts.trip.avatar({ name: it.credit, avatar: it.avatar }),
      el("span", { class: "trip-who" },
        el("span", {}, el("b", { text: it.credit || "A skater" }), ` added ${n} ${n === 1 ? "photo" : "photos"} at `, lakeLink(it.lake_id, opts)),
        el("span", { class: "meta", text: shortDate(it.day) }))),
    grid);
}

// The latest forum topics in one card: title, who started it, replies.
function forumCard(threads, opts) {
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

// Skaters' featured photos, newest picked first, in a row to swipe through.
function photoStrip(photos, opts) {
  const tiles = photos.filter((p) => opts.status.lakes[p.lake_id] && !opts.status.lakes[p.lake_id].hidden).map((p) => {
    const img = el("img", { src: opts.photoSrc(p.public_id), alt: "", loading: "lazy" });
    const li = el("li", {}, el("button", { type: "button", onclick: () => opts.openLake(p.lake_id) }, img,
      el("span", { class: "strip-cap" }, el("b", { text: opts.status.lakes[p.lake_id].name }), p.credit ? el("span", { text: p.credit }) : null)));
    img.addEventListener("error", () => li.remove(), { once: true });
    return li;
  });
  return tiles.length ? section("Photos from the ice", "sec-photos", null, el("ol", { class: "photo-strip" }, ...tiles)) : null;
}

// After a few posts, a nudge to add one of your own.
function reportNudge(opts) {
  return el("li", { class: "report-prompt" },
    el("p", {}, el("b", { text: "Been out on the ice?" }),
      "Post a photo, a clip or a quick report. It tells everyone what it's really like and makes the forecast better."),
    el("button", { type: "button", class: "act on", text: "Report a trip", onclick: opts.onReport }));
}

// Something someone said on a lake's page: their words, a way to the lake to answer.
function commentPost(it, opts) {
  const c = it.comment;
  const name = c.name || "A skater";
  return el("li", { class: "trip post comment-post" },
    el("div", { class: "trip-head" }, opts.trip.avatar({ name, avatar: c.avatar }),
      el("span", { class: "trip-who" },
        el("span", {}, el("b", { text: name }), " on ", lakeLink(c.lake_id, opts)),
        el("span", { class: "meta", text: shortDate(it.day) }))),
    el("p", { class: "comment-text", text: c.text }),
    el("button", { type: "button", class: "linkish comment-reply", text: "💬 Add yours on the lake page", onclick: () => opts.openLake(c.lake_id) }));
}

function post(it, opts) {
  if (it.kind === "trip") return tripCard(it.report, opts.trip);
  if (it.kind === "comment") return commentPost(it, opts);
  return photosPost(it, opts);
}

// opts.loadFeed() -> Promise<{reports: [] | null (failed), comments: [], photos: [], threads: []}>
export async function renderFeed(mount, opts, strip = null) {
  mount.replaceChildren(el("p", { class: "meta", text: "Loading…" }));
  const { reports, comments, photos, threads } = await opts.loadFeed().catch(() => ({ reports: null, comments: [], photos: [], threads: [] }));
  if (strip && photos?.length) strip.replaceChildren(photoStrip(photos, opts) || "");
  const items = buildFeed({ reports, photos, comments, lakes: opts.status.lakes });
  if (!items.length) {
    mount.replaceChildren(el("p", { class: "meta", text: reports === null ? "Couldn't load. Try again later." : "No trip reports yet." }), reportNudge(opts));
    return;
  }
  const list = el("ol", { class: "trips feed-list" });
  let shown = 0;
  const more = el("button", { type: "button", class: "act small feed-more", text: "See more" });
  const page = () => {
    list.append(...items.slice(shown, shown + FEED_PAGE).map((it) => post(it, opts)));
    if (!shown) {
      if (threads?.length) list.insertBefore(forumCard(threads, opts), list.children[2] || null);
      list.insertBefore(reportNudge(opts), list.children[5] || null);
    }
    shown += FEED_PAGE;
    more.hidden = shown >= items.length;
  };
  more.addEventListener("click", page);
  page();
  const kids = [list, more];
  if (reports === null) kids.push(el("p", { class: "meta", text: "Couldn't load trip reports. Try again later." }));
  mount.replaceChildren(...kids);
}
