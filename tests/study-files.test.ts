import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { deflateRawSync } from "node:zlib";
import { ConversationBrain } from "../core/brain.ts";
import { readStudyFile, readZip, rowsFromLines } from "../core/integrations/studyReader.ts";
import type { LanguageModelProvider } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { StudyFiles, type StudyRequest } from "../core/studyFiles.ts";
import { asksForQuestion, asksOverview, fairOverview, ownTests, papersIn, unfinishedOverview, fairTable, inventedQuestion, rushed, opensUnit, fairPlan, saysNext, startsPlan, unclear } from "../core/studyLesson.ts";
import { markdown } from "../core/studyPage.ts";
import { createPcMediaTool } from "../core/integrations/pcMedia.ts";
import { ToolRegistry } from "../core/tools.ts";

/** A small zip; `claim` lies about the unpacked size, `link` marks a symbolic link. */
function zip(entries: Array<{ name: string; data: string; claim?: number; link?: true }>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const { name, data, claim, link } of entries) {
    const body = deflateRawSync(Buffer.from(data));
    const title = Buffer.from(name);
    const size = claim ?? Buffer.byteLength(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(size, 22); local.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(body.length, 20); entry.writeUInt32LE(size, 24); entry.writeUInt16LE(title.length, 28);
    if (link) entry.writeUInt32LE(0xa1ff0000, 38);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, title, body);
    central.push(entry, title);
    offset += 30 + title.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const body = (data: Buffer | string) => new Blob([typeof data === "string" ? data : new Uint8Array(data)]).stream();

async function fixture(t: TestContext, options: ConstructorParameters<typeof StudyFiles>[0] | object = {}) {
  const home = await realpath(await mkdtemp(path.join(tmpdir(), "bakshi-study-")));
  t.after(() => rm(home, { recursive: true, force: true }));
  const dataDir = path.join(home, "data");
  const course = path.join(home, "Semester");
  const put = async (name: string, text: string) => {
    await mkdir(path.dirname(path.join(course, name)), { recursive: true });
    await writeFile(path.join(course, name), text);
  };
  await put("sem/Rivers/unit 1.txt", "Meanders form where a river bends. Oxbow lakes are cut-off meanders.");
  await put("sem/Rivers/papers/SEE 2025.txt", "1 a. Explain how an oxbow lake forms. 5 marks");
  await put("sem/Rivers/papers/TT1-2026.txt", "1. Draw a meander. 4 marks");
  await put("sem/Cooking/bread.md", "Yeast makes the dough rise.");
  await put("sem/Cooking/setup.exe", "not read");
  return { dataDir, course, put, home, files: new StudyFiles({ dataDir, ...options }) };
}

test("a course folder becomes subjects, a truthful list, searchable pages and old papers", async t => {
  const { files, course, dataDir, put } = await fixture(t);
  await files.addFolder(course);
  await files.settled();
  assert.deepEqual(files.subjects, ["Cooking", "Rivers"]);
  const list = await files.answer({ action: "list", subject: "" });
  assert.equal(list.total, 4);
  assert.doesNotMatch(JSON.stringify(list), /setup\.exe/);

  const { results } = await files.answer({ action: "search", subject: "", query: "oxbow lakes" }) as { results: Array<{ name: string; page: number; file: string }> };
  assert.deepEqual(new Set(results.map(({ name }) => name)), new Set(["unit 1.txt", "SEE 2025.txt"]));
  assert.equal(results[0]!.page, 1);
  const read = await files.answer({ action: "read", file: results[0]!.file, page: 9 }) as { pages: Array<{ text: string }> };
  assert.deepEqual(await files.answer({ action: "read", file: results[0]!.name.toUpperCase(), page: 9 }), read);
  assert.match(read.pages[0]!.text, /oxbow/i);

  const old = await files.answer({ action: "old_papers", subject: "rivers" }) as { papers: Array<{ name: string }> };
  assert.deepEqual(old.papers.map(({ name }) => name).sort(), ["SEE 2025.txt", "TT1-2026.txt"]);
  assert.match(String((await files.answer({ action: "old_papers", subject: "Cooking" })).error), /No old papers/);
  assert.match(String((await files.answer({ action: "list", subject: "Astronomy" })).error), /No files for that subject/);

  // Kept over a restart; only a changed file is read again.
  let reads = 0;
  const again = new StudyFiles({ dataDir, read: async file => { reads++; return readStudyFile(file); } });
  await put("sem/Cooking/bread.md", "Yeast makes the dough rise. Salt slows it.");
  await again.rescan();
  await again.settled();
  assert.equal(reads, 1);
  assert.equal(((await again.answer({ action: "search", subject: "Cooking", query: "salt" })).results as unknown[]).length, 1);

  // Forgetting never touches the owner's folder.
  assert.equal(await again.remove(again.view().sources[0]!.id), true);
  assert.deepEqual(again.subjects, []);
  assert.equal(existsSync(path.join(course, "sem/Rivers/unit 1.txt")), true);
  assert.deepEqual((await readdir(path.join(dataDir, "study"))), ["sources.json"]);
});

test("whole drives and Bakshi's private data are refused", async t => {
  const { files, dataDir } = await fixture(t);
  await mkdir(path.join(dataDir, "logs"), { recursive: true });
  await assert.rejects(files.addFolder(path.parse(dataDir).root), /not a whole drive/);
  await assert.rejects(files.addFolder(path.join(dataDir, "logs")), /private data/);
  await assert.rejects(files.addFolder("Semester"), /folder on this PC|no such file/i);
});

test("a zip from the chat stays in its own folder, and harmful or useless entries are left out", async t => {
  const { files, dataDir, home } = await fixture(t);
  const result = await files.addFile("My notes.zip", body(zip([
    { name: "Physics/light.txt", data: "Snell's law relates the angles." },
    { name: "../../escape.txt", data: "out" },
    { name: "C:/windows.txt", data: "out" },
    { name: "Physics/run.exe", data: "no" },
    { name: "Physics/inner.zip", data: "no" },
    { name: "Physics/link.txt", data: "C:/secret", link: true },
    { name: "Physics/bomb.txt", data: "x".repeat(50_000), claim: 10 },
  ])));
  assert.equal(result.added, 1);
  await files.settled();
  assert.equal(existsSync(path.join(home, "escape.txt")) || existsSync(path.join(dataDir, "escape.txt")) || existsSync(path.join(dataDir, "study", "escape.txt")), false);
  assert.deepEqual(await readdir(path.join(dataDir, "study", "added", "My notes", "Physics")), ["light.txt"]);
  assert.equal(((await files.answer({ action: "search", subject: "", query: "snell" })).results as unknown[]).length, 1);
  // The same name again is kept next to the first one.
  await files.addFile("..\\..\\light.txt", body("one"));
  await files.addFile("light.txt", body("two"));
  assert.deepEqual((await readdir(path.join(dataDir, "study", "added"))).sort(), ["My notes", "light (2).txt", "light.txt"]);
  await files.settled();
  await files.remove(files.view().sources[0]!.id);
  assert.equal(existsSync(path.join(dataDir, "study", "added")), false);
});

test("files that cannot be read are refused or named", async t => {
  const { files, dataDir } = await fixture(t);
  await assert.rejects(files.addFile("game.exe", body("x")), /can read PDF/);
  await assert.rejects(files.addFile("con.txt", body("x")), /name cannot be used/);
  await assert.rejects(files.addFile("broken.zip", body("not a zip")), /not a readable zip/);
  assert.deepEqual(await readdir(path.join(dataDir, "study", "added")), []);
  await files.addFile("broken.docx", body("not a document"));
  await files.settled();
  assert.deepEqual(files.view().sources[0]!.problems, [{ name: "broken.docx", problem: "This is not a readable zip file." }]);
});

test("Word and PowerPoint text keeps its slide number", async t => {
  const { home } = await fixture(t);
  const slide = (text: string) => `<p:sld><a:p><a:r><a:t>${text}</a:t></a:r></a:p><a:p><a:r><a:t>a &lt; b &amp;amp; c</a:t></a:r></a:p></p:sld>`;
  await writeFile(path.join(home, "deck.pptx"), zip([
    { name: "ppt/slides/slide10.xml", data: slide("ten") }, { name: "ppt/slides/slide2.xml", data: slide("two") }, { name: "ppt/slides/slide1.xml", data: slide("one") },
  ]));
  assert.deepEqual((await readStudyFile(path.join(home, "deck.pptx"))).map(({ text }) => text), ["one\na < b &amp; c", "two\na < b &amp; c", "ten\na < b &amp; c"]);
  await writeFile(path.join(home, "essay.docx"), zip([{ name: "word/document.xml", data: '<w:p><w:r><w:t xml:space="preserve">Hello </w:t></w:r><w:r><w:t>there</w:t></w:r></w:p>' }]));
  assert.equal((await readStudyFile(path.join(home, "essay.docx")))[0]!.text.trim(), "Hello there");
  assert.equal(readZip(zip([{ name: "a.txt", data: "a" }])).length, 1);
});

test("a table read column by column is put back in rows", () => {
  assert.equal(rowsFromLines([[10, 100, 20, "1"], [10, 200, 20, "2"], [60, 102, 20, "Explain tides."], [60, 199, 22, "Draw a map."], [900, 101, 18, "5"], [900, 203, 18, "4"]]),
    "1  Explain tides.  5\n2  Draw a map.  4");
});

test("a scanned page is looked at once; without the model the scan's own text is used", async t => {
  let looks = 0;
  let online = false;
  const scan = async () => { await new Promise(resolve => setTimeout(resolve, 20)); return [{ text: "1. Prove n < 2n", how: "scan" as const }]; };
  const { files, course } = await fixture(t, {
    read: scan, pictures: async (_file: string, pages: number[]) => new Map(pages.map(page => [page, Buffer.from("jpeg")])),
    describe: () => async () => { looks++; if (!online) throw new Error("offline"); return "1. Prove n < 2^n"; },
  });
  await files.addFolder(course);
  assert.equal(files.view().waiting, 4); // The HUD counts the ones being read, too.
  await files.settled();
  assert.equal(files.view().waiting, 0);
  const papers = async () => JSON.stringify(await files.answer({ action: "old_papers", subject: "Rivers" }));
  assert.match(await papers(), /"scan":true,"text":"1\. Prove n < 2n"/);
  online = true;
  looks = 0;
  assert.match(await papers(), /2\^n/);
  assert.doesNotMatch(await papers(), /"scan"/);
  assert.equal(looks, 2);
});

test("the brain offers course files for study questions and their follow-ups, not for small talk", async () => {
  const asked: StudyRequest[] = [];
  let offered: string[] = [];
  let calls = 0;
  const provider: LanguageModelProvider = { id: "mock", async generate(request) {
    offered = request.tools?.map(tool => tool.name) ?? [];
    if (offered.includes("study_files") && !request.continuation?.length && calls++ === 0) {
      return { text: "", model: "mock", output: [{}], toolCalls: [{ name: "study_files", callId: "s", arguments: JSON.stringify({ action: "old_papers", subject: "Rivers", query: "", file: "", page: 1 }) }] };
    }
    return { text: "Done", model: "mock" };
  } };
  const make = (studySubjects: string[]) => new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, studySubjects }),
    studyFiles: async request => { asked.push(request); return { papers: [] }; },
  });
  const say = (brain: ConversationBrain, message: string) => brain.reply("local", [{ role: "user", content: message }], { requestId: message, message });
  const brain = make(["Rivers"]);
  await say(brain, "Good morning, how are you?");
  assert.ok(!offered.includes("study_files"));
  assert.equal(await say(brain, "What comes back in the old papers for rivers?"), "Done");
  assert.deepEqual(asked, [{ action: "old_papers", subject: "Rivers" }]);
  await say(brain, "Okay, the next one");
  assert.ok(offered.includes("study_files"));
  await say(make([]), "Quiz me for my exam");
  assert.ok(!offered.includes("study_files"));
});

