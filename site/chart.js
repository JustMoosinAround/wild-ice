// Last-month weather chart for the lake panel: two small panels sharing one x axis.
//   1. Temperature (°F): air low-high band, air mean, estimated water temperature.
//   2. Ice and snow (in): estimated ice thickness, daily snowfall.
// The data files are metric (°C, cm); the chart shows US units.
// Hover or tap shows every value for that day; a table holds the same numbers.

const NS = "http://www.w3.org/2000/svg";
const W = 340, H = 130, PAD = { l: 34, r: 8, t: 8, b: 20 };

function svg(tag, attrs = {}) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}

function niceStep(span) {
  const raw = span / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw);
}

function scaleY(lo, hi) {
  const step = niceStep(Math.max(hi - lo, 1));
  const min = Math.floor(lo / step) * step, max = Math.ceil(hi / step) * step;
  const y = (v) => PAD.t + (H - PAD.t - PAD.b) * (1 - (v - min) / (max - min));
  const ticks = [];
  for (let v = min; v <= max + 1e-9; v += step) ticks.push(Math.round(v * 10) / 10);
  return { y, ticks };
}

function fmtDay(iso) {
  const d = new Date(iso + "T12:00:00");
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function line(xs, ys, cls) {
  const d = xs.map((x, i) => (i ? "L" : "M") + x.toFixed(1) + "," + ys[i].toFixed(1)).join("");
  return svg("path", { d, class: cls });
}

// One panel: axes, gridlines, marks, crosshair. Returns the svg and a hover hook.
// The series in US units, one decimal: °C to °F, cm to inches.
const F = (c) => Math.round((c * 9 / 5 + 32) * 10) / 10;
const IN = (cm) => Math.round((cm / 2.54) * 10) / 10;
export function toUS(s) {
  const f = (k, fn) => (s[k] || []).map(fn);
  return { ...s, t_min: f("t_min", F), t_max: f("t_max", F), t_mean: f("t_mean", F), water_c: f("water_c", F),
    ice_cm: f("ice_cm", IN), snow_cm: f("snow_cm", IN) };
}
const FREEZING_F = 32;
// How close (screen px) a tap must land to a marker to open that marker's day.
const TAP_PX = 22;

// The day under px (svg units): the nearest marker's day if one lies within reach,
// else the nearest day. x(i) is the svg x of day i.
export function nearestDay(px, n, x, markerIdx = [], reach = 0) {
  let best = -1, bestD = Infinity;
  for (const i of markerIdx) { const d = Math.abs(x(i) - px); if (d <= reach && d < bestD) { best = i; bestD = d; } }
  if (best >= 0) return best;
  let near = 0, nearD = Infinity;
  for (let i = 0; i < n; i++) { const d = Math.abs(x(i) - px); if (d < nearD) { near = i; nearD = d; } }
  return near;
}

function panel(s, title, unit, lo, hi, draw, zeroLine) {
  const n = s.day.length;
  const x = (i) => PAD.l + (W - PAD.l - PAD.r) * (n === 1 ? 0.5 : i / (n - 1));
  const { y, ticks } = scaleY(lo, hi);
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "wx-svg", role: "img", "aria-label": title });
  for (const t of ticks) {
    root.append(svg("line", { x1: PAD.l, x2: W - PAD.r, y1: y(t), y2: y(t), class: "wx-grid" }));
    const lab = svg("text", { x: PAD.l - 4, y: y(t) + 3, class: "wx-tick", "text-anchor": "end" });
    lab.textContent = t + (t === ticks[ticks.length - 1] ? " " + unit : "");
    root.append(lab);
  }
  if (zeroLine) root.append(svg("line", { x1: PAD.l, x2: W - PAD.r, y1: y(FREEZING_F), y2: y(FREEZING_F), class: "wx-zero" }));
  for (const i of [0, Math.floor((n - 1) / 2), n - 1]) {
    const lab = svg("text", { x: x(i), y: H - 5, class: "wx-tick", "text-anchor": i === 0 ? "start" : i === n - 1 ? "end" : "middle" });
    lab.textContent = fmtDay(s.day[i]);
    root.append(lab);
  }
  draw(root, x, y);
  const hair = svg("line", { y1: PAD.t, y2: H - PAD.b, class: "wx-hair", visibility: "hidden" });
  root.append(hair);
  return { root, x, hair };
}

const range = (a) => [Math.min(...a), Math.max(...a)];

