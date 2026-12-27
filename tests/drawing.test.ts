import assert from "node:assert/strict";
import test from "node:test";
import { boxOf, captions, chance, drawValues, lineOf, parseDrawing, ticks, whiskers, withoutDrawings, type Drawing } from "../core/drawing.ts";
import { asksForQuestion, inventedQuestion, readsLikeAPage, rushed, talkAndShow, unclear } from "../core/studyLesson.ts";

const draw = (wish: object) => parseDrawing(JSON.stringify(wish)) as Drawing;

test("a box plot is worked out as in the class notes, and says what it shows", () => {
  const twelve = [12, 15, 18, 20, 22, 25, 28, 30, 32, 35, 38, 40];
  assert.deepEqual(boxOf("", twelve).five, [12, 18.5, 26.5, 34.25, 40]);
  assert.deepEqual(boxOf("", [15, 1, 2, 3, 4, 5, 8, 10, 20]).five, [1, 2.5, 5, 12.5, 20], "the example on their slide");
  const one = captions(draw({ kind: "box", data: twelve })).join("\n");
  assert.match(one, /position \(n \+ 1\)\/4 = 3\.25: 18 \+ 0\.25 × \(20 − 18\)/);
  assert.match(one, /IQR: 34\.25 − 18\.5 = 15\.75/);
  const far = boxOf("", [10, 12, 14, 15, 16, 18, 20, 22, 24, 26, 28, 30, 75]);
  assert.deepEqual([far.outliers, whiskers(far)], [[75], [10, 30]]);
  assert.match(captions({ kind: "box", title: "", sets: [far] }).at(-1)!, /^Without 75, both sides .* symmetric/);
  // The question he could not follow: the right whisker is longer, not equal.
  assert.match(captions(draw({ kind: "box", five: [10, 20, 30, 40, 60] })).at(-1)!, /right side of the median is longer \(30 against 20\).*skewed to the right/);
  assert.match(captions(draw({ kind: "box", groups: [{ name: "A", data: [20, 25, 30, 35, 40] }, { name: "B", data: [15, 20, 25, 30, 90] }] })).at(-1)!, /A: no outliers/);
});

test("areas, lines and scales are right", () => {
  assert.equal(chance({ mean: 50, sd: 10, from: 40, to: 60 }).toFixed(4), "0.6827");
  assert.equal(chance({ mean: 0, sd: 1, from: null, to: 1.96 }).toFixed(3), "0.975");
  assert.deepEqual(lineOf([[1, 2], [2, 4], [3, 6]]), { a: 0, b: 2, r: 1 });
  assert.equal(lineOf([[1, 2], [1, 4]]), undefined);
  assert.deepEqual(ticks(10, 60), [10, 20, 30, 40, 50, 60]);
  assert.deepEqual(ticks(0.1, 0.4), [0.1, 0.2, 0.3, 0.4]);
});

test("five numbers that belong to values in the talk are drawn from the values, so the outlier gets its dot", () => {
  const draw = (five: string) => `\`\`\`draw\n{"kind":"box","five":[${five}]}\n\`\`\`\n75 is marked.`;
  const asked = ["Which one?", "> 4. Data: 10, 12, 14, 15, 16, 18, 20, 22, 24, 26, 28, 30, 75."];
  const source = /```draw\n([^]*?)```/.exec(drawValues(draw("10,14.5,20,27,30"), asked))![1]!;
  const drawing = parseDrawing(source);
  assert.deepEqual(drawing?.kind === "box" && drawing.sets[0]!.outliers, [75]);
  assert.match(drawValues(draw("10,14.5,20,27,30").replace("five", "data"), asked), /28,30,75\]/, "the summary sent as if it were the data");
  assert.equal(drawValues(draw("10,20,30,40,60"), asked), draw("10,20,30,40,60"), "a summary that was given stays as it is");
});

test("a wrong or unfinished drawing is no drawing", () => {
  for (const bad of ["", "{", "null", "[]", '{"kind":"box","five":[10,20,15,40,60]}', '{"kind":"box","data":[3,3,3]}', '{"kind":"box","data":[1,2]}', '{"kind":"bars","labels":["a"],"values":[1,2]}', '{"kind":"bars","labels":["a"],"values":[-1]}',
    '{"kind":"normal","mean":5,"sd":0}', '{"kind":"normal","mean":5,"sd":1,"from":7,"to":6}', '{"kind":"points","points":[[1,2],[3]]}', '{"kind":"flow","steps":["one"]}', '{"kind":"rocket"}']) assert.equal(parseDrawing(bad), undefined, bad);
  assert.equal(withoutDrawings('Look:\n```draw\n{"kind":"box"}\n```\nClear?'), "Look: [drawing] Clear?");
});

test("a spoken lesson is a talk; what is written like a page goes on the screen and is not read", () => {
  const page = "Let's look at the next one:\n\n> 4. Find the outliers: 1, 2, 30.\n\n**TEACHING IT:**\n- **What it is:** a value far away.\n  1. First find Q1.\n\n---\n\nDo you see the one far away?";
  assert.match(readsLikeAPage(page)!, /reading a page/);
  assert.equal(talkAndShow(page), "Let's look at the next one:\n\n```show\n> 4. Find the outliers: 1, 2, 30.\n\n**TEACHING IT:**\n- **What it is:** a value far away.\n  1. First find Q1.\n```\nDo you see the one far away?");
  const talk = "Okay, twelve numbers sit close together, and one is far away. **Which one?**\n\n```show\n> 4. Find the outliers: 1, 2, 30.\n- IQR = Q3 - Q1\n```";
  assert.equal(readsLikeAPage(talk), undefined);
  assert.equal(talkAndShow(talk).replace(/\s+/g, " "), talk.replace(/\s+/g, " "));
  assert.ok(readsLikeAPage("word ".repeat(150)));
  const sheet = { name: "Tutorial.pdf", sheet: true, pages: [{ text: "4. Find the outliers in the marks of the class: 1, 2, 30, 41.", how: "text" }] };
  const shown = (question: string) => inventedQuestion(`Look at it.\n\n\`\`\`show\n> **${question}**\nRef: Tutorial.pdf, page 1\n\`\`\``, () => sheet);
  assert.equal(shown("4. Find the outliers in the marks of the class: 1, 2, 30, 41."), undefined);
  assert.equal(shown("5. A shop sells apples on seven days of a week: 11, 13, 17, 19, 23. Draw the histogram."), "Tutorial.pdf");
});

test("a drawing told in words, a mistake corrected in the middle, and a picture that gives the answer away are asked for again", () => {
  assert.match(unclear("**Draw the box plot (described)**\n- Draw a rectangular box from 20 to 40.")!, /described a drawing in words/);
  assert.match(unclear("The left length is 10 and equals the right one (60 - 40 = 20 wait—it is longer).")!, /corrected itself/);
  const good = 'Half of the values lie in the box.\n```draw\n{"kind":"box","five":[10,20,30,40,60]}\n```\nThe box extends from Q1 to Q3.';
  for (const fine of [good, "> 3. Draw the box and whisker plot and place the whiskers.\n\nYour turn!", "Take your time, I wait for your answer.", "Wait for the signal, then count."]) assert.equal(unclear(fine), undefined, fine);
  assert.ok(asksForQuestion("give me question 3"));
  assert.ok(rushed("give me question 3", good, []));
});
