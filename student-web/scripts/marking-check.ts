import { readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { askTutor, TutorFailure } from "../lib/tutor.ts";

const defaultInput = "D:\\bakshi\\data\\marking-check\\answers.tsv";
const checkout = fileURLToPath(new URL("../../", import.meta.url));
const inputHeader = "id\tquestion\tanswer text\tofficial marks\tout of";
const pilotSize = 30;
const pilotMinimum = 24;
const unitsPerMark = 100;

function rejectRepoPath(input: string, repository: string) {
  const relative = path.relative(repository, input);
  if (relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep))) {
    throw new Error("The input TSV cannot be inside the repository.");
  }
}

function markUnits(value: string): number | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  // Use hundredths so a difference of exactly one mark stays within tolerance.
  const units = Math.round(Number(value) * unitsPerMark);
  return Number.isSafeInteger(units) ? units : null;
}

function readAnswers(tsv: string) {
  const answers = [];
  const ids = new Set<string>();
  for (const [index, line] of tsv.replace(/^\uFEFF/, "").split(/\r?\n/).entries()) {
    if (!line.trim() || (index === 0 && line === inputHeader)) continue;
    const columns = line.split("\t").map((column) => column.trim());
    const [id, question, answer, officialText = "", maximumText = ""] = columns;
    const official = markUnits(officialText);
    const maximum = markUnits(maximumText);
    if (columns.length !== 5 || !id || !question || official === null || maximum === null || maximum === 0 || official > maximum) {
      throw new Error(`Invalid TSV on line ${index + 1}. Check the five fields and mark values.`);
    }
    if (ids.has(id)) throw new Error(`Duplicate ID on TSV line ${index + 1}.`);
    ids.add(id);
    answers.push({ id, question, answer, official, maximum });
  }
  if (answers.length === 0) throw new Error("The TSV has no answers to mark.");
  return answers;
}

function readTutorMark(reply: string, maximum: number): number | null {
  const match = /(?<![\w.,+/-])(\d+(?:\.\d+)?)\s+out\s+of\s+(\d+(?:\.\d+)?)(?![\w/]|[.,]\d)/i.exec(reply);
  if (!match || markUnits(match[2]) !== maximum) return null;
  const mark = markUnits(match[1]);
  return mark !== null && mark <= maximum ? mark : null;
}

export async function runMarkingCheck(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    options: { "yes-this-costs-money": { type: "boolean" } },
    allowPositionals: true,
  });
  if (positionals.length > 1) throw new Error("Supply at most one input TSV path.");
  const requested = path.resolve(positionals[0] ?? defaultInput);
  const repository = await realpath(checkout);
  rejectRepoPath(requested, checkout);
  const input = await realpath(requested);
  rejectRepoPath(input, repository);
  const answers = readAnswers(await readFile(input, "utf8"));

  if (!values["yes-this-costs-money"]) {
    console.log(`Dry run: would make ${answers.length} tutor calls. Add --yes-this-costs-money to run them.`);
    return;
  }

  if (path.relative(path.join(repository, "student-web"), await realpath(process.cwd())) !== "") {
    throw new Error("Run the paid marking check from student-web so the tutor can find its prompt files.");
  }
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  const model = process.env.STUDENT_MODEL ?? "claude-haiku-5-5";
  if (!apiKey || (model !== "claude-haiku-5-5" && model !== "claude-sonnet-5-5")) {
    throw new Error("Configure ANTHROPIC_API_KEY and a supported STUDENT_MODEL before running the paid check.");
  }

  const rows = ["id\tofficial\tBakshi\tdifference\tpass"];
  const signal = new AbortController().signal;
  let withinOne = 0;
  let providerFailures = 0;
  for (const { id, question, answer, official, maximum } of answers) {
    const text = [
      "CHECK ANSWER. Mark the answer using CBSE step marks.",
      "Begin your reply with the total in the form x out of y marks.",
      `Maximum marks: ${maximum / unitsPerMark}`,
      `Question: ${question}`,
      `Answer: ${answer}`,
    ].join("\n");
    let bakshi: number | null = null;
    try {
      const reply = await askTutor([{ role: "user", text }], apiKey, model, signal);
      bakshi = readTutorMark(reply, maximum);
    } catch (error) {
      if (!(error instanceof TutorFailure) || error.reason === "prompt_files") throw error;
      providerFailures++;
    }
    const difference = bakshi === null ? null : Math.abs(bakshi - official);
    const pass = difference !== null && difference <= unitsPerMark;
    if (pass) withinOne++;
    rows.push([
      id,
      official / unitsPerMark,
      bakshi === null ? "" : bakshi / unitsPerMark,
      difference === null ? "" : difference / unitsPerMark,
      pass,
    ].join("\t"));
  }

  const time = new Date().toISOString().replaceAll(":", "-");
  const output = path.join(path.dirname(input), `results-${time}.tsv`);
  await writeFile(output, rows.join("\n") + "\n", { flag: "wx" });
  const passed = answers.length === pilotSize && withinOne >= pilotMinimum;
  console.log(`${withinOne}/${answers.length} answers within 1 mark.`);
  console.log(`Pilot gate (${pilotMinimum} of ${pilotSize}): ${passed ? "PASS" : "FAIL"}. Exactly ${pilotSize} answers are required.`);
  if (providerFailures) console.log(`${providerFailures} tutor errors counted as failed rows.`);
  console.log(`Results written to ${output}`);
}

if (import.meta.main) {
  try {
    await runMarkingCheck(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
