import { readFileSync } from "node:fs";

const requiredHeadings = [
  "Scope and exam pattern",
  "Chapter priority",
  "Plans",
  "How to teach one chapter",
  "Marking and mistakes",
  "Formula maps",
  "Verified questions",
  "Official sources",
];
const officialHosts = new Set(["cbseacademic.nic.in", "cbse.gov.in", "ncert.nic.in"]);
const questionLabels = /^(VERIFIED PYQ|OFFICIAL SQP|PYQ-BASED|EXPECTED QUESTION|practice)(?=$|\s|[:–—])/i;
const year = /\b(?:19|20)\d{2}\b/;

function tableCells(line) {
  if (!line.includes("|")) return [];
  return line.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/).map(cell => cell.trim());
}

function isTableSeparator(cells) {
  return cells.length >= 2 && cells.every(cell => /^:?-+:?$/.test(cell));
}

function hasOfficialLink(line) {
  // Use the destination of inline Markdown links and discard the link text.
  const destinations = line.replace(/\[(?:\\.|[^\]\\])*\]\(\s*(<[^>]*>|[^\s)]*)(?:\s+[^)]*)?\)/g, " $1 ");
  const urls = destinations.matchAll(/(?:^|[\s<(])(https?:\/\/[^\s<>"`()[\]]+)/gi);
  for (const [, candidate] of urls) {
    const url = URL.parse(candidate.replace(/[.,;]+$/, ""));
    if (url?.protocol === "https:" && !url.username && !url.password
      && officialHosts.has(url.hostname.replace(/^www\./, ""))) return true;
  }
  return false;
}

function checkPack(text) {
  const problems = [];
  const rawLines = text.split(/\r?\n/);
  const lines = text.replace(/<!--[\s\S]*?(?:-->|$)/g, comment => comment.replace(/[^\r\n]/g, " "))
    .split(/\r?\n/);
  const headings = new Set();
  let section = "";
  let fence;
  let hasOfficialSource = false;

  for (const [index, rawLine] of rawLines.entries()) {
    const lineNumber = index + 1;
    const answerMarker = rawLine.trim()
      .replace(/^(?:>\s*)+/, "")
      .replace(/^(?:[-+*]|\d+[.)])\s+/, "")
      .replace(/[*_`]/g, "");
    const headingMarker = answerMarker.match(/^#{1,6}\s+(.+)/);
    if (/^(?:answer[ -]keys?\b|rubrics?\b|(?:answers?|solutions?)\s*:)/i.test(answerMarker)
      || (headingMarker && /\b(?:answer[ -]keys?|rubrics?)\b|^(?:answers?|solutions?)\b/i.test(headingMarker[1]))) {
      problems.push(`Line ${lineNumber}: answer-key marker found. Remove answers, solutions, or rubrics for pack questions.`);
    }

    const line = lines[index];
    const fenceMarker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (fenceMarker && fenceMarker[1].startsWith(fence) && !fenceMarker[2].trim()) fence = undefined;
      continue;
    }
    if (fenceMarker) {
      fence = fenceMarker[1];
      continue;
    }

    const heading = line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/);
    if (heading && heading[1].length <= 2) {
      section = heading[1] === "##"
        ? heading[2].replace(/\s+\([^)]*\)$/, "").toLowerCase()
        : "";
      headings.add(section);
      continue;
    }

    if (section === "verified questions" && !heading) {
      const cells = tableCells(line);
      if (cells.length === 0 || isTableSeparator(cells)) continue;
      if (cells[0].toLowerCase() === "label" && isTableSeparator(tableCells(lines[index + 1] ?? ""))) continue;

      const label = cells[0].replace(/^\*\*([^*]+)\*\*/, "$1");
      const kind = label.match(questionLabels)?.[1].toUpperCase();
      if (!kind) {
        problems.push(`Line ${lineNumber}: question row needs a label (VERIFIED PYQ, OFFICIAL SQP, PYQ-BASED, EXPECTED QUESTION, or practice).`);
      } else if ((kind === "VERIFIED PYQ" || kind === "OFFICIAL SQP") && !year.test(label)) {
        problems.push(`Line ${lineNumber}: ${kind} needs a year or dated session in its label.`);
      }
    }

    if (section === "official sources" && hasOfficialLink(line)) hasOfficialSource = true;
  }

  for (const heading of requiredHeadings) {
    if (!headings.has(heading.toLowerCase())) problems.push(`Missing required heading "${heading}".`);
  }
  if (headings.has("official sources") && !hasOfficialSource) {
    problems.push("Official sources needs an HTTPS link on cbseacademic.nic.in, cbse.gov.in, or ncert.nic.in.");
  }
  return problems;
}

function main(args) {
  if (args.length !== 1) {
    console.error("Usage: node tools/student-mode/check-pack.mjs <file>");
    return 1;
  }

  const [file] = args;
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    console.error(`Could not read "${file}": ${error.message}`);
    return 1;
  }

  const problems = checkPack(text);
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    return 1;
  }

  console.log("PASS");
  return 0;
}

process.exitCode = main(process.argv.slice(2));