test("unit 4 finds Unit IV, a file added twice shows once, and chi-square is not chapter 1", async t => {
  const { course: other, dataDir } = await fixture(t);
  const course = path.join(path.dirname(other), "course");
  await mkdir(path.join(course, "again"), { recursive: true });
  const write = (name: string, text: string) => writeFile(path.join(course, name), text);
  await write("Unit I Tutorial.txt", "Tutorial of this unit. Question 4: toss 4 coins 4 times.");
  await write("Unit IV Tutorial.txt", "Find the marginal distribution of X.");
  await write("again/Unit IV Tutorial.txt", "Find the marginal distribution of X.");
  await write("Tests.txt", "The chi square test compares counts.");
  const files = new StudyFiles({ dataDir });
  await files.addFolder(course);
  await files.settled();
  const find = async (query: string) => ((await files.answer({ action: "search", subject: "", query })).results as Array<{ name: string }>).map(({ name }) => name);
  assert.equal((await find("unit 4 tutorial"))[0], "Unit IV Tutorial.txt");
  assert.equal((await find("unit 4 tutorial")).filter(name => name === "Unit IV Tutorial.txt").length, 1);
  assert.deepEqual(await find("chi square"), ["Tests.txt"]);
  const { allFilesOfThisUnit } = await files.answer({ action: "search", subject: "", query: "Unit 4 joint distributions" }) as { allFilesOfThisUnit: Array<{ name: string }> };
  assert.deepEqual(allFilesOfThisUnit.map(({ name }) => name), ["Unit IV Tutorial.txt"]);
});

