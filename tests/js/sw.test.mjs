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

test("the service worker script runs (a load-time error means no offline app at all)", () => {
  const src = readFileSync(join(SITE, "sw.js"), "utf8");
  const listeners = {};
  const self = { addEventListener: (t, f) => { listeners[t] = f; }, location: { origin: "https://x" },
    registration: { scope: "https://x/wild-ice/" }, skipWaiting() {} };
  new Function("self", "caches", "fetch", src)(self, {}, () => {});
  assert.deepEqual(Object.keys(listeners).sort(), ["activate", "fetch", "install"]);
});
