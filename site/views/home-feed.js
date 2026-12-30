// Home feed, beside the map (docs/superpowers/specs/2026-12-17-map-feed-home-design.md):
// a post box, "Posts in this area" (or one lake's posts, like a subreddit), Hot · New,
// the lakes in now within view, then posts, with the forum card and a report nudge mixed in.
import { FEED_PAGE, buildFeed, dayInAlaska, inArea, lakeIdOf, sortFeed, targetOf } from "../feed.js";
import { evidenceLine, inLakes, isJustIn, shortDate, snowComing, sortLakes } from "../explore.js";
import { el, forumCard, lakeCard, post, reportNudge } from "./explore-view.js";

const IN_ROW = 10;

// opts: the post renderers' opts (status, props, ctx, styleOf, geometry, photoUrl, photoSrc,
// bestAvailable, trip, openLake, openThread, openForum, onReport) plus
// loadFeed() -> Promise<{reports, comments, photos, threads, replies}>, pointOf(lakeId) -> [lon, lat] | null,
// onZoomOut(), onFollow(id), isFollowed(id), onFocusPost(lakeId | null), pickLake(id),
// replies: {list(target), post(target, text), hide(id)} (optional), canReply, canHide (owner).
export function renderHome(mount, opts) {
  const { status, props, ctx } = opts;
  const state = { area: null, lake: null, mode: "hot", items: null, replies: {}, threads: [], failed: false };
  const head = el("div", { class: "home-head" });
  const inRow = el("div", { class: "home-in" });
  const list = el("ol", { class: "trips feed-list" });
  const more = el("button", { type: "button", class: "act small feed-more", text: "See more" });
  const empty = el("div", { class: "home-empty" });
  // The count comes first so the phone sheet's peek shows "Posts in this area · N".
  mount.replaceChildren(head,
    el("button", { type: "button", class: "post-box", onclick: opts.onReport },
      el("span", { text: "What's the ice like at…?" }), el("b", { text: "Post" })),
    inRow, list, empty, more);

  const postOpts = { ...opts, openLake: (id) => opts.pickLake(id),
    trip: { ...opts.trip, openLake: (id) => opts.pickLake(id) } };
  const acres = (d) => (props[d.id]?.area_acres ? Math.round(props[d.id].area_acres).toLocaleString("en-US") + " ac" : "");
  const sub = (d) => {
    const snow = snowComing(d, status.snow_warn_cm);
    return el("span", { class: "card-sub" },
      isJustIn(d, ctx.runDate) ? el("span", { class: "new", text: "Just in · no one's been yet" }) : evidenceLine(d, ctx.runDate).text,
      acres(d) ? el("span", { class: "sr-only", text: " · " }) : null, acres(d) ? el("br") : null, acres(d),
      snow ? el("span", { class: "sr-only", text: " · " }) : null, snow ? el("br") : null, snow ? el("span", { class: "snow-warn", text: "❄ " + snow }) : null);
  };
  const inView = (id) => {
    if (state.lake) return id === state.lake;
    if (!state.area) return true;
    const p = opts.pointOf(id);
    const a = state.area;
    return !!p && p[0] >= a.west && p[0] <= a.east && p[1] >= a.south && p[1] <= a.north;
  };

  function drawHead(n) {
    if (state.lake) {
      const d = status.lakes[state.lake] || {};
      const st = opts.styleOf(d.label);
      const followed = opts.isFollowed(state.lake);
      head.replaceChildren(
        el("div", { class: "lake-head" },
          el("button", { type: "button", class: "linkish lake-head-name", text: d.name || "This lake", onclick: () => opts.openLake(state.lake) }),
          el("span", { class: "dot-chip" }, el("i", { style: `background:${st.fill};border-color:${st.line}` }), st.text),
          el("button", { type: "button", class: "act small follow" + (followed ? " on" : ""), "aria-pressed": String(followed),
            text: followed ? "♥ Following" : "♡ Follow", onclick: async () => { await opts.onFollow(state.lake); drawHead(n); } })),
        el("div", { class: "row-head" }, el("span", { class: "meta", text: `${n} ${n === 1 ? "post" : "posts"}` }),
          el("button", { type: "button", class: "linkish", text: "Back to this area", onclick: () => api.setLake(null) })),
        ...(d.no_skating ? [el("p", { class: "warn", text: d.no_skating })] : []),
        sortToggle());
    } else {
      head.replaceChildren(el("div", { class: "row-head" }, el("h2", { text: `Posts in this area · ${n}` })), sortToggle());
    }
  }

  function sortToggle() {
    return el("div", { class: "sort-toggle", role: "group", "aria-label": "Sort posts" },
      ...[["hot", "Hot"], ["new", "New"]].map(([m, label]) => el("button", { type: "button", class: "chip-btn" + (state.mode === m ? " on" : ""),
        "aria-pressed": String(state.mode === m), text: label, onclick: () => { state.mode = m; draw(); } })));
  }

  function drawInRow() {
    const lakes = sortLakes(inLakes(status.lakes).filter((d) => inView(d.id)), "just_in", props, ctx).slice(0, IN_ROW);
    inRow.replaceChildren(...(lakes.length ? [el("h3", { class: "home-sub", text: "In now" }),
      el("ol", { class: "in-grid in-row" }, ...lakes.map((d) => lakeCard(d, opts, sub(d))))] : []));
  }

  let lastSig = null;
  const sigOf = () => {
    const vis = !state.items ? "loading" : (state.lake ? state.items.filter((it) => lakeIdOf(it) === state.lake)
      : state.area ? inArea(state.items, state.area, opts.pointOf) : state.items).map(lakeIdOf).join();
    const row = inLakes(status.lakes).filter((d) => inView(d.id)).map((d) => d.id).join();
    return `${state.mode}|${state.lake}|${vis}|${row}`;
  };

  // Redraw only when what's shown changes, so small pans don't jump the scroll.
  function draw(force = true) {
    const sig = sigOf();
    if (!force && sig === lastSig) return;
    lastSig = sig;
    drawInRow();
    if (!state.items) { drawHead(0); list.replaceChildren(el("li", { class: "meta", text: "Loading…" })); more.hidden = true; empty.replaceChildren(); return; }
    const visible = state.lake ? state.items.filter((it) => lakeIdOf(it) === state.lake)
      : state.area ? inArea(state.items, state.area, opts.pointOf) : state.items;
    const sorted = sortFeed(visible, state.mode, state.replies, Date.now());
    drawHead(sorted.length);
    list.replaceChildren();
    empty.replaceChildren(...(sorted.length ? [] : state.failed ? [el("p", { class: "meta", text: "Couldn't load posts. Try again later." })]
      : state.lake ? [el("p", { class: "meta", text: "No posts about this lake yet." }),
        ...(status.lakes[state.lake]?.no_skating ? [] : [reportNudge(opts)])] : [
        el("p", { class: "meta", text: "Nothing posted here yet. Zoom out to see more." }),
        el("button", { type: "button", class: "act small", text: "Zoom out", onclick: () => opts.onZoomOut() }),
        reportNudge(opts)]));
    let shown = 0;
    const page = () => {
      list.append(...sorted.slice(shown, shown + FEED_PAGE).map((it) => {
        const li = post(it, postOpts);
        li.dataset.lake = lakeIdOf(it);
        if (opts.replies) li.append(replyBlock(it, state.replies, opts));
        li.addEventListener("mouseenter", () => opts.onFocusPost(li.dataset.lake));
        li.addEventListener("mouseleave", () => opts.onFocusPost(null));
        watch(li);
        return li;
      }));
      if (!shown && sorted.length) {
        if (state.threads.length && !state.lake) list.insertBefore(forumCard(state.threads, opts), list.children[2] || null);
        list.insertBefore(reportNudge(opts), list.children[5] || null);
      }
      shown += FEED_PAGE;
      more.hidden = shown >= sorted.length;
    };
    more.onclick = page;
    page();
  }

  // Phone: the post nearest the middle of the sheet lights up its lake on the map.
  const seen = new Map();
  const io = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
    for (const e of entries) seen.set(e.target, e.isIntersecting);
    if (!matchMedia("(max-width: 899px)").matches) return;
    const on = [...seen].filter(([li, v]) => v && li.isConnected).map(([li]) => li);
    if (!on.length) return;
    const mid = mount.getBoundingClientRect().top + mount.clientHeight / 2;
    const best = on.reduce((a, b) => (Math.abs(b.getBoundingClientRect().top - mid) < Math.abs(a.getBoundingClientRect().top - mid) ? b : a));
    opts.onFocusPost(best.dataset.lake);
  }, { root: mount, threshold: [0, 0.5, 1] }) : null;
  function watch(li) { if (io) io.observe(li); }

  const api = {
    setArea(bounds) { state.area = bounds; if (!state.lake) draw(false); },
    setLake(id) { state.lake = id; mount.scrollTop = 0; draw(); },
    focus(lakeId) { for (const li of list.children) li.classList.toggle("post-hot", !!lakeId && li.dataset.lake === lakeId); },
    get lake() { return state.lake; },
  };

  draw();
  opts.loadFeed().catch(() => null).then((d) => {
    state.failed = !d || d.reports === null;
    state.items = d ? buildFeed({ reports: d.reports, photos: d.photos, comments: d.comments, lakes: status.lakes }) : [];
    state.replies = d?.replies || {};
    state.threads = d?.threads || [];
    draw();
  });
  return api;
}

