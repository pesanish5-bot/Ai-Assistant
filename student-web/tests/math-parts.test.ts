import assert from "node:assert/strict";
import test from "node:test";
import { mathParts } from "../lib/math-parts.ts";

test("bold, every maths style and display maths are split out (GitHub #3)", () => {
  assert.deepEqual(mathParts("So **x = 2**, since $x^2 = 4$ and \\(\\sqrt{4} = 2\\)."), [
    { kind: "text", value: "So " },
    { kind: "bold", value: "x = 2" },
    { kind: "text", value: ", since " },
    { kind: "math", value: "x^2 = 4", display: false },
    { kind: "text", value: " and " },
    { kind: "math", value: "\\sqrt{4} = 2", display: false },
    { kind: "text", value: "." },
  ]);
  assert.deepEqual(mathParts("Area:\n$$ \\frac{1}{2}bh $$\nor \\[a^2+b^2=c^2\\]").filter(part => part.kind === "math"), [
    { kind: "math", value: "\\frac{1}{2}bh", display: true },
    { kind: "math", value: "a^2+b^2=c^2", display: true },
  ]);
});

test("money and plain text are left alone", () => {
  assert.deepEqual(mathParts("It costs $5 and $10 today."), [{ kind: "text", value: "It costs $5 and $10 today." }]);
  assert.deepEqual(mathParts("No maths here."), [{ kind: "text", value: "No maths here." }]);
  assert.deepEqual(mathParts(""), []);
});

test("inline maths accepts padding, touching units and numerical expressions", () => {
  assert.deepEqual(mathParts("Area=$x$cm; width=$ x + 1 $m; height=$5 $cm; $ \\frac{1}{2} $; $2 x + 1$; $5 cm $ and $2 xy + 1$; $2 xy \\cdot 1$"), [
    { kind: "text", value: "Area=" },
    { kind: "math", value: "x", display: false },
    { kind: "text", value: "cm; width=" },
    { kind: "math", value: "x + 1", display: false },
    { kind: "text", value: "m; height=" },
    { kind: "math", value: "5", display: false },
    { kind: "text", value: "cm; " },
    { kind: "math", value: "\\frac{1}{2}", display: false },
    { kind: "text", value: "; " },
    { kind: "math", value: "2 x + 1", display: false },
    { kind: "text", value: "; " },
    { kind: "math", value: "5 cm", display: false },
    { kind: "text", value: " and " },
    { kind: "math", value: "2 xy + 1", display: false },
    { kind: "text", value: "; " },
    { kind: "math", value: "2 xy \\cdot 1", display: false },
  ]);
});

test("bold content can be parsed again for maths by MathText", () => {
  for (const [input, content, expected] of [
    ["**$x$**", "$x$", [{ kind: "math", value: "x", display: false }]],
    ["**Answer: $x=2$**", "Answer: $x=2$", [
      { kind: "text", value: "Answer: " },
      { kind: "math", value: "x=2", display: false },
    ]],
    ["**Answer: $ x=2 $cm**", "Answer: $ x=2 $cm", [
      { kind: "text", value: "Answer: " },
      { kind: "math", value: "x=2", display: false },
      { kind: "text", value: "cm" },
    ]],
  ] as const) {
    assert.deepEqual(mathParts(input), [{ kind: "bold", value: content }]);
    assert.deepEqual(mathParts(content), expected);
  }
});

test("prices separated by words, punctuation or other amounts stay text", () => {
  for (const price of ["$5 and $10", "costs $20 today", "it costs $20, and $30 with tax", "$5 $10", "$5, $10", "$1,200.50 and $30.99"]) {
    assert.deepEqual(mathParts(price), [{ kind: "text", value: price }]);
  }
});

test("prices do not consume the opening delimiter of later maths", () => {
  assert.deepEqual(mathParts("It costs $5 and $10, then $ x + 1 $cm; **Answer: $x=2$**; $20, $y$; $$\\frac{1}{2}$$; \\[z^2\\]; \\(2x\\)."), [
    { kind: "text", value: "It costs $5 and $10, then " },
    { kind: "math", value: "x + 1", display: false },
    { kind: "text", value: "cm; " },
    { kind: "bold", value: "Answer: $x=2$" },
    { kind: "text", value: "; $20, " },
    { kind: "math", value: "y", display: false },
    { kind: "text", value: "; " },
    { kind: "math", value: "\\frac{1}{2}", display: true },
    { kind: "text", value: "; " },
    { kind: "math", value: "z^2", display: true },
    { kind: "text", value: "; " },
    { kind: "math", value: "2x", display: false },
    { kind: "text", value: "." },
  ]);
  assert.deepEqual(mathParts("It costs $5 **Answer: $x$**"), [
    { kind: "text", value: "It costs $5 " },
    { kind: "bold", value: "Answer: $x$" },
  ]);
  assert.deepEqual(mathParts("It costs $5 and $ xy $; $5.50, $x$"), [
    { kind: "text", value: "It costs $5 and " },
    { kind: "math", value: "xy", display: false },
    { kind: "text", value: "; $5.50, " },
    { kind: "math", value: "x", display: false },
  ]);
});

test("escaped and empty inline delimiters stay text", () => {
  for (const input of ["A literal \\$x$", "Empty $ $", "Unclosed $x"]) {
    assert.deepEqual(mathParts(input), [{ kind: "text", value: input }]);
  }
});