// Events to mark on the graph (snow is already the bars). Timeline from status.json.
const MARK = { "Cracks seen": "mk-crack", "Crack network seen": "mk-crack", "Below-freezing ice on image": "mk-ice", "Dark on image": "mk-dark", "Dark ice on image": "mk-dark", "White (snow) on image": "mk-white",
  "Grey on image": "mk-grey", "Open water on image": "mk-water" };
export function chartMarkers(timeline) {
  return (timeline || []).filter((e) => e.kind !== "snow").map((e) => ({
    day: e.day, text: e.text,
    cls: e.kind === "report" ? "mk-report" : e.kind === "image" ? (MARK[e.text] || "mk-grey") : "mk-reset",
  }));
}

export function renderWeatherChart(metric, mount, markers = []) {
  const s = toUS(metric);
  const n = s.day.length;
  if (!n) return;
  const idx = [...Array(n).keys()];

  const [tlo, thi] = range([...s.t_min, ...s.t_max, ...s.water_c, FREEZING_F]);
  const temp = panel(s, "Air and estimated water temperature, last " + n + " days", "°F", tlo, thi, (g, x, y) => {
    const band = idx.map((i) => x(i).toFixed(1) + "," + y(s.t_max[i]).toFixed(1))
      .concat(idx.slice().reverse().map((i) => x(i).toFixed(1) + "," + y(s.t_min[i]).toFixed(1)));
    g.append(svg("polygon", { points: band.join(" "), class: "wx-band" }));
    g.append(line(idx.map(x), s.t_mean.map(y), "wx-air"));
    g.append(line(idx.map(x), s.water_c.map(y), "wx-water"));
  }, true);

  const [, ihi] = range([...s.ice_cm, ...s.snow_cm, 2]);
  const ice = panel(s, "Estimated ice thickness and daily snowfall, last " + n + " days", "in", 0, ihi, (g, x, y) => {
    const bw = Math.max(2, (W - PAD.l - PAD.r) / n - 2);
    idx.forEach((i) => {
      if (s.snow_cm[i] <= 0) return;
      const top = y(s.snow_cm[i]), base = y(0);
      g.append(svg("rect", { x: x(i) - bw / 2, y: top, width: bw, height: Math.max(1, base - top), rx: 1.5, class: "wx-snow" }));
    });
    g.append(line(idx.map(x), s.ice_cm.map(y), "wx-ice"));
    for (const m of markers) {
      const i = s.day.indexOf(m.day);
      if (i < 0) continue;
      const mk = svg("circle", { cx: x(i), cy: PAD.t + 5, r: 5, class: "wx-mark " + m.cls });
      const t = svg("title", {});
      t.textContent = m.text;
      mk.append(t);
      g.append(mk);
    }
  }, false);

  const key = (cls, text) => {
    const k = document.createElement("span");
    k.className = "wx-key";
    const sw = document.createElement("i");
    sw.className = cls;
    k.append(sw, document.createTextNode(text));
    return k;
  };
  const legend1 = document.createElement("div");
  legend1.className = "wx-legend";
  legend1.append(key("k-air", "Air (mean)"), key("k-band", "Air low–high"), key("k-water", "Water (est.)"));
  const legend2 = document.createElement("div");
  legend2.className = "wx-legend";
  legend2.append(key("k-ice", "Ice (est.)"), key("k-snow", "Snowfall"));
  const seen = new Set(markers.filter((m) => s.day.includes(m.day)).map((m) => m.cls));
  const MK_TEXT = [["mk-crack", "Cracks seen"], ["mk-ice", "Below-freezing ice"], ["mk-dark", "Dark image"], ["mk-white", "Snow image"],
    ["mk-grey", "Grey image"], ["mk-water", "Open water image"], ["mk-report", "Report"], ["mk-reset", "Froze / refroze"]];
  for (const [cls, text] of MK_TEXT) if (seen.has(cls)) legend2.append(key("k-mark " + cls, text));

  const tip = document.createElement("div");
  tip.className = "wx-tip";
  tip.hidden = true;

  const wrap = document.createElement("div");
  wrap.className = "wx";
  wrap.append(legend1, temp.root, legend2, ice.root, tip);

  // Crosshair: snap to the nearest day on either panel; one readout for every series.
  // A mouse shows it while hovering. A tap (or click) pins it open, snapped to a marker
  // when one is close, until a tap outside the graph, the × or Escape (tester feedback,
  // Dec 2026: on a phone the box went away as soon as the finger lifted).
  const markerIdx = markers.map((m) => s.day.indexOf(m.day)).filter((i) => i >= 0);
  let pinned = false, wasPinned = false;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "wx-tip-close";
  close.setAttribute("aria-label", "Close");
  close.textContent = "×";
  const show = (evt, p) => {
    const box = p.root.getBoundingClientRect();
    const px = ((evt.clientX - box.left) / box.width) * W;
    const i = nearestDay(px, n, (j) => p.x(j), pinned ? markerIdx : [], (W / box.width) * TAP_PX);
    for (const q of [temp, ice]) {
      q.hair.setAttribute("x1", q.x(i)); q.hair.setAttribute("x2", q.x(i));
      q.hair.setAttribute("visibility", "visible");
    }
    tip.replaceChildren();
    const row = (label, value) => {
      const r = document.createElement("div");
      const b = document.createElement("b");
      b.textContent = value;
      r.append(b, document.createTextNode(" " + label));
      tip.append(r);
    };
    const head = document.createElement("div");
    head.className = "wx-tip-day";
    head.textContent = fmtDay(s.day[i]);
    tip.append(head);
    for (const m of markers) {
      if (m.day !== s.day[i]) continue;
      const r = document.createElement("div");
      r.className = "wx-tip-mark";
      const dot = document.createElement("i");
      dot.className = "k-mark " + m.cls;
      r.append(dot, document.createTextNode(m.text));
      tip.append(r);
    }
    row("air mean", s.t_mean[i] + " °F");
    row("air low / high", s.t_min[i] + " / " + s.t_max[i] + " °F");
    row("water (est.)", s.water_c[i] + " °F");
    row("ice (est.)", s.ice_cm[i] + " in");
    row("snowfall", s.snow_cm[i] + " in");
    if (pinned) tip.append(close);
    tip.classList.toggle("pinned", pinned);
    // Over the graph that was touched, on the side away from the day, so it never hides that day's marker.
    tip.style.top = p.root.offsetTop + "px";
    const right = i < n / 2;
    tip.style.right = right ? "0" : "auto";
    tip.style.left = right ? "auto" : "0";
    tip.hidden = false;
  };
  const hide = () => {
    pinned = false;
    tip.hidden = true;
    for (const q of [temp, ice]) q.hair.setAttribute("visibility", "hidden");
  };
  close.addEventListener("click", (e) => { e.stopPropagation(); hide(); });
  for (const p of [temp, ice]) {
    // Mouse: follow the pointer until a click pins it. Finger or pen: follow a slide along the graph.
    p.root.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" ? !pinned : e.buttons) show(e, p); });
    p.root.addEventListener("pointerdown", (e) => { wasPinned = pinned; pinned = true; show(e, p); });
    // The touch turned out to be a page scroll, not a tap: don't leave a box open for it.
    p.root.addEventListener("pointercancel", () => { if (!wasPinned) hide(); });
    p.root.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !pinned) hide(); });
  }
  // A tap anywhere off the graph closes a pinned box; the listener goes once the graph is gone.
  const outside = (e) => {
    if (!wrap.isConnected) { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", onKey); return; }
    if (pinned && !temp.root.contains(e.target) && !ice.root.contains(e.target) && !tip.contains(e.target)) hide();
  };
  const onKey = (e) => { if (e.key === "Escape" && pinned) hide(); };
  document.addEventListener("pointerdown", outside);
  document.addEventListener("keydown", onKey);

  // Same numbers as a table, for reading without hovering.
  const det = document.createElement("details");
  const sum = document.createElement("summary");
  sum.textContent = "Show numbers";
  const table = document.createElement("table");
  table.className = "wx-table";
  const cols = [["Day", null], ["Air low", "t_min"], ["Air high", "t_max"], ["Air mean", "t_mean"],
    ["Water", "water_c"], ["Ice in", "ice_cm"], ["Snow in", "snow_cm"]];
  const tr = document.createElement("tr");
  for (const [label] of cols) { const th = document.createElement("th"); th.textContent = label; tr.append(th); }
  table.append(tr);
  for (const i of idx.slice().reverse()) {
    const r = document.createElement("tr");
    for (const [, k] of cols) {
      const td = document.createElement("td");
      td.textContent = k ? s[k][i] : fmtDay(s.day[i]);
      r.append(td);
    }
    table.append(r);
  }
  det.append(sum, table);
  wrap.append(det);
  mount.replaceChildren(wrap);
}