// Under a post: the first two replies, "View all N replies", then a reply box for members
// or a way to join. A sent reply shows at once; no one gets notified.
function replyBlock(it, summary, opts) {
  const target = targetOf(it);
  const s = summary[target] || { count: 0, first: [] };
  const item = (r) => {
    const li = el("li", { class: "reply-item" }, opts.trip.avatar({ name: r.name, avatar: r.avatar }),
      el("div", { class: "reply-bubble" }, el("b", { text: r.name || "A skater" }), el("span", { text: " " + r.text }),
        el("span", { class: "meta", text: shortDate(dayInAlaska(r.created_at)) })));
    if (opts.canHide) li.append(el("button", { type: "button", class: "owner-btn", text: "Delete", onclick: async () => {
      if (confirm("Delete this reply?") && await opts.replies.hide(r.id)) li.remove();
    } }));
    return li;
  };
  const list = el("ol", { class: "reply-list" }, ...s.first.map(item));
  const all = s.count > s.first.length ? el("button", { type: "button", class: "linkish reply-all", text: `View all ${s.count} replies` }) : null;
  if (all) all.addEventListener("click", async () => {
    all.textContent = "Loading…";
    const got = await opts.replies.list(target);
    if (got) { list.replaceChildren(...got.map(item)); all.remove(); } else all.textContent = "Couldn't load. Try again";
  });
  let form;
  if (opts.canReply) {
    const input = el("input", { type: "text", maxlength: "500", placeholder: "Write a reply…", "aria-label": "Write a reply", enterkeyhint: "send" });
    const send = el("button", { type: "submit", class: "act small", text: "Send" });
    const err = el("p", { class: "warn", hidden: true });
    form = el("form", { class: "reply-form-line" }, input, send, err);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      send.disabled = true; err.hidden = true;
      const r = await opts.replies.post(target, text);
      send.disabled = false;
      if (r.reply) { list.append(item(r.reply)); input.value = ""; s.count++; }
      else { err.textContent = r.error; err.hidden = false; }
    });
  } else {
    form = el("a", { class: "linkish reply-join", href: "#join", text: "Join to reply" });
  }
  return el("div", { class: "replies" }, list, all, form);
}
