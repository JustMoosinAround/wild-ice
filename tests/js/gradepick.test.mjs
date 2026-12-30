import test from "node:test";
import assert from "node:assert/strict";
import { GRADES } from "../../site/icelog.js";
import { splitGrade } from "../../site/gradepick.js";

test("every stored grade splits into a letter and a modifier and joins back the same", () => {
  for (const g of GRADES) {
    const { letter, mod } = splitGrade(g);
    assert.equal(letter + mod, g);
  }
  assert.equal(GRADES.length, 15);
});

test("no grade, or one that isn't on the scale, starts empty", () => {
  for (const g of [null, undefined, "", "E", "B++"]) assert.deepEqual(splitGrade(g), { letter: "", mod: "" });
});
