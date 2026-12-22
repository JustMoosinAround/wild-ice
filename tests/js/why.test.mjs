import test from "node:test";
import assert from "node:assert/strict";
import { whyLines } from "../../site/why.js";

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
