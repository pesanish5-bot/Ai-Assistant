# Student Mode knowledge-pack format

Write the pack in UTF-8 Markdown. Start with a title that identifies the
class and subject. Use these level-two headings. A heading can end with a
parenthetical note, as in `## Verified questions (pointers, paraphrased)`.
You can also add sections for student targets, lessons, or diagnostic
instructions.

| Required heading | What to include |
| --- | --- |
| Scope and exam pattern | Board, grade, subject and syllabus. State the exam scope, format, marks and time limit. |
| Chapter priority | A starting study order and the evidence for adjusting it. |
| Plans | Study schedules for different amounts of time and a typical study block. |
| How to teach one chapter | A teaching sequence, hints, and when to review or move on. |
| Marking and mistakes | General marking guidance, common errors and checks for written work. |
| Formula maps | The key facts, rules, or formulas for each chapter. |
| Verified questions | A Markdown table of labelled questions or pointers to them. |
| Official sources | Sources for the syllabus, papers, marking guidance, or textbooks. |

Put the label in the first cell of each question row. The Maths pack uses
`Label | Marks | Pointer` as the table header. Use one of these labels.

- `VERIFIED PYQ` for a question matched to an official previous paper.
- `OFFICIAL SQP` for a question from an official sample paper.
- `PYQ-BASED` for an original question modelled on a named previous question.
- `EXPECTED QUESTION` for a prediction with a reason.
- `practice` for other original practice.

Put a four-digit year or a session with a four-digit starting year in each
`VERIFIED PYQ` and `OFFICIAL SQP` label. For example, use
`VERIFIED PYQ 2022 Term II Q1(a)` or `OFFICIAL SQP 2026–27 Q9`.

Include at least one HTTPS link in **Official sources** to
`cbseacademic.nic.in`, `cbse.gov.in`, or `ncert.nic.in`. The checker accepts
the `www.` form of each host, and supports plain URLs, angle-bracket URLs
and inline Markdown links.

Keep answer keys, solutions to pack questions, and private rubrics in
materials the student cannot access. General marking advice and worked
teaching examples belong in the pack. The checker looks for markers such as
`Answer key`, `Answers:`, `Solutions:`, and `Rubric`. Review the content to
catch unmarked answers and confirm that question attributions are accurate.

Run this command from the repository root.

```powershell
node tools/student-mode/check-pack.mjs docs/student-mode/class10-maths-knowledge.md
```

The checker prints `PASS` and exits with status 0 when the checks pass. It
prints problems to standard error and exits with status 1 if anything fails.
