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
