import assert from "node:assert/strict";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { ConversationBrain, wantsPcJob } from "../core/brain.ts";
import type { JobCheck } from "../core/browserJob.ts";
import { createDocumentTool } from "../core/integrations/documents.ts";
import { createFileTools } from "../core/integrations/files.ts";
import type { LanguageModelProvider, LanguageModelRequest } from "../core/llm.ts";
import { formatNativeWriteApproval } from "../core/nativeWritePrompt.ts";
import { MemoryLogger } from "../core/observability.ts";
import { PcJob, type PcStep } from "../core/pcJob.ts";
import { MemoryPermissionGrantStore, PermissionRequiredError, PermissionService } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

const step = (kind: PcStep["do"], fields: Partial<PcStep> = {}): PcStep => ({ do: kind, file: "", to: "", folder: "", site: "", text: "", ...fields });
const BORN = "Albert Einstein was born on March 14, 1879.";

/** Made-up files, a pretend Word, website and desktop, and a brain that plays back its plans. */
async function setup(t: TestContext, options: { site?: { checked: JobCheck; answer: string } | (() => Promise<{ checked: JobCheck; answer: string }>); reads?: Record<string, unknown>; replyWaitMs?: number; ask?: string } = {}) {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), "bakshi-pcjob-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = path.join(base, "Papers"), dataDir = path.join(base, "data"), at = (name: string) => path.join(root, name);
  for (const folder of [at("Money"), at("Applications"), path.join(dataDir, "config")]) await mkdir(folder, { recursive: true });
  await writeFile(path.join(dataDir, "config", "file-folders.json"), JSON.stringify({ folders: [root] }));
  await writeFile(at("Money/budget-notes.txt"), "Budget for January\nHostel rent: 6200\nFood: 3500\n");
  await writeFile(at("riya-cv-old.txt"), "Riya Sen\n");
  const files = createFileTools(dataDir, { move: (source, target) => renameSync(source, target), recycle: () => assert.fail("a job never deletes") });
  const documents = createDocumentTool(files, (target, content, change) => writeFileSync(target, `%PDF-${change ? readFileSync(change.source, "utf8") : content}`, { flag: "wx" }),
    { read: async file => [{ text: readFileSync(file, "utf8").slice(5), how: "text" }] });
  const visited: string[] = [], opened: string[] = [], told: string[] = [], requests: LanguageModelRequest[] = [], questions: LanguageModelRequest[] = [];
  let sites = 0;
  const reader: LanguageModelProvider = { id: "reader", generate: async request => { questions.push(request); return { text: JSON.stringify(options.reads ?? {}), model: "reader" }; } };
  const job = new PcJob({ files, documents, model: () => reader, tell: async text => { told.push(text); }, replyWaitMs: options.replyWaitMs ?? 5_000,
    website: { known: async () => true, stop: () => { sites++; }, step: async (input, asked) => {
      visited.push(`${input.url} ${input.goal}`);
      if (options.ask) asked(options.ask);
      return typeof options.site === "function" ? options.site() : options.site ?? { checked: "yes", answer: BORN };
    } },
    desktop: { prepare: async ({ items, split }) => ({ known: false, input: { split, items: items.map(({ name, url, file }) => ({ label: file ? path.basename(file) : name, url, id: file ? `file:${file}` : name })) } }),
      open: async ({ items, split }) => { opened.push(...items.map(({ label }) => label), ...(split ? ["split"] : [])); return { succeeded: true, say: `Opened ${items.length}.`, opened: [], failed: [], note: "" }; } } });
  const permissions = new PermissionService(new MemoryPermissionGrantStore(), 60_000, { enableTrustedWrites: true });
  const tools = new ToolRegistry(permissions, new MemoryLogger());
  job.registerTool(tools);
  let plans: Array<{ steps: PcStep[]; side_by_side?: boolean }> = [];
  const provider: LanguageModelProvider = { id: "mock", generate: async request => {
    requests.push(request);
    const plan = plans.shift();
    if (!plan) return { text: String((request.continuation?.at(-1) as { output?: string } | undefined)?.output ?? "No tool."), model: "mock" };
    const args = JSON.stringify({ side_by_side: false, ...plan });
    return { text: "", model: "mock", output: [{ type: "function_call", call_id: "a", name: "do_pc_job", arguments: args }], toolCalls: [{ callId: "a", name: "do_pc_job", arguments: args }] };
  } };
  const brain = new ConversationBrain(provider, tools, { files, pcJob: job, siteJob: async () => assert.fail("not in a plan"),
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled: true, desktop: true }) });
  /** Says it, and presses Yes when asked. `card` sees what the owner sees, before the yes. */
  async function say(message: string, given: typeof plans, card?: (summary: string, steps: readonly string[]) => void | Promise<void>, before?: string): Promise<string> {
    plans = [...given];
    const turn = (confirmationId?: string) => brain.reply("s", [...(before ? [{ role: "assistant" as const, content: before }] : []), { role: "user", content: message }], { requestId: "r", message, ...(confirmationId ? { confirmationId } : {}) });
    try { return await turn(); } catch (error) {
      if (!(error instanceof PermissionRequiredError)) throw error;
      assert.ok(formatNativeWriteApproval(error.challenge), "the Windows box can show the whole plan");
      const preview = error.challenge.preview;
      await card?.(error.challenge.approvalSummary!, preview && "kind" in preview && preview.kind === "pc_job" ? preview.steps : []);
      await permissions.decideWrite({ challengeId: error.challenge.id, approve: true, method: "authenticated_ui" });
      return turn(error.challenge.id);
    }
  }
  return { at, job, say, visited, opened, told, requests, questions, stops: () => sites };
}

