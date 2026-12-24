import assert from "node:assert/strict";
import test from "node:test";
import { plainMath, plainMathStream } from "../core/plainMath.ts";

const cases: Array<[string, string]> = [
  ["marginal probability $P(X = 1)$ means: keep $X$ fixed", "marginal probability P(X = 1) means: keep X fixed"],
  [String.raw`$p(x,y) = \frac{x+y}{21}$ for $x \in \{1, 2, 3\}$ and $y \in \{1, 2\}$.`, "p(x,y) = (x+y)/21 for x ∈ {1, 2, 3} and y ∈ {1, 2}."],
  [String.raw`$$P(X=k) = \binom{n}{k} p^{k} (1-p)^{n-k}$$`, "P(X=k) = C(n, k) p^k (1-p)^(n-k)"],
  [String.raw`\(\sigma^2 = \sqrt{\frac{1}{4}}\) and \[\sum_{i=1}^{n} x_i \leq 10\]`, "σ² = √(1/4) and Σ_i=1ⁿ x_i ≤ 10"],
  [String.raw`$90^\circ$, $x_1$, $\text{if } A \cap B$`, "90°, x₁, if A ∩ B"],
  ["It costs $5 to $10, or $20.", "It costs $5 to $10, or $20."],
  [String.raw`C:\Users\frame and \n stay`, String.raw`C:\Users\frame and \n stay`],
  ["nothing here", "nothing here"],
];

test("LaTeX becomes what a person writes; money and paths stay", () => {
  for (const [tex, plain] of cases) assert.equal(plainMath(tex), plain);
});

test("a streamed answer gives the same text however it is cut, and does not wait on plain words", async () => {
  for (const [tex, plain] of cases) for (const size of [1, 3, 7]) {
    let text = "";
    for await (const part of plainMathStream((async function* () { for (let i = 0; i < tex.length; i += size) yield tex.slice(i, i + size); })())) text += part;
    assert.equal(text, plain, `${size}: ${tex}`);
  }
  const parts: string[] = [];
  for await (const part of plainMathStream((async function* () { yield "Hello "; yield "there, $x"; yield "^2$ is"; yield " done"; })())) parts.push(part);
  assert.deepEqual(parts, ["Hello ", "there, ", "x² is", " done"]);
});
