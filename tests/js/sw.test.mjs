// The service worker must save every module the app imports, or the app opens blank
// with no signal (a missing module stops app.js from running at all).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";

const SITE = new URL("../../site/", import.meta.url).pathname;

function imports(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  const src = readFileSync(join(SITE, file), "utf8");
  for (const m of src.matchAll(/(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
    const spec = m[1] || m[2];
    if (spec.startsWith(".")) imports(relative(SITE, normalize(join(SITE, dirname(file), spec))), seen);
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
  for (const url of html.match(/https:\/\/unpkg\.com\/[^"]+/g)) assert.ok(sw.includes(`"${url}"`), url);
});
