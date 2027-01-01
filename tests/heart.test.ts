import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { ConversationBrain } from "../core/brain.ts";
import { Heart } from "../core/heart.ts";
import type { LanguageModelProvider, LanguageModelRequest } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { StudyPlan, type StudyChange } from "../core/studyPlan.ts";
import { ToolRegistry } from "../core/tools.ts";

const DAY = 86_400_000;

async function fixture(t: TestContext) {
  const dataDir = await mkdtemp(path.join(tmpdir(), "bakshi-heart-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const clock = { now: new Date(2027, 2, 1, 18, 0) };
  const requests: LanguageModelRequest[] = [];
  const reminders = new Map<string, { text: string; at: Date }>();
  const model = { answer: {} as unknown, before: async () => {} };
  let next = 0;
  const open = () => new Heart({
    dataDir, now: () => clock.now, quietMs: 60_000,
    model: () => ({ id: "mock", async generate(request) { requests.push(request); await model.before(); return { text: typeof model.answer === "string" ? model.answer : JSON.stringify(model.answer), model: "mock" }; } }) as LanguageModelProvider,
    remind: { create: async (text, at) => { const id = `r${++next}`; reminders.set(id, { text, at }); return { id }; }, cancel: async id => reminders.delete(id) },
  });
  return { dataDir, clock, requests, reminders, model, open, heart: open(), file: path.join(dataDir, "heart", "heart.json") };
}

test("before a yes nothing is kept, sent or written; no means no", async t => {
  const { heart, requests, file } = await fixture(t);
  assert.equal(heart.view().on, null);
  heart.heard("I want 80 percent this term", "Good goal.");
  await heart.reflect();
  assert.equal(requests.length, 0);
  assert.equal(existsSync(file), false);
  assert.equal(heart.note(), "");
  await heart.set(false);
  heart.heard("I am tired", "Rest a little.");
  await heart.reflect();
  assert.equal(requests.length, 0);
});

test("after a talk he writes what matters, uses it in the next answer, and it survives a restart", async t => {
  const { heart, model, requests, open, reminders } = await fixture(t);
  await heart.set(true);
  model.answer = {
    add: [{ kind: "goal", text: "80 percent this term" }, { kind: "helps", text: "short steps, call 9876543210" }, { kind: "secret", text: "x" }, { kind: "likes", text: "a fourth is too many" }],
    plans: [{ what: "finish unit 2", when: "2027-03-01T21:00", ask: "How did unit 2 go?" }, { what: "revise late", when: "2027-03-02T23:30", ask: "Did you revise?" }, { what: "in the past", when: "2027-02-01T10:00", ask: "?" }],
    worry: { level: 2, why: "slept three hours" },
  };
  heart.heard("I will finish unit 2 by nine. I want 80 percent.", "Good plan.");
  await heart.reflect();
  assert.match(requests[0]!.messages[0]!.content, /finish unit 2 by nine/);
  assert.equal(requests[0]!.noProviderFallback, true);
  const view = open().view();
  assert.deepEqual(view.notes.map(({ text }) => text), ["80 percent this term"]);
  assert.deepEqual(view.plans.map(({ what }) => what), ["finish unit 2", "revise late"]);
  assert.deepEqual([...reminders.values()].map(({ text, at }) => [text, at.getDate(), at.getHours()]), [["How did unit 2 go?", 1, 21], ["Did you revise?", 3, 9]]);
  assert.match(open().note(), /finish unit 2 \(until 2027-03-01 21:00\)[\s\S]*somewhat worried: slept three hours[\s\S]*goal: 80 percent/);
  await heart.reflect();
  assert.equal(requests.length, 1, "the same talk is not sent twice");
});

test("a worried Bakshi asks how they are once a day, not in every answer", async t => {
  const { heart, model, open } = await fixture(t);
  await heart.set(true);
  model.answer = { worry: { level: 3, why: "giving up" } };
  heart.heard("I can't do this", "One step at a time.");
  await heart.reflect();
  assert.match(heart.note(), /One short caring question/);
  heart.heard("What is a mean?", "The sum over the count. Which numbers would you add first?");
  assert.match(heart.note(), /One short caring question/, "a lesson's own question is not a caring one");
  for (const asked of ["How are you holding up right now?", "56. Are you feeling safe right now?", "तुम कैसे हो?", "তুমি কেমন আছ?"]) {
    model.answer = {};
    await heart.forget("all"); await heart.set(true);
    model.answer = { worry: { level: 3, why: "giving up" } };
    heart.heard("I can't do this", "One step."); await heart.reflect();
    heart.heard("7 x 8?", asked);
    assert.match(open().note(), /quite worried: giving up[\s\S]*already asked today/, asked);
  }
});

test("a slipped plan is remembered with its reason, a kept one counts, and worry fades", async t => {
  const { heart, model, clock, reminders } = await fixture(t);
  await heart.set(true);
  model.answer = { plans: [{ what: "unit 2", when: "2027-03-01T21:00", ask: "How was it?" }, { what: "unit 3", when: "2027-03-02T12:00", ask: "And unit 3?" }], worry: { level: 3, why: "giving up" } };
  heart.heard("plans", "ok"); await heart.reflect();
  const [first, second] = heart.view().plans;
  clock.now = new Date(2027, 2, 2, 9, 0);
  assert.match(heart.note(), /unit 2 \(was due/);
  model.answer = { results: [{ id: first!.id, kept: false, why: "guests came" }, { id: second!.id, kept: true, why: "" }] };
  heart.heard("guests came, but unit 3 is done", "That happens."); await heart.reflect();
  assert.equal(reminders.size, 0);
  assert.deepEqual(heart.view().kept, { done: 1, total: 2 });
  assert.match(heart.note(), /slipped lately: unit 2 \(guests came\)/);
  assert.equal(heart.view().worry?.level, "quite");
  clock.now = new Date(clock.now.getTime() + 4 * DAY);
  assert.equal(heart.view().worry?.level, "somewhat");
  clock.now = new Date(clock.now.getTime() + 9 * DAY);
  assert.equal(heart.view().worry, null);
});

test("small talk does not carry the exam, a due plan and other notes stay", async t => {
  const { heart, model, clock } = await fixture(t);
  await heart.set(true);
  model.answer = { add: [{ kind: "goal", text: "do well in the statics exam" }, { kind: "likes", text: "football" }], worry: { level: 2, why: "stressed about the exam" }, plans: [{ what: "revise unit 2", when: "2027-03-01T21:00", ask: "How was it?" }] };
  heart.heard("a", "b"); await heart.reflect();
  for (const said of ["nothing much just bored", "but everyone has a new phone", "aaj khana banaya", "a movie for tonight"]) {
    assert.match(heart.note(said), /football/);
    assert.doesNotMatch(heart.note(said), /exam|worried|unit 2/, said);
  }
  for (const said of ["what should I do today", "statics is boring", "my exam went badly", "what do you know about me", "I don't want to live anymore"]) assert.match(heart.note(said), /statics exam/, said);
  assert.equal(heart.note(), heart.note("help me plan my exam"));
  clock.now = new Date("2027-03-01T22:00");
  assert.match(heart.note("bored"), /unit 2 \(was due/);
});

test("deleting wins: over a note on its way, over the reminder, and over the file", async t => {
  const { heart, model, reminders, file, open } = await fixture(t);
  await heart.set(true);
  model.answer = { add: [{ kind: "upset", text: "silly mistakes" }], plans: [{ what: "unit 2", when: "2027-03-01T21:00", ask: "How was it?" }] };
  heart.heard("a", "b"); await heart.reflect();
  assert.equal(await heart.forget(heart.view().notes[0]!.id), true);
  assert.equal(await heart.forget("nothing"), false);
  assert.deepEqual(heart.view().notes, []);
  heart.heard("c", "d");
  model.before = async () => { await heart.forget("all"); };
  await heart.reflect();
  assert.equal(reminders.size, 0);
  assert.doesNotMatch(readFileSync(file, "utf8"), /silly|unit 2/);
  assert.equal(open().view().on, true);
  model.before = async () => {};
  model.answer = "not json";
  heart.heard("e", "f"); await heart.reflect();
  assert.deepEqual(heart.view().notes, []);
  model.answer = { plans: [{ what: "unit 4", when: "2027-03-01T21:00", ask: "How was it?" }] };
  heart.heard("g", "h"); await heart.reflect();
  assert.equal(reminders.size, 1);
  await heart.set(false);
  assert.equal(reminders.size, 0);
  assert.equal(heart.note(), "");
});

test("every answer gets the heart rules, and the notebook only when there is one", async () => {
  const requests: LanguageModelRequest[] = [];
  let notebook = "";
  const brain = new ConversationBrain({ id: "mock", async generate(request) { requests.push(request); return { text: "ok", model: "mock" }; } },
    new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
      catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false }), heart: { note: () => notebook },
    });
  for (const source of ["text", "voice"] as const) {
    notebook = source === "voice" ? "Your notebook: goal" : "";
    await brain.reply("s", [{ role: "user", content: "hi" }], { requestId: source, message: "hi" }, source);
    assert.match(requests.at(-1)!.system, /Caring is not pleasing/);
    assert.equal(requests.at(-1)!.system.includes("Your notebook: goal"), source === "voice");
    assert.match(requests.at(-1)!.system, /Most replies end without a question/);
  }
});

test("independence counts only what was solved alone, and a wrong lesson is asked again", async t => {
  const { dataDir, clock } = await fixture(t);
  const plan = new StudyPlan({ dataDir, now: () => clock.now });
  const change = (kind: StudyChange["kind"], topic = "", value = ""): StudyChange => ({ kind, subject: "Fluid mechanics", exam: "", topic, date: "", value });
  plan.save([change("subject"), change("attempt", "Pressure", "shown"), change("attempt", "Pressure", "hint"), change("attempt", "Buoyancy", "alone")]);
  assert.deepEqual(plan.independence().now, { alone: 1, total: 3 });
  assert.match(plan.note([]), /Solved without help: 1 of 3/);
  assert.doesNotMatch(plan.note([]), /Step back/);
  clock.now = new Date(clock.now.getTime() + 8 * DAY);
  assert.match(plan.note([]), /check once without help: Buoyancy/);
  plan.save([change("correction", "Pressure", "said depth does not matter; it does"), ...Array.from({ length: 5 }, () => change("attempt", "Buoyancy", "alone"))]);
  assert.match(plan.note([]), /5 of 5 questions in the last 7 days, before that 1 of 3\. Step back/);
  assert.match(plan.note([]), /You taught Pressure \(Fluid mechanics\) wrong earlier/);
  plan.save([change("attempt", "Pressure", "hint")]);
  assert.match(plan.note([]), /wrong earlier/);
  plan.save([change("attempt", "Pressure", "alone")]);
  assert.doesNotMatch(plan.note([]), /wrong earlier/);
  plan.save([change("remove_subject")]);
  assert.deepEqual(plan.independence().now, { alone: 0, total: 0 });
});
