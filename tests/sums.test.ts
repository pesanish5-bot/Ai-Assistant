import assert from "node:assert/strict";
import test from "node:test";
import { sumAgain, withRightSum, wrongSum } from "../core/sums.ts";

test("a quartile is worked out from the values it stands with, by the class's (n + 1)/4", () => {
  const data = "4. Construct a box plot for: 10, 12, 14, 15, 16, 18, 20, 22, 24, 26, 28, 30, 75.";
  assert.equal(wrongSum(`${data}\nthe first quartile (Q1 = 15) and the third (Q3 = 28)`)?.real, 14.5);
  assert.equal(wrongSum(`${data}\n**Q₁ = 14.5**\n- Q₃ = (28 + 28)/2 = 28`)?.real, 27);
  assert.equal(wrongSum(`{"kind":"box","five":[10,15,20,28,75]}\n${data}`)?.real, 14.5);
  for (const line of ["Q1 = (14 + 15)/2 = 14.5\nQ3 = 27\nIQR = Q3 - Q1 = 27 - 14.5 = 12.5\nQ1 - 1.5 × IQR = -4.25", "Position of Q1 = 14/4 = 3.5", "Q1 = 3.5th value", "Lower half: 10, 12, 14, 15, 16\nQ1 is 14.5 and Q3 is 27"]) assert.equal(wrongSum(`${data}\n${line}`), undefined, line);
  assert.equal(wrongSum("Group A: 1, 2, 3, 4, 5, 6, 7\nGroup B: 9, 10, 11, 12, 13, 14\nQ1 = 5"), undefined, "two groups");
  assert.equal(wrongSum("For question 4, Q1 = 15 and Q3 = 26", ["I don't get it", data])?.real, 14.5, "the values stood in the answer before");
  for (const right of ["Q1 = 14.5 and Q3 = 27", "Q1 is 14.5 while Q3 is 27.", "(Q1 = 14.5) (Q3 = 27)"]) assert.equal(wrongSum(right, [data]), undefined, right);
  const both = sumAgain(wrongSum("Q1 = 15 and Q3 = 26", [data])!, "");
  assert.match(both, /number 3 is 14 and number 4 is 15, so Q1 = 14 \+ 0\.5 × \(15 − 14\) = 14\.5[^]*Q3 = 26 \+ 0\.5 × \(28 − 26\) = 27/, "both, also when both are wrong");
  assert.equal(wrongSum("Q1 = 14.5 and Q3 = 26", [data])?.real, 27);
  assert.equal(wrongSum("Q1 = 20 and Q3 = 40"), undefined, "a given summary has no values");
});

test("a wrong quartile beside its drawing is found, and the right steps and drawing come first (2026-12-28)", () => {
  const lesson = "Values: 5, 1, 3, 8, 4, 10, 2, 15, 30\nQ1 = 2 + 0.5 × (3 - 2) = 2.5\nQ3 = 8 + 0.5 × (10 - 8) = 9";
  const drawn = "```draw\n{\"kind\":\"box\",\"five\":[1,2.5,5,9,30],\"title\":\"Scores\"}\n```";
  for (const answer of [lesson, `${lesson}\n${drawn}`, `${lesson}\nThe five numbers: 1, 2.5, 5, 9, 30`, `Values: 5, 1, 3, 8, 4, 10, 2, 15, 30\n${drawn}`]) assert.equal(wrongSum(answer)?.real, 12.5, answer);
  assert.equal(wrongSum(`${lesson.replace("8 + 0.5 × (10 - 8) = 9", "10 + 0.5 × (15 - 10) = 12.5")}\nThe five numbers: 1, 2.5, 5, 12.5, 30`), undefined);
  const answer = `${lesson}\n${drawn}`;
  const right = withRightSum(answer, wrongSum(answer)!, "en");
  assert.match(right, /^Careful, one number below is wrong\. I worked it out again: Q3 = 12\.5, not 9\. The right steps:\n\n```show\n- In order: 1, 2, 3, 4, 5, 8, 10, 15, 30 \(n = 9\)\n/);
  assert.match(right, /- Median: position 2 × \(9 \+ 1\)\/4 = 5\. Value number 5 is 5, so Median = 5\n- Q3: position 3 × \(9 \+ 1\)\/4 = 7\.5\. Value number 7 is 10 and number 8 is 15, so Q3 = 10 \+ 0\.5 × \(15 − 10\) = 12\.5\n- IQR = Q3 − Q1 = 12\.5 − 2\.5 = 10\n- Limits: 2\.5 − 1\.5 × 10 = −12\.5 and 12\.5 \+ 1\.5 × 10 = 27\.5\n- Outliers: 30\n/);
  assert.match(right, /"title":"Scores","data":\[5,1,3,8,4,10,2,15,30\]/, "the drawing is made from the values");
});

test("a wrong quartile told in a sentence is found (2026-12-28)", () => {
  const told = (line: string) => wrongSum(`Data: 5, 1, 3, 8, 4, 10, 2, 15, 30\n${line}`)?.said;
  assert.equal(told("- Third Quartile (Q₃): the median of the upper half (8, 10, 15, 30), which is 11.5. (Note: it is 12.5)"), "11.5");
  for (const right of ["- Third Quartile (Q₃): the median of the upper half (8, 10, 15, 30), which is 12.5.", "IQR = Q₃ - Q₁, which is 10.", "Q₃ is found in the upper half, which is 8, 10, 15, 30.", "Q₁: position (9 + 1)/4, which is 2.5.",
    "The box goes from Q₁ to the median, which is 5.", "Q₁ is where a quarter lies below\n- the median, which is 5."]) assert.equal(told(right), undefined, right);
});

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