test("a website and a file in one sentence: one plan, one yes, and the file holds what was found (2027-01-02)", async t => {
  const s = await setup(t);
  const plan = { steps: [step("website", { site: "quotes.toscrape.com", text: "find when Albert Einstein was born" }), step("new_file", { to: "einstein.txt", folder: "the Applications folder", text: "{1}" })] };
  const answer = await s.say("On quotes.toscrape.com, find when Albert Einstein was born, and save the date in a new text file einstein.txt in the Applications folder.", [plan], (summary, steps) => {
    assert.match(summary, /^Do these 2 steps: 1\) On quotes\.toscrape\.com, in my own browser: find when .* 2\) Make .*einstein\.txt with: \(what step 1 finds\)\. What I read there goes to my AI model\./);
    assert.ok(steps[1]!.includes(s.at("Applications")), "the card has the whole path");
    assert.deepEqual([s.visited, existsSync(s.at("Applications/einstein.txt"))], [[], false], "nothing happens before the yes");
  });
  assert.equal(readFileSync(s.at("Applications/einstein.txt"), "utf8"), BORN);
  assert.equal(answer, `${BORN} I saved einstein.txt in the folder Applications.`);
  const offered = s.requests[0]!.tools!.map(({ name }) => name);
  assert.ok(offered.includes("do_pc_job"));
  for (const part of ["do_on_website", "create_file", "find_file"]) assert.ok(!offered.includes(part), part);
  assert.deepEqual(s.job.view()?.outcomes.map(one => one?.status), ["done", "done"]);
});

test("a step that is not surely done ends the plan, and he says what he left out", async t => {
  for (const [checked, said] of [["unknown", "I think it is 1879."], ["no", "The page was not there."]] as const) {
    const s = await setup(t, { site: { checked, answer: said } });
    const answer = await s.say("Find Einstein's birthday on quotes.toscrape.com and save it in a file born.txt", [{ steps: [step("website", { site: "https://quotes.toscrape.com", text: "find it" }), step("new_file", { to: "born.txt", text: "Born: {1}" })] }]);
    assert.equal(answer, `${said} So I did not do the rest: born.txt.`);
    assert.equal(existsSync(s.at("born.txt")), false);
    assert.deepEqual(s.job.view()?.outcomes.map(one => one?.status), ["failed", "not_run"]);
  }
});

