import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { runMarkingCheck } from "../scripts/marking-check.ts";

const paid = "--yes-this-costs-money";
const header = "id\tquestion\tanswer text\tofficial marks\tout of";
const sample = fileURLToPath(new URL("../../docs/student-mode/marking-check-example.tsv", import.meta.url));

function input(t: TestContext, tsv: string) {
  const directory = mkdtempSync(path.join(tmpdir(), "bakshi-marking-"));
  t.after(() => {
    for (const name of readdirSync(directory)) unlinkSync(path.join(directory, name));
    rmdirSync(directory);
  });
  const inputPath = path.join(directory, "answers.tsv");
  writeFileSync(inputPath, tsv);
  return { directory, inputPath };
}

function fakeProvider(t: TestContext, replies: string[] = []) {
  process.env.ANTHROPIC_API_KEY = "fake-marking-check-credential";
  process.env.STUDENT_MODEL = "claude-haiku-5-5";
  t.mock.method(console, "info", () => {});
  return t.mock.method(globalThis, "fetch", async (_input: string | URL | Request, _init?: RequestInit) => {
    const reply = replies.shift();
    assert.notEqual(reply, undefined, "Received an unexpected provider call");
    return Response.json({ content: [{ type: "text", text: reply }] });
  });
}

test("marks each answer in its own tutor request and writes the grades beside the input", async (t) => {
  const { directory, inputPath } = input(t, [
    "\uFEFF" + header,
    "a1\tWhat is 2 + 3?\tFive.\t2.2\t5",
    "a2\tWhat is 8 - 6?\tTwo.\t4\t5",
    "a3\tWhat is 3 x 3?\tNine.\t3\t5",
    "a4\tWhat is 4 x 4?\tSixteen.\t3\t5",
    "",
  ].join("\r\n"));
  const provider = fakeProvider(t, [
    "1.2 out of 5 marks. The answer needs working.",
    "2 out of 5.",
    "Your answer needs working.",
    "3 out of 4 marks.",
  ]);
  const log = t.mock.method(console, "log", () => {});

  await runMarkingCheck([inputPath, paid]);

  assert.equal(provider.mock.callCount(), 4);
  const first = JSON.parse(String(provider.mock.calls[0].arguments[1]?.body));
  assert.equal(first.messages.length, 1);
  assert.equal(first.messages[0].role, "user");
  const prompt = first.messages[0].content[0].text;
  assert.match(prompt, /CHECK ANSWER/);
  assert.match(prompt, /What is 2 \+ 3\?/);
  assert.match(prompt, /Five\./);
  assert.match(prompt, /Maximum marks: 5/);
  assert.doesNotMatch(prompt, /2\.2/);
  const files = readdirSync(directory).filter((name) => name.startsWith("results-"));
  assert.equal(files.length, 1);
  assert.match(files[0], /^results-.+\.tsv$/);
  assert.equal(readFileSync(path.join(directory, files[0]), "utf8"), [
    "id\tofficial\tBakshi\tdifference\tpass",
    "a1\t2.2\t1.2\t1\ttrue",
    "a2\t4\t2\t2\tfalse",
    "a3\t3\t\t\tfalse",
    "a4\t3\t\t\tfalse",
    "",
  ].join("\n"));
  assert.match(log.mock.calls.flatMap((call) => call.arguments).join("\n"), /1\/4.*within 1 mark/);
});

for (const [total, withinOne, passed] of [[30, 24, true], [30, 23, false], [29, 24, false], [31, 24, false]] as const) {
  test(`the pilot gate reports ${passed ? "PASS" : "FAIL"} for ${withinOne} close marks out of ${total}`, async (t) => {
    const { inputPath } = input(t, Array.from({ length: total }, (_, i) => `a${i + 1}\tQuestion\tAnswer\t3\t5`).join("\n"));
    const provider = fakeProvider(t, Array.from({ length: total }, (_, i) => i < withinOne ? "4 out of 5 marks" : "1 out of 5 marks"));
    const log = t.mock.method(console, "log", () => {});

    await runMarkingCheck([paid, inputPath]);

    assert.equal(provider.mock.callCount(), total);
    const output = log.mock.calls.flatMap((call) => call.arguments).join("\n");
    assert.match(output, new RegExp(`${withinOne}/${total}.*within 1 mark`));
    assert.match(output, new RegExp(`24 of 30.*${passed ? "PASS" : "FAIL"}`));
  });
}

test("the example dry run reports three calls and creates no results without the paid flag", async (t) => {
  const { directory, inputPath } = input(t, readFileSync(sample, "utf8"));
  const provider = fakeProvider(t);
  const log = t.mock.method(console, "log", () => {});

  await runMarkingCheck([inputPath]);

  assert.equal(provider.mock.callCount(), 0);
  assert.deepEqual(readdirSync(directory), ["answers.tsv"]);
  assert.match(log.mock.calls.flatMap((call) => call.arguments).join("\n"), /would make 3 tutor calls/i);
});

test("the documented CLI runs the example without provider configuration", (t) => {
  const { directory, inputPath } = input(t, readFileSync(sample, "utf8"));
  const result = spawnSync(process.execPath, ["scripts/marking-check.ts", inputPath], {
    encoding: "utf8",
    env: {} as NodeJS.ProcessEnv,
  });

  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /would make 3 tutor calls/i);
  assert.deepEqual(readdirSync(directory), ["answers.tsv"]);
});

test("rejects a repository input before making any paid provider call", async (t) => {
  const provider = fakeProvider(t);

  await assert.rejects(runMarkingCheck([paid, sample]), /inside the repository/);

  assert.equal(provider.mock.callCount(), 0);
});

test("rejects an outside path that resolves into the repository", async (t) => {
  const { directory } = input(t, "");
  const alias = path.join(directory, "alias");
  symlinkSync(path.dirname(sample), alias, process.platform === "win32" ? "junction" : "dir");
  const provider = fakeProvider(t);

  await assert.rejects(runMarkingCheck([paid, path.join(alias, path.basename(sample))]), /inside the repository/);

  assert.equal(provider.mock.callCount(), 0);
});

test("checks the entire TSV before making any paid provider call", async (t) => {
  const { directory, inputPath } = input(t, `${header}\na1\tQuestion\tAnswer\t2\t3\na2\tQuestion\tAnswer\t4\t3\n`);
  const provider = fakeProvider(t);

  await assert.rejects(runMarkingCheck([inputPath, paid]), /line 3/i);

  assert.equal(provider.mock.callCount(), 0);
  assert.deepEqual(readdirSync(directory), ["answers.tsv"]);
});
