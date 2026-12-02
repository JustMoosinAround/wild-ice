// Talk: the members' discussion board. A list of threads (category chips, sort) and a
// thread page (post, replies, reply box). Text only; links become nofollow links.

export const CATS = [["conditions", "Conditions & safety"], ["gear", "Gear"], ["trips", "Trip planning"],
  ["spots", "Spots"], ["general", "General"]];
const SORTS = [["active", "Active"], ["new", "New"], ["top", "Top"]];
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

// "3h", "2d", "Mar 4" — short and relative, like a forum.
export function ago(iso, now = Date.now()) {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric",
    ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: "numeric" } : {}) });
}

// Plain text with paragraphs and clickable links (nofollow: no reward for spam).
export function richText(text) {
  const box = el("div", { class: "post-body" });
  for (const para of String(text).split(/\n{2,}/)) {
    const p = el("p");
    para.split("\n").forEach((line, i) => {
      if (i) p.append(el("br"));
      let last = 0;
      for (const m of line.matchAll(/https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"]/g)) {
        p.append(document.createTextNode(line.slice(last, m.index)));
        p.append(el("a", { href: m[0], target: "_blank", rel: "nofollow noopener ugc", text: m[0].replace(/^https?:\/\//, "") }));
        last = m.index + m[0].length;
      }
      p.append(document.createTextNode(line.slice(last)));
    });
    box.append(p);
  }
  return box;
}

function voteBtn(item, opts) {
  const b = el("button", { type: "button", class: "vote" + (item.voted ? " on" : ""), "aria-pressed": String(!!item.voted),
    title: opts.member ? "Upvote" : "Join to vote", text: `▲ ${item.votes || 0}` });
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

function byline(item, opts) {
  return el("span", { class: "byline" }, opts.avatar(item, 22),
    item.who ? el("a", { class: "skater-link", href: "#skater=" + item.who, text: item.author || "A skater" })
      : el("b", { text: item.author || "A skater" }),
    el("span", { class: "meta", text: " · " + ago(item.created_at) }));
}

// opts: {load({cat, sort, page}), open(id), member, join(), compose(), vote(id), avatar(item, size), state}
export async function renderForum(mount, opts) {
  const st = opts.state; // {cat, sort} kept between visits
  const head = el("div", { class: "talk-head" },
    el("h2", { text: "Talk" }),
    el("button", { type: "button", class: "act on talk-new", text: "New post",
      onclick: () => (opts.member ? opts.compose(st.cat) : opts.join()) }));
  const chips = el("div", { class: "fchips talk-cats", role: "tablist" },
    ...[[null, "All"], ...CATS].map(([v, t]) => el("button", { type: "button", role: "tab",
      class: "fchip" + (st.cat === v ? " on" : ""), "aria-selected": String(st.cat === v), text: t,
      onclick: () => { st.cat = v; renderForum(mount, opts); } })));
  const sorts = el("div", { class: "talk-sorts" }, ...SORTS.map(([v, t]) => el("button", { type: "button",
    class: "linkish" + (st.sort === v ? " on" : ""), text: t, onclick: () => { st.sort = v; renderForum(mount, opts); } })));
  const list = el("ol", { class: "threads" }, el("li", { class: "meta", text: "Loading…" }));
  const more = el("button", { type: "button", class: "act talk-more", hidden: true, text: "More" });
  mount.replaceChildren(el("div", { class: "talk" }, head, chips, sorts, list, more));
  let page = 0;
  const fill = async () => {
    const r = await opts.load({ cat: st.cat, sort: st.sort, page }).catch(() => null);
    if (page === 0) list.replaceChildren();
    if (!r) { list.append(el("li", { class: "meta", text: "Couldn't load. Try again later." })); return; }
    if (!r.threads.length && page === 0) {
      list.append(el("li", { class: "talk-empty" }, el("p", { text: st.cat ? `Nothing in ${catName(st.cat)} yet.` : "No posts yet." }),
        el("p", { class: "meta", text: "Start one: questions, gear, plans, what you saw." })));
    }
    for (const t of r.threads) {
      list.append(el("li", { class: "thread" + (t.pinned ? " pinned" : "") },
        voteBtn(t, opts),
        el("button", { type: "button", class: "thread-main", onclick: () => opts.open(t.id) },
          el("span", { class: "thread-tags" }, t.pinned ? el("span", { class: "tag pin", text: "Pinned" }) : null,
            el("span", { class: "tag", text: catName(t.cat) })),
          el("b", { class: "thread-title", text: t.title }),
          el("span", { class: "thread-excerpt", text: t.excerpt }),
          el("span", { class: "meta thread-foot", text: `${t.author || "A skater"} · ${ago(t.created_at)} · ${t.replies} ${t.replies === 1 ? "reply" : "replies"}` +
            (t.replies ? ` · last ${ago(t.last_at)}` : "") }))));
    }
    more.hidden = !r.more;
  };
  more.addEventListener("click", () => { page++; fill(); });
  await fill();
}

// The thread page. opts adds: get(id), reply(id, body), owner, mod(id, action), hidePost(id), back()
export async function renderThread(mount, id, opts) {
  mount.replaceChildren(el("p", { class: "meta", text: "Loading…" }));
  const r = await opts.get(id).catch(() => null);
  if (!r) { mount.replaceChildren(el("p", { class: "meta", text: "This post isn't there any more." })); return; }
  const { thread: t, replies } = r;
  const ownerRow = opts.owner ? el("div", { class: "row owner-tools" },
    el("button", { class: "owner-btn", text: t.pinned ? "Unpin" : "Pin", onclick: async () => { await opts.mod(id, t.pinned ? "unpin" : "pin"); renderThread(mount, id, opts); } }),
    el("button", { class: "owner-btn", text: "Hide thread", onclick: async () => { if (confirm("Hide this thread?")) { await opts.mod(id, "hide"); opts.back(); } } })) : null;
  const list = el("ol", { class: "replies" }, ...replies.map((p) => {
    const li = el("li", { class: "reply" }, el("div", { class: "reply-head" }, byline(p, opts), voteBtn(p, opts)), richText(p.body));
    if (opts.owner) li.append(el("button", { class: "owner-btn", text: "Hide", onclick: async () => { if (confirm("Hide this reply?")) { await opts.hidePost(p.id); li.remove(); } } }));
    return li;
  }));
  const box = el("textarea", { class: "story-in", rows: "4", maxlength: "5000", placeholder: "Write a reply", "aria-label": "Reply" });
  const msg = el("p", { class: "status" });
  const form = opts.member ? el("form", { class: "reply-form", onsubmit: async (e) => {
    e.preventDefault();
    if (!box.value.trim()) return;
    msg.textContent = "Posting…";
    const res = await opts.reply(id, box.value);
    if (res && res.ok) { renderThread(mount, id, opts); return; }
    msg.textContent = (res && res.error) || "Couldn't post, try again";
  } }, box, el("div", { class: "row" }, el("button", { type: "submit", class: "act on", text: "Reply" }), msg))
    : el("p", { class: "meta" }, el("button", { type: "button", class: "linkish", text: "Join", onclick: opts.join }), " to reply.");
  mount.replaceChildren(el("article", { class: "talk-thread" },
    el("button", { type: "button", class: "linkish talk-back", text: "‹ Talk", onclick: opts.back }),
    el("span", { class: "thread-tags" }, el("span", { class: "tag", text: catName(t.cat) })),
    el("h2", { class: "thread-h", text: t.title }),
    el("div", { class: "reply-head" }, byline(t, opts), voteBtn(t, opts)),
    richText(t.body), ownerRow,
    el("h4", { text: `${replies.length} ${replies.length === 1 ? "reply" : "replies"}` }),
    list, form));
}

// The new-post form. opts: {cat, submit({cat, title, body}) -> {ok, id, error}, done(id)}
export function composeForm(opts) {
  const cat = el("select", { "aria-label": "Category", class: "grade-sel" },
    ...CATS.map(([v, t]) => el("option", { value: v, text: t, selected: v === (opts.cat || "general") })));
  const title = el("input", { type: "text", maxlength: "120", placeholder: "Title", "aria-label": "Title" });
  const body = el("textarea", { class: "story-in", rows: "8", maxlength: "5000", placeholder: "What's on your mind?", "aria-label": "Post" });
  const msg = el("p", { class: "status" });
  return el("form", { class: "compose", onsubmit: async (e) => {
    e.preventDefault();
    msg.textContent = "Posting…";
    const r = await opts.submit({ cat: cat.value, title: title.value, body: body.value });
    if (r && r.ok) opts.done(r.id); else msg.textContent = (r && r.error) || "Couldn't post, try again";
  } }, cat, title, body, el("div", { class: "row" }, el("button", { type: "submit", class: "act on", text: "Post" }), msg));
}
