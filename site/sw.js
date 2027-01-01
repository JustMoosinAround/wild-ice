// Wild Ice service worker: makes the site installable as an app and lets it open with
// no signal (out on a lake) or a weak one. Network first, so updates show straight away,
// but only for WAIT_MS: past that the saved copy is used and the network's answer, when it
// comes, is saved for next time. The map library and lake outlines rarely change, so
// they come from the saved copy at once and are refreshed behind it. Saved: every file
// of the app, the map library and font, the lake data, and each lake's weather graph and
// outline tile once it has been opened. Never the worker API, map tiles or other sites.
const APP = "wildice-", CACHE = APP + "shell-v71";
const WAIT_MS = 3000;
// Every module app.js imports (tests/js/sw.test.mjs checks this list stays complete).
const MODULES = ["app.js", "activitylink.js", "calmmap.js", "chart.js", "colorwhy.js", "config.js", "explore.js", "feed.js",
  "glossary.js", "gradepick.js", "iceforecast.js", "icelog.js", "layers.js", "learn.js", "mapfilter.js", "muni.js", "paperpage.js", "passes.js", "private.js", "search.js",
  "outlines.js", "track.js", "webcams.js", "why.js", "views/account-view.js", "views/explore-view.js", "views/forum-view.js", "views/home-feed.js",
  "views/lake-page.js", "views/measures.js", "views/mine-view.js", "views/trips-view.js", "views/upload-view.js"];
// The map library and title font, served with the site (index.html and style.css load these exact paths).
const LIBS = ["vendor/leaflet-1.9.4/leaflet.css", "vendor/leaflet-1.9.4/leaflet.js", "vendor/montserrat/montserrat-latin.woff2"];
const SHELL = ["./", "index.html", "style.css", "manifest.webmanifest", "icons/icon-192.png", ...MODULES, ...LIBS,
  "data/lakes.points.json", "data/outlines/big.json", "data/status.json", "data/private/index.json", "data/zones.geojson", "data/maintained.geojson"];
// a lake's weather graph, an area's outline tile and a private lake's property lines, saved when first opened
const KEEP = /\/data\/(series|outlines|private)\/[^/]+\.json$/;
// Saved copy first, refreshed behind it: the map library and the outline tiles.
const STEADY = /\/(data\/outlines\/[^/]+\.json|vendor\/.+)$/;

self.addEventListener("install", (e) => {
  // One file failing (a flaky signal) mustn't stop the rest from being saved. Checked with
  // the server: a copy the browser kept from before the deploy would mix old and new files.
  // "no-cache", not "reload": a file the page just loaded comes back as a tiny 304, so a
  // first visit doesn't download the whole app twice.
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all([
    ...SHELL.map((u) => c.add(new Request(u, { cache: "no-cache" })).catch(() => {})),
  ])));
  self.skipWaiting();
});

// Clear Wild Ice's own old copies only: SkyFire, on the same address, keeps its copies in the same store.
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(APP) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function saved(url) {
  const u = new URL(url);
  if (u.origin !== self.location.origin) return false;
  const scope = new URL(self.registration.scope);
  const rel = u.pathname.startsWith(scope.pathname) ? u.pathname.slice(scope.pathname.length) : null;
  return rel !== null && (rel === "" || SHELL.includes(rel) || KEEP.test(u.pathname));
}

// The same request, but revalidated with the server instead of taken from the browser's
// HTTP cache. A page load (mode "navigate") can't be copied with options, so ask by URL.
function fresh(req) {
  return req.mode === "navigate" ? new Request(req.url, { cache: "no-cache", credentials: "same-origin" })
    : new Request(req, { cache: "no-cache" });
}

function save(req, res) {
  if (res.ok || res.type === "opaque") {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req.url.split("?")[0], copy)).catch(() => {});
  }
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || !saved(req.url)) return;
  const key = req.url.split("?")[0];
  // Always check with the server (a 304 when nothing changed). GitHub Pages lets browsers
  // reuse a file for 10 minutes, so without this a deploy could pair a new app.js with an
  // old cached module, and the app would stop on a missing export (a blank page).
  const net = fetch(STEADY.test(new URL(key).pathname) ? req : fresh(req)).then((res) => save(req, res));
  net.catch(() => {}); // a failed refresh behind a saved copy is fine
  const fallback = async () => {
    const hit = await caches.match(key, { ignoreVary: true });
    if (hit) return hit;
    // Only a page load falls back to the app's start page; a missing script stays missing.
    if (req.mode === "navigate") return (await caches.match("index.html")) || Response.error();
    return Response.error();
  };
  if (STEADY.test(new URL(key).pathname)) {
    e.respondWith(caches.match(key, { ignoreVary: true }).then((hit) => hit || net).catch(fallback));
    return;
  }
  // Network first, but a slow answer loses to the saved copy (if there is one).
  e.respondWith(new Promise((resolve) => {
    let done = false;
    const use = (r) => { if (!done) { done = true; resolve(r); } };
    const timer = setTimeout(async () => {
      const hit = await caches.match(key, { ignoreVary: true });
      if (hit) use(hit);
    }, WAIT_MS);
    net.then((r) => { clearTimeout(timer); use(r); }, async () => { clearTimeout(timer); use(await fallback()); });
  }));
});
