import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { loadConfig } from "../core/config.ts";
import { defaultEdgePath } from "../core/integrations/ownBrowser.ts";
import { printPdf } from "../core/integrations/pdfPrinter.ts";
import { ModelProviderError, type LanguageModelProvider } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { BakshiRuntime } from "../core/runtime.ts";
import type { StudyMaterialPage } from "../core/studyFiles.ts";
import { markdown, mathml, studyHtml } from "../core/studyPage.ts";
import { chaptersIn, mergeQuestions, sections, StudyPapers, type PaperRequest } from "../core/studyPapers.ts";
import { MarkdownVault } from "../core/vault.ts";

const page = (name: string, number: number, text: string, paper = false): StudyMaterialPage => ({ name, page: number, text, paper, scan: false });
const SHEET = [
  page("sheet.jpg", 1, "1a. Explain how an oxbow lake forms near a slow river. 5 marks\n1b. Find the sum of 2 and 3. 2 marks"),
  page("sheet.jpg", 2, "2. Find the sum of 2 and 4. 2 marks"),
];
const request = (more: Partial<PaperRequest> = {}): PaperRequest => ({ kind: "solved_questions", subject: "", topics: [], files: [], justAdded: true, separate: false, count: 0, wishes: "", ...more });

/** A model that does what the prompt asks, so the whole way is tested without a key. */
function fixture(t: TestContext, answer: (system: string, content: string, call: number) => string, pages = SHEET, print?: typeof printPdf) {
  const told: string[] = [];
  const asked: Array<{ system: string; content: string }> = [];
  let call = 0;
  const provider: LanguageModelProvider = { id: "test", async generate({ system, messages }) {
    asked.push({ system, content: messages[0]!.content });
    return { model: "test", text: answer(system, messages[0]!.content, call++), usage: { inputTokens: 100, outputTokens: 10 } };
  } };
  return mkdtemp(path.join(tmpdir(), "bakshi-papers-")).then(dataDir => {
    t.after(() => rm(dataDir, { recursive: true, force: true }));
    // Reads like a printed PDF: the words without the tags.
    const words = (html: string) => html.replace(/<style>.*?<\/style>/s, "").replace(/<[^>]+>/g, " \n").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    const papers = new StudyPapers({ dataDir, model: () => provider, material: async () => ({ pages, left: [] }), tell: async (text, details = "") => { told.push(`${text} ${details}`); },
      noAnswer: () => told.push("NOT COUNTED"), pause: async () => undefined, print: print ?? (async html => ({ pdf: Buffer.from(`%PDF-${html}`), pages: [words(html)] })) });
    return { papers, told, asked, dataDir };
  });
}
const COPIED = "=== 1a | 5 | sheet.jpg | 1 | OK\nExplain how an oxbow lake forms near a slow river.\n=== 1b | 2 | sheet.jpg | 1 | OK\nFind the sum of 2 and 3.\n=== 2 | 2 | sheet.jpg | 2 | OK\nFind the sum of 2 and 4.\n=== END";
const good = (system: string) => /Copy every/.test(system) ? COPIED
  : /model answers a student/.test(system) ? "=== 1\nThe river **cuts** its bend.\n=== 2\n$$2+3=5$$\n=== 3\n$$2+4=6$$\n=== END"
    : "=== 1 | WORK\nyes\n=== 1 | OK\n=== 2 | OK\n=== 3 | OK\n=== END";

test("photos of questions become one checked PDF with the printed numbers, marks and sources", async t => {
  const { papers, told, asked } = await fixture(t, good);
  assert.equal(papers.start(request()).started, 1);
  await papers.settled();
  const [paper] = papers.view().papers;
  assert.deepEqual(paper!.parts, ["1a", "1b", "2"]);
  assert.match(told[0]!, /is ready: 1 page, 3 questions with answers\. +\[pdf:[a-f0-9]{8}\]/);
  assert.equal(asked.length, 3, "copy, solve, check");
  assert.deepEqual(paper!.usage, { calls: 3, input: 300, output: 30 }, "the real use is kept, so the cost is known and not guessed");
  const html = papers.file(paper!.id)!.pdf.toString();
  assert.match(html, /5 marks/);
  assert.match(html, /From: sheet\.jpg, page 2/);
  assert.equal(papers.file("../../etc"), undefined);
});

