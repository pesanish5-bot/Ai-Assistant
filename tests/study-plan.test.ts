import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { ConversationBrain } from "../core/brain.ts";
import type { LanguageModelProvider, LanguageModelRequest } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { StudyPlan, type StudyChange } from "../core/studyPlan.ts";
import { ToolRegistry } from "../core/tools.ts";

const change = (kind: StudyChange["kind"], rest: Partial<StudyChange> = {}): StudyChange => ({ kind, subject: "", exam: "", topic: "", date: "", value: "", ...rest });

async function fixture(t: TestContext, day = "2027-03-01T10:00:00Z") {
  const dataDir = await mkdtemp(path.join(tmpdir(), "bakshi-plan-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const clock = { now: new Date(day) };
  const open = () => new StudyPlan({ dataDir, timezone: "Asia/Kolkata", now: () => clock.now });
  return { dataDir, clock, open, plan: open() };
}

const asked = (plan: StudyPlan, files: string[] = []) => /Still unknown: ([^.]*)\./.exec(plan.note(files))?.[1];

test("a mechanical student without files is asked one thing at a time, and never twice", async t => {
  const { plan } = await fixture(t);
  assert.equal(plan.started, false);
  assert.match(asked(plan)!, /what they are studying/);
  plan.save([change("course", { value: "Diploma, mechanical" }), change("year", { value: "second year" })]);
  assert.match(asked(plan)!, /which subjects/);
  plan.save([change("subject", { subject: "Thermodynamics" }), change("subject", { subject: "thermodynamics" })]);
  assert.deepEqual(plan.subjects, ["Thermodynamics"]);
  assert.match(asked(plan)!, /when their exams are/);
  plan.save([change("exam", { subject: "thermodynamics", exam: "Final", date: "2027-03-11", value: "80 marks, 3 hours" })]);
  assert.match(asked(plan)!, /what their college gave them/);
  plan.save([change("skip_question", { value: "material" })]);
  assert.match(asked(plan)!, /which marks/);
  plan.save([change("past_mark", { subject: "Maths 1", exam: "first year", value: "C" })]);
  assert.match(asked(plan)!, /important or not coming/);
  plan.save([change("scope", { subject: "Thermodynamics", exam: "Final", topic: "Entropy", value: "important" })]);
  assert.match(asked(plan)!, /finished, and what feels hard/);
  plan.save([change("topic", { subject: "Thermodynamics", topic: "Gas laws", value: "done" })]);
  assert.match(asked(plan)!, /how they like to be taught/);
  plan.save([change("style", { value: "small steps, Hindi and English" })]);
  assert.equal(asked(plan), undefined);
  assert.match(plan.note([]), /do not interview them again/);
  assert.match(plan.note([]), /Exam Final: 2027-03-11 \(in 10 days\), 80 marks, 3 hours\n {4}important: Entropy\n {2}done: Gas laws\nEarlier results: Maths 1 \(first year\) C\nLast worked on: Gas laws in Thermodynamics/);
});

test("with files the subjects are only checked, and material is not asked", async t => {
  const { plan } = await fixture(t);
  plan.save([change("course", { value: "BE civil" })]);
  assert.match(asked(plan, ["Surveying", "Hydraulics"])!, /whether these subjects from their files .*Surveying, Hydraulics/);
  plan.save([change("subject", { subject: "Surveying" }), change("exam", { subject: "Surveying", exam: "Test 1" })]);
  assert.match(asked(plan, ["Surveying"])!, /which marks/);
});

test("it is remembered over a restart, corrected, put in exam order, and forgotten completely", async t => {
  const { plan, open, clock, dataDir } = await fixture(t);
  plan.save([
    change("subject", { subject: "Late" }), change("subject", { subject: "Soon" }),
    change("exam", { subject: "Late", exam: "End", date: "2027-04-20" }), change("exam", { subject: "Soon", exam: "End", date: "2027-03-02" }),
    change("mark", { subject: "Soon", exam: "Test 1", value: "18 / 25" }),
    change("topic", { subject: "Soon", topic: "Trees", value: "done" }), change("topic", { subject: "Soon", topic: "trees", value: "started" }),
  ]);
  const again = open();
  const note = again.note([]);
  assert.ok(note.indexOf("Subject: Soon") < note.indexOf("Subject: Late"));
  assert.match(note, /\(tomorrow\)/);
  assert.match(note, /Test 1: no date \(date unknown\), got 18\/25/);
  assert.match(note, /started: Trees/);
  assert.doesNotMatch(note, /done: Trees/);
  clock.now = new Date("2027-05-01T10:00:00Z");
  assert.match(again.note([]), /All saved exams are over/);
  assert.deepEqual(again.view().subjects[1]!.exams.map(({ when }) => when), ["over", "date unknown"]);
  again.forget();
  assert.equal(existsSync(path.join(dataDir, "study", "plan.json")), false);
  assert.equal(open().started, false);
});

test("a corrected exam date in the wrong field still moves the exam, also in what was saved before", async t => {
  const { plan, open, dataDir } = await fixture(t);
  plan.save([change("subject", { subject: "Statics" }), change("exam", { subject: "Statics", exam: "Final", date: "2027-03-01" }), change("exam", { subject: "Statics", exam: "Final", value: "2027-03-06" })]);
  assert.match(plan.note([]), /Exam Final: 2027-03-06 \(in 5 days\)\n/);
  const file = path.join(dataDir, "study", "plan.json");
  await writeFile(file, (await readFile(file, "utf8")).replace('"date":"2027-03-06","pattern":""', '"date":"2027-03-01","pattern":"2027-03-06"'));
  assert.match(open().note([]), /Exam Final: 2027-03-06 \(in 5 days\)\n/);
  assert.deepEqual(open().next(), { subject: "Statics", when: "in 5 days", words: ["Statics"] });
});

test("a lesson is taught before it is asked, and maths is written as on paper", async t => {
  const { plan } = await fixture(t);
  const note = plan.note([]);
  assert.ok(note.indexOf("TEACH IT BEFORE YOU ASK ANYTHING") < note.indexOf("one question of real exam size"));
  assert.match(note, /plain signs as on paper[^.]*without backslashes or dollar signs/);
  const requests: LanguageModelRequest[] = [];
  const brain = new ConversationBrain({ id: "mock", async generate(request) { requests.push(request); return { text: "Look at the board.\n```\n$P(X = 1) = \\frac{x+y}{21}$\n```", model: "mock" }; } },
    new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), { catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false }), studyPlan: plan });
  const say = async (message: string) => {
    let text = "";
    for await (const part of brain.replyStream("s", [{ role: "user", content: message }], { requestId: message, message }, "voice")) if (typeof part === "string") text += part;
    return text;
  };
  assert.equal(await say("Teach me joint probability"), "Look at the board.\n```\nP(X = 1) = (x+y)/21\n```");
  assert.match(requests.at(-1)!.system!, /This is a spoken lesson[^]*THIS ANSWER IS HEARD, NOT READ[^]*$/);
  assert.doesNotMatch(requests.at(-1)!.system!, /one or two short, natural sentences|Most replies end without a question/);
  // Typed, the window draws the formula: it was flattened a second time on its way out (2026-12-28).
  const typed = new ConversationBrain({ id: "mock", generate: async () => ({ text: "Here $x^2$ counts.\n$$\\boxed{r = \\frac{a}{b}}$$\nDone.", model: "mock" }) },
    new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), { catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false }), studyPlan: plan });
  let seen = "";
  for await (const part of typed.replyStream("s", [{ role: "user", content: "Teach me ratios" }], { requestId: "typed", message: "Teach me ratios" }, "text")) if (typeof part === "string") seen += part;
  assert.equal(seen, "Here x² counts.\n$$\\boxed{r = \\frac{a}{b}}$$\nDone.");
});