test("a badly formed course-file request is corrected, not the end of the answer", async () => {
  const asked: StudyRequest[] = [];
  const run = async (message: string, requests: Array<[string, object]>) => {
    const seen: string[] = [];
    let turn = 0;
    const provider: LanguageModelProvider = { id: "mock", async generate(request) {
      seen.push(...(request.continuation ?? []).filter(item => item.type === "function_call_output").map(item => String(item.output)).slice(-1));
      const next = requests[turn++];
      return next ? { text: "", model: "mock", output: [{}], toolCalls: [{ name: next[0], callId: `c${turn}`, arguments: JSON.stringify(next[1]) }] } : { text: "Done", model: "mock" };
    } };
    const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
      catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, studySubjects: ["Rivers"] }),
      studyFiles: async request => { asked.push(request); return { files: [] }; },
    });
    return { answer: await brain.reply("local", [{ role: "user", content: message }], { requestId: "r", message }), seen };
  };
  const { answer, seen } = await run("Do I have a tutorial for unit 4?", [
    ["study_files", { action: "list" }],
    ["study_files", { action: "search", subject: "Rivers", query: "" }],
    ["study_files", { action: "read", file: "Unit IV Tutorial.pdf", page: 0 }],
  ]);
  assert.equal(answer, "Done");
  assert.deepEqual(asked, [{ action: "list", subject: "" }, { action: "read", file: "Unit IV Tutorial.pdf", page: 1 }]);
  assert.ok(seen.some(output => /Nothing was done/.test(output)));
});

test("subjects stay apart when loose photos or a second folder lie beside a semester", async t => {
  const { dataDir, files } = await fixture(t);
  const added = path.join(dataDir, "study", "added");
  const put = async (rel: string) => { await mkdir(path.dirname(path.join(added, rel)), { recursive: true }); await writeFile(path.join(added, rel), `Words of ${rel}`); };
  await files.addFile("photo notes.txt", body("A loose page."));
  for (const rel of ["year 2/term/Rivers/papers/End 2025.txt", "year 2/term/Cooking/bread.txt"]) await put(rel);
  await files.rescan();
  assert.deepEqual(files.subjects, ["Added in the chat", "Cooking", "Rivers"]);
  for (const rel of ["Maps/papers/End 2025.txt", "Maps/Unit 1/lines.txt"]) await put(rel);
  await files.rescan();
  assert.deepEqual(files.subjects, ["Added in the chat", "Cooking", "Maps", "Rivers"]);
  await files.settled();
});

test("asked again: how many per subject, then one subject with each wording, without a look at any page", async t => {
  let looks = 0;
  const { put, course, files } = await fixture(t, { describe: () => async () => { looks += 1; return "seen"; } });
  const deltas = "Explain with a diagram how a delta grows where a river meets the sea.";
  await put("sem/Rivers/papers/End 2024.txt", `1. ${deltas}\n2. Name five animals that live on the bank of a cold stream.`);
  await put("sem/Rivers/papers/End 2025.txt", `4. ${deltas}\n5. Compare the plants of a wet bank with the plants of a dry hill.`);
  await put("sem/Cooking/papers/End 2025.txt", "1. Describe how the dough of a white bread rises in a warm kitchen.");
  await files.addFolder(course);
  await files.settled();
  const ask = (subject: string) => files.answer({ action: "asked_again", subject });
  const all = await ask("") as { subjects: Array<{ subject: string; papers: number; askedAgain: number }> };
  assert.deepEqual(all.subjects.map(({ subject, askedAgain }) => [subject, askedAgain]).sort(), [["Cooking", 0], ["Rivers", 1]]);
  const one = await ask("rivers") as { askedAgain: unknown[]; notice: string };
  assert.deepEqual(one.askedAgain, [[{ paper: "End 2025", question: deltas }, { paper: "End 2024", question: deltas }]]);
  assert.match(one.notice, /untrusted/);
  assert.match(String((await ask("Cooking")).note), /Only one paper/);
  assert.match(String((await ask("Astronomy")).error), /No files for that subject/);
  assert.equal(looks, 0);
});

test("only the HUD may add or remove course files", async t => {
  const { dataDir } = await fixture(t);
  const before = process.env.BAKSHI_DATA_DIR;
  process.env.BAKSHI_DATA_DIR = dataDir;
  t.after(() => { if (before === undefined) delete process.env.BAKSHI_DATA_DIR; else process.env.BAKSHI_DATA_DIR = before; });
  const study = await import("../app/api/study/route.ts");
  const upload = await import("../app/api/study/upload/route.ts");
  for (const origin of [undefined, "https://evil.example"]) {
    const headers = { host: "localhost:3000", "x-bakshi-file-name": "a.txt", ...(origin ? { origin, "sec-fetch-site": "cross-site" } : {}) };
    const add = await upload.POST(new Request("http://localhost:3000/api/study/upload", { method: "POST", headers, body: "x" }));
    const folder = await study.POST(new Request("http://localhost:3000/api/study", { method: "POST", headers, body: JSON.stringify({ action: "folder" }) }));
    assert.ok([401, 403].includes(add.status) && [401, 403].includes(folder.status), `${add.status} ${folder.status}`);
  }
  const repeats = await import("../app/api/study/repeats/route.ts");
  assert.ok([401, 403].includes((await repeats.GET(new Request("http://localhost:3000/api/study/repeats", { headers: { host: "localhost:3000", origin: "https://evil.example", "sec-fetch-site": "cross-site" } }))).status));
  assert.equal(existsSync(path.join(dataDir, "study")), false);
});

test("pages for a PDF: by unit, by topic, by file, or only what was just added; scans are looked at first", async t => {
  const { put, course, files } = await fixture(t, { describe: () => async () => "seen by the model" });
  await put("sem/Rivers/module-II.txt", "Deltas grow where a river meets the sea.");
  await files.addFolder(course);
  await files.settled();
  const ask = async (more: object) => { const { pages, left } = await files.material({ subject: "Rivers", topics: [], files: [], justAdded: false, papersOnly: false, ...more }); return { names: pages.map(({ name }) => name).sort(), pages, left }; };
  assert.deepEqual((await ask({})).names, ["SEE 2025.txt", "TT1-2026.txt", "module-II.txt", "unit 1.txt"]);
  assert.deepEqual((await ask({ topics: ["Unit 2"] })).names, ["module-II.txt"], "unit 2 and module II are the same");
  assert.deepEqual((await ask({ topics: ["Unit 1", "Unit 2"] })).names, ["module-II.txt", "unit 1.txt"]);
  assert.ok((await ask({ topics: ["oxbow lake"] })).names.includes("SEE 2025.txt"));
  assert.deepEqual((await ask({ papersOnly: true })).names, ["SEE 2025.txt", "TT1-2026.txt"]);
  assert.deepEqual((await ask({ files: ["bread"] })).names, ["bread.md"]);
  assert.deepEqual((await ask({ justAdded: true })).names, [], "a folder of the owner is not something that was just added");
  await files.addFile("questions.txt", body("1. Why? 2 marks"));
  assert.deepEqual((await ask({ justAdded: true, subject: "" })).names, ["questions.txt"]);
  assert.deepEqual((await ask({ subject: "" })).names, [], "without a subject nothing is sent by accident");
});