test("one answer is corrected; the others stay word for word and the old version is kept", async t => {
  const { papers, told, asked } = await fixture(t, system => /You correct one part/.test(system) ? "=== 1\nTwo and three make **5**.\n=== END" : good(system));
  papers.start(request());
  await papers.settled();
  const before = papers.view().papers[0]!;
  assert.equal(papers.change({ paper: "", part: "9z", wish: "wrong" }).started, undefined, "an unknown question is asked for, not guessed");
  asked.length = 0;
  assert.equal(papers.change({ paper: "", part: "question 1(b)", wish: "say it in words" }).part, "1b");
  await papers.settled();
  const after = papers.view().papers[0]!;
  assert.equal(after.version, 2);
  assert.equal(asked.length, 2, "one correction and one check, not the whole paper again");
  assert.match(papers.file(before.id)!.pdf.toString(), /Two and three make/);
  assert.match(papers.file(before.id)!.pdf.toString(), /The river <strong>cuts/);
  assert.doesNotMatch(papers.file(before.id, 1)!.pdf.toString(), /Two and three make/);
  assert.match(told[1]!, /corrected 1b/);
});

test("a wrong answer is replaced and checked again; doubt, a gap and an invented question are said openly", async t => {
  const { papers, told } = await fixture(t, (system, content) => {
    if (/Copy every/.test(system)) return COPIED.replace("=== END", "=== 7 | 5 | sheet.jpg | 2 | OK\nProve the famous theorem about seven bridges.\n=== END");
    if (/model answers a student/.test(system)) return content.includes("Question 3") ? "=== 1\nIt cuts its bend.\n=== 2\nThe sum is 6.\n=== 3\nThe sum is 6.\n=== END" : "=== 1\nEuler.\n=== END";
    if (content.includes("bridges")) return "=== 1 | UNSURE\nLook up the theorem.\n=== END";
    return content.includes("The sum is 5") ? "=== 2 | OK\n=== END" : "=== 1 | OK\n=== 2 | FIXED\nThe sum is 5, because 2 + 3 = 5.\n=== 3 | OK\n=== END";
  });
  papers.start(request());
  await papers.settled();
  const html = papers.file(papers.view().papers[0]!.id)!.pdf.toString();
  assert.match(html, /The sum is 5, because/);
  assert.match(html, /not found word for word on your pages\. Compare it with your sheet\. Check this answer: Look up the theorem/);
  assert.match(told[0]!, /1 has a red note/);
});

test("important questions: real ones come from the papers' own words, made ones are always called practice", async t => {
  const pages = [page("SEE 2025.pdf", 1, "1. Explain how an oxbow lake forms near a slow river. 5 marks", true), page("unit 1.pdf", 1, "Meanders bend.")];
  const { papers } = await fixture(t, system => /Copy every/.test(system) ? "=== 1 | 5 | SEE 2025.pdf | 1 | OK\nExplain how an oxbow lake forms near a slow river.\n=== END"
    : /prepare best/.test(system) ? "=== REAL | 1\n=== REAL | 99\n=== MADE | 3\nWhat is a meander?\n=== END"
      : /model answers/.test(system) ? "=== 1\nIt cuts its bend.\n=== 2\nA bend.\n=== END" : "=== 1 | OK\n=== 2 | OK\n=== END", pages);
  papers.start(request({ kind: "important_questions", subject: "Rivers", justAdded: false }));
  await papers.settled();
  const html = papers.file(papers.view().papers[0]!.id)!.pdf.toString();
  assert.match(html, /From: SEE 2025\.pdf, page 1/);
  assert.match(html, /The ones marked “Practice question” were written by Bakshi\. They are not from a real paper/);
  assert.equal(html.match(/class="question"/g)!.length, 2, "a number that is on no list is dropped");
});

test("a formula sheet is read however the model marks its chapters, and an empty answer is asked for again", async t => {
  const want = [{ head: ["Mean"], body: "$\\bar{x} = 2$" }, { head: ["Range"], body: "$L - S$" }];
  for (const answer of ["=== Mean\n$\\bar{x} = 2$\n=== Range\n$L - S$\n=== END", "```markdown\n=== Mean\n$\\bar{x} = 2$\n\n=== Range\n$L - S$\n=== END\n```", "### === Mean\n$\\bar{x} = 2$\n**=== Range**\n$L - S$",
    "# Unit 5\n### Mean\n$\\bar{x} = 2$\n\n### Range\n$L - S$\n\n=== END"]) assert.deepEqual(chaptersIn(answer, "Sheet"), want, answer);
  assert.deepEqual(chaptersIn("### Mean | a.pdf | page 4\n$2$\n### Range | a.pdf | page 5\n$3$", "Sheet").map(({ head }) => head), [["Mean", "a.pdf", "page 4"], ["Range", "a.pdf", "page 5"]], "the file is the source, not a part of the heading");
  assert.deepEqual(chaptersIn("The mean is $2$.\n=== END", "Sheet"), [{ head: ["Sheet"], body: "The mean is $2$." }]);
  assert.deepEqual([chaptersIn("=== END", "Sheet"), chaptersIn("I found no formulas.", "Sheet")], [[], []]);
  let first = true;
  const { papers, told, asked } = await fixture(t, system => /Collect every formula/.test(system) ? first ? (first = false, "=== END") : "### Mean\n$2$\n### Range\n$3$" : good(system), [page("unit 5.pdf", 1, "Mean and range.")]);
  papers.start(request({ kind: "formulas", subject: "Statistics", topics: ["Unit 5"], justAdded: false }));
  await papers.settled();
  assert.match(told[0]!, /is ready/);
  assert.deepEqual(papers.view().papers[0]!.parts, ["Mean", "Range"]);
  assert.match(asked[1]!.system, /no chapter in it/);
});

