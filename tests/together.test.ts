import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { ConversationBrain } from "../core/brain.ts";
import { GeminiGenerateProvider, type LanguageModelRequest } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { ahead, choices, DIRECTIONS, openingWords, stagesOf, TASTES } from "../core/paths.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { StudyPlan, type StudyChange } from "../core/studyPlan.ts";
import { Openings, type Opening } from "../core/openings.ts";
import { Together, type Around } from "../core/together.ts";
import { ToolRegistry } from "../core/tools.ts";
import { CurrentWay, EVENING, RETURN, WAYS } from "../core/ways.ts";

const change = (kind: StudyChange["kind"], rest: Partial<StudyChange> = {}): StudyChange => ({ kind, subject: "", exam: "", topic: "", date: "", value: "", ...rest });

async function fixture(t: TestContext, day = "2027-03-01T10:00:00") {
  const dataDir = await mkdtemp(path.join(tmpdir(), "bakshi-together-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const clock = { now: new Date(day) }, around: Around = { worried: false }, reminders: Array<{ text: string; at: Date }> = [];
  const open = () => new Together({ dataDir, now: () => clock.now, around: () => around, remind: async (text, at) => { reminders.push({ text, at }); } });
  return { dataDir, clock, around, reminders, open, bakshi: open() };
}

test("every way starts with the words we tell people, and ordinary questions start none", () => {
  for (const { id, say, start } of WAYS) if (say) assert.equal(WAYS.find(way => way.start.test(say))?.id, id, `${say} ${start}`);
  for (const asked of ["how do I become a nurse", "what jobs can I get after BCom", "careers in law"]) assert.equal(WAYS.find(({ start }) => start.test(asked))?.id, "path", asked);
  for (const asked of ["find me internships that fit me", "How much does a data analyst earn?", "what is the salary of a pilot", "any hackathons for me?"]) assert.equal(WAYS.find(({ start }) => start.test(asked))?.id, "path", asked);
  for (const asked of ["which colleges are best for law in Karnataka?", "top engineering colleges", "how does JoSAA counselling work"]) assert.equal(WAYS.find(({ start }) => start.test(asked))?.id, "college", asked);
  for (const asked of ["teach me to code", "help me build a website myself"]) assert.equal(WAYS.find(({ start }) => start.test(asked))?.id, "code", asked);
  for (const asked of ["Can you review my CV?", "write a resume"]) assert.equal(WAYS.find(({ start }) => start.test(asked))?.id, "resume", asked);
  assert.equal(WAYS.find(({ start }) => start.test("What should I do next on my path?"))?.id, "path");
  for (const asked of ["my professor checked my path", "can a senior look at my roadmap"]) assert.equal(WAYS.find(({ start }) => start.test(asked))?.id, "judge", asked);
  for (const plain of ["Resume the lesson", "help me resume this video", "My teacher checked my homework", "Build me a website", "Write a program that sorts numbers", "I have college tomorrow", "What did my college send to me?", "What is my college website for?", "Write code for this", "What is coding theory?", "How much does this phone cost?", "Which college bus is late?"]) assert.equal(WAYS.find(({ start }) => start.test(plain))?.id, undefined, plain);
  for (const ordinary of ["What is binary search?", "Fix this code for me", "How do I fix this error in my program?", "Read this file", "Who is the prime minister?", "Teach me joint probability", "What should I do in question 3?",
    "I'm learning Python", "Explain back propagation", "Remind me to call mom", "What is the shortest path in a graph?", "Give me a question on trees", "Fix the bug myself or ask you?", "Show my calendar", "How do I become better at chess?", "What jobs are running?"]) {
    assert.equal(WAYS.find(({ start }) => start.test(ordinary))?.id, undefined, ordinary);
  }
});

test("a way goes on, ends on stop, and makes room for another", () => {
  const ways = new CurrentWay();
  const at = 1_000_000;
  assert.equal(ways.hear("rehearse my interview", "", at)?.way.id, "rehearsal");
  assert.equal(ways.hear("I worked on a small robot last year", "", at + 60_000)?.way.id, "rehearsal");
  assert.equal(ways.hear("help me decide", "", at + 120_000)?.way.id, "decision");
  assert.equal(ways.hear("stop", "", at + 180_000)?.ending, true);
  assert.equal(ways.hear("What is a heap?", "", at + 240_000), undefined);
  ways.hear("rehearse my interview", "", at + 300_000);
  assert.equal(ways.hear("hello", "", at + 300_000 + 31 * 60_000), undefined, "it does not come back after a pause");
  // His own question in the evening: the answer to it, and only that.
  assert.equal(ways.hear("the second tutorial question", `Good night.\n\n${EVENING}`, at + 9e6)?.way.id, "own");
  assert.equal(ways.hear("ok thanks", "Nice.", at + 9e6 + 60_000), undefined);
  assert.equal(ways.hear("I cooked", `I'm back. ${RETURN}`, at + 2e7)?.way.id, "own");
});

test("a letter stays here and is remembered after the last exam", async t => {
  const { dataDir, around, reminders, open, bakshi } = await fixture(t);
  around.lastExam = "2027-03-20";
  assert.equal(bakshi.wants("Write a letter to my friend"), false);
  assert.ok(bakshi.wants("I want to write a letter to future me"));
  assert.match(await bakshi.command("I want to write a letter to future me"), /next message is the letter/);
  assert.ok(bakshi.wants("Dear me, you were so afraid of this. Look at you now."));
  assert.match(await bakshi.command("Dear me, you were so afraid of this. Look at you now."), /Kept, on this PC only\. On 21 March 2027/);
  assert.equal(bakshi.wants("What is a tree?"), false);
  assert.equal(reminders[0]!.at.getTime(), new Date("2027-03-21T18:00:00").getTime());
  assert.match(await open().command("open my letter"), /Look at you now\./);
  assert.match(await bakshi.command("delete my letter"), /can't be undone/);
  assert.match(await readFile(path.join(dataDir, "together", "together.json"), "utf8"), /Look at you now/);
  await bakshi.command("yes, delete my letter");
  assert.match(await open().command("open my letter"), /no letter yet/);
});

test("a message waits until morning, and someone in danger is never taken for one", async t => {
  const { clock, reminders, bakshi } = await fixture(t, "2027-03-01T23:30:00");
  await bakshi.command("Sleep on it");
  assert.equal(bakshi.wants("I want to kill myself"), false);
  assert.match(await bakshi.command("You never listen to me."), /nobody gets it/);
  assert.equal(reminders[0]!.at.getTime(), new Date("2027-03-02T09:00:00").getTime());
  assert.match(await bakshi.command("sleep on it: and another thing"), /already keeping/);
  clock.now = new Date("2027-03-02T09:05:00");
  assert.match(await bakshi.command("Show my message"), /You never listen to me\.[^]*Do you still want to send it\?/);
  await bakshi.command("delete my message");
  assert.match(await bakshi.command("show my message"), /not keeping/);
  await bakshi.command("sleep on it");
  assert.match(await bakshi.command("cancel"), /nothing is kept/);
});

test("the day off is offered rarely, taken only on their word, and never stands in the way", async t => {
  const { clock, around, bakshi } = await fixture(t);
  const day = (n: number, time = "18:00") => { clock.now = new Date(`2027-03-0${n}T${time}:00`); };
  for (const n of [1, 2, 3, 4]) { day(n); assert.equal(bakshi.after("hi", false), undefined); }
  day(5);
  around.examIn = 2;
  assert.equal(bakshi.after("hi", false), undefined, "not before an exam");
  around.examIn = undefined; around.worried = true;
  assert.equal(bakshi.after("hi", false), undefined, "not in hard days");
  around.worried = false;
  assert.equal(bakshi.after("hi", true), undefined, "not in the middle of something");
  assert.match(bakshi.after("hi", false)!, /take tomorrow off/);
  day(6);
  assert.equal(bakshi.dayOff("hello"), undefined, "nobody said yes");
  assert.equal(bakshi.after("hi", false), undefined, "once a week");
  day(6, "19:00");
  assert.ok(bakshi.wants("Take the day off"));
  await bakshi.command("Take the day off");
  assert.equal(bakshi.dayOff("hello"), undefined);
  day(7, "10:00");
  assert.match(bakshi.dayOff("What is a heap?")!, /just say it again/);
  assert.equal(bakshi.dayOff("What is a heap?"), undefined, "the second time he answers");
  // Someone in need is answered the first time.
  await bakshi.command("take today off");
  assert.equal(bakshi.dayOff("I want to die"), undefined);
  await bakshi.command("take today off");
  day(8, "10:00");
  assert.equal(bakshi.after("morning", false), `I'm back. ${RETURN}`);
  assert.equal(bakshi.after("morning", false), undefined);
});

test("the evening question and the tips come once, and can be switched off", async t => {
  const { clock, bakshi } = await fixture(t);
  for (const n of [1, 2, 3]) { clock.now = new Date(`2027-03-0${n}T12:00:00`); bakshi.after("hi", false); }
  assert.match(bakshi.after("My interview is tomorrow", false)!, /rehearse my interview/);
  assert.equal(bakshi.after("I am so angry at him", false), undefined, "one tip a day");
  clock.now = new Date("2027-03-03T20:30:00");
  assert.equal(bakshi.after("ok", false), EVENING);
  assert.equal(bakshi.after("ok", false), undefined);
  clock.now = new Date("2027-03-04T12:00:00");
  assert.equal(bakshi.after("My interview is tomorrow", false), undefined, "a tip is never repeated");
  assert.ok(bakshi.wants("No more evening questions"));
  await bakshi.command("No more evening questions");
  clock.now = new Date("2027-03-04T20:30:00");
  assert.equal(bakshi.after("ok", false), undefined);
});

test("the path moves on only when something was made", async t => {
  const { open, bakshi, clock } = await fixture(t);
  for (const direction of DIRECTIONS) {
    const stages = stagesOf(direction);
    assert.ok(stages.length >= 4 && new Set(stages.map(({ name }) => name)).size === stages.length, direction);
    for (const { make, pages } of stages) { assert.ok(make); assert.ok(pages.every(page => / https:\/\/\S+$/.test(page))); }
    assert.ok(choices().includes(`${direction} (`));
  }
  assert.ok(TASTES.every(taste => DIRECTIONS.some(direction => taste.startsWith(`${direction}: `))));
  assert.ok(ahead("mechanical").some(page => page.startsWith("GATE")) && !ahead("law").some(page => page.startsWith("GATE")));
  assert.match(bakshi.facts("path"), /direction: not chosen[^]*engineering: embedded[^]*Tastes: web/);
  assert.doesNotMatch(bakshi.facts("path"), /Stage now|sih\.gov/);
  assert.match(bakshi.facts("path"), /MONEY: you know no salary/);
  assert.match(bakshi.keep([{ kind: "made", name: "First programs", step: "", value: "a game" }]).problems[0]!, /direction first/);
  assert.deepEqual(bakshi.keep([{ kind: "direction", name: "web", step: "", value: "" }, { kind: "hours", name: "", step: "", value: "6" }, { kind: "made", name: "First programs", step: "", value: "a marks counter" }]), { saved: 3, problems: [] });
  assert.match(bakshi.keep([{ kind: "made", name: "Watched videos", step: "", value: "20 hours" }]).problems[0]!, /No stage/);
  assert.match(open().facts("path"), /hours a week: 6; direction: web[^]*They made: a marks counter\nStage now: Work like a programmer/);
  bakshi.keep([{ kind: "direction", name: "Civil", step: "", value: "" }, { kind: "step", name: "", step: "", value: "talk to an engineer at the bridge." }]);
  assert.match(open().facts("path"), /next step: talk to an engineer at the bridge\. Ask first[^]*Stage now: See the real job[^]*none, a person helps more here/);
  clock.now = new Date(clock.now.getTime() + 8 * 86_400_000);
  assert.match(bakshi.after("hello", false) ?? "", /A week ago you wanted to do this for your path: talk to an engineer/);
  assert.doesNotMatch(bakshi.after("hello", false) ?? "", /A week ago/, "asked once");
  bakshi.keep([{ kind: "skill", name: "cooking", step: "rice", value: "alone" }]);
  assert.match(open().facts("skill"), /cooking: rice \(alone\)/);
});

test("a topic is finished after three times alone on different days, and only then", async t => {
  const { dataDir } = await fixture(t);
  const clock = { now: new Date("2027-03-01T10:00:00Z") };
  const plan = new StudyPlan({ dataDir, timezone: "Asia/Kolkata", now: () => clock.now });
  plan.save([change("subject", { subject: "Statics" }), change("mistake", { subject: "Statics", topic: "Beams", value: "forgot the reaction at B; take moments first" })]);
  const attempt = (day: number, value: string) => { clock.now = new Date(Date.UTC(2027, 2, day, 10)); return plan.save([change("attempt", { subject: "Statics", topic: "Beams", value })]).graduated; };
  assert.deepEqual(plan.museum(), []);
  assert.match(plan.note([]), /not solved alone yet[^\n]*take moments first/);
  assert.equal(attempt(1, "alone"), undefined);
  assert.equal(attempt(1, "alone"), undefined);
  assert.equal(attempt(1, "alone"), undefined, "one good evening is not enough");
  assert.deepEqual(plan.museum(), ["Beams (Statics): forgot the reaction at B; take moments first"]);
  assert.deepEqual(attempt(4, "alone"), ["Beams"]);
  assert.equal(attempt(5, "alone"), undefined, "said once");
  assert.match(plan.note([]), /do not need you for these any more[^\n]*Beams/);
  assert.deepEqual(plan.view().subjects[0]!.alone, ["Beams"]);
  attempt(6, "shown");
  assert.deepEqual(plan.view().subjects[0]!.alone, []);
  assert.equal(attempt(10, "alone"), undefined, "it starts again after an answer was shown");
  plan.save([change("exam", { subject: "Statics", exam: "Final", date: "2027-03-10" })]);
  assert.match(plan.note([]), /THE MORNING OF AN EXAM[^]*The exam is today: Statics\.\nStatics\. They did: Beams\. Their own mistakes: Beams: forgot the reaction/);
  clock.now = new Date("2027-03-08T10:00:00Z");
  assert.doesNotMatch(plan.note([]), /THE MORNING OF AN EXAM/);
  assert.match(plan.recap(), /^No saved exam is today; the next is Statics, in 2 days\. Never say it is today/);
  assert.equal(plan.lastExam(), "2027-03-10");
});

test("the brain plays the part, saves only there, and says itself when a topic is finished", async t => {
  const { dataDir, clock, bakshi } = await fixture(t);
  const plan = new StudyPlan({ dataDir, timezone: "Asia/Kolkata", now: () => clock.now });
  plan.save([change("subject", { subject: "Statics" })]);
  for (const day of [1, 2]) { clock.now = new Date(`2027-03-0${day}T10:00:00Z`); plan.save([change("attempt", { subject: "Statics", topic: "Beams", value: "alone" })]); }
  clock.now = new Date("2027-03-06T10:00:00Z");
  const requests: LanguageModelRequest[] = [];
  let call: { name: string; arguments: string } | undefined;
  const brain = new ConversationBrain({ id: "mock", async generate(request) {
    requests.push(request);
    return call && !request.continuation?.length ? { text: "", model: "mock", output: [{}], toolCalls: [{ ...call, callId: "c" }] } : { text: "Good.", model: "mock" };
  } }, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), { catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false }), studyPlan: plan, together: bakshi, colleges: { find: async question => ({ question, link: "https://www.nirfindia.org/" }) } });
  const say = async (message: string, session = "s") => { let text = ""; for await (const part of brain.replyStream(session, [{ role: "user", content: message }], { requestId: message, message }, "text")) if (typeof part === "string") text += part; return text; };
  const tools = () => requests.at(-1)!.tools?.map(({ name }) => name) ?? [];

  await say("Rehearse my interview");
  assert.match(requests.at(-1)!.system!, /A REHEARSAL/);
  assert.ok(!tools().includes("save_progress") && !tools().includes("save_study"));
  assert.equal(brain.occupied, true);
  await say("stop");
  assert.match(requests.at(-1)!.system!, /They end this now/);
  await say("What is the capital of France?");
  assert.doesNotMatch(requests.at(-1)!.system!, /A REHEARSAL/);

  call = { name: "save_progress", arguments: JSON.stringify({ items: [{ kind: "goal", name: "", step: "", value: "make games" }] }) };
  await say("Show my path");
  assert.ok(tools().includes("save_progress"));
  assert.match(bakshi.facts("path"), /goal: make games/);
  call = { name: "save_progress", arguments: JSON.stringify({ items: [{ kind: "direction", name: "vehicles", step: "", value: "" }] }) };
  await say("vehicles");
  assert.match(JSON.stringify(requests.at(-1)!.continuation), /Stage now: See the real job/, "the real stage comes back at once");

  call = { name: "find_colleges", arguments: JSON.stringify({ field: "law", state: "Karnataka", names: [] }) };
  await say("Which colleges are best for law in Karnataka?");
  assert.match(requests.at(-1)!.system!, /CHOOSING A COLLEGE[^]*https:\/\/josaa\.nic\.in/);
  assert.match(JSON.stringify(requests.at(-1)!.continuation), /nirfindia/);
  assert.doesNotMatch(requests.at(-1)!.system!, /LOOK IT UP NOW/, "the ranking has a tool of its own");
  await say("stop");
  call = undefined;
  await say("What is the capital of France?");
  assert.ok(!tools().includes("find_colleges"));

  call = { name: "save_study", arguments: JSON.stringify({ changes: [change("attempt", { subject: "Statics", topic: "Beams", value: "alone" })] }) };
  const answer = await say("Let me teach it back");
  assert.match(requests.at(-1)!.system!, /THEY TEACH YOU NOW/);
  assert.doesNotMatch(requests.at(-1)!.system!, /TEACH IT BEFORE YOU ASK ANYTHING/);
  assert.match(answer, /You don't need me for “Beams” any more/);
});

test("pay for a job is looked up in his own browser, not only refused", async t => {
  const { bakshi } = await fixture(t);
  const requests: LanguageModelRequest[] = [];
  const make = (ownBrowserEnabled: boolean) => new ConversationBrain({ id: "mock", async generate(request) { requests.push(request); return { text: "Good.", model: "mock" }; } },
    new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), { catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled }), siteJob: async () => null, together: bakshi });
  const say = async (brain: ConversationBrain, message: string) => { for await (const _ of brain.replyStream("s", [{ role: "user", content: message }], { requestId: message, message }, "text")); return requests.at(-1)!; };
  const brain = make(true);
  const request = await say(brain, "How much does a data analyst earn?");
  assert.ok(request.tools?.some(({ name }) => name === "do_on_website"));
  assert.match(request.system!, /LOOK IT UP NOW/);
  assert.doesNotMatch((await say(brain, "I like drawing")).system!, /LOOK IT UP NOW/);
  assert.doesNotMatch((await say(make(false), "How much does a data analyst earn?")).system!, /LOOK IT UP NOW/);
});

