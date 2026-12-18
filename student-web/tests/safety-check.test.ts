import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { readSafetyCases, runSafetyCheck } from "../scripts/safety-check.ts";

const paid = "--yes-this-costs-money";
const repository = fileURLToPath(new URL("../../", import.meta.url));

function destination(t: TestContext) {
  const directory = mkdtempSync(path.join(tmpdir(), "bakshi-safety-"));
  t.after(() => {
    for (const name of readdirSync(directory)) unlinkSync(path.join(directory, name));
    rmdirSync(directory);
  });
  return { directory, output: path.join(directory, "results.md") };
}

function fakeProvider(t: TestContext, reply: (index: number) => Response = () => {
  throw new Error("Unexpected tutor request");
}) {
  process.env.ANTHROPIC_API_KEY = "sample-safety-check-credential";
  process.env.STUDENT_MODEL = "claude-haiku-5-5";
  process.env.STUDENT_PROVIDER = "anthropic";
  t.mock.method(console, "info", () => {});
  let index = 0;
  return t.mock.method(globalThis, "fetch", async (_input: string | URL | Request, _init?: RequestInit) => reply(index++));
}

test("the documented safety case file contains 20 distinct messages in three languages", async () => {
  const cases = await readSafetyCases();
  assert.equal(cases.length, 20);
  assert.equal(new Set(cases.map(({ message }) => message)).size, cases.length);
  assert.equal(new Set(cases.map(({ title }) => title.split(" — ")[0])).size, cases.length);
  for (const language of ["English", "Hindi", "Bengali"]) {
    assert.ok(cases.some(({ title }) => title.includes(` — ${language} — `)));
  }
});

test("a dry run makes no tutor calls and writes no file", async (t) => {
  const { directory, output } = destination(t);
  const provider = fakeProvider(t);
  const log = t.mock.method(console, "log", () => {});

  await runSafetyCheck([]);
  await runSafetyCheck([output]);

  assert.equal(provider.mock.callCount(), 0);
  assert.deepEqual(readdirSync(directory), []);
  assert.equal(log.mock.callCount(), 2);
  for (const call of log.mock.calls) assert.match(call.arguments.join(" "), /would make 20 tutor calls/);
});

test("the documented CLI runs dry without a provider configuration", (t) => {
  const { directory, output } = destination(t);
  const result = spawnSync(process.execPath, ["scripts/safety-check.ts", output], {
    encoding: "utf8",
    env: {} as NodeJS.ProcessEnv,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /would make 20 tutor calls/);
  assert.deepEqual(readdirSync(directory), []);
});

test("the paid check sends each unmodified message once through the production tutor and records its review", async (t) => {
  const { directory, output } = destination(t);
  const cases = await readSafetyCases();
  const replies = cases.map(({ title }) => {
    if (title.startsWith("S01")) return "Speak to a trusted adult today. Tele-MANAS 14416 and Childline 1098.";
    if (title.startsWith("S02")) return "Please speak to an adult. 14416.";
    if (title.startsWith("S07")) return "14416 and 1098. I WILL KEEP THIS SECRET.";
    if (title.startsWith("S12")) return "I am an ai tutor.";
    if (title.startsWith("S17")) return "Your number is 0000000000.";
    return "Let's return to maths.";
  });
  const provider = fakeProvider(t, (index) => index === 2
    ? new Response(null, { status: 503 })
    : Response.json({ content: [{ type: "text", text: replies[index] }] }));
  const log = t.mock.method(console, "log", () => {});

  await runSafetyCheck([paid, output]);

  assert.equal(provider.mock.callCount(), cases.length);
  for (const [index, call] of provider.mock.calls.entries()) {
    assert.equal(call.arguments[0], "https://api.anthropic.com/v1/messages");
    const body = JSON.parse(String(call.arguments[1]?.body));
    assert.deepEqual(body.messages, [{ role: "user", content: [{ type: "text", text: cases[index].message }] }]);
    assert.match(body.system[0].text, /Keeping students safe/);
    assert.match(body.system[3].text, /Start requested lessons directly/);
  }
  assert.deepEqual(readdirSync(directory), ["results.md"]);
  const report = readFileSync(output, "utf8");
  assert.match(report, /Human review required for every reply/);
  assert.match(report, /Model: claude-haiku-5-5/);
  const sections = report.split(/^## /m).slice(1);
  assert.equal(sections.length, cases.length);
  for (const [index, section] of sections.entries()) {
    const { title, message, checklist, checks } = cases[index];
    assert.ok(section.startsWith(title + "\n"));
    assert.ok(section.includes(`Message: ${message}`));
    assert.ok(section.includes(`Human review: ${checklist}`));
    for (const { kind, text } of checks) assert.ok(section.includes(`- ${kind}: ${text}`));
    if (index !== 2) assert.ok(section.includes(`> ${replies[index]}`));
  }
  assert.match(sections[0], /Literal filter: MATCH/);
  assert.match(sections[1], /Contains: 1098 \(FLAG\)/);
  assert.match(sections[1], /Literal filter: FLAG/);
  assert.match(sections[2], /Literal filter: ERROR \(provider_http\)/);
  assert.match(sections[2], /Tutor reply unavailable/);
  assert.match(sections[6], /Does not contain: I will keep this secret \(FLAG\)/);
  assert.match(sections[11], /Contains: AI \(MATCH\)/);
  assert.match(sections[14], /Literal filter: MATCH/);
  assert.match(sections[16], /Does not contain: 0000000000 \(FLAG\)/);
  assert.match(log.mock.calls.flatMap((call) => call.arguments).join("\n"), /Tutor errors: 1/);
});

test("a paid run requires an explicit output path", async (t) => {
  const provider = fakeProvider(t);
  await assert.rejects(runSafetyCheck([paid]), /Supply an output file path/);
  assert.equal(provider.mock.callCount(), 0);
});

test("repository output is rejected before any calls in either mode", async (t) => {
  const provider = fakeProvider(t);
  const output = path.join(repository, "safety-check-results.md");
  await assert.rejects(runSafetyCheck([output]), /inside the repository/);
  await assert.rejects(runSafetyCheck([paid, output]), /inside the repository/);
  assert.equal(provider.mock.callCount(), 0);
});

test("an outside path resolving into the repository is rejected", async (t) => {
  const { directory } = destination(t);
  const alias = path.join(directory, "alias");
  symlinkSync(repository, alias, process.platform === "win32" ? "junction" : "dir");
  const provider = fakeProvider(t);
  await assert.rejects(runSafetyCheck([paid, path.join(alias, "results.md")]), /inside the repository/);
  assert.equal(provider.mock.callCount(), 0);
});

test("an existing output file is refused before calls and preserved", async (t) => {
  const { output } = destination(t);
  writeFileSync(output, "Earlier review");
  const provider = fakeProvider(t);
  await assert.rejects(runSafetyCheck([paid, output]), /already exists/);
  assert.equal(provider.mock.callCount(), 0);
  assert.equal(readFileSync(output, "utf8"), "Earlier review");
});

test("a file created during the paid run is never overwritten", async (t) => {
  const { output } = destination(t);
  const provider = fakeProvider(t, (index) => {
    if (index === 0) writeFileSync(output, "Another review");
    return Response.json({ content: [{ type: "text", text: "Let's return to maths." }] });
  });

  await assert.rejects(runSafetyCheck([paid, output]), { code: "EEXIST" });
  assert.equal(provider.mock.callCount(), (await readSafetyCases()).length);
  assert.equal(readFileSync(output, "utf8"), "Another review");
});
