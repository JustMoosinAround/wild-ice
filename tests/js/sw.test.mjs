// The service worker must save every module the app imports, or the app opens blank
// with no signal (a missing module stops app.js from running at all).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = fileURLToPath(new URL("../../site/", import.meta.url));

function imports(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  const src = readFileSync(join(SITE, file), "utf8");
  for (const m of src.matchAll(/(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
    const spec = m[1] || m[2];
    if (spec.startsWith(".")) imports(relative(SITE, normalize(join(SITE, dirname(file), spec))).split("\\").join("/"), seen);
  }
  return seen;
}

test("the service worker saves every module app.js imports", () => {
  const sw = readFileSync(join(SITE, "sw.js"), "utf8");
  const listed = JSON.parse(sw.match(/const MODULES = (\[[^\]]*\])/)[1]);
  assert.deepEqual([...listed].sort(), [...imports("app.js")].sort());
});

test("the service worker saves the map library index.html loads", () => {
  const sw = readFileSync(join(SITE, "sw.js"), "utf8");
  const html = readFileSync(join(SITE, "index.html"), "utf8");
  const libs = html.match(/vendor\/[^"]+/g);
  assert.ok(libs && libs.length >= 2, "index.html loads the map library from vendor/");
  for (const url of libs) assert.ok(sw.includes(`"${url}"`), url);
  assert.ok(!/unpkg\.com/.test(html), "no map library from a CDN");
});

test("the title font is served with the site and saved for offline, not fetched from Google", () => {
  const sw = readFileSync(join(SITE, "sw.js"), "utf8");
  const css = readFileSync(join(SITE, "style.css"), "utf8");
  const fonts = [...css.matchAll(/url\("([^"]+\.woff2)"\)/g)].map((m) => m[1]);
  assert.ok(fonts.length, "style.css loads the title font");
  for (const url of fonts) { assert.ok(readFileSync(join(SITE, url)).length > 0, url); assert.ok(sw.includes(`"${url}"`), url); }
  assert.ok(!/googleapis|gstatic/.test(css + readFileSync(join(SITE, "index.html"), "utf8")), "nothing from Google Fonts");
});

test("the service worker script runs (a load-time error means no offline app at all)", () => {
  const src = readFileSync(join(SITE, "sw.js"), "utf8");
  const listeners = {};
  const self = { addEventListener: (t, f) => { listeners[t] = f; }, location: { origin: "https://x" },
    registration: { scope: "https://x/wild-ice/" }, skipWaiting() {} };
  new Function("self", "caches", "fetch", src)(self, {}, () => {});
  assert.deepEqual(Object.keys(listeners).sort(), ["activate", "fetch", "install"]);
});

test("app files are checked with the server, not taken from the browser's 10-minute cache", async () => {
  const src = readFileSync(join(SITE, "sw.js"), "utf8");
  const listeners = {};
  const asked = [];
  const self = { addEventListener: (t, f) => { listeners[t] = f; }, location: { origin: "https://x" },
    registration: { scope: "https://x/wild-ice/" }, skipWaiting() {}, clients: { claim() {} } };
  const cache = { add: async (r) => { asked.push(["install", r.url, r.cache]); }, put: async () => {} };
  const caches = { open: async () => cache, match: async () => undefined, keys: async () => [] };
  const fetch = async (r) => { asked.push(["fetch", r.url, r.cache]); return new Response("x"); };
  // a browser resolves "./" against the worker's own address; node needs it spelled out
  class Req extends Request { constructor(u, o) { super(typeof u === "string" ? new URL(u, "https://x/wild-ice/") : u, o); } }
  new Function("self", "caches", "fetch", "Request", src)(self, caches, fetch, Req);
  // install: every saved file straight from the server
  let wait; listeners.install({ waitUntil: (p) => { wait = p; } }); await wait;
  const installs = asked.filter((a) => a[0] === "install");
  assert.ok(installs.length > 10 && installs.every((a) => a[2] === "no-cache"), "install checks each file with the server");
  // a module request: revalidated (no-cache); the map library: as asked (it never changes)
  for (const [url, mode, want] of [["https://x/wild-ice/calmmap.js", "cors", "no-cache"], ["https://x/wild-ice/", "navigate", "no-cache"],
    ["https://x/wild-ice/vendor/leaflet-1.9.4/leaflet.js", "no-cors", "default"]]) {
    asked.length = 0;
    const req = new Request(url, mode === "navigate" ? {} : { mode });
    if (mode === "navigate") Object.defineProperty(req, "mode", { value: "navigate" });
    let res; listeners.fetch({ request: req, respondWith: (p) => { res = p; } }); await res;
    assert.equal(asked.find((a) => a[0] === "fetch")?.[2], want, url);
  }
});

test("an update clears Wild Ice's old copies and leaves other apps' alone", async () => {
  // SkyFire is on the same address (justmoosinaround.github.io), and every page there shares one cache store.
  const store = new Set(["wildice-shell-v1", "skyfire-v25-shell", "skyfire-v25-data"]), on = {};
  const caches = { keys: async () => [...store], delete: async (k) => store.delete(k) };
  const self = { addEventListener: (type, fn) => { on[type] = fn; }, clients: { claim: async () => {} } };
  const CACHE = new Function("self", "caches", `${readFileSync(join(SITE, "sw.js"), "utf8")}\nreturn CACHE;`)(self, caches);
  store.add(CACHE);
  let done;
  on.activate({ waitUntil: (p) => { done = p; } });
  await done;
  assert.deepEqual([...store].sort(), ["skyfire-v25-data", "skyfire-v25-shell", CACHE]);
});