test("wrong notes are refused by name and the right ones are still kept", async t => {
  const { plan } = await fixture(t);
  const { saved, problems } = plan.save([
    change("subject", { subject: "Statics" }),
    change("exam", { subject: "Static", exam: "Final" }),
    change("exam", { subject: "Statics", exam: "Final", date: "2027-02-30" }),
    change("mark", { subject: "Statics", exam: "Test 1", value: "30/25" }),
    change("scope", { subject: "Statics", exam: "Final", topic: "Beams", value: "coming" }),
    change("topic", { subject: "Statics", topic: "Beams", value: "mastered" }),
    change("skip_question", { value: "constructor" }),
  ]);
  assert.equal(saved, 1);
  assert.match(problems.join("\n"), /No subject "Static" is saved\. Saved: Statics[\s\S]*real day[\s\S]*out of[\s\S]*No exam "Final"[\s\S]*started, done, practised[\s\S]*Unknown question/);
});

test("the brain becomes a teacher when asked, saves the answers, and small talk stays small talk", async t => {
  const { plan } = await fixture(t);
  const requests: LanguageModelRequest[] = [];
  let answer: StudyChange[] | undefined;
  const provider: LanguageModelProvider = { id: "mock", async generate(request) {
    requests.push(request);
    if (answer && !request.continuation?.length) {
      return { text: "", model: "mock", output: [{}], toolCalls: [{ name: "save_study", callId: "s", arguments: JSON.stringify({ changes: answer }) }] };
    }
    return { text: request.continuation?.length ? String((request.continuation.at(-1) as { output?: unknown }).output) : "ok", model: "mock" };
  } };
  const make = () => new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false }), studyPlan: plan,
    pcMedia: { execute: async () => "Sent the next track key." } as never,
  });
  const say = (brain: ConversationBrain, message: string) => brain.reply("s", [{ role: "user", content: message }], { requestId: message, message });
  const teaching = () => requests.at(-1)!.system!.includes("personal teacher.");
  const brain = make();
  await say(brain, "Tell me a joke");
  assert.equal(teaching(), false);
  await say(brain, "Help me study for my exams");
  assert.equal(teaching(), true);
  assert.match(requests.at(-1)!.system!, /Still unknown: what they are studying/);
  assert.match(requests.at(-1)!.system!, /No course files have been added yet[^\n]*paperclip/);
  assert.doesNotMatch(plan.note(["Surveying"]), /No course files/);
  answer = [change("course", { value: "Civil engineering" }), change("subject", { subject: "Surveying" })];
  assert.equal(await say(brain, "Civil, second year"), '{"succeeded":true,"saved":2}');
  assert.deepEqual(plan.subjects, ["Surveying"]);
  answer = undefined;
  assert.equal(await say(brain, "Next"), "ok");
  assert.equal(teaching(), true);
  assert.equal(await say(brain, "Next song"), "Sent the next track key.");

  // The next day: a fresh start knows the course, but only study talk brings it up.
  const tomorrow = make();
  await say(tomorrow, "Tell me a joke");
  assert.equal(teaching(), false);
  await say(tomorrow, "What's left?");
  assert.match(requests.at(-1)!.system!, /Course: Civil engineering/);
  assert.equal(await say(make(), "Next"), "Sent the next track key.");
});