test("a short sheet says each topic once, also when three files teach it", async t => {
  const long = "Mean and range. ".repeat(800);
  const answers = ["=== Mean | a.pdf | 1\n$2$\n=== END", "=== mean | b.pdf | 1\n$3$\n=== END", "=== END"];
  const { papers, asked } = await fixture(t, system => /Collect every formula/.test(system) ? answers.shift()! : good(system), ["a.pdf", "b.pdf", "c.pdf"].map(name => page(name, 1, long)));
  papers.start(request({ kind: "formulas", subject: "Statistics", justAdded: false }));
  await papers.settled();
  assert.deepEqual(papers.view().papers[0]!.parts, ["Mean"]);
  const written = asked.filter(({ system }) => /Collect every formula/.test(system));
  assert.equal(written.length, 3, "a file with nothing new is not asked again");
  assert.match(written[2]!.system, /The sheet already has: [Mm]ean/);
});

test("a mock exam keeps the answers for the end; one PDF per unit is really one per unit", async t => {
  const { papers } = await fixture(t, system => /Set a mock/.test(system) ? "=== MADE | 5\nWhat is a meander?\n=== END" : /model answers/.test(system) ? "=== 1\nA bend.\n=== END" : "=== 1 | OK\n=== END", [page("unit 1.pdf", 1, "Meanders bend.")]);
  assert.equal(papers.start(request({ kind: "mock_exam", subject: "Rivers", topics: ["Unit 1", "Unit 2"], separate: true, justAdded: false })).started, 2);
  await papers.settled();
  assert.deepEqual(papers.view().papers.map(({ title }) => title).sort(), ["Rivers, Unit 1: mock exam", "Rivers, Unit 2: mock exam"]);
  const html = papers.file(papers.view().papers[0]!.id)!.pdf.toString();
  assert.ok(html.indexOf("What is a meander?") < html.indexOf(">Answers<") && html.indexOf(">Answers<") < html.indexOf("A bend."));
});

test("a busy model is waited for; a dead one is told honestly and leaves no half PDF", async t => {
  let busy = 3;
  const patient = await fixture(t, system => { if (busy-- > 0) throw new ModelProviderError(busy ? "unavailable" : "rate_limit"); return good(system); });
  patient.papers.start(request());
  await patient.papers.settled();
  assert.equal(patient.papers.view().papers.length, 1);
  assert.equal(patient.told.filter(text => text === "NOT COUNTED").length, 0);
  const dead = await fixture(t, () => { throw new ModelProviderError("unavailable"); });
  dead.papers.start(request());
  await dead.papers.settled();
  assert.equal(dead.told.shift(), "NOT COUNTED");
  assert.match(dead.told[0]!, /I could not make the PDF.*did not answer/);
  assert.deepEqual(await readdir(dead.dataDir), []);
  const empty = await fixture(t, good, []);
  empty.papers.start(request());
  await empty.papers.settled();
  assert.match(empty.told[0]!, /no pages that were added/);
  assert.equal(empty.asked.length, 0);
});

test("a very long paper still becomes a PDF: what no request was left for says so", async t => {
  const long = Array.from({ length: 40 }, (_, i) => `=== ${i + 1} | 2 | sheet.jpg | 1 | OK\nFind the sum of 2 and ${i + 10} by hand.`).join("\n") + "\n=== END";
  const pages = [page("sheet.jpg", 1, Array.from({ length: 40 }, (_, i) => `Find the sum of 2 and ${i + 10} by hand.`).join("\n"))];
  let left = 6;
  const { papers } = await fixture(t, system => { if (/Copy every/.test(system)) return long; if (left-- <= 0) throw new ModelProviderError("unavailable"); return good(system); }, pages);
  papers.start(request());
  await papers.settled();
  const html = papers.file(papers.view().papers[0]!.id)!.pdf.toString();
  assert.equal(html.match(/class="question"/g)!.length, 40);
  assert.match(html, /could not be solved now/);
});