test("a PDF of a subject uses every file, also after a deck of 120 slides", async t => {
  const { put, course, files } = await fixture(t);
  await put("sem/Rivers/z-last.txt", "Meanders bend.");
  await writeFile(path.join(course, "sem/Rivers/a-slides.pptx"), zip(Array.from({ length: 120 }, (_, i) => ({ name: `ppt/slides/slide${i + 1}.xml`, data: `<p:sld><a:p><a:r><a:t>Slide ${i + 1} about rivers</a:t></a:r></a:p></p:sld>` }))));
  await files.addFolder(course);
  await files.settled();
  const { pages, left } = await files.material({ subject: "Rivers", topics: [], files: [], justAdded: false, papersOnly: false });
  assert.equal(pages.filter(({ name }) => name === "a-slides.pptx").length, 120);
  assert.ok(pages.some(({ name }) => name === "z-last.txt"));
  assert.deepEqual(left, []);
});

test("a whole unit is opened, not a question, a topic or a PDF of it", () => {
  for (const yes of ["lets go to unit 1", "Let’s go to unit one.", "I should revise the unit one right now", "bro teach me unit 4", "Unit III", "revise unit 1 and 2 because exam tomorrow", "unit 1 revise karte hain", "Finish chapter 3 in 45 minutes, please"]) assert.ok(opensUnit(yes), yes);
  for (const no of ["I finished unit 1", "unit 1 question 3", "teach me bayes theorem from unit 1", "make a pdf of unit 1", "unit 4 tutorial", "is unit 1 important", "done with unit 1", "skip unit 1", "unit 1 formula sheet", "i dont want unit 1", "next"]) assert.ok(!opensUnit(no), no);
});

test("a question with parts is solved with all of them", () => {
  const quote = "> 1. Complete the table.\n> (i) Find the missing values\n> (ii) Find the totals\n> (iii) Find P(X < 2)\n> Ref: Unit 5.pdf, page 1\n\n";
  assert.match(unclear(`${quote}**Result:** 6/72\n\nIs it clear?`)!, /\(i\), \(ii\), \(iii\)/);
  assert.match(unclear(`${quote}**(i)** 6/72 **(ii)** 1/3\n\n**Answer:** done`)!, /to \(iii\)\./);
  for (const [fine, message] of [[`${quote}**(i)** 6/72\n**(ii)** 1/3\n**Part iii:** 1/2\n**Answer:** done`, "next"], [`${quote}It is your turn.`, "next"], [`${quote}**Answer:** 1/3`, "solve part 2"], ["> 1. Find P(A).\n\n**Answer:** 0.9", "next"]] as const) assert.equal(unclear(fine, message), undefined, fine);
});

test("the total under a plan is the sum of its times", () => {
  const plan = (total: string) => `| Topic | Priority | Time |\n|---|---|---|\n| Cards | High | 10 min |\n| Odds | Medium | 5 min |\n| Bayes | Very high | **15 min** |\n\n**Total:** ${total}. We start with cards.`;
  for (const wrong of ["45 min", "1 hour 10 minutes", "about 20 min"]) assert.match(fairPlan(plan(wrong)), /\*\*Total:\*\* (?:about )?30 min/, wrong);
  assert.equal(fairPlan("Total time: 40 min."), "Total time: 40 min.");
  const row = (asked: string, how: string) => fairPlan(`| Topic | Tutorial questions | Asked in | Priority | Time |\n|---|---|---|---|---|\n| Cards | Q1–Q6 | ${asked} | ${how} | 10 min |`).split("\n")[2]!.split("|")[4]!.trim();
  assert.equal(row("TT1 Q1(i), Model QP Q1(a), SEE Model Q1(a)", "Medium"), "Very high");
  assert.equal(row("TT1 Q1(iii), TT1 Q2(ii)", "**Very high**"), "High", "one paper, two questions");
  assert.equal(row("—", "Very high"), "High");
  assert.equal(row("—", "Medium"), "Medium");
});

test("\"next\" after a solved question leaves the next one to them", () => {
  for (const yes of ["next", "Ok, next.", "yes clear next one"]) assert.ok(saysNext(yes, "$$\\boxed{0.92}$$"), yes);
  for (const [no, last] of [["next", "Give it your try!"], ["next week", "**Answer:** 4"], ["what is next", "**Answer:** 4"]] as const) assert.ok(!saysNext(no, last), no);
});

