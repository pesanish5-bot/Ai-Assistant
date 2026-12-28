import assert from "node:assert/strict";
import test from "node:test";
import { plainMath, plainMathStream, plainWords, squares } from "../core/plainMath.ts";

const cases: Array<[string, string]> = [
  ["marginal probability $P(X = 1)$ means: keep $X$ fixed", "marginal probability P(X = 1) means: keep X fixed"],
  [String.raw`$p(x,y) = \frac{x+y}{21}$ for $x \in \{1, 2, 3\}$ and $y \in \{1, 2\}$.`, "p(x,y) = (x+y)/21 for x ∈ {1, 2, 3} and y ∈ {1, 2}."],
  [String.raw`$$P(X=k) = \binom{n}{k} p^{k} (1-p)^{n-k}$$`, "P(X=k) = C(n, k) p^k (1-p)^(n-k)"],
  [String.raw`\(\sigma^2 = \sqrt{\frac{1}{4}}\) and \[\sum_{i=1}^{n} x_i \leq 10\]`, "σ² = √(1/4) and Σ_i=1ⁿ x_i ≤ 10"],
  [String.raw`$90^\circ$, $x_1$, $\text{if } A \cap B$`, "90°, x₁, if A ∩ B"],
  ["It costs $5 to $10, or $20.", "It costs $5 to $10, or $20."],
  [String.raw`C:\Users\frame and \n stay`, String.raw`C:\Users\frame and \n stay`],
  ["nothing here", "nothing here"],
  [String.raw`$P(\bar{A}) = 1 - P(A)$ and $\bar x$, $\hat{p} - p$`, "P(A\u0304) = 1 - P(A) and x\u0304, p\u0302 - p"],
  [String.raw`$\overline{A \cup B} = \overline{A} \cap \overline{B}$`, "(A ∪ B)′ = A\u0304 ∩ B\u0304"],
  [String.raw`$Mean = \frac{sum of values}{n}$`, "Mean = (sum of values)/n"],
  // From the second review (2026-12-24).
  [String.raw`$z = \frac{x-\mu}{\sigma}$`, "z = (x-μ)/σ"],
  [String.raw`$\frac{\lambda^k e^{-\lambda}}{k!}$`, "(λ^k e^(-λ))/(k!)"],
  [String.raw`$\sqrt{\pi}$, $e^{-\lambda t}$, $x^{\alpha+1}$, $\frac{\partial f}{\partial x}$`, "√π, e^(-λt), x^(α+1), (∂f)/(∂x)"],
  [String.raw`$x = \frac{-b \pm \sqrt{b^2-4ac}}{2a}$`, "x = (-b ± √(b²-4ac))/(2a)"],
  [String.raw`the $n$th term of \{1, 2\}`, String.raw`the nth term of \{1, 2\}`],
  ["echo $HOME/$USER and ${a}${b} and $i=0;$i<5;", "echo $HOME/$USER and ${a}${b} and $i=0;$i<5;"],
  [String.raw`re.match(r"\(\d+\)", s)`, String.raw`re.match(r"\(\d+\)", s)`],
  ["I have $5, he has 10$.", "I have $5, he has 10$."],
  ["The laptop costs $500 on the site. It has a good screen.", "The laptop costs $500 on the site. It has a good screen."],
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

test("a price does not hold up the words after it, and a failure keeps what already came", async () => {
  const parts: string[] = [];
  for await (const part of plainMathStream((async function* () { for (const word of "It costs $500 on the site. It has more.".split(/(?<= )/)) yield word; })())) parts.push(part);
  assert.deepEqual(parts.slice(0, 5), ["It ", "costs ", "$500 on ", "the ", "site. "]);
  let text = "";
  await assert.rejects(async () => {
    for await (const part of plainMathStream((async function* () { yield "So $x + "; throw new Error("timeout"); })())) text += part;
  }, /timeout/);
  assert.equal(text, "So $x + ");
});

test("the chat window keeps a formula on its own line, and everything else gets plain signs (2026-12-28)", () => {
  const page = "Here $x^2$ counts:\n$$\\boxed{r = 1 - \\frac{6\\sum d^2}{n(n^2-1)}}$$\nIt costs $5.";
  assert.equal(plainWords(page), "Here x² counts:\n$$\\boxed{r = 1 - \\frac{6\\sum d^2}{n(n^2-1)}}$$\nIt costs $5.");
  assert.equal(plainMath(page), "Here x² counts:\nr = 1 - (6Σd²)/(n(n²-1))\nIt costs $5.", "the brackets under the line stay");
  assert.equal(plainMath("- $n = $ number of values\n- $Q_1 = $ first quartile\nIt costs $5 = $5"), "- n = number of values\n- Q₁ = first quartile\nIt costs $5 = $5");
  assert.equal(plainWords("\\[a = b\\] and\n$$c"), "$$a = b$$ and\n$$c");
  assert.equal(squares("$$\\boxed{r_s = 1 - \\frac{6 \\sum d_2}{n(n^2 - 1)}}$$ Σd² = 4"), "$$\\boxed{r_s = 1 - \\frac{6 \\sum d^2}{n(n^2 - 1)}}$$ Σd² = 4");
  for (const meant of ["$$Q_2 = 5$$ Q_1 = 3, Q² = 25", "$$x_1^2 + x_2^2$$", "$$d_2 = 4$$", "$$d_{21}$$ d²", "d_2 and d²"]) assert.equal(squares(meant), meant);
  assert.equal(plainMath("the $6^{th}$ and $3^{\\text{rd}}$ value, $x^{n}$"), "the 6th and 3rd value, xⁿ");
  for (const growing of ["Look: $$\\boxed{r = ", "Look: $"]) assert.equal(plainWords(growing, true), "Look: ", "half a formula waits");
});
