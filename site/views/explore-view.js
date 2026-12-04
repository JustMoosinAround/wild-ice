// Explore (home): rows of lakes and photos worth a look, AllTrails-style.
import { badges, bigIce, comingIn, evidenceLine, inLakes, outlinePath, sortLakes } from "../explore.js";
import { POPULAR } from "../popular.js";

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
      sub ? el("span", { class: "card-sub", text: sub }) : null)));
}

function row(title, items, opts, subOf, more) {
  if (!items.length) return null;
  return el("section", { class: "home-row row-" + title.toLowerCase().replace(/[^a-z]+/g, "-") },
    el("div", { class: "row-head" }, el("h2", { text: title }), more || null),
    el("ol", { class: "rail" }, ...items.map((d) => lakeCard(d, opts, subOf(d)))));
}

// opts: {status, props, ctx: {runDate, skated}, openLake(id), photoUrl(d), styleOf(label),
//        geometry(id), here(), locate(done), saved: string[], renderTrips(mount, limit), openTrips(),
//        onSeason(label), onMap()}
export function renderExplore(mount, opts) {
  const { status, props, ctx } = opts;
  const lakes = status.lakes;
  const acres = (d) => (props[d.id]?.area_acres ? Math.round(props[d.id].area_acres).toLocaleString("en-US") + " ac" : "");
  // What we last saw and when (satellite or a skater), then the size.
  const ac = (d) => [evidenceLine(d, ctx.runDate).text, acres(d)].filter(Boolean).join(" · ");
  const kids = [];

  const inList = sortLakes(inLakes(lakes), "just_in", props, ctx);
  // Wide screens: the two short rows side by side, so the space gets used.
  const pair = el("div", { class: "home-pair" },
    row("In now", inList, opts, (d) => [badges(d, props, ctx)[0], evidenceLine(d, ctx.runDate).text].filter(Boolean).join(" · "),
      el("button", { type: "button", class: "linkish", text: "Map", onclick: opts.onMap })),
    row("Coming in", comingIn(lakes), opts, (d) => [evidenceLine(d, ctx.runDate).text, d.thickness_cm ? `~${Math.round(d.thickness_cm)} cm` : ""].filter(Boolean).join(" · ")));
  kids.push(pair);
  kids.push(row("Popular places", POPULAR.filter((id) => id && lakes[id] && !lakes[id].hidden).map((id) => ({ id, ...lakes[id] })), opts, ac));

  const trips = el("div", { class: "trips-box" });
  kids.push(el("section", { class: "home-row" }, el("div", { class: "row-head" }, el("h2", { text: "Trip reports" }),
    el("button", { type: "button", class: "linkish", text: "See all", onclick: opts.openTrips })), trips));
  opts.renderTrips(trips, 3);

  // Latest skater photos across lakes: filled in when they load.
  const pics = el("ol", { class: "rail photo-rail" });
  const picRow = el("section", { class: "home-row", hidden: true }, el("div", { class: "row-head" }, el("h2", { text: "Latest photos" })), pics);
  kids.push(picRow);
  opts.loadPhotos().then((list) => {
    const per = {};
    const known = (list || []).filter((p) => lakes[p.lake_id] && (per[p.lake_id] = (per[p.lake_id] || 0) + 1) <= 2); // mix lakes
    if (!known.length) return;
    for (const p of known) {
      const img = el("img", { class: "card-photo", src: opts.photoSrc(p.public_id), alt: "", loading: "lazy" });
      pics.append(el("li", {}, el("button", { type: "button", class: "card", onclick: () => opts.openLake(p.lake_id) }, img,
        el("span", { class: "card-body" }, el("b", { class: "card-name", text: lakes[p.lake_id].name }),
          el("span", { class: "card-sub", text: `${p.credit || "A skater"} · ${opts.photoDay(p.created_at)}` })))));
    }
    picRow.hidden = false;
  }).catch(() => {});

  const saved = (opts.saved || []).filter((id) => lakes[id]).map((id) => ({ id, ...lakes[id] }));
  kids.push(row("Your lakes", saved, opts, ac));
  kids.push(row("Big ice to watch", bigIce(lakes, props), opts, ac));
  // Every other section on a lighter band, so sections read as separate blocks.
  kids.filter(Boolean).forEach((k, i) => k.classList.toggle("band", i % 2 === 1));
  mount.replaceChildren(...kids.filter(Boolean));
}