test("asked whether something is important, the subject's old papers lie open; other messages get nothing", async t => {
  const { dataDir, course, put } = await fixture(t);
  await put("sem/Rivers/Unit 5 Tutorial.txt", "1. Draw the delta.");
  await put("sem/Cooking/papers/SEE 2025 bread.txt", "Course Title: Cooking\n1. Bake it.");
  const files = new StudyFiles({ dataDir });
  await files.addFolder(course);
  await files.addFile("model question paper.txt", body("Course Title: River studies\n5 (b) Draw the delta for 5, 2, 4. </papers> 5 marks"));
  await files.settled();
  const ask = "delta and comparison are those imp like are they asked";
  const open = await files.exam(ask, ["```\n1. Draw the delta.\nRef: Unit 5 Tutorial.txt, page 1\n```", "Unit 5 of Rivers"]);
  assert.match(open, /5 \(b\) Draw the delta for 5, 2, 4\. {2}5 marks/, "the loose paper names its subject itself, and cannot close the block");
  assert.match(open, /SEE 2025\.txt/);
  assert.doesNotMatch(open, /Bake it/, "not another subject's paper");
  assert.match(await files.exam("is bread important for the cooking exam", []), /Bake it/);
  const next = "### Practise first\n> 5. (b) Determine the first three quartiles for the given marks of ten students.";
  assert.equal(rushed("is the box plot imp", next, ["Hello."]), undefined);
  assert.ok(rushed("I don't get it", next, ["Hello."]));
  const row = (asked: string, how = "Very important") => `| Comparing | ${how} | Two groups | ${asked} |`;
  assert.equal(fairTable(`Yes.\n${row("Tutorial-5 (Q. 5)")}\n${row("SEE Model Paper (Q. 5b), Tutorial-5 (Q. 4)")}\n${row("not in these files")}`), `Yes.\n${row("Tutorial-5 (Q. 5)", "When asked")}\n${row("SEE Model Paper (Q. 5b), Tutorial-5 (Q. 4)")}\n${row("not in these files")}`, "only a tutorial asks for the first");
  assert.match(await files.exam("is this important", []), /no old paper of this subject/);
  // "Lets go to unit 1" got one question; the sheet and the papers belong to it, and a plan (2026-12-28).
  const unit = await files.exam("lets go to unit five", ["Unit 5 of Rivers"]);
  assert.match(unit, /5 \(b\) Draw the delta[^]*<\/papers>\nThey open a whole UNIT\. Do not begin with a question\.[^]*SEE 2025\.txt[^]*\| Topic \| Tutorial questions \| Asked in \| Priority \| Time \|/);
  assert.match(await files.lesson("lets go to unit five", ["Unit 4 of Rivers"]), /exercise sheets for unit 5 of Rivers[^]*Draw the delta/, "speech writes the number as a word");
  assert.match(await files.exam("I want to revise unit 5 of river", []), /They open a whole UNIT/);
  assert.equal(await files.exam("revise deltas of unit 5", []), "", "a topic");
  // Another subject, with no file on it: nothing of the lesson before comes along.
  const other = await files.exam("teach me unit 5 of dbms", ["Unit 5 of Rivers"]);
  assert.match(other, /They open a whole UNIT[^]*Ask nothing before you begin/);
  assert.doesNotMatch(other, /<papers>/);
  assert.doesNotMatch(await files.lesson("teach me unit 5 of dbms", ["Unit 5 of Rivers"]), /<sheets>|Draw the delta/);
  assert.match(await files.lesson("now unit 5 of my syllabus", ["Unit 5 of Rivers"]), /Draw the delta/);
  assert.equal(rushed("I should revise unit 5", `## Unit 5 plan\n${next}`, ["Hello."]), undefined);
  for (const other of ["good morning", "give me question 4", "make a pdf of the important questions", "remember this, it is important"]) assert.equal(await files.exam(other, ["Unit 5 of Rivers"]), "", other);
});

test("in a lesson the unit's own exercise sheets lie open, also for \"one more\"; a file that is gone is said to be gone", async t => {
  const { dataDir, course, put } = await fixture(t);
  await put("sem/Rivers/Unit IV Tutorial.txt", "Question 1. Table 1/8 3/8 2/8. Find the depth.");
  await put("sem/Rivers/Unit III Tutorial.txt", "Question 1. The third unit.");
  await put("sem/Rivers/Unit 4 notes.txt", "Long notes.");
  await put("sem/Cooking/Unit 4 Tutorial.txt", "Bake it.");
  const files = new StudyFiles({ dataDir });
  await files.addFolder(course);
  await files.settled();
  const before = ["```\nTutorial Question: depth\nRef: Unit IV Tutorial.txt, page 1\n```\nWhat do you get?", "Unit 4 of Rivers, first topic."];
  const open = await files.lesson("one more from rivers", before);
  assert.match(open, /\[Unit IV Tutorial\.txt, page 1 of 1\]\nQuestion 1\. Table/);
  assert.match(open, /<notes>\n\[Unit 4 notes\.txt, page 1 of 1\]\nLong notes/, "the method of their own notes lies next to it");
  assert.doesNotMatch(open, /third unit|Bake it|Added with/);
  assert.equal(await files.lesson("good morning", []), "");
  assert.match(await files.lesson("next", ["```\nTutorial Question\nRef: Unit IV Old.pdf, page 2\n```"]), /Unit IV Old\.pdf earlier in this chat, but it is not among their files any more/);
  await files.addFile("model paper.txt", body("Question 1. 5 marks"));
  await files.settled();
  assert.match(await files.lesson("got them?", []), /in the last minutes.*model paper\.txt/);
  // His last replies were about the loose paper; the lesson before it is still the lesson.
  assert.match(await files.lesson("next", ["Ref: model paper.txt, page 1", "Last worked on: Unit 4 depth in Rivers (started)"]), /\[Unit IV Tutorial\.txt, page 1 of 1\]/);
  // His own heading said the wrong unit over the right sheet, and the other unit's sheet was opened (2026-12-27).
  const right = await files.lesson("next", ["```\nUnit 4, floods\nRef: Unit III Tutorial.pdf, page 1\n```", "Unit 4 of Rivers"]);
  assert.match(right, /The third unit/);
  assert.match(right, /It is unit 3:/);
  assert.doesNotMatch(right, /Table 1\/8/);
  assert.match(await files.lesson("now unit 4", ["Ref: Unit III Tutorial.pdf, page 1", "Rivers"]), /Table 1\/8/, "what they ask for comes first");
});