test("a file is found by its name as people say it; which one of two is asked without telling the model", async t => {
  const s = await setup(t);
  assert.equal(await s.say("Rename my file riya cv old to riya-cv.txt.", [{ steps: [step("rename", { file: "riya cv old", to: "riya-cv" })] }], summary => assert.match(summary, /riya-cv-old\.txt to riya-cv\.txt/)), "riya-cv-old.txt is now called riya-cv.txt.");
  assert.ok(existsSync(s.at("riya-cv.txt")) && !existsSync(s.at("riya-cv-old.txt")));
  await writeFile(s.at("Applications/budget-plan.txt"), "x");
  const before = s.requests.length;
  const question = await s.say("Copy my file budget to the Applications folder", [{ steps: [step("copy", { file: "budget", folder: "Applications" })] }]);
  assert.match(question, /^More than one file fits: .*budget-.*Which one do you mean\?$/);
  assert.match(await s.say("Copy my file holiday to the Applications folder", [{ steps: [step("copy", { file: "holiday", folder: "Applications" })] }]), /^I found no file called “holiday”\. I can only look in Papers\.$/);
  assert.equal(s.requests.length, before + 2, "the names of files did not go back to the model");
  const again = s.requests.length;
  await s.say("the notes", [], undefined, await s.say("Copy my file budget to the Applications folder", [{ steps: [step("copy", { file: "budget", folder: "Applications" })] }]));
  assert.ok(s.requests[again + 1]!.tools?.some(({ name }) => name === "do_pc_job"), "his short answer reaches the plan");
  assert.ok(!(await s.say("the notes", []), s.requests.at(-1)!.tools?.some(({ name }) => name === "do_pc_job")));
});

test("a folder or an ending the model made up does not stop the job; a short answer reaches the plan (2027-01-02)", async t => {
  const s = await setup(t);
  assert.equal(await s.say("Meri budget-notes file ko PDF banao aur Applications folder mein save karo.", [{ steps: [step("convert", { file: "budget-notes.docx", to: "budget.pdf", folder: "Applications" })] }]), "मैंने सेव कर दिया: Applications फ़ोल्डर में budget.pdf।");
  assert.equal(await s.say("Make a new file list.txt with milk and eggs", [{ steps: [step("new_file", { to: "list.txt", folder: "Documents\\Bakshi", text: "milk, eggs" })] }]), "I saved list.txt in the folder Papers.");
  assert.match(await s.say("Make a new file list.txt in the folder Recipes", [{ steps: [step("new_file", { to: "list.txt", folder: "Recipes", text: "x" })] }]), /^I found no folder “Recipes”/);
  assert.equal(await s.say("Rename my folder Money to Budget", [{ steps: [step("rename", { file: "Money", to: "Budget" })] }]), "Money is now called Budget.");
  assert.ok(existsSync(s.at("Budget/budget-notes.txt")));
  assert.match(s.requests.at(-1)!.system, /do_pc_job does all of it/);
});

test("a folder in the wrong place still is the folder, and the copy is renamed, not the original (2027-01-02)", async t => {
  const s = await setup(t);
  assert.match(await s.say("Find my budget notes, copy them to the Applications folder, and rename the copy to january.txt.", [{ steps: [step("copy", { file: "budget-notes", to: "Applications" }), step("rename", { file: "budget-notes", to: "january.txt" })] }]), /is now called january\.txt\.$/);
  assert.ok(existsSync(s.at("Applications/january.txt")) && existsSync(s.at("Money/budget-notes.txt")));
});

test("words instead of the job get one more try (2027-01-02)", async t => {
  const s = await setup(t);
  assert.equal(await s.say("Find my file budget-notes and tell me the rent", []), "No tool.");
  assert.equal(s.requests.length, 2);
  assert.match(s.requests[1]!.system, /nothing has been done/);
});

