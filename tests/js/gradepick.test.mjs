import test from "node:test";
import assert from "node:assert/strict";
import { GRADES } from "../../site/icelog.js";
import { joinGrade, splitGrade } from "../../site/gradepick.js";

test("every stored grade splits into a letter and a modifier and joins back the same", () => {
  for (const g of GRADES) {
    const { letter, mod } = splitGrade(g);
    assert.equal(joinGrade(letter, mod), g);
  }
  assert.equal(GRADES.length, 15);
});

test("no letter means no grade; a stray modifier is dropped", () => {
  assert.equal(joinGrade("", "+"), null);
  assert.equal(joinGrade("E", ""), null);
  assert.equal(joinGrade("B", "x"), "B");
  assert.deepEqual(splitGrade(null), { letter: "", mod: "" });
  assert.deepEqual(splitGrade("B-"), { letter: "B", mod: "-" });
});