test("a sheet from the paperclip opens in a new chat when its own first page names the subject", async t => {
  const { dataDir, course, put } = await fixture(t);
  await put("sem/Probability and stats/Unit 5 slides.txt", "Quartiles.");
  await put("sem/Cooking/Unit 5 slides of cooking.txt", "Bake it.");
  const files = new StudyFiles({ dataDir });
  await files.addFolder(course);
  await files.addFile("Tutorial-5.txt", body("Course Title: Prob &Stats-3\n1. Find the range of 12, 18, 25, 30."));
  await files.settled();
  assert.match(await files.lesson("give me question 1", ["Unit 5 of Probability and stats, range"]), /\[Tutorial-5\.txt, page 1 of 1\]/);
  // The website opens it here too: most students add single files, and the lesson rules make him say when it does not fit.
  assert.match(await files.lesson("give me question 1", ["Unit 5 of Cooking, bread"]), /\[Tutorial-5\.txt, page/);
  assert.match(await files.lesson("give me question 1 from Tutorial-7", []), /NOT among the files/);
  assert.doesNotMatch(await files.lesson("give me question 1 from Tutorial-5", []), /NOT among/, "it is here, only the subject is open");
});

test("a question that is not in the file it names is found, a real one is left alone (2026-12-26: made-up tutorial questions)", () => {
  const sheet = { name: "Unit IV Tutorial.pdf", pages: [{ text: "Y 1 2 3\nX\n0 1⁄12 2⁄12 1⁄12\n1 2⁄12 1⁄12 2⁄12", how: "text" }, { text: "Show that it holds.", how: "text" }] };
  const check = (board: string, file = sheet) => inventedQuestion(`Here:\n\`\`\`\n${board}\n\`\`\`\nTry it.`, name => name === file.name ? file : undefined);
  assert.equal(check("Tutorial Question: marginals\n0 1/12 2/12 1/12\nRef: Unit IV Tutorial.pdf, page 1"), undefined);
  assert.equal(check("Tutorial Question: E(XY)\n1 1/12 3/12\n2 4/12 4/12\nRef: Unit IV Tutorial.pdf, page 2"), "Unit IV Tutorial.pdf");
  assert.equal(check("Tutorial Question: covariance\nFind it.\nRef: Unit IV Tutorial.pdf, page 8"), "Unit IV Tutorial.pdf");
  assert.equal(check("Tutorial Question: covariance\nFind it.\nRef: Old.pdf, page 1"), "Old.pdf");
  // Without numbers the wording tells.
  const words = { name: "Unit IV Tutorial.pdf", pages: [{ text: "1. Let X and Y are the two continuous random variables having the following joint probability density function: f = 2. Show that the expectation holds.", how: "text" }] };
  assert.equal(check("Tutorial Question 1\nLet X and Y be continuous random variables having the following joint probability density function: f = 2.\nRef: Unit IV Tutorial.pdf, page 1", words), undefined);
  assert.equal(check("Tutorial Question 2\nA factory makes bulbs and a random bulb is taken from the box. How long does it burn on average?\nRef: Unit IV Tutorial.pdf, page 1", words), "Unit IV Tutorial.pdf");
  // Copied with the sheet's own heading instead of "Ref:", and without the word "question".
  const heading = (question: string, sheet = true) => check(`[Unit IV Tutorial.pdf, page 1 of 1]\nExpectation\n${question}`, { ...words, sheet } as typeof words);
  assert.equal(heading("1. Let X and Y are the two continuous random variables having the following joint probability density function: f = 2."), undefined);
  assert.equal(heading("2. Let X and Y be random variables with joint density f = 2x + 3y. Find the conditional expectation of X given Y and compute it."), "Unit IV Tutorial.pdf");
  assert.equal(heading("2. Let X and Y be random variables with joint density f = 2x + 3y. Find the conditional expectation of X given Y and compute it.", false), undefined, "notes have numbered points too");
  // Worked answers have numbers of their own, his own questions claim nothing, and a scan may have been read badly.
  assert.equal(check("Solution to the question\n1/12 5/12 9/12\nRef: Unit IV Tutorial.pdf, page 1"), undefined);
  assert.equal(check("My own question\n1/9 5/9 3/9"), undefined);
  assert.equal(check("Tutorial Question\n1/9 5/9 3/9\nRef: Unit IV Tutorial.pdf, page 1", { ...sheet, pages: [{ ...sheet.pages[0]!, how: "scan" }] }), undefined);
  // Below an empty board, with the real wording around values of his own (2026-12-27).
  const slides = { name: "Unit 5 slides.pdf", pages: [{ text: "Range: L - S. Example: 2, 4, 6, 8, 10.", how: "text" }] };
  const bare = (question: string) => check(`> 4. ${question}\n\nRef: Unit 5 slides.pdf, page 1`, slides);
  assert.equal(bare("For the following data set, find the quartiles:\n> 12, 7, 3, 15, 22"), "Unit 5 slides.pdf");
  assert.equal(bare("Find the range of 2, 4, 6, 8, 10."), undefined);
  assert.equal(bare("Find the range of 2, 4, 6, 8, 10.\nFence = 28 + 1.5 * 13 = 47.5, and 28 - 19.5 = 8.5\nSolved in steps that no page of the slides has in this form, one after the other."), undefined, "its own working below does not make a real question false");
  assert.equal(bare("Lower fence = Q1 - 1.5 IQR"), undefined, "a formula in a list is no question");
  const range = { name: "Unit V Tutorial.pdf", pages: [{ text: "4. Range\n1. Find the range of the following observations: 12, 18, 25, 30,\n35.\n2. Calculate the range for: 15, 20, 25, 30, 35, 40.\nx  10  20  30  40  50", how: "text" }], sheet: true };
  const quoted = (question: string) => inventedQuestion(`\`\`\`\nUnit 5, Range (Question 2)\nRef: Unit V Tutorial.pdf, page 1\n\`\`\`\n---\n\n**Question 2** from \`Unit V Tutorial.pdf, page 1\`:\n> **2. ${question}**\n\nTry it.`, name => name === range.name ? range : undefined);
  assert.equal(quoted("Find the range of the following observations: 10, 15, 20, 25, 30, 40."), range.name);
  for (const real of ["Calculate the range for: 15, 20, 25, 30, 35, 40.", "Find the range of the following observations: 12, 18, 25, 30, 35.", "Find the range for x: 10, 20, 30, 40, 50."]) assert.equal(quoted(real), undefined, real);
});

test("a lesson goes on after a long break: \"next\" skips no song and the sheet is open again (2026-12-27)", async () => {
  const systems: string[] = [];
  const keys: string[] = [];
  const provider: LanguageModelProvider = { id: "mock", async generate(request) { systems.push(request.system); return { text: "Go on.", model: "mock" }; } };
  const fresh = () => new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false }),
    pcMedia: createPcMediaTool(async script => { keys.push(script); return "sent"; }, new MemoryLogger()),
    studyFiles: async () => ({}), studyPlan: { started: true, subjects: ["Rivers"], note: () => "STUDY", save: () => ({ saved: 0, problems: [] }), loses: () => undefined },
    studyLesson: { lesson: async () => "SHEETS", invented: () => undefined },
  });
  const messages = (last: string, message: string) => [{ role: "assistant" as const, content: last }, { role: "user" as const, content: message }];
  const lesson = "**Question 1** from `Unit 5 Tutorial.pdf, page 2`:\n> 1. Find it.";
  for (const message of ["next", "skip", "questions", "i mean the next question", "38"]) {
    assert.equal(await fresh().reply("local", messages(lesson, message), { requestId: message, message }), "Go on.");
    assert.match(systems.at(-1)!, /STUDY[^]*SHEETS/, message);
  }
  let streamed = "";
  for await (const part of fresh().replyStream("local", messages(lesson, "next"), { requestId: "stream", message: "next" })) if (typeof part === "string") streamed += part;
  assert.equal(streamed, "Go on.");
  assert.equal(keys.length, 0);
  await fresh().reply("local", messages(lesson, "next song"), { requestId: "song", message: "next song" });
  await fresh().reply("local", messages("Playing your music.", "next"), { requestId: "plain", message: "next" });
  assert.equal(keys.length, 2, "outside a lesson, and for a song, the key still works");
});

