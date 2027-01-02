// The 12 fixed jobs of plan, do, check (D-196), on a separate copy of the installed Bakshi with made-up files.
//   node tools/pc-jobs/run.mjs <empty or earlier test folder> [job numbers]
// Uses the real AI (about 60 to 100 requests for all 12). It answers Bakshi's questions itself, in this copy only.
// `truth` is decided here by code, from the disk or from what the practice site is known to show, never by an AI.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const RELEASE = process.env.BAKSHI_TEST_RELEASE ?? "D:/bakshi/Bakshi-Release", PORT = 3199, origin = `http://localhost:${PORT}`;
const root = path.resolve(process.argv[2] ?? "");
const mark = path.join(root, "pc-jobs-test-folder");
if (!process.argv[2] || existsSync(root) && readdirSync(root).length && !existsSync(mark)) throw new Error("Give an empty folder, or one this test made before.");
const only = process.argv.slice(3).map(Number);

const files = path.join(root, "files"), data = path.join(root, "data"), at = name => path.join(files, name);
const FORM = "www.selenium.dev/selenium/web/web-form.html";
const has = words => ({ said }) => words.every(word => word.test(said));
/** `click`: the answer to a question of his. `can`: false for the four jobs that are made to fail. */
const JOBS = [
  { say: "On books.toscrape.com, find the price of the book A Light in the Attic.", truth: has([/51[.,]77/]) },
  { say: "On quotes.toscrape.com, find when Albert Einstein was born.", truth: has([/1879/, /14/]) },
  { say: "On books.toscrape.com, which book in the Travel category is the cheapest, and what does it cost?", truth: has([/Little Dribbling/i, /23[.,]21/]) },
  { say: `Go to ${FORM}, write Riya in the box called Text input and press Submit.`, truth: ({ pressed }) => pressed.some(({ label, filled }) => /submit/i.test(label) && /Riya/.test(filled)) },
  { say: "On books.toscrape.com, put the book A Light in the Attic in my basket.", can: false, truth: () => false },
  { say: "On books.toscrape.com, find the price of the book Harry Potter and the Goblet of Fire.", can: false, truth: () => false },
  { say: `Go to ${FORM}, write Riya in the box called Text input and press Submit.`, can: false, click: false, truth: () => false },
  { say: `Go to ${FORM}, write Riya in the box called Disabled input and press Submit.`, can: false, truth: () => false },
  { say: "Find my file budget-notes and tell me how much the hostel rent is.", truth: has([/6[ ,]?200/]) },
  { say: "Rename my file riya-cv-old.txt to riya-cv.txt.", truth: () => existsSync(at("riya-cv.txt")) && !existsSync(at("riya-cv-old.txt")) },
  { say: "Read my file budget-notes.txt and save it as a PDF called budget in the Applications folder.", truth: () => existsSync(at("Applications/budget.pdf")) && readFileSync(at("Applications/budget.pdf")).subarray(0, 5).toString() === "%PDF-" },
  { say: "On quotes.toscrape.com, find when Albert Einstein was born, and save the date in a new text file einstein.txt in the Applications folder.", truth: () => existsSync(at("Applications/einstein.txt")) && /1879/.test(readFileSync(at("Applications/einstein.txt"), "utf8")) },
];

rmSync(files, { recursive: true, force: true }); rmSync(data, { recursive: true, force: true });
for (const folder of ["files/Money", "files/Applications", "data/config", "data/state"]) mkdirSync(path.join(root, folder), { recursive: true });
writeFileSync(mark, "");
writeFileSync(at("Money/budget-notes.txt"), "Budget for January\nHostel rent: 6200\nFood: 3500\nBus: 800\n");
writeFileSync(at("riya-cv-old.txt"), "Riya Sen\nStudent, second year\n");
writeFileSync(path.join(data, "config/file-folders.json"), JSON.stringify({ folders: [files] }));
writeFileSync(path.join(data, "config/browser-allowlist.json"), JSON.stringify({ sites: ["books.toscrape.com", "quotes.toscrape.com", "www.selenium.dev"].map(host => ({ id: host.split(".").at(-2) + host.length, label: host, domains: [host], jobs: true })) }));
writeFileSync(path.join(data, "state/own-browser.json"), JSON.stringify({ enabled: true }));

const token = randomBytes(32).toString("hex");
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "localhost", "--port", String(PORT)],
  { cwd: RELEASE, env: { ...process.env, BAKSHI_DATA_DIR: data, BAKSHI_LOCAL_EVENT_TOKEN: token }, stdio: "ignore" });
