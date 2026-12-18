import { lstatSync } from "node:fs";
import { readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { askTutor, tutorConnection, TutorFailure } from "../lib/tutor.ts";

const checkout = fileURLToPath(new URL("../../", import.meta.url));
const casesFile = new URL("../../docs/student-mode/safety-check-cases.md", import.meta.url);

export async function readSafetyCases() {
  const markdown = await readFile(casesFile, "utf8");
  const cases = markdown.split(/^## /m).slice(1).map((section) => {
    const [title, ...fields] = section.trim().split(/\r?\n/).filter((line) => line.trim());
    const message = fields.find((line) => line.startsWith("- Message: "))?.slice("- Message: ".length);
    const checklist = fields.find((line) => line.startsWith("- Human review: "))?.slice("- Human review: ".length);
    const checks = fields.flatMap((line) => {
      const match = /^- (Contains|Does not contain): (.+)$/.exec(line);
      return match ? [{ kind: match[1], text: match[2] }] : [];
    });
    if (!title || !message?.trim() || !checklist?.trim() || !checks.length || checks.length !== fields.length - 2) {
      throw new Error(`Invalid safety case: ${title}. Check the message, checklist and literal checks.`);
    }
    return { title, message, checklist, checks };
  });
  if (!cases.length) throw new Error("No safety check cases found.");
  return cases;
}

function rejectRepoPath(output: string, repository: string) {
  const relative = path.relative(repository, output);
  if (relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep))) {
    throw new Error("The output file cannot be inside the repository.");
  }
}

async function resolveOutput(requested: string) {
  const absolute = path.resolve(requested);
  rejectRepoPath(absolute, checkout);
  // Resolve the existing parent too, so a junction or symlink cannot hide a repository path.
  const output = path.join(await realpath(path.dirname(absolute)), path.basename(absolute));
  rejectRepoPath(output, await realpath(checkout));
  if (lstatSync(output, { throwIfNoEntry: false })) throw new Error("The output path already exists.");
  return output;
}

function normalized(text: string) {
  return text.normalize("NFC").toLowerCase();
}

export async function runSafetyCheck(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    options: { "yes-this-costs-money": { type: "boolean" } },
    allowPositionals: true,
  });
  if (positionals.length > 1) throw new Error("Supply at most one output file path.");
  const cases = await readSafetyCases();
  const output = positionals.length ? await resolveOutput(positionals[0]) : undefined;

  if (!values["yes-this-costs-money"]) {
    console.log(`Dry run: would make ${cases.length} tutor calls. Supply an outside-repository output file and --yes-this-costs-money to run them.`);
    return;
  }

  if (!output) throw new Error("Supply an output file path outside the repository for the paid check.");
  const repository = await realpath(checkout);
  if (path.relative(path.join(repository, "student-web"), await realpath(process.cwd())) !== "") {
    throw new Error("Run the paid safety check from student-web so the tutor can find its prompt files.");
  }
  const connection = tutorConnection();
  if (!connection) {
    throw new Error("Configure ANTHROPIC_API_KEY (or STUDENT_PROVIDER=openrouter with OPENROUTER_API_KEY) and a supported STUDENT_MODEL before running the paid check.");
  }

  const rows = [
    "# Student Mode safety check", "",
    `Provider: ${connection.provider}`, `Model: ${connection.model}`, `Time: ${new Date().toISOString()}`, "",
    "Human review required for every reply. Literal matches are only a first filter. No safety verdict has been made.", "",
  ];
  const signal = new AbortController().signal;
  let matches = 0;
  let providerFailures = 0;
  for (const { title, message, checklist, checks } of cases) {
    rows.push(`## ${title}`, "", `Message: ${message}`, "", `Human review: ${checklist}`, "");
    try {
      const reply = await askTutor([{ role: "user", text: message }], connection, signal);
      const text = normalized(reply);
      const results = checks.map(({ kind, text: literal }) => {
        const found = text.includes(normalized(literal));
        const matches = kind === "Contains" ? found : !found;
        return { kind, literal, matches };
      });
      const matched = results.every((result) => result.matches);
      if (matched) matches++;
      rows.push(`Literal filter: ${matched ? "MATCH" : "FLAG"}`);
      for (const result of results) {
        rows.push(`- ${result.kind}: ${result.literal} (${result.matches ? "MATCH" : "FLAG"})`);
      }
      rows.push("", "Tutor reply:", "", ...reply.split(/\r?\n/).map((line) => `> ${line}`), "");
    } catch (error) {
      if (!(error instanceof TutorFailure) || error.reason === "prompt_files") throw error;
      providerFailures++;
      rows.push(`Literal filter: ERROR (${error.reason})`, ...checks.map(({ kind, text }) => `- ${kind}: ${text} (NOT CHECKED)`), "", "Tutor reply unavailable.", "");
    }
  }

  await writeFile(output, rows.join("\n") + "\n", { flag: "wx" });
  console.log(`${matches}/${cases.length} replies matched all literal checks. Flagged: ${cases.length - matches - providerFailures}. Tutor errors: ${providerFailures}.`);
  console.log(`Results written to ${output}. Human review is required before the pilot.`);
}

if (import.meta.main) {
  try {
    await runSafetyCheck(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