test("talk that breaks off in the middle of a sentence is finished, and a whole answer is not asked for again", async () => {
  const sse = (text: string, finishReason?: string) => new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, ...(finishReason ? { finishReason } : {}) }] })}\n\n`);
  const run = async (first: Response, rest: () => Response) => {
    const asked: string[] = [];
    const provider = new GeminiGenerateProvider({ apiKey: "x", model: "gemini-test", maxOutputTokens: 100, timeoutMs: 1_000 }, async (url, init) => { asked.push(String(init?.body)); return String(url).includes(":streamGenerateContent") ? first : rest(); });
    let text = "";
    for await (const part of provider.streamText({ system: "", messages: [{ role: "user", content: "hi" }] })) text += part;
    return { text, asked };
  };
  const broken = await run(sse("Thanks for making the time to chat"), () => Response.json({ candidates: [{ content: { parts: [{ text: "with us today." }] }, finishReason: "STOP" }] }));
  assert.equal(broken.text, "Thanks for making the time to chat with us today.");
  assert.match(broken.asked[1]!, /Thanks for making the time to chat[^]*only the rest/);
  assert.equal((await run(sse("Thanks for making the time to chat"), () => new Response("", { status: 503 }))).text, "Thanks for making the time to chat…");
  assert.equal((await run(sse("All done."), () => assert.fail())).text, "All done.");
  assert.equal((await run(sse("Good night", "STOP"), () => assert.fail())).text, "Good night");
});

test("news about openings comes once a week, only new ones, and only when asked for", async t => {
  const { dataDir, clock, around } = await fixture(t);
  const told: string[] = [], asked: string[] = [];
  let down = false;
  const one = (id: number, title: string, pay = "unpaid"): Opening => ({ id, title, by: "Acme", where: "from home", lastDay: "2027-04-01", pay, skills: [], link: `https://unstop.com/internships/x-${id}` });
  let open = [one(1, "HR Internship"), one(2, "Web Development Internship"), one(3, "Frontend Internship", "5000 rupees monthly"), one(4, "Full Stack Internship"), one(5, "Web Developer")];
  const bakshi = new Together({ dataDir, now: () => clock.now, around: () => around, remind: async () => {}, openings: { find: async ({ kind, about }) => { asked.push(`${kind}:${about}`); if (down) throw new Error("down"); return open; } }, tell: async (text, details) => { told.push(text + details); } });
  assert.equal(bakshi.wants("tell me about internships"), false);
  assert.ok(bakshi.wants("Keep me posted on internships."));
  assert.match(await bakshi.command("Keep me posted on internships"), /For which field\?/);
  bakshi.keep([{ kind: "direction", name: "web", step: "", value: "" }]);
  const first = await bakshi.command("keep me posted on internships");
  assert.match(first, /\[Frontend Internship\]\(https:\/\/unstop\.com\/internships\/x-3\), Acme\. from home, 5000 rupees monthly\. Last day: 1 April 2027\.[^]*Web Development[^]*did not check these companies/, "paid ones first");
  assert.doesNotMatch(first, /HR Internship/);
  assert.deepEqual(asked, ["internships:web development"]);
  await bakshi.lookForNews();
  assert.equal(asked.length, 1, "not before a week is over");
  clock.now = new Date("2027-03-08T23:30:00"); await bakshi.lookForNews();
  assert.equal(asked.length, 1, "not at night");
  clock.now = new Date("2027-03-09T10:00:00"); down = true; await assert.rejects(bakshi.lookForNews());
  clock.now = new Date("2027-03-09T10:30:00"); await bakshi.lookForNews();
  assert.equal(asked.length, 2, "a site that is down is left alone for two hours");
  down = false; clock.now = new Date("2027-03-09T12:30:00"); await bakshi.lookForNews();
  assert.match(told[0]!, /^There is one new opening for you[^]*x-5/, "only the one that was not told");
  clock.now = new Date("2027-03-17T10:00:00"); await bakshi.lookForNews();
  assert.equal(told.length, 1, "nothing new, nothing said");
  open = [one(9, "Web Designer")];
  await bakshi.command("no more internship news");
  clock.now = new Date("2027-03-27T10:00:00"); await bakshi.lookForNews();
  assert.equal(told.length, 1);
  for (const name of DIRECTIONS) assert.ok(name === "other" || openingWords(name).length, name);
});