test("reading: the answer counts only with its words and numbers in the file", async t => {
  const ask = { steps: [step("read", { file: "budget-notes", text: "How much is the hostel rent?" })] }, say = "Find my file budget-notes and tell me how much the hostel rent is.";
  const good = await setup(t, { reads: { proof: "Hostel rent: 6200", found: true, answer: "The hostel rent is 6,200." } });
  assert.equal(await good.say(say, [ask], summary => assert.match(summary, /goes to my AI model/)), "The hostel rent is 6,200.");
  assert.equal(good.questions[0]!.noProviderFallback, true);
  for (const reads of [{ proof: "Hostel rent: 6200", found: true, answer: "The rent is 7200." }, { proof: "rent is cheap", found: true, answer: "It is 6200." }]) {
    assert.match(await (await setup(t, { reads })).say(say, [ask]), /^I think: .* please check it\.$/);
  }
  assert.equal(await (await setup(t, { reads: { proof: "", found: false, answer: "The file says nothing about rent." } })).say(say, [ask]), "The file says nothing about rent.");
  assert.equal(await (await setup(t, { reads: { proof: "", found: false, answer: "" } })).say(say, [ask]), "I read budget-notes.txt, but it does not say that.");
});

test("a text file becomes a PDF without its text going to a model, and nothing is overwritten", async t => {
  const s = await setup(t);
  await writeFile(s.at("Applications/budget.pdf"), "mine");
  const plan = { steps: [step("convert", { file: "budget-notes.txt", to: "budget.pdf", folder: "Applications" })] }, say = "Read my file budget-notes.txt and save it as a PDF called budget in the Applications folder.";
  assert.equal(await s.say(say, [plan], summary => assert.match(summary, /budget \(2\)\.pdf from/)), "I saved budget (2).pdf in the folder Applications.");
  assert.equal(readFileSync(s.at("Applications/budget.pdf"), "utf8"), "mine");
  assert.match(readFileSync(s.at("Applications/budget (2).pdf"), "utf8"), /^%PDF-Budget for January/);
  assert.ok(!JSON.stringify([s.requests, s.questions]).includes("6200"));
  // Somebody makes the same file between the card and the yes.
  const taken = await s.say(say, [plan], () => writeFileSync(s.at("Applications/budget (3).pdf"), "theirs"));
  assert.match(taken, /^That did not work: budget \(3\)\.pdf\. .*never overwrite/);
  assert.equal(readFileSync(s.at("Applications/budget (3).pdf"), "utf8"), "theirs");
});

test("steps build on each other, and what was made is opened side by side", async t => {
  const s = await setup(t);
  const answer = await s.say("Find my riya cv, turn it into a PDF, and open Internshala next to it.", [{ side_by_side: true, steps: [step("convert", { file: "riya cv", to: "riya-cv.pdf" }), step("open", { file: "riya-cv.pdf" }), step("open", { to: "Brave", site: "https://internshala.com/" })] }],
    summary => assert.match(summary, /2\) Open .*riya-cv\.pdf and https:\/\/internshala\.com\/ in your own Brave, side by side\./));
  assert.equal(answer, `I saved riya-cv.pdf in the folder Papers. Opened 2.`);
  assert.deepEqual(s.opened, ["riya-cv.pdf", "Brave", "split"]);
});

