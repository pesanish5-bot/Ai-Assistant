import assert from "node:assert/strict";
import test from "node:test";
import { wrongSum } from "../core/sums.ts";

test("a wrong sum is found with its real value", () => {
  assert.deepEqual(wrongSum("E(X/Y=1) = (0 * 0.15/0.45) + (1 * 0.20/0.45) + (2 * 0.10/0.45) = 4/9 = 0.444"), { sum: "(0 * 0.15/0.45) + (1 * 0.20/0.45) + (2 * 0.10/0.45)", said: "4/9", real: 0.88889 });
  assert.equal(wrongSum("E = (20×5)×(10/100) + (60*15)*(50/100)\n  = 525")?.real, 460);
  assert.equal(wrongSum("Step 2: Sum them up -> 0 + 1/4 + 1 = 5/2.")?.real, 1.25);
  assert.equal(wrongSum("mean = 1,200 / 4 = 30")?.real, 300);
  assert.equal(wrongSum("-2^2 = 4")?.real, -4);
  assert.equal(wrongSum("**Total: 3 × 4 = 13**")?.real, 12);
});

test("right, rounded and unclear lines are left alone", () => {
  for (const line of [
    "P(X = 2 | Y = 1) = (2/15) / (4/15) = 2/4 = 1/2", "2/3 = 0.67", "2/3 = 0.666", "sd = 1.414 * 1.414 ≈ 2", "x = 2(3 + 4) = 14", "P(Y) 6/15  5/15  4/15     15/15 = 1",
    "E(X) + 3 * 4 = 20", "2x + 3 = 11", "P(X=1, Y=2) = 3/10", "1/15 != (4/15)*(6/15)", "f(x, y) = 2(1 - x), 0 <= x <= 1", "A + A = A, 1 + 1 = 1", "1010 + 0110 = 10000", "int half = 7/2 = 3",
    "In binary 7 + 1 = 1000", "7 + 5 = 2 (mod 10)", "5/0 = 2", "1/6 / 3/6 = 1/3", "10 ÷ 1/2 = 20", "2^10 = 1024",
  ]) assert.equal(wrongSum(line), undefined, line);
});