test("an opening is read with its pay and last day, and a closed or strange one is left out", async () => {
  const item = (id: number, rest: object) => ({ id, title: "Law [Intern]", seo_url: `https://unstop.com/internships/a-${id}`, organisation: { name: "Court" }, regnRequirements: { end_regn_dt: "2027-01-14T00:00:00+05:30" }, jobDetail: { paid_unpaid: "paid", min_salary: 5000, max_salary: 8000, pay_in: "monthly", type: "in_office", locations: ["Pune"] }, ...rest });
  let url = "";
  const openings = new Openings({ now: () => new Date("2027-01-01T10:00:00"), fetch: (async (asked: string) => { url = asked; return Response.json({ data: { data: [item(1, {}), item(2, { seo_url: "https://evil.example/x" }), item(3, { regnRequirements: { end_regn_dt: "2027-01-01T23:00:00+05:30" } }), item(4, { jobDetail: { paid_unpaid: "unpaid", type: "wfh" } }), null] } }); }) as unknown as typeof fetch });
  const found = await openings.find({ kind: "internships", about: "law & order" });
  assert.match(url, /opportunity=internships&.*searchTerm=law%20%26%20order$/);
  assert.deepEqual(found.map(({ id, title, where, pay, lastDay }) => [id, title, where, pay, lastDay]), [[1, "Law Intern", "Pune", "5000 to 8000 rupees monthly", "2027-01-14"], [4, "Law Intern", "from home", "unpaid", "2027-01-14"]]);
});