test("a wrong plan is refused before the owner is asked, and the model may correct it", async t => {
  const s = await setup(t), site = step("website", { site: "quotes.toscrape.com", text: "find it" });
  const wrong: Array<[PcStep[], RegExp, string?]> = [
    [[site, step("new_file", { to: "a.txt", text: "Born on 14 March 1879" })], /Put \{1\}/],
    [[step("read", { file: "budget-notes", text: "rent?" }), step("website", { site: "quotes.toscrape.com", text: "search for {1}" })], /cannot use the result/],
    [[step("new_file", { to: "a.txt", text: "{2}" })], /\{2\} is not an earlier/],
    [[step("website", { site: "www.google.com", text: "find it" })], /robot check/],
    [[step("website", { site: "http://192.168.0.1/", text: "find it" })], /./],
    [[step("new_file", { to: "a.bat", text: "calc" })], /ends in/],
    [[step("rename", { file: "riya cv", to: "riya.bat" })], /end in \.txt/],
    [[step("new_file", { to: "..\\a.txt", text: "x" })], /file name alone/],
    [[step("open", { file: path.join(path.dirname(path.dirname(s.at("x"))), "data", "config", "file-folders.json") })], /./],
    [[step("open", { file: "C:\\Windows\\win.txt" })], /./],
    [[site], /leaves out the file/],
    [[step("convert", { file: "budget-notes", to: "budget.pdf" })], /leaves out the folder Applications/, "Turn my file budget-notes into a PDF and save it in the Applications folder"],
    [[step("read", { file: "budget-notes", text: "Read the contents" }), step("new_file", { to: "a.pdf", text: "{1}" })], /use one convert/],
    [[step("read", { file: "budget-notes", text: "Read the budget-notes.txt file." }), step("new_file", { to: "a.pdf", text: "{1}" })], /use one convert/],
    [[step("copy", { file: "budget-notes", folder: "C:\\Windows" })], /./],
    [[...Array.from({ length: 5 }, (_, i) => step("website", { site: "quotes.toscrape.com", text: `${i} ${"find a long thing ".repeat(20)}` })), step("new_file", { to: "a.txt", text: "{1}{2}{3}{4}{5}" })], /too much for one yes/],
  ];
  for (const [steps, why, message = "Find it and save it in a file"] of wrong) {
    const answer = await s.say(message, [{ steps }], () => assert.fail(`asked for ${JSON.stringify(steps)}`));
    assert.match(answer, /"succeeded":false/);
    assert.match(answer, why);
  }
  assert.match(await s.say("Find it on quotes.toscrape.com and note it in born.txt, a file", [{ steps: [site] }], () => assert.fail("half a plan")), /leaves out born\.txt/);
  const right = { steps: [site, step("new_file", { to: "a.txt", text: "{1}" })] };
  assert.match(await s.say("Find it and save it in a file", [{ steps: wrong[0]![0] }, right]), /I saved a\.txt/);
});

test("Stop ends the job at once, a long one tells its result by itself, and a click is asked for", async t => {
  let finish = () => {};
  const slow = () => new Promise<{ checked: JobCheck; answer: string }>(resolve => { finish = () => resolve({ checked: "yes", answer: BORN }); });
  const plan = { steps: [step("website", { site: "quotes.toscrape.com", text: "find it" }), step("new_file", { to: "a.txt", text: "{1}" })] }, say = "Find it and save it in a file";
  const s = await setup(t, { site: slow, replyWaitMs: 10 });
  assert.equal(await s.say(say, [plan]), "I'm working on it. I'll tell you when it's done.");
  assert.match(await s.say(say, [plan], () => assert.fail("one job at a time")), /Another job is still running/);
  const { id } = s.job.view()!;
  assert.equal(s.job.stop("another"), false);
  assert.equal(s.job.stop(undefined, Date.now() - 60_000), false, "an old spoken stop is not for this job");
  assert.equal(s.job.stop(id), true);
  await pause(10);
  finish();
  await pause(20);
  assert.deepEqual([s.job.view()?.phase, s.stops(), existsSync(s.at("a.txt")), s.told], ["finished", 1, false, []]);

  assert.match(await s.say(say, [plan]), /working on it/);
  finish();
  for (let i = 0; i < 100 && !s.told.length; i++) await pause(5);
  assert.deepEqual(s.told, [`${BORN} I saved a.txt in the folder Papers.`]);

  const asks = await setup(t, { site: slow, ask: "Submit" });
  assert.equal(await asks.say(say, [plan]), "I need your click in the browser panel before I press “Submit”.");
  finish();
});

test("a plan is offered for files by name and for several parts, not for a full path, an edit or one document", () => {
  for (const yes of ["Find my file budget-notes and tell me the rent", "Rename my file a.txt to b.txt", "Find my resume, turn it into a PDF, and open Internshala next to it", "On books.toscrape.com find the price and save it as a PDF", "On https://books.toscrape.com/ find the price and save it in a file", "Meri budget-notes file ko PDF banao aur Applications folder mein save karo.", "मेरी बजट फ़ाइल ढूँढो", "Turn my file budget-notes into a PDF and save it in the Applications folder", "Turn my file budget-notes into a PDF"]) assert.ok(wantsPcJob(yes), yes);
  for (const no of ["Read C:\\Papers\\a.txt", "Edit my file a.txt", "Delete the file a.txt", "Undo the last file change", "Turn my resume.docx into a PDF", "Write a leave letter as a Word file", "On books.toscrape.com find the price", "What is the weather today?", "Meri budget file hata do"]) assert.ok(!wantsPcJob(no), no);
});
