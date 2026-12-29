import test from "node:test";
import assert from "node:assert/strict";
import { whyBlock, whyLines } from "../../site/why.js";

test("the reason becomes short labeled lines without (est.)", () => {
  const out = whyLines("2+ in of ice (est.); 1 in snow since Dec 17; cracks seen on Nov 22 image; "
    + "measured 0.2 in new snow at Soldotna 5.1 E (CoCoRaHS), Dec 16");
  assert.deepEqual(out, [
    { label: "Ice", text: "Thick enough to skate (2+ in)" },
    { label: "Snow", text: "1 in since Dec 17" },
    { label: "Satellite", text: "Cracks seen, Nov 22" },
    { label: "Snow gauge", text: "0.2 in new snow, Dec 16 (Soldotna 5.1 E, CoCoRaHS)" },
  ]);
});

test("other parts keep their words", () => {
  const out = whyLines("~1.2 in est.; dark on Nov 12 Landsat image: could be ice or open water; satellite via Big Lake 31; "
    + "8.6 in of snow on ~15 in ice: heavy enough to flood it, expect slush under the snow; Reported skated on Dec 18 (B)");
  assert.deepEqual(out.map((w) => w.label), ["Ice", "Satellite", "Satellite", "Heads up", "Skaters"]);
  assert.equal(out[0].text, "About 1.2 in");
  assert.equal(out[1].text, "Dark, Nov 12 (Landsat): could be ice or open water");
  assert.ok(!out.some((w) => /est\./.test(w.text)));
});

test("light snow that stopped counting still shows how much fell", () => {
  assert.deepEqual(whyLines("3 in snow since Jan 28, little in the last 7 days"),
    [{ label: "Snow", text: "3 in since Jan 28, little in the last 7 days" }]);
});

test("the big-ice note stays one Heads up line, not a stray Ice row", () => {
  const out = whyLines("2+ in of ice (est.); big ice (6.7 mi): expect leads, open areas and thinly refrozen leads; "
    + "want 2 in more ice than on a small pond; windy: sheets can shift and open new leads");
  assert.deepEqual(out.map((w) => w.label), ["Ice", "Heads up"]);
  assert.equal(out[1].text, "Big ice (6.7 mi): expect leads, open areas and thinly refrozen leads. "
    + "Want 2 in more ice than on a small pond. Windy: sheets can shift and open new leads");
});

test("the lake page block: the skate check becomes a note, other rows stay", () => {
  const b = whyBlock("2+ in of ice (est.); 16 in snow since Dec 7; no clear image since freeze-up", true);
  assert.equal(b.note, "Thick enough to skate");
  assert.deepEqual(b.rows.map((w) => w.label), ["Snow", "Satellite"]);
  // With no thickness in the headline, "About 1.2 in" is the only number and stays.
  assert.deepEqual(whyBlock("~1.2 in est.", false).rows, [{ label: "Ice", text: "About 1.2 in" }]);
  assert.deepEqual(whyBlock("~1.2 in est.", true).rows, []);
});
