import { test } from "node:test";
import assert from "node:assert/strict";
import { firstDay, forecastLines, laterLine, oddsStrip } from "../../site/iceforecast.js";

const ODDS = {
  day: Array.from({ length: 20 }, (_, i) => new Date(Date.UTC(2026, 11, 25 + i)).toISOString().slice(0, 10)),
  p_ice: [0, 0.2, 0.5, 0.6, 0.9, ...Array(15).fill(1)],
  p_thick: [0, 0, 0, 0.1, 0.4, 0.6, ...Array(14).fill(0.7)],
  p_skate: [0.1, 0.2, 0.3, ...Array(14).fill(0.4), 0.9, 0.5, 0.2],
};

test("firstDay finds the first day a share is reached", () => {
  assert.equal(firstDay(ODDS, "p_ice", 0.5), "2026-12-27");
  assert.equal(firstDay(ODDS, "p_thick", 0.8), null);
  assert.equal(firstDay(null, "p_ice", 0.5), null);
});

test("forecastLines: freeze-up and 2 in, with the ensemble's odds", () => {
  const lines = forecastLines({ freeze: "2026-12-27", skate: "2026-12-30" }, ODDS);
  assert.equal(lines[0], "Ice should form about Sun, Dec 27 (even odds by Sun, Dec 27, 80% by Tue, Dec 29).");
  assert.equal(lines[1], "2 in of ice about Wed, Dec 30 (even odds by Wed, Dec 30).");
});

test("forecastLines: not within the forecast, and without odds", () => {
  assert.deepEqual(forecastLines({ freeze: null, skate: null }, null),
    ["No ice in the 16-day forecast.", "Not 2 in thick within 16 days."]);
});

test("forecastLines: how long bare ice lasts and why it ends", () => {
  assert.deepEqual(forecastLines({ bare_until: null }), ["Bare ice should last through the 16-day forecast."]);
  assert.deepEqual(forecastLines({ bare_until: "2026-12-28", bare_ends_by: "snow_covered" }),
    ["Bare ice should last until about Mon, Dec 28, when snow is forecast."]);
  assert.deepEqual(forecastLines({ thaw: "2027-01-02" }), ["Thaw-weakened ice from about Sat, Jan 2."]);
  assert.deepEqual(forecastLines({}), []);
});

test("oddsStrip and laterLine", () => {
  const strip = oddsStrip(ODDS, 3);
  assert.deepEqual(strip, [{ day: "2026-12-25", pct: 10 }, { day: "2026-12-26", pct: 20 }, { day: "2026-12-27", pct: 30 }]);
  assert.equal(laterLine(ODDS), "Weeks 3 to 5: best chance 90% on Mon, Jan 11.");
  assert.deepEqual(oddsStrip(null), []);
  assert.equal(laterLine({ day: ["2026-12-25"], p_skate: [0.5] }), "");
});

test("forecastLines: a lake too big to time says its dates are a rough guess", () => {
  const lines = forecastLines({ freeze: "2026-12-31", skate: "2026-12-31", big: true }, null);
  assert.equal(lines.length, 3);
  assert.match(lines[2], /too big for the model to time/);
  assert.equal(forecastLines({ freeze: "2026-12-31" }, null).length, 1);
});