test("a rule for every lesson is saved word for word and comes with each lesson (2026-12-24: only a topic called 'rule' was saved)", async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "bakshi-rule-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const rule = "After each topic we solve its tutorial questions, then move on.";
  const change = (kind: "rule" | "remove_rule", value: string) => ({ kind, subject: "", exam: "", topic: "", date: "", value });
  const plan = new StudyPlan({ dataDir });
  assert.deepEqual(plan.save([change("rule", rule), change("rule", rule.toUpperCase())]).problems, []);
  const again = new StudyPlan({ dataDir });
  assert.deepEqual(again.view().rules, [rule]);
  assert.match(again.note([]), /follow them each time without being asked: 1\. After each topic we solve its tutorial questions/);
  assert.equal(again.save([change("remove_rule", "another")]).saved, 0);
  again.save([change("remove_rule", rule)]);
  assert.doesNotMatch(again.note([]), /follow them each time/);
});

test("the calendar is made from what is saved: every day to the exam, and nothing on what is not coming", async t => {
  const { plan } = await fixture(t);
  assert.deepEqual(plan.calendar(), { exams: [], days: [] });
  plan.save([change("subject", { subject: "Maths" }), change("subject", { subject: "Physics" }), change("exam", { subject: "Maths", exam: "End", date: "2027-03-05" }), change("exam", { subject: "Physics", exam: "End" }),
    change("topic", { subject: "Maths", topic: "Limits", value: "hard" }), change("topic", { subject: "Maths", topic: "Matrices", value: "later" }),
    change("scope", { subject: "Maths", exam: "End", topic: "Matrices", value: "not_coming" })]);
  const { exams, days } = plan.calendar();
  assert.deepEqual(exams, [{ subject: "Maths", date: "2027-03-05", left: 4 }, { subject: "Physics", date: "", left: null }]);
  assert.deepEqual([days[0]!.date, days.at(-1)!.date, days.length], ["2027-03-01", "2027-03-05", 5]);
  assert.equal(days[0]!.tasks[0]!.topic, "Limits");
  assert.doesNotMatch(JSON.stringify(days), /Matrices/);
});

