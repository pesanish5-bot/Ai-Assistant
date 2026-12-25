import assert from "node:assert/strict";
import { test } from "node:test";
import { CASES, plain } from "./teaching-cases.ts";

test("teaching test: every check list passes a good answer and catches a bad one", () => {
  assert.equal(new Set(CASES.map(({ id }) => id)).size, CASES.length);
  for (const { id, checks, good, bad } of CASES) {
    assert.deepEqual(checks.filter(([, ok]) => !ok(good)).map(([name]) => name), [], `${id}: good`);
    assert.ok(checks.some(([, ok]) => !ok(bad)), `${id}: bad`);
  }
});

test("teaching test: formulas are read as a person reads them", () => {
  assert.equal(plain("$$P = \\dfrac{1}{3}$$"), "P = 1/3");
  assert.equal(plain("**R** $= 4\\,\\Omega$"), "R = 4ohm");
  assert.equal(plain("$\\boxed{-11}$"), "-11");
});
