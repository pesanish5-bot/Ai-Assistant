import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const checker = fileURLToPath(new URL("../tools/student-mode/check-pack.mjs", import.meta.url));
const mathsFile = fileURLToPath(new URL("../docs/student-mode/class10-maths-knowledge.md", import.meta.url));
const mathsPack = readFileSync(mathsFile, "utf8");

function runChecker(file: string) {
  const result = spawnSync(process.execPath, [checker, file], { encoding: "utf8" });
  if (result.error) throw result.error;
  return result;
}

function checkCopy(t: TestContext, contents: string) {
  assert.notEqual(contents, mathsPack, "The test must change the pack");
  const dir = mkdtempSync(join(tmpdir(), "student-pack-"));
  const file = join(dir, "copy.md");
  t.after(() => {
    unlinkSync(file);
    rmdirSync(dir);
  });
  writeFileSync(file, contents);
  return runChecker(file);
}

function assertRejected(result: ReturnType<typeof runChecker>, problem: RegExp) {
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, problem);
}

function withSources(sources: string) {
  return mathsPack.replace(/## Official sources[\s\S]*$/, () => `## Official sources\n\n${sources}\n`);
}

test("the real Class 10 Maths pack passes", () => {
  const result = runChecker(mathsFile);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout.trim(), "PASS");
});

test("reports a required heading that is present only in a code fence", t => {
  const pack = mathsPack.replace("## Marking and mistakes", "```md\n## Marking and mistakes\n```");
  assertRejected(checkCopy(t, pack), /Missing required heading "Marking and mistakes"/);
});

test("rejects an unlabelled question row", t => {
  const pack = mathsPack.replace("| VERIFIED PYQ 2023 Q3 |", "|  |");
  assertRejected(checkCopy(t, pack), /Line \d+: question row needs a label/);
});

test("requires a dated label for a verified previous question", t => {
  const pack = mathsPack.replace("VERIFIED PYQ 2022 Term II", "VERIFIED PYQ Term II");
  assertRejected(checkCopy(t, pack), /VERIFIED PYQ needs a year or dated session/);
});

test("requires a dated label for an official sample question", t => {
  const pack = mathsPack.replace("OFFICIAL SQP 2026–27 Q9", "OFFICIAL SQP Q9");
  assertRejected(checkCopy(t, pack), /OFFICIAL SQP needs a year or dated session/);
});

test("accepts PYQ-based, expected, and practice rows without a year", t => {
  const pack = mathsPack
    .replace("VERIFIED PYQ 2023 Q3", "PYQ-BASED (modelled on the previous row)")
    .replace("VERIFIED PYQ 2024 Q2", "EXPECTED QUESTION")
    .replace("VERIFIED PYQ 2024 Q16", "practice");
  const result = checkCopy(t, pack);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "PASS");
});

for (const marker of ["## Diagnostic answer key", "- **Answers:** 1. C", "Solutions: 1. C", "> ### Rubric"]) {
  test(`rejects the answer-key marker "${marker}"`, t => {
    assertRejected(checkCopy(t, `${mathsPack}\n${marker}\n`), /Line \d+: answer-key marker found/);
  });
}

test("requires an allowlisted HTTPS link in Official sources", t => {
  const pack = withSources(
    "- https://example.com/cbse\n"
    + "- https://cbse.gov.in.example.com/papers\n"
    + "- https://cbse.gov.in@example.com/papers\n"
    + "- http://cbse.gov.in/papers\n"
    + "- [https://cbse.gov.in/papers](https://example.com/papers)"
  );
  assertRejected(checkCopy(t, `${pack}\n## Further reading\n\n- https://ncert.nic.in/\n`),
    /Official sources needs an HTTPS link/);
});

test("accepts an inline Markdown link to an official www host", t => {
  const result = checkCopy(t, withSources("- [Textbooks](https://www.ncert.nic.in/)"));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "PASS");
});
