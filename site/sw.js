// Wild Ice service worker: makes the site installable as an app and lets it open with
// no signal (out on a lake). Network first, so updates show straight away; the copy
// saved here is used only when the network fails. Saved: every file of the app, the
// map library, the lake data, and each lake's weather graph once it has been opened.
// Never the worker API, map tiles, fonts or other sites.
const CACHE = "wildice-shell-v56";
// Every module app.js imports (tests/js/sw.test.mjs checks this list stays complete).
const MODULES = ["app.js", "activitylink.js", "calmmap.js", "chart.js", "config.js", "explore.js", "feed.js",
  "glossary.js", "icelog.js", "layers.js", "learn.js", "mapfilter.js", "muni.js", "paperpage.js", "passes.js", "search.js",
  "track.js", "views/account-view.js", "views/explore-view.js", "views/forum-view.js", "views/home-feed.js",
  "views/lake-page.js", "views/measures.js", "views/mine-view.js", "views/trips-view.js", "views/upload-view.js"];
const SHELL = ["./", "index.html", "style.css", "manifest.webmanifest", "icons/icon-192.png", ...MODULES,
  "data/lakes.map.geojson", "data/status.json", "data/zones.geojson", "data/maintained.geojson"];
// The map library, from its CDN (index.html loads these exact addresses).
const LIBS = ["https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"];
const KEEP = /\/data\/series\/[^/]+\.json$/; // a lake's weather graph, saved when first opened

self.addEventListener("install", (e) => {
  // One file failing (a flaky signal) mustn't stop the rest from being saved.
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all([
    ...SHELL.map((u) => c.add(u).catch(() => {})),
    ...LIBS.map((u) => fetch(new Request(u, { mode: "no-cors" })).then((r) => c.put(u, r)).catch(() => {})),
  ])));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function saved(url) {
  const u = new URL(url);
  if (LIBS.includes(u.href)) return true;
  if (u.origin !== self.location.origin) return false;
  const scope = new URL(self.registration.scope);
  const rel = u.pathname.startsWith(scope.pathname) ? u.pathname.slice(scope.pathname.length) : null;
  return rel !== null && (rel === "" || SHELL.includes(rel) || KEEP.test(u.pathname));
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || !saved(req.url)) return;
  e.respondWith(fetch(req).then((res) => {
    if (res.ok || res.type === "opaque") {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req.url.split("?")[0], copy)).catch(() => {});
    }
    return res;
  }).catch(async () => {
    const hit = await caches.match(req.url.split("?")[0], { ignoreVary: true });
    if (hit) return hit;
    // Only a page load falls back to the app's start page; a missing script stays missing.
    if (req.mode === "navigate") return (await caches.match("index.html")) || Response.error();
    return Response.error();
  }));
});
