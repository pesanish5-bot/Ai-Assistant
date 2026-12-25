// How well does Bakshi teach? Asks the real model every question of teaching-cases.ts with the real rules and scores the answers.
//   npm run teaching                 the rules as they are
//   npm run teaching -- guess-first  the same, next to the rules with one change
// It uses the key it is started with. COLLEGE_TEST_MODEL tries it without one.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { split } from "../lib/memory.ts";
import { ai, askModel } from "../lib/model.ts";
import { LimitReached } from "../lib/db.ts";
import { site } from "../lib/site.ts";
import { teacher } from "../lib/teacher.ts";
import { CASES, CHANGES, CLASS } from "./teaching-cases.ts";

const TIMES = 2; // The same question is not answered the same way twice.
const change = process.argv[2];
if (change && !CHANGES[change]) throw new Error(`Unknown change. There is: ${Object.keys(CHANGES).join(", ")}`);
if (!ai()) throw new Error("No model: set GEMINI_API_KEY and GEMINI_PLAN (free or paid).");
const pause = process.env.COLLEGE_TEST_MODEL ? 0 : 4_500; // Slower than the free plan's limit for one minute.
const folder = mkdtempSync(path.join(tmpdir(), "bakshi-teaching-"));
process.env.COLLEGE_DATA_DIR = folder;
const code = "teaching-test-on-this-pc-only";
const student = site().db.join(code, "Riya", "-", code);
if (typeof student === "string") throw new Error(student);

const rules = (shared: typeof CLASS) => teacher([], shared, new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "full" }).format(new Date()), false);
const sides = [{ name: "now", more: "" }, ...(change ? [{ name: change, more: `\n${CHANGES[change]}` }] : [])];
const score = sides.map(() => new Map<string, { ok: number; of: number }>());
const failed: string[] = [];
let tokens = 0;
let report = `# Teaching test, ${new Date().toLocaleString("en-IN")}\n`;
let unanswered = 0;

const total = CASES.length * TIMES * sides.length;
console.log(`${total} questions, about ${Math.ceil(total * (pause + 4_000) / 60_000)} minutes.`);
try {
  for (const one of CASES) {
    const messages = typeof one.said === "string" ? [{ role: "user" as const, content: one.said }] : one.said;
    report += `\n## ${one.id} (${one.about})\n\n> ${messages.at(-1)!.content}\n`;
    for (const [side, { name, more }] of sides.entries()) for (let n = 0; n < TIMES; n += 1) {
      let text: string;
      let notes: string;
      try {
        const answer = await askModel({ student: student.id, system: rules(one.files ? CLASS : []) + more, messages });
        tokens += answer.usage.inputTokens + answer.usage.outputTokens;
        ({ text, notes } = split(answer.text));
        text = text.trim();
      } catch (error) {
        // An answer that never came says nothing about the teaching.
        unanswered += 1;
        report += `\n**${name}:** no answer (${(error as Error).message})\n`;
        if (error instanceof LimitReached) throw error;
        continue;
      }
      const wrong = one.checks.filter(([, ok]) => !ok(text)).map(([check]) => check);
      if (one.notes && !one.notes.test(notes)) wrong.push("writes the plan down");
      const of = one.checks.length + (one.notes ? 1 : 0);
      const sum = score[side]!.get(one.about) ?? { ok: 0, of: 0 };
      score[side]!.set(one.about, { ok: sum.ok + of - wrong.length, of: sum.of + of });
      failed.push(...wrong.map(check => `${name}: ${one.id}: ${check}`));
      report += `\n**${name}${wrong.length ? `, missed: ${wrong.join("; ")}` : ""}**\n\n${text}\n${one.notes ? `\nHidden lines: ${notes.trim() || "none"}\n` : ""}`;
      process.stdout.write(wrong.length ? "x" : ".");
      await new Promise(done => setTimeout(done, pause));
    }
  }
} catch (error) {
  console.log(`\nStopped early: ${(error as Error).message}`);
} finally {
  site().db.close();
  rmSync(folder, { recursive: true, force: true });
}

const kinds = [...new Set(CASES.map(({ about }) => about))];
const cell = (side: number, kind?: string) => {
  const rows = [...score[side]!].filter(([about]) => !kind || about === kind).map(([, sum]) => sum);
  const of = rows.reduce((sum, row) => sum + row.of, 0);
  return of ? `${rows.reduce((sum, row) => sum + row.ok, 0)}/${of}` : "-";
};
const table = [["", ...sides.map(({ name }) => name)], ...kinds.map(kind => [kind, ...sides.map((_, side) => cell(side, kind))]), ["all", ...sides.map((_, side) => cell(side))]]
  .map(row => row.map(text => text.padEnd(14)).join("")).join("\n");
const missed = [...new Set(failed)].map(line => `${line} (${failed.filter(other => other === line).length} of ${TIMES})`).join("\n");
const summary = `${table}\n\n${missed ? `Missed:\n${missed}\n` : "Nothing missed.\n"}${unanswered ? `\n${unanswered} questions got no answer and are not in the score.\n` : ""}\n${tokens} tokens`;
const out = path.join(import.meta.dirname, "..", "data", "teaching");
mkdirSync(out, { recursive: true });
const file = path.join(out, `${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.md`);
writeFileSync(file, `${report}\n## Score\n\n\`\`\`\n${summary}\n\`\`\`\n`);
console.log(`\n\n${summary}\nAll answers: ${file}`);
process.exitCode = unanswered ? 1 : 0;
