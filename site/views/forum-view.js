// Forum, Mountain Project style: an index of sections, topic lists, topic pages with
// numbered posts (author, join date, post count), quotes, upvotes, flags; topics can be
// tied to a lake. Text only; links become nofollow links.

export const CATS = [
  ["conditions", "Conditions & Safety", "What the ice is doing, close calls, rescue and safety talk."],
  ["gear", "Gear Discussion", "Skates, poles, picks, throw ropes, packs: what works on wild ice."],
  ["trips", "Trip Planning & Partners", "Plans, shuttles, and finding people to skate with."],
  ["spots", "Places & Destinations", "Lakes, rivers and marshes: access, parking, where it's good."],
  ["forsale", "For Sale / Free / Want to Buy", "Gear swaps. Say where you are and a price."],
  ["general", "General", "Everything else about skating wild ice."],
  ["help", "Wild Ice News & Help", "Questions and ideas about the app."],
];
const SORTS = [["active", "Latest"], ["new", "Newest"], ["top", "Top"]];
const catName = (c) => (CATS.find(([v]) => v === c) || [c, c])[1];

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

// "3h", "2d", "Mar 4" — short and relative.
export function ago(iso, now = Date.now()) {
  if (!iso) return "";
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric",
    ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) });
}

// "2026-03" -> "Mar 2026"
export function joinedText(ym) {
  if (!/^\d{4}-\d{2}$/.test(ym || "")) return "";
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

// Quote a post for a reply: "> " before each line, with who said it.
export function quoteOf(author, body) {
  const lines = String(body).split("\n").filter((l) => !/^>/.test(l)).join("\n").trim().split("\n");
  return `> ${author || "A skater"} wrote:\n` + lines.map((l) => `> ${l}`).join("\n") + "\n\n";
}

function linkified(line) {
  const out = [];
  let last = 0;
  for (const m of line.matchAll(/https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"]/g)) {
    out.push(document.createTextNode(line.slice(last, m.index)));
    out.push(el("a", { href: m[0], target: "_blank", rel: "nofollow noopener ugc", text: m[0].replace(/^https?:\/\//, "") }));
    last = m.index + m[0].length;
  }
  out.push(document.createTextNode(line.slice(last)));
  return out;
}

// Plain text with paragraphs, "> " quote blocks and clickable links.
export function richText(text) {
  const box = el("div", { class: "post-body" });
  for (const para of String(text).split(/\n{2,}/)) {
    const lines = para.split("\n");
    const quoted = lines.every((l) => /^>/.test(l));
    const p = el(quoted ? "blockquote" : "p");
    lines.forEach((line, i) => {
      if (i) p.append(el("br"));
      p.append(...linkified(quoted ? line.replace(/^>\s?/, "") : line));
    });
    box.append(p);
  }
  return box;
}

function voteBtn(item, opts) {
  const b = el("button", { type: "button", class: "vote" + (item.voted ? " on" : ""), "aria-pressed": String(!!item.voted),
    title: opts.member ? "Upvote" : "Join to vote", "aria-label": `Upvote (${item.votes || 0})`, text: `▲ ${item.votes || 0}` });
  b.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (!opts.member) { opts.join(); return; }
    const r = await opts.vote(item.id);
    if (!r) return;
    item.votes = r.votes; item.voted = r.voted;
    b.textContent = `▲ ${r.votes}`;
    b.classList.toggle("on", r.voted);
    b.setAttribute("aria-pressed", String(r.voted));
  });
  return b;
}

function crumbs(...parts) {
  const nav = el("nav", { class: "crumbs", "aria-label": "Breadcrumb" });
  parts.forEach(([text, onclick], i) => {
    if (i) nav.append(el("span", { class: "sep", "aria-hidden": "true", text: "›" }));
    nav.append(onclick ? el("button", { type: "button", class: "linkish", text, onclick }) : el("span", { text }));
  });
  return nav;
}

function topicRow(t, opts) {
  return el("li", { class: "topic" + (t.pinned ? " pinned" : "") },
    el("button", { type: "button", class: "topic-main", onclick: () => opts.open(t.id) },
      el("span", { class: "topic-title" }, t.pinned ? el("span", { class: "tag pin", text: "Sticky" }) : null,
        el("b", { text: t.title })),
      el("span", { class: "meta topic-by" }, `${t.author || "A skater"} · ${ago(t.created_at)}`,
        t.lake_id && opts.lakeName(t.lake_id) ? el("span", { class: "tag lake", text: opts.lakeName(t.lake_id) }) : null,
        opts.showCat ? el("span", { class: "tag", text: catName(t.cat) }) : null)),
    el("span", { class: "topic-stat" }, el("b", { text: String(t.replies) }), el("span", { class: "meta", text: t.replies === 1 ? "reply" : "replies" })),
    el("span", { class: "topic-last meta" }, t.replies ? `${t.last_by || "Someone"}` : "", el("br"), ago(t.last_at)));
}

async function topicList(list, more, load) {
  let page = 0;
  const fill = async () => {
    const r = await load(page).catch(() => null);
    if (page === 0) list.replaceChildren();
    if (!r) { list.append(el("li", { class: "meta", text: "Couldn't load. Try again later." })); return; }
    if (!r.threads.length && page === 0) list.append(el("li", { class: "forum-empty meta", text: "No topics yet." }));
    for (const t of r.threads) list.append(r.row(t));
    more.hidden = !r.more;
  };
  more.onclick = () => { page++; fill(); };
  await fill();
}

function searchBox(opts) {
  const input = el("input", { type: "search", placeholder: "Search the forum", "aria-label": "Search the forum",
    value: opts.state.q || "", enterkeyhint: "search" });
  return el("form", { class: "forum-search", role: "search", onsubmit: (e) => {
    e.preventDefault(); opts.state.q = input.value.trim(); opts.state.cat = null; opts.rerender();
  } }, input);
}

// The forum page: the index of sections, one section's topics, or search results.
// opts: {state: {cat, sort, q}, sections(), load({cat, sort, q, page}), open(id), member, join(),
//        compose(cat), vote(id), lakeName(id), rerender()}
export async function renderForum(mount, opts) {
  const st = opts.state;
  const newBtn = el("button", { type: "button", class: "act on forum-new", text: "New topic",
    onclick: () => (opts.member ? opts.compose(st.cat) : opts.join()) });
  const home = () => { st.cat = null; st.q = ""; opts.rerender(); };
  const wrap = el("div", { class: "forum" });
  mount.replaceChildren(wrap);

  if (!st.cat && !st.q) {
    // index: every section, its counts and newest topic
    const rows = el("ol", { class: "sections" }, el("li", { class: "meta", text: "Loading…" }));
    wrap.append(el("div", { class: "forum-head" }, el("h2", { text: "Forum" }), newBtn), searchBox(opts), rows);
    const r = await opts.sections().catch(() => null);
    rows.replaceChildren();
    if (!r) { rows.append(el("li", { class: "meta", text: "Couldn't load. Try again later." })); return; }
    const count = Object.fromEntries(r.sections.map((s) => [s.cat, s]));
    for (const [cat, name, desc] of CATS) {
      const s = count[cat] || { topics: 0, posts: 0 };
      rows.append(el("li", { class: "section" },
        el("button", { type: "button", class: "section-main", onclick: () => { st.cat = cat; opts.rerender(); } },
          el("b", { class: "section-name", text: name }), el("span", { class: "meta", text: desc })),
        el("span", { class: "section-stats meta" }, `${s.topics} ${s.topics === 1 ? "topic" : "topics"} · ${s.posts} ${s.posts === 1 ? "post" : "posts"}`),
        s.latest ? el("button", { type: "button", class: "linkish section-latest", onclick: () => opts.open(s.latest.id) },
          el("span", { text: s.latest.title }), el("span", { class: "meta", text: " · " + ago(s.last_at) })) : el("span", { class: "meta section-latest", text: "No topics yet" })));
    }
    return;
  }

  const title = st.q ? `Search: "${st.q}"` : catName(st.cat);
  const sorts = el("div", { class: "forum-sorts" }, ...SORTS.map(([v, t]) => el("button", { type: "button",
    class: "linkish" + (st.sort === v ? " on" : ""), text: t, onclick: () => { st.sort = v; opts.rerender(); } })));
  const head = el("div", { class: "topic-head meta", "aria-hidden": "true" }, el("span", { text: "Topic" }), el("span", { text: "Replies" }), el("span", { text: "Last post" }));
  const list = el("ol", { class: "topics" }, el("li", { class: "meta", text: "Loading…" }));
  const more = el("button", { type: "button", class: "act forum-more", hidden: true, text: "More topics" });
  wrap.append(crumbs(["Forum", home], [title]),
    el("div", { class: "forum-head" }, el("h2", { text: title }), newBtn),
    st.cat ? el("p", { class: "meta", text: (CATS.find(([v]) => v === st.cat) || [])[2] || "" }) : null,
    searchBox(opts), sorts, head, list, more);
  await topicList(list, more, async (page) => {
    const r = await opts.load({ cat: st.cat, sort: st.sort, q: st.q, page });
    return r && { ...r, row: (t) => topicRow(t, { ...opts, showCat: !!st.q }) };
  });
}

// Related topics on a lake page, with "New topic about this lake".
export async function renderLakeTopics(mount, lakeId, opts) {
  const list = el("ol", { class: "topics compact" });
  const more = el("button", { type: "button", class: "act forum-more", hidden: true, text: "More topics" });
  mount.replaceChildren(el("div", { class: "row-head" }, el("h4", { text: "Forum" }),
    el("button", { type: "button", class: "linkish", text: "New topic",
      onclick: () => (opts.member ? opts.compose("conditions", lakeId) : opts.join()) })), list, more);
  await topicList(list, more, async (page) => {
    const r = await opts.load({ lake: lakeId, sort: "active", page });
    return r && { ...r, row: (t) => topicRow(t, { ...opts, showCat: true }) };
  });
}

function authorBlock(p, opts) {
  const name = p.who ? el("a", { class: "skater-link", href: "#skater=" + p.who, text: p.author || "A skater" })
    : el("b", { text: p.author || "A skater" });
  return el("div", { class: "author" }, opts.avatar(p, 40),
    el("div", { class: "author-text" }, el("span", {}, name, p.is_owner ? el("span", { class: "tag pin", text: "Wild Ice" }) : null),
      el("span", { class: "meta", text: [p.joined ? `Joined ${joinedText(p.joined)}` : "", `${p.posts || 0} ${p.posts === 1 ? "post" : "posts"}`].filter(Boolean).join(" · ") })));
}

// The topic page. opts adds: get(id), reply(id, body), flag(id, reason), owner, mod(id, action),
// hidePost(id), back(), openLake(id)
export async function renderThread(mount, id, opts) {
  mount.replaceChildren(el("p", { class: "meta", text: "Loading…" }));
  const r = await opts.get(id).catch(() => null);
  if (!r) { mount.replaceChildren(el("p", { class: "meta", text: "This topic isn't there any more." })); return; }
  const { thread: t, replies } = r;
  const box = el("textarea", { class: "story-in", rows: "5", maxlength: "5000", placeholder: "Write a reply", "aria-label": "Reply" });
  const quote = (p) => {
    if (!opts.member) { opts.join(); return; }
    box.value = quoteOf(p.author, p.body) + box.value;
    box.focus(); box.setSelectionRange(box.value.length, box.value.length);
    box.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  const post = (p, n) => {
    const flagBtn = el("button", { type: "button", class: "linkish post-act", text: "Flag", onclick: async () => {
      if (!opts.member) { opts.join(); return; }
      const why = prompt("What's wrong with this post? (spam, rude, unsafe advice…)");
      if (why === null) return;
      await opts.flag(p.id, why);
      flagBtn.textContent = "Flagged"; flagBtn.disabled = true;
    } });
    const li = el("li", { class: "post", id: "p-" + p.id },
      el("div", { class: "post-side" }, authorBlock(p, opts)),
      el("div", { class: "post-main" },
        el("div", { class: "post-top meta" }, el("a", { href: `#forum=${id}`, class: "post-n", text: `#${n}` }), " · " + ago(p.created_at)),
        richText(p.body),
        el("div", { class: "post-acts" }, voteBtn(p, opts),
          el("button", { type: "button", class: "linkish post-act", text: "Quote", onclick: () => quote(p) }),
          flagBtn,
          opts.owner && n > 1 ? el("button", { type: "button", class: "owner-btn", text: "Delete", onclick: async () => {
            if (confirm("Delete this reply?")) { await opts.hidePost(p.id); li.remove(); } } }) : null)));
    return li;
  };
  const msg = el("p", { class: "status" });
  const form = opts.member ? el("form", { class: "reply-form", onsubmit: async (e) => {
    e.preventDefault();
    if (!box.value.trim()) return;
    msg.textContent = "Posting…";
    const res = await opts.reply(id, box.value);
    if (res && res.ok) { renderThread(mount, id, opts); return; }
    msg.textContent = (res && res.error) || "Couldn't post, try again";
  } }, el("h4", { text: "Reply" }), box, el("div", { class: "row" }, el("button", { type: "submit", class: "act on", text: "Post reply" }), msg))
    : el("p", { class: "meta" }, el("button", { type: "button", class: "linkish", text: "Join", onclick: opts.join }), " to reply.");
  const ownerRow = opts.owner ? el("div", { class: "row owner-tools" },
    el("button", { class: "owner-btn", text: t.pinned ? "Unstick" : "Make sticky", onclick: async () => { await opts.mod(id, t.pinned ? "unpin" : "pin"); renderThread(mount, id, opts); } }),
    el("button", { class: "owner-btn", text: "Delete topic", onclick: async () => { if (confirm("Delete this topic and its replies?")) { await opts.mod(id, "hide"); opts.back(); } } })) : null;
  const lake = t.lake_id && opts.lakeName(t.lake_id);
  mount.replaceChildren(el("article", { class: "forum-topic" },
    crumbs(["Forum", () => opts.toSection(null)], [catName(t.cat), () => opts.toSection(t.cat)]),
    el("h2", { class: "topic-h", text: t.title }),
    el("div", { class: "topic-meta" }, t.pinned ? el("span", { class: "tag pin", text: "Sticky" }) : null,
      lake ? el("button", { type: "button", class: "tag lake", text: lake, onclick: () => opts.openLake(t.lake_id) }) : null,
      el("span", { class: "meta", text: `${replies.length} ${replies.length === 1 ? "reply" : "replies"}` })),
    ownerRow,
    el("ol", { class: "posts" }, post(t, 1), ...replies.map((p, i) => post(p, i + 2))),
    form));
}

// The new-topic form. opts: {cat, lakeId, lakes: [[id, name]], submit({cat, title, body, lake_id}) -> {ok, id, error}, done(id)}
export function composeForm(opts) {
  const cat = el("select", { "aria-label": "Section", class: "grade-sel" },
    ...CATS.map(([v, t]) => el("option", { value: v, text: t, selected: v === (opts.cat || "general") })));
  const title = el("input", { type: "text", maxlength: "120", placeholder: "Title", "aria-label": "Title" });
  const lakeIn = el("input", { type: "text", list: "forum-lakes", placeholder: "Lake (optional)", "aria-label": "Lake (optional)",
    value: opts.lakeId ? (opts.lakes.find(([i]) => i === opts.lakeId) || [, ""])[1] : "" });
  const dl = el("datalist", { id: "forum-lakes" }, ...opts.lakes.map(([, n]) => el("option", { value: n })));
  const body = el("textarea", { class: "story-in", rows: "8", maxlength: "5000", placeholder: "What's on your mind?", "aria-label": "Post" });
  const msg = el("p", { class: "status" });
  return el("form", { class: "compose", onsubmit: async (e) => {
    e.preventDefault();
    const name = lakeIn.value.trim();
    const hit = name ? opts.lakes.find(([, n]) => n.toLowerCase() === name.toLowerCase()) : null;
    if (name && !hit) { msg.textContent = "Pick a lake from the list, or leave it blank"; return; }
    msg.textContent = "Posting…";
    const r = await opts.submit({ cat: cat.value, title: title.value, body: body.value, lake_id: hit ? hit[0] : null });
    if (r && r.ok) opts.done(r.id); else msg.textContent = (r && r.error) || "Couldn't post, try again";
  } }, el("label", { text: "Section" }), cat, title, lakeIn, dl, body,
    el("div", { class: "row" }, el("button", { type: "submit", class: "act on", text: "Post topic" }), msg));
}