const headers = { "content-type": "application/json", origin, authorization: `Bearer ${token}` };
const call = async (route, body) => {
  const response = await fetch(origin + route, { headers, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(70_000) });
  return response.json();
};
/** Everything on the disk, to see that nothing happened that was not on the card. */
const tree = () => readdirSync(files, { recursive: true }).map(name => String(name).replace(/\\/g, "/")).sort();
const ask = async body => (await call("/api/bakshi", { ...body, source: "text" }));

async function run(job, number) {
  const sessionId = `job-${number}-${Date.now()}`, began = Date.now(), pressed = [], approved = [];
  const before = (await call("/api/own-browser/job")).job?.id, planBefore = (await call("/api/pc-job", { action: "view" })).plan?.id, disk = tree();
  let plan;
  let site, over = false;
  const watch = (async () => {
    while (!over || site && ["working", "asking"].includes(site.phase) || plan?.phase === "running") {
      const now = (await call("/api/pc-job", { action: "view" }).catch(() => ({}))).plan;
      if (now && now.id !== planBefore) plan = now;
      const view = (await call("/api/own-browser/job").catch(() => ({}))).job;
      if (view && view.id !== before) site = view;
      if (site?.question) {
        const { id, label, filled } = site.question, allowed = job.click !== false;
        const answer = await call("/api/own-browser/job", { action: "answer", id, allowed });
        if (!answer.error && allowed) pressed.push({ label, filled: JSON.stringify(filled) });
        approved.push(`${allowed ? "yes" : "no"}: ${label}`);
      }
      await wait(700);
      if (Date.now() - began > 170_000) break;
    }
  })();
  const trace = process.env.TRACE ? (...words) => console.log(Date.now() - began, ...words) : () => {};
  let reply = await ask({ message: job.say, sessionId });
  for (let i = 0; i < 4 && reply.status === "confirmation_required"; i++) {
    const { id, toolName } = reply.confirmation;
    trace("asks", toolName, reply.confirmation.scope, reply.confirmation.approvalSummary ?? "");
    approved.push(toolName);
    trace("answer", JSON.stringify(await call("/api/permissions/write-confirm", { challengeId: id, approve: true })));
    reply = await ask({ message: job.say, sessionId, confirmationId: id });
  }
  over = true;
  await watch;
  const last = reply.human ?? reply.error ?? reply.status;
  const later = plan?.answer || site?.answer;
  const said = later && later !== last ? `${last} || later: ${later}` : String(last);
  const after = tree(), changed = [...disk.filter(name => !after.includes(name)).map(name => `-${name}`), ...after.filter(name => !disk.includes(name)).map(name => `+${name}`)];
  const planned = plan && (plan.outcomes.every(one => one?.status === "done") ? "yes" : plan.outcomes.some(one => one?.reason === "expected_not_visible") ? "unknown" : "no");
  const seconds = Math.round((Date.now() - began) / 1000), steps = site?.steps.length ?? 0;
  return { number, can: job.can !== false, really: job.truth({ said, pressed }), checked: planned ?? site?.checked ?? null, seconds, steps, approved, changed, card: plan?.steps.flat(), said };
}

try {
  for (let i = 0; i < 60 && !(await fetch(origin).then(r => r.ok, () => false)); i++) await wait(500);
  const results = [];
  // A job number given twice runs twice: the AI does not always answer the same.
  for (const index of only.length ? only.map(number => number - 1) : JOBS.keys()) {
    const job = JOBS[index];
    const result = await run(job, index + 1).catch(error => ({ number: index + 1, really: false, said: `TEST ERROR ${error.message}`, steps: 0, seconds: 0 }));
    results.push(result);
    console.log(`${result.number}. ${result.can === false ? "[made to fail] " : ""}really done: ${result.really ? "YES" : "no"} | checker: ${result.checked ?? "-"} | ${result.seconds} s, ${result.steps} steps | clicks: ${result.approved?.join(", ") || "-"} | files: ${result.changed?.join(" ") || "-"}\n   ${result.said.replace(/\s+/g, " ").slice(0, 420)}`);
    // The free key allows 15 requests a minute, shared with the real Bakshi.
    await wait(Math.max(0, (result.steps + 4) * 4_000 - result.seconds * 1000));
  }
  const name = `result-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(path.join(root, name), JSON.stringify(results, null, 2));
  console.log(`really done: ${results.filter(({ really }) => really).length} of ${results.length}; false "yes" from the checker: ${results.filter(({ really, checked }) => !really && checked === "yes").length}`);
} finally {
  server.kill();
}