test("what he is asked to remember is saved even when the model only says so, and a change waits for two yeses (2026-12-26)", async t => {
  const { plan } = await fixture(t);
  plan.save([change("subject", { subject: "Maths" }), change("exam", { subject: "Maths", exam: "End", date: "2027-03-05" })]);
  let calls: StudyChange[] | undefined;
  let asked = 0;
  const provider: LanguageModelProvider = { id: "mock", async generate(request) {
    asked++;
    return calls && !request.continuation?.length ? { text: "", model: "mock", output: [{}], toolCalls: [{ name: "save_study", callId: "s", arguments: JSON.stringify({ changes: calls }) }] } : { text: "Rule saved!", model: "mock" };
  } };
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), { catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false }), studyPlan: plan });
  const say = (message: string) => brain.reply("s", [{ role: "user", content: message }], { requestId: message, message });
  await say("Help me study for my exams");
  const rule = "we did not finish this always remember never give a result without its steps";
  assert.equal(await say(rule), `Rule saved!\n\nRemembered for every lesson: “${rule}”`);
  assert.deepEqual(plan.view().rules, [rule]);
  // Saved by the model itself: not a second time in other words. A topic it noted does not count.
  calls = [change("rule", { value: "Give two examples." })];
  assert.equal(await say("From now on give two examples"), "Rule saved!");
  calls = [change("topic", { subject: "Maths", topic: "Limits", value: "started" })];
  assert.match(await say("From now on use tables"), /Remembered for every lesson/);
  assert.deepEqual(plan.view().rules, [rule, "Give two examples.", "From now on use tables"]);

  calls = [change("remove_rule", { value: rule }), change("exam", { subject: "Maths", exam: "End", date: "2027-03-09" })];
  const before = JSON.stringify(plan.view());
  assert.match(await say("forget the rule about steps, and the maths exam is on 9 March"), /is deleted; the exam “Maths, End” moves from 5 March 2027 to 9 March 2027.*Nothing is changed yet/);
  assert.equal(JSON.stringify(plan.view()), before);
  const sofar = asked;
  assert.match(await say("yes"), /^Last check/);
  assert.equal(JSON.stringify(plan.view()), before);
  assert.match(await say("yes"), /^Done/);
  assert.equal(asked, sofar, "a yes needs no model");
  assert.deepEqual([plan.view().rules.length, plan.view().subjects[0]!.exams[0]!.date], [2, "2027-03-09"]);
  // The real model went on with the lesson instead: this order needs no model at all.
  const before2 = asked;
  assert.match(await say("Forget the rule about two examples"), /the rule “Give two examples\.” is deleted.*Nothing is changed yet/);
  assert.match(await say("yes"), /^Last check/);
  assert.match(await say("yes"), /^Done/);
  assert.deepEqual([asked, plan.view().rules], [before2, ["From now on use tables"]]);
  await say("the maths exam is on 12 March");
  calls = undefined;
  assert.equal(await say("no"), "Rule saved!", "the same date again is no change, so nothing was asked");
});

test("yes under the page of a whole subject begins its first lesson, and not small talk", async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "bakshi-overview-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  let system = "";
  let stopped: string | undefined;
  const provider: LanguageModelProvider = { id: "mock", async generate(request) { system = request.system; return { text: "Done", model: "mock", stopped }; }, async *streamText() { yield "Small talk"; } };
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, studySubjects: ["Rivers"] }), studyPlan: new StudyPlan({ dataDir, timezone: "Asia/Kolkata" }),
  });
  const page = "Progress: 1 of 4\n\nI would begin with **Oxbow lakes**, because the old papers ask it most. Shall we start?";
  const say = async (message: string, before = page) => (await Array.fromAsync(brain.replyStream("local", [{ role: "assistant", content: before }, { role: "user", content: message }], { requestId: message, message }))).join("");
  assert.equal(await say("yes start", "Shall I tell a joke?"), "Small talk");
  assert.match(await say("yes start"), /Done/);
  assert.match(system, /from the very beginning: Oxbow lakes\./);
  stopped = "ERROR UNAVAILABLE";
  assert.match(await say("yes start"), /Done\n\n\*\*This answer is not complete/);
});
