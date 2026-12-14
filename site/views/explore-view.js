// Explore (home): today's ice on top (lakes in, lakes coming in, a nudge to report),
// then one Latest feed of trip reports, photos and forecast posts.
import { FEED_PAGE, buildFeed } from "../feed.js";
import { tripCard } from "./trips-view.js";
import { comingIn, evidenceLine, inLakes, isJustIn, outlinePath, shortDate, snowComing, sortLakes, todayCounts } from "../explore.js";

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

function dot(st) {
  return el("i", { class: "dot", style: `background:${st.fill};border-color:${st.line}` });
}

// opts: {status, props, ctx: {runDate, skated}, openLake(id), photoUrl(d), styleOf(label),
//        geometry(id), bestAvailable(d), onMap(), onReport(),
//        loadFeed(), trip: tripCard opts, photoSrc(id)}
export function renderExplore(mount, opts) {
  const { status, props, ctx } = opts;
  const lakes = status.lakes;
  const acres = (d) => (props[d.id]?.area_acres ? Math.round(props[d.id].area_acres).toLocaleString("en-US") + " ac" : "");
  const counts = todayCounts(lakes);
  const kids = [];

  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "America/Anchorage" });
  kids.push(el("section", { class: "today" },
    el("h1", { text: today }),
    el("p", { class: "today-what", text: "Where the ice looks skateable in Southcentral Alaska, forecast from satellite and weather and checked by skaters." }),
    el("div", { class: "today-pills" },
      el("span", { class: "pill" }, dot(opts.styleOf("likely_black_ice")), `${counts.in} ${counts.in === 1 ? "lake" : "lakes"} in`),
      counts.coming ? el("span", { class: "pill" }, dot(opts.styleOf("freezing")), `${counts.coming} coming in`) : null,
      status.run_date ? el("span", { class: "pill quiet", text: `Forecast ${shortDate(status.run_date)}` }) : null)));

  const inList = sortLakes(inLakes(lakes), "just_in", props, ctx);
  const snow = (d) => snowComing(d, status.snow_warn_cm);
  const snowLine = (d) => (snow(d) ? [el("br"), el("span", { class: "snow-warn", text: "❄ " + snow(d) })] : []);
  const sub = (d) => el("span", { class: "card-sub" },
    isJustIn(d, ctx.runDate) ? el("span", { class: "new", text: "Just in · no one's been yet" }) : evidenceLine(d, ctx.runDate).text,
    acres(d) ? el("br") : null, acres(d), ...snowLine(d));
  const inNow = section("In now", "sec-in", el("button", { type: "button", class: "linkish", text: "Map", onclick: opts.onMap }),
    inList.length ? el("ol", { class: "in-grid" }, ...inList.map((d) => lakeCard(d, opts, sub(d))))
      : el("p", { class: "meta", text: "Nothing looks in today." }));

  const soon = comingIn(lakes, 5);
  const coming = soon.length ? section("Coming in", "sec-coming", null,
    el("ol", { class: "coming-list" }, ...soon.map((d) => el("li", {}, el("button", { type: "button", onclick: () => opts.openLake(d.id) },
      outlineArt(opts.geometry(d.id), opts.styleOf(d.label)),
      el("span", { class: "coming-name" }, el("b", { text: d.name }), el("span", { class: "card-sub" }, evidenceLine(d, ctx.runDate).text, ...snowLine(d))),
      d.thickness_cm ? el("span", { class: "cm", text: `~${Math.round(d.thickness_cm)} cm` }) : null))))) : null;

  // Nothing in: what's coming in is the news, so it goes first.
  kids.push(...(inList.length ? [inNow, coming] : [coming, inNow]));

  kids.push(el("div", { class: "report-prompt" },
    el("p", {}, el("b", { text: "Been out on the ice?" }),
      "A quick report, photo or GPS track tells everyone what it's really like and makes the forecast better."),
    el("button", { type: "button", class: "act on", text: "Report a trip", onclick: opts.onReport })));

  const feed = el("div", { class: "feed" });
  kids.push(section("Latest", "sec-latest", null, feed));
  mount.replaceChildren(...kids.filter(Boolean));
  if (opts.loadFeed) renderFeed(feed, opts);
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

// The forecast says a lake came in. Until someone reports, say it's only the forecast.
function forecastPost(it, opts) {
  const d = opts.status.lakes[it.lake_id];
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", PULSE); path.setAttribute("fill", "none"); path.setAttribute("stroke", "currentColor"); path.setAttribute("stroke-width", "2");
  svg.append(path);
  const words = [it.thickness_cm != null ? `Est. ${Math.round(it.thickness_cm)} cm thick.` : "",
    it.unreported ? "No one has reported since, so this is the forecast's best guess." : ""].filter(Boolean).join(" ");
  return el("li", { class: "trip post forecast" },
    el("div", { class: "trip-head" }, el("span", { class: "forecast-mark" }, svg),
      el("span", { class: "trip-who" },
        el("span", {}, lakeLink(it.lake_id, opts), " looks skateable"),
        el("span", { class: "meta", text: `Forecast · ${shortDate(it.day)}` }))),
    words ? el("div", { class: "forecast-box" }, outlineArt(opts.geometry(it.lake_id), opts.styleOf(d.label)), el("span", { text: words })) : null,
    it.unreported ? el("button", { type: "button", class: "linkish", text: "Skated it? Be the first to report", onclick: () => opts.openLake(it.lake_id) }) : null);
}

function post(it, opts) {
  if (it.kind === "trip") return tripCard(it.report, opts.trip);
  if (it.kind === "photos") return photosPost(it, opts);
  return forecastPost(it, opts);
}

// opts.loadFeed() -> Promise<{reports: [] | null (failed), photos: []}>
export async function renderFeed(mount, opts) {
  mount.replaceChildren(el("p", { class: "meta", text: "Loading…" }));
  const { reports, photos } = await opts.loadFeed().catch(() => ({ reports: null, photos: [] }));
  const items = buildFeed({ reports, photos, lakes: opts.status.lakes, runDate: opts.status.run_date });
  if (!items.length) {
    mount.replaceChildren(el("p", { class: "meta", text: reports === null ? "Couldn't load. Try again later." : "No trip reports yet." }));
    return;
  }
  const list = el("ol", { class: "trips feed-list" });
  let shown = 0;
  const more = el("button", { type: "button", class: "act small feed-more", text: "See more" });
  const page = () => {
    list.append(...items.slice(shown, shown + FEED_PAGE).map((it) => post(it, opts)));
    shown += FEED_PAGE;
    more.hidden = shown >= items.length;
  };
  more.addEventListener("click", page);
  page();
  const kids = [list, more];
  if (reports === null) kids.push(el("p", { class: "meta", text: "Couldn't load trip reports. Try again later." }));
  mount.replaceChildren(...kids);
}