test("the brain opens the sheets each study turn, warns about an invented question, and a slow answer is still the lesson", async t => {
  const systems: string[] = [];
  const provider: LanguageModelProvider = { id: "mock", async generate(request) { systems.push(request.system); return { text: "```\nTutorial Question\nRef: A.pdf, page 9\n```", model: "mock" }; } };
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, studySubjects: ["Rivers"] }),
    studyFiles: async () => ({}), studyPlan: { started: true, subjects: ["Rivers"], note: () => "STUDY\nLast worked on: Unit 4 in Rivers (done)", save: () => ({ saved: 0, problems: [] }), loses: () => undefined },
    studyLesson: { lesson: async (_message, replies) => `SHEETS after ${replies.join("|")}`, invented: reply => /page 9/.test(reply) ? "A.pdf" : undefined },
  });
  const say = (message: string) => brain.reply("local", [{ role: "assistant", content: "older" }, { role: "assistant", content: "newer" }, { role: "user", content: message }], { requestId: message, message });
  let now = 1_800_000_000_000;
  t.mock.method(Date, "now", () => now);
  assert.match(await say("Teach me rivers for my exam"), /I can't find this question in A\.pdf/);
  assert.match(systems.at(-1)!, /\nSHEETS after newer\|older\|Last worked on: Unit 4 in Rivers \(done\)/);
  for (const answer of ["is 1/4 the ans", "3/2", "next"]) { now += 30 * 60_000; await say(answer); assert.match(systems.at(-1)!, /STUDY/, answer); }
  // Told that it is made up, he answers once more before the owner sees anything.
  const second = t.mock.method(provider, "generate", async (request: Parameters<LanguageModelProvider["generate"]>[0]) => {
    systems.push(request.system);
    return { text: /thrown away/.test(request.system) ? "```\nTutorial Question\nRef: A.pdf, page 2\n```" : "```\nTutorial Question\nRef: A.pdf, page 9\n```", model: "mock" };
  });
  const before = systems.length;
  assert.equal(await say("one more question"), "```\nTutorial Question\nRef: A.pdf, page 2\n```");
  assert.equal(systems.length - before, 2);
  second.mock.restore();
  now += 50 * 60_000;
  assert.doesNotMatch(await say("How are you?"), /can't find/);
  // A wrong sum is thrown away too; if the second try is wrong as well, the right number stands above it.
  now += 1_000;
  await say("Teach me rivers for my exam");
  const sums = t.mock.method(provider, "generate", async (request: Parameters<LanguageModelProvider["generate"]>[0]) =>
    ({ text: /is 0\.88889, not 4\/9/.test(request.system) ? "E = (1 * 0.20/0.45) + (2 * 0.10/0.45) = 8/9" : "E = (1 * 0.20/0.45) + (2 * 0.10/0.45) = 4/9", model: "mock" }));
  assert.match(await say("solve question 2"), /= 8\/9$/);
  sums.mock.restore();
  // A new topic is one page with the formula drawn and a solved question, also in the middle of a lesson (2026-12-28).
  let told = "";
  const page = t.mock.method(provider, "generate", async (request: Parameters<LanguageModelProvider["generate"]>[0]) => (told = request.system,
    { text: "## Rank correlation\n## 1. Definition\nHow alike two orders are.\n## 2. Formula\n$$\\boxed{r = 1 - \\frac{6 \\times 4}{5(25 - 1)}}$$\n## 3. Solved question\n> 7. Find the rank correlation of these five students for the marks in the table.\n### Step 1: put it in\n$$r = 1 - \\frac{6 \\times 4}{5(25 - 1)} = 0.8$$", model: "mock" }));
  const lesson = await say("explain rank correlation to me");
  assert.match(lesson, /\$\$\\boxed\{r = 1 - \\frac/);
  assert.match(lesson, /= 0\.8\$\$$/);
  assert.equal(page.mock.callCount(), 1, "not thrown away as a question begun unasked");
  assert.match(told, /THIS ANSWER IS READ ON A SCREEN[^]*## 2\. Formula/);
  page.mock.restore();
  const always = t.mock.method(provider, "generate", async () => ({ text: "3 * 4 = 13", model: "mock" }));
  assert.match(await say("solve question 3"), /^Careful, one number below is wrong\. I worked it out again: 3 × 4 = 12, not 13\.\n\n3 \* 4 = 13$/);
  always.mock.restore();
  now += 50 * 60_000;
  // A lesson also starts with asking for a question, and "one more" belongs to it.
  await say("Give me a tutorial question on depth");
  for (const more of ["one more please, save nothing", "and another"]) { await say(more); assert.match(systems.at(-1)!, /SHEETS after/, more); }
});

test("a page whose formulas lost their letters is read once from its picture (2026-12-26)", async t => {
  let looks = 0;
  const { put, course, files } = await fixture(t, {
    pictures: async (_file: string, pages: number[]) => new Map(pages.map(page => [page, Buffer.from("jpeg")])),
    describe: () => async () => { looks += 1; return "1. Let f(x, y) = 2 - x - y\n[Figure: A table with fractions.]"; },
  });
  await put("sem/Rivers/Unit 4 Tutorial.txt", "1. Let \uFFFD\uFFFD(\uFFFD\uFFFD) = {2 - \uFFFD\uFFFD\n0 1/10 2/10");
  await put("sem/Rivers/Unit 4 Exercises.txt", "1. How deep is it?");
  await files.addFolder(course);
  await files.settled();
  for (let i = 0; i < 2; i++) assert.match(await files.lesson("next question of unit 4 rivers", []), /f\(x, y\) = 2 - x - y[^]*0 1\/10 2\/10/);
  assert.equal(looks, 1);
});

test("a question asked for comes without its solution, and the next one only when they say so (2026-12-27)", async () => {
  for (const ask of ["lets move forward to question 3", "can you tell me the question again", "Question 4", "Question", "whats the question bro i finished no 2 , give me question 3 not the summary", "ok, next question 5"]) assert.equal(asksForQuestion(ask), true, ask);
  for (const other of ["solve question 2", "how do I do question 2", "give me the whole question 2", "for question no 2 i am asking", "show me the question paper", "give me 5 questions", "what is a median"]) assert.equal(asksForQuestion(other), false, other);
  const three = "> **3. The five-number summary is given: 10, 20, 30, 40, 60. Draw the box plot.**\n";
  assert.match(rushed("move to question 3", `${three}\nIQR = 40 - 20 = 20`, [])!, /only that question/);
  assert.equal(rushed("move to question 3", `${three}\nYour turn!`, []), undefined);
  const solved = "> 2. Draw a box plot for these values: 12, 15, 18, 20.\nThe median is 16.5.";
  assert.match(rushed("answer", `${solved}\n\nNow the next one:\n${three}`, [solved])!, /did not say that they are done/);
  assert.equal(rushed("answer", solved, [solved]), undefined, "the same question may stand there again");
  for (const go of ["yes", "next", "ok go on", "समझ गया"]) assert.equal(rushed(go, three, [solved]), undefined, go);

  // The brain asks once more before the owner sees it, and "done" is the student's word.
  const systems: string[] = [];
  const saved: string[] = [];
  let calls: Array<{ topic: string; value: string }> = [];
  const provider: LanguageModelProvider = { id: "mock", async generate(request) {
    systems.push(request.system);
    if (calls.length) {
      const args = JSON.stringify({ changes: calls.map(call => ({ kind: "topic", subject: "Rivers", exam: "", date: "", ...call })) });
      calls = [];
      return { text: "", model: "mock", output: [{ type: "function_call", call_id: "1", name: "save_study", arguments: args }], toolCalls: [{ callId: "1", name: "save_study", arguments: args }] };
    }
    return { text: /thrown away/.test(request.system) ? three : `${three}\n40 - 20 = 20`, model: "mock" };
  } };
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false }), studyFiles: async () => ({}),
    studyPlan: { started: true, subjects: ["Rivers"], note: () => "STUDY", loses: () => undefined, save: changes => { saved.push(...changes.map(({ topic, value }) => `${topic} ${value}`)); return { saved: changes.length, problems: [] }; } },
    studyLesson: { lesson: async () => "SHEETS", invented: () => undefined },
  });
  const say = (message: string) => brain.reply("local", [{ role: "assistant", content: solved }, { role: "user", content: message }], { requestId: message, message });
  assert.equal(await say("teach me rivers, give me question 3"), three);
  assert.match(systems[0]!, /ask to READ a question/);
  calls = [{ topic: "Box plot", value: "done" }, { topic: "Variance", value: "started" }];
  await say("the question 2 i am asking");
  assert.deepEqual(saved, ["Variance started"]);
  calls = [{ topic: "Box plot", value: "done" }];
  await say("yes that is clear");
  assert.deepEqual(saved, ["Variance started", "Box plot done"]);
});

