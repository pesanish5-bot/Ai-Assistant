import assert from "node:assert/strict";
import { test } from "node:test";
import { repeats } from "../core/studyRepeats.ts";

const HEAD = "Reg. No. of Student\nFaculty of Rivers and Lakes\nCourse Title | Rivers\nINSTRUCTIONS TO STUDENTS:\n1. Answer any five full questions from the ones below\nMaximum Marks: 50\n";
const TABLE = `${HEAD}| Q. No. | Question | Marks | CO |
| :--- | :--- | :--- | :--- |
| **1** | a. Explain how an oxbow lake forms near a slow river, with a neat diagram. | 5 | 2 |
| | b. A river falls 12 m over 3 km. Calculate the gradient of the river between both points. | 5 | 3 |
| 2 | Name the instruments that measure the speed of water in a deep channel. | 10 | 1 |`;
const PLAIN = `${HEAD}Q.  Questions  Marks
a) Explain how an oxbow lake forms near a
slow river, with a neat diagram.  5  C02
Describe the life of a salmon from the egg to its return.
b) A river falls 40 m over 8 km. Calculate the gradient of
the river between both points.
After this course students will be able to:
Explain the principles of rivers and lakes and use them in projects.
Page 1 of 2`;

test("asked again: found in a table and in a broken-up scan, also with other numbers, newest paper first", () => {
  const { papers, repeats: found } = repeats([{ name: "End Jan 2025", text: PLAIN }, { name: "End Jan 2026", text: TABLE }]);
  assert.deepEqual(papers, ["End Jan 2026", "End Jan 2025"]);
  assert.deepEqual(found, [
    { asked: [{ paper: "End Jan 2026", question: "Explain how an oxbow lake forms near a slow river, with a neat diagram." }, { paper: "End Jan 2025", question: "Explain how an oxbow lake forms near a slow river, with a neat diagram." }] },
    { asked: [{ paper: "End Jan 2026", question: "A river falls 12 m over 3 km. Calculate the gradient of the river between both points." }, { paper: "End Jan 2025", question: "A river falls 40 m over 8 km. Calculate the gradient of the river between both points." }] },
  ]);
});

test("asked again: the same paper twice, one paper, headings and course aims are no repeats", () => {
  assert.deepEqual(repeats([{ name: "A 2025", text: TABLE }, { name: "copy", text: `${TABLE}\n` }]), { papers: ["A 2025"], repeats: [] });
  assert.deepEqual(repeats([]), { papers: [], repeats: [] });
  const aims = "After undergoing this course students will be able to:\nExplain the principles of rivers and lakes and use them in projects.\nPage - 1\n";
  const other = (question: string) => `${HEAD}${aims}1. ${question}`;
  assert.deepEqual(repeats([{ name: "A", text: other("Describe the life of a salmon from the egg to its return.") }, { name: "B", text: other("List five plants that grow on the bank of a cold stream.") }]).repeats, []);
});