test("the same question in two papers is one; two that differ only in a number are two", () => {
  const ask = (text: string, source: string) => ({ number: "1", marks: "", text, sources: [source] });
  const merged = mergeQuestions([ask("Find the mean of $n = 5$ throws.", "a, page 1"), ask("find the mean of n = 5 throws", "b, page 1"), ask("Find the mean of $n = 6$ throws.", "c, page 1")]);
  assert.deepEqual(merged.map(({ sources }) => sources), [["a, page 1", "b, page 1"], ["c, page 1"]]);
});

test("an answer that was cut off is noticed, and code with === inside stays whole", () => {
  assert.equal(sections("=== 1\nabc").complete, false);
  const { parts, complete } = sections("Sure!\n=== 1 | OK\n```js\nif (a\n=== b) x()\n```\n=== 2\ndone\n=== END\nbye");
  assert.ok(complete);
  assert.deepEqual(parts.map(({ head }) => head), [["1", "OK"], ["2"]]);
  assert.match(parts[0]!.body, /=== b\) x\(\)/);
});

test("nothing from a file or the model can run or load in the page", () => {
  const html = studyHtml({ title: "<img src=x>", about: "", parts: [{ title: "1", question: "<script>alert(1)</script> $\\text{<b>}$", body: "[a](javascript:x) ![](https://x.example/y.png)\n\n```\n</pre><script>\n```", sources: ["<i>"] }] });
  assert.doesNotMatch(html, /<script|<img|<i>|<b>\s*\}|href="(?!#p)/);
  assert.match(html, /default-src 'none'/);
});

test("formulas: fractions, bars, matrices and limits become signs; unknown code stays readable", () => {
  assert.equal(mathml("\\frac{1}{x}"), "<math><mfrac><mrow><mn>1</mn></mrow><mrow><mi>x</mi></mrow></mfrac></math>");
  assert.match(mathml("\\overline{A \\cdot B}"), /<mrow class="bar">/, "not (A and B) must never lose its bar");
  assert.match(mathml("\\begin{pmatrix}1&0\\\\0&1\\end{pmatrix}"), /<mtable>(<mtr>(<mtd>.*?<\/mtd>){2}<\/mtr>){2}<\/mtable>/);
  assert.match(mathml("\\sum_{i=1}^{n} x_i^2", true), /<munderover>.*<msubsup>/);
  assert.match(mathml("\\strange{x}"), /strange/);
  assert.match(markdown("Step deviation ($ \\frac{x_i - A}{h} $) and h"), /\(<math>.*<mfrac>.*<\/math>\) and h/);
  assert.doesNotMatch(markdown("It costs $ 5 and $ 6"), /<math>/);
  for (const broken of ["\\frac{1", "}}}{", "\\left(", "x^", "\\begin{cases}", "\\sqrt[3", "_", ""]) assert.match(mathml(broken), /^<math/, broken);
  assert.match(markdown("It costs $5 and $10."), /\$5 and \$10/);
  assert.match(markdown("| a | b |\n|---|---|\n| $|x|$ | 2 |"), /<td><math>.*<\/td><td>2<\/td>/);
});

test("a question brings its table along, also one without the outer signs (2026-12-28)", () => {
  const table = "<table><thead><tr><th>Student</th><th>A</th></tr></thead><tbody><tr><td>Rank</td><td>1</td></tr></tbody></table>";
  for (const rows of ["> Student | A\n> --- | ---\n> Rank | 1", "> | Student | A |\n> | --- | --- |\n> | Rank | 1 |"]) assert.ok(markdown(`> 1. Find it:\n>\n${rows}\n> Ref: Sheet.pdf, page 4`).includes(table), rows);
  assert.ok(markdown("The ranks:\nStudent | A\n--- | ---\nRank | 1\nDone.").includes(`<p>The ranks:</p>\n${table}\n<p>Done.</p>`));
  assert.equal(markdown("P(A | B)\n---\nnext"), "<p>P(A | B)</p>\n<p>next</p>");
  assert.equal(markdown("> > Find x.\n> > Ref: a"), "<blockquote>Find x. Ref: a</blockquote>");
  assert.equal(markdown("> P(A | B) is\n> small"), "<blockquote>P(A | B) is small</blockquote>");
  assert.equal(markdown("r_s: the coefficient, my_file, `a_b`"), "<p>r<sub>s</sub>: the coefficient, my_file, <code>a_b</code></p>");
  assert.match(markdown("| a | b |\n|---|---|\n| A sentence that needs some room | 2 |"), /<td data-long>A sentence.*<td>2</);
  assert.match(markdown("| Topic | Priority |\n| --- | --- |\n| High | **Very high** |\n| High tide | Medium |"), /<td><span class="rank high">High<\/span><\/td><td><span class="rank very">Very high<\/span><\/td><\/tr><tr><td>High tide<\/td>/);
  assert.match(markdown("## Topic\n### Step 1"), /<h3 class="big">Topic<\/h3>\n<h3>Step 1/);
});