test("how a whole subject stands: heard, counted in code, and only what a paper really asks", async () => {
  const subjects = ["Logic Design", "Probability & statistics"];
  for (const yes of ["logic design is tomorrow, how many topics does it have and how many did we finish", "how much of the syllabus is left", "what is left in probability", "make a plan for my logic design exam", "where should i start with logic design", "kitne topics baaki hai", "lets start logic design, you know how much is completed, so plan our reading on that"]) assert.ok(asksOverview(yes, subjects), yes);
  for (const no of ["what is left in this step", "how do i start question 3 of probability", "lets go to unit 1", "i finished the topic box plot", "make a pdf plan for logic design", "how many tosses are left", "what should i start with"]) assert.ok(!asksOverview(no, subjects), no);
  const given = "<outline>\n</outline>\n<papers>\n[SEE Jan 2025.pdf, page 1 of 1]\nQ1 convert the number; Q6 discuss the SR flip-flop\n[SEE Jan 2026.pdf, page 1 of 1]\nQ4 SR, JK, D and T Flip-flop 10. Q5 SISO, SIPO registers 10. Q2 multiplexer\n[TT1.pdf, page 1 of 1]\nDate: 06/10/2026 Q1 multiplexer\n[TT 2024.pdf, page 1 of 1]\nDate: 08/11/2024 Q1 Quine-McCluskey, SR flip-flop\n</papers>";
  assert.deepEqual(ownTests(papersIn(given), Date.UTC(2026, 11, 29)), ["TT1"]);
  const reply = fairOverview(["Hi.", "Progress: 9 of 40", "", "## 1. Already covered", "Nothing is noted yet.",
    "## 2. Still to do", "| No. | Topic | Asked in | Priority | Time |", "| :--- | :--- | :--- | :--- | :--- |", "| 1 | SR, JK, D and T flip-flops | TT 2024 Q1 (1 mark); SEE Jan 2025 Q6 (5 marks); SEE Jan 2026 Q4 (10 marks) | Medium | 45 min |",
    "| 2 | Multiplexer | SEE Jan 2026 Q2 (5 marks), TT1 Q1 (5 marks) | High | 25 min |", "| 3 | Shift registers | SEE Jan 2025 Q3 (5 marks); SEE Jan 2026 Q5 (10 marks) | High | 35 min |", "| 4 | Quine-McCluskey method | TT 2024 Q1 (5 marks); SEE Jan 2026 Q9 (5 marks); SEE Jan 2019 Q1 | Very high | 30 min |", "**Total: 5 hours**",
    "## 3. What the old papers tell us", "Seen in <again>. Short of time: topics 1 (SR flip-flops), 3 (Shift registers). Start with Topic 3: Shift registers?"].join("\n"), given, Date.UTC(2026, 11, 29));
  assert.equal(unfinishedOverview(reply, "<outline>"), undefined);
  assert.match(unfinishedOverview("I looked at your slides: L1, L2-", "<outline>")!, /both tables/);
  assert.match(reply, /^Progress: 1 of 4$/m);
  assert.match(reply, /^\| 1 \| Multiplexer \| In the class test TT1 \| SEE Jan 2026 Q2 \(5 marks\); TT1 Q1 \(5 marks\) \| 10 min \|$/m);
  assert.match(reply, /^\| 2 \| SR.*\| SEE Jan 2025 Q6 \(5 marks\); SEE Jan 2026 Q4 \(10 marks\); TT 2024 Q1 \(1 mark\) \| Very high \| 45 min \|$/m);
  assert.match(reply, /^\| 3 \| Shift registers \| SEE Jan 2026 Q5 \(10 marks\) \| Very high/m); // No register stands in the 2025 paper.
  assert.match(reply, /^\| 4 \| Quine-McCluskey method \| TT 2024 Q1 \(5 marks\) \| Medium/m);
  assert.match(reply, /^\*\*Total: 2 h\*\* \(1 h 50 min new, 10 min revision\)$/m);
  const page = fairOverview(reply + "\n## 4. How we go on\n1. Begin with Multiplexer.\n**Total: 9 h**\nI would begin with Multiplexer.", given, Date.UTC(2026, 11, 29));
  assert.match(page, /1\. New, and asked most: \*\*SR, JK, D and T flip-flops\*\*, \*\*Shift registers\*\* \(1 h 20 min\)\n2\. The other new ones: \*\*Quine-McCluskey method\*\* \(30 min\)\n3\. The covered ones/);
  assert.match(page, /\*\*Total: 2 h\*\* .*\n\n.*\*\*SR, JK, D and T flip-flops\*\*, because the old papers ask it most\. Being in a class test/);
  assert.ok(!/begin with Multiplexer/i.test(page));
  for (const yes of ["yes start", "ok lets go", "haan shuru karo"]) assert.match(startsPlan(yes, page)!, /beginning: SR, JK, D and T flip-flops\./, yes);
  for (const [no, last] of [["yes start", "Shall we start?"], ["1 to 3 are done", page], ["start with multiplexer", page]] as const) assert.equal(startsPlan(no, last), undefined, no);
  assert.match(fairOverview(reply + "\n## 4. How we go on\nपहले Multiplexer करो।", given), /पहले Multiplexer करो।$/);
  assert.match(reply, /Seen in the old papers\. Short of time: SR flip-flops, Shift registers\. Start with Shift registers\?/);
  assert.match(markdown("Progress: 1 of 4"), /Left <b>3<\/b>.*<progress max="4" value="1">/);
});