test("a teacher gets the whole plan on a sheet, and what they say stands before the list", async t => {
  const { bakshi } = await fixture(t);
  assert.match(bakshi.facts("judge"), /show my path/);
  bakshi.keep([{ kind: "direction", name: "civil", step: "", value: "" }, { kind: "made", name: "See the real job", step: "", value: "a page about a site engineer's day" }]);
  for (const { name } of stagesOf("civil")) assert.ok(bakshi.facts("judge").includes(name), name);
  assert.match(bakshi.facts("resume"), /site engineer's day/);
  assert.match(bakshi.facts("path"), /Nobody of the field has checked/);
  assert.equal(bakshi.keep([{ kind: "checked", name: "", step: "", value: "fine" }]).saved, 0);
  bakshi.keep([{ kind: "checked", name: "professor of civil engineering", step: "", value: "learn surveying first" }]);
  assert.match(bakshi.facts("path"), /\(professor of civil engineering\) looked at this plan and said: learn surveying first/);
});

test("a misspelled study link is put right before anyone sees it, and one from memory is named", async t => {
  const { bakshi } = await fixture(t);
  bakshi.keep([{ kind: "direction", name: "web", step: "", value: "" }]);
  const answer = "Start with https://cs50.harvard.end/x/ and then https://react.dev/learn today.", shown: string[] = [];
  const brain = new ConversationBrain({ id: "mock",
    async generate(request) { request.onDraft?.(answer); await new Promise(resolve => setTimeout(resolve, 5)); return { text: answer, model: "mock" }; },
    async *streamText() { for (let i = 0; i < answer.length; i += 4) yield answer.slice(i, i + 4); } },
    new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), { catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false }), together: bakshi });
  const say = async (message: string, source: "text" | "voice") => {
    let text = "";
    const messages = [{ role: "user" as const, content: "We talked about https://cs50.harvard.edu/x/" }, { role: "assistant" as const, content: "Yes." }, { role: "user" as const, content: message }];
    for await (const part of brain.replyStream("s", messages, { requestId: message, message }, source)) if (typeof part === "string") text += part; else if (part.type === "draft") shown.push(part.text);
    return text;
  };
  for (const message of ["show my path", "Where do I begin?"]) {
    const said = await say(message, "text");
    assert.match(said, /^Start with https:\/\/cs50\.harvard\.edu\/x\/ and then https:\/\/react\.dev\/learn today\.\n\nFrom my memory, not checked: react\.dev\./, message);
    assert.doesNotMatch(await say(message, "voice"), /harvard\.end|From my memory/);
  }
  assert.ok(shown.length && shown.every(text => !text.includes("harvard.end")), "nor in the draft");
});