test("the real printer: Edge makes a PDF, and its text can be read back", { skip: !defaultEdgePath() && "Edge is not installed" }, async () => {
  const { pdf, pages } = await printPdf(studyHtml({ title: "Rivers", about: "", parts: [{ title: "1a", question: "Why do rivers bend?", marks: "2", body: "Because the **outer** bank is cut.", sources: [] }] }));
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.equal(pages.length, 1);
  // Windows reads the page as a picture: another Windows sees "la" for "1a" and the marks after the question.
  assert.match(pages[0]!, /[1l]a\s+Why do rivers bend\?[\s\S]*outer[\s\S]*1\s*\/\s*1/);
  assert.match(pages[0]!, /2 marks/);
});

test("from the sentence to the file: he starts the PDF himself, says it is ready in the chat, and it survives a restart", { skip: !defaultEdgePath() && "Edge is not installed" }, async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "bakshi-pdf-run-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const config = loadConfig({ BAKSHI_DATA_DIR: dataDir, BAKSHI_LLM_PROVIDER: "disabled" });
  const provider: LanguageModelProvider = { id: "test", async generate({ system, tools, continuation }) {
    if (tools?.some(({ name }) => name === "make_study_pdf") && !continuation?.length) {
      const call = { callId: "1", name: "make_study_pdf", arguments: JSON.stringify({ action: "make", kind: "solved_questions", subject: "none", topics: [], files: [], just_added: true, separate: false, count: 0, wishes: "", paper: "", part: "" }) };
      return { model: "test", text: "", toolCalls: [call], output: [{ type: "function_call", call_id: "1", name: call.name, arguments: call.arguments }] };
    }
    return { model: "test", text: continuation?.length ? "I am making it." : good(system).replaceAll("sheet.jpg", "sheet.txt").replaceAll("| 2 | OK", "| 1 | OK") };
  } };
  const start = () => new BakshiRuntime({ config, vault: new MarkdownVault(config.vaultDir), logger: new MemoryLogger(), provider, permissions: new PermissionService(new MemoryPermissionGrantStore()) });
  const runtime = start();
  await runtime.studyFiles.addFile("sheet.txt", new Blob([SHEET.map(({ text }) => text).join("\n")]).stream());
  const reply = await runtime.execute({ message: "Solve these photos and make a PDF" });
  assert.equal("human" in reply && reply.human, "I am making it.");
  await runtime.studyPapers.settled();
  const last = runtime.conversation.snapshot("local").messages.at(-1)!;
  const id = /\[pdf:([a-f0-9]{8})\]/.exec(last.text)?.[1];
  assert.match(last.text, /is ready: 1 page, 3 questions with answers/);
  const again = start();
  assert.equal(again.studyPapers.file(id!)!.pdf.subarray(0, 5).toString(), "%PDF-");
  assert.match(again.conversation.snapshot("local").messages.at(-1)!.text, /is ready/);
});

test("a guide puts its questions under their own heading, and marks the practice ones when real ones stand beside them", () => {
  const html = studyHtml({ title: "Guide", about: "", parts: [
    { title: "Joint tables", body: "The idea.", sources: [] },
    { title: "1", question: "A real one?", body: "Yes.", sources: ["paper.pdf, page 1"] },
    { title: "2", question: "A made one?", body: "Yes.", sources: [], made: true },
  ] });
  assert.ok(html.indexOf("The idea.") < html.indexOf("<h2>Questions</h2>") && html.indexOf("<h2>Questions</h2>") < html.indexOf("A real one?"));
  assert.equal(html.match(/<p class="note">Practice question<\/p>/g)!.length, 1);
  assert.ok(html.indexOf("A made one?") < html.indexOf('<p class="note">Practice question</p>'));
});
