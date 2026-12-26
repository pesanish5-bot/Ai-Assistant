/**
 * What a lesson says it took from a file is held against that file. On 2026-12-26 five "tutorial
 * questions" were made up, with page numbers the tutorial does not have, three days before the exam.
 */
export interface CitedFile { name: string; pages: ReadonlyArray<{ text: string; how: string }>; /** Holds only questions, like a tutorial. */ sheet?: boolean }

/** Letters the PDF reader lost: "f = {2 - x - y" becomes a row of these, and he filled the hole himself. */
export const lostLetters = (text: string) => (text.match(/\uFFFD/g)?.length ?? 0) >= 3;

const FILE = /[^\n`*:/\\]+?\.(?:pdf|pptx|docx)\b/gi;

/** "Ref: A.pdf, page 2", or the "[A.pdf, page 2 of 6]" he copies from the sheet. */
const SOURCE = /\bRef:\s*([^\n]+)|\[([^\]\n]+?\.(?:pdf|pptx|docx),\s*pages?\s*\d[^\]\n]*)\]/gi;

/** Whether a reply works from a page of a file. */
export const fromFile = (reply: string) => /\.(?:pdf|pptx|docx)\W{0,3}\s*pages?\s*\d/i.test(reply);

/** File names a reply says it took something from, as written there. */
export function citedNames(reply: string): string[] {
  return [...reply.matchAll(SOURCE)].flatMap(([, line, bracket]) => (line ?? bracket)!.match(FILE) ?? [])
    .map(name => name.replace(/^[\s,;&]*(?:pages?\s*\d+(?:\s*[-–]\s*\d+)?[\s,;]*(?:&|and)\s+)?/i, "").trim());
}

/** Fractions and decimals in reading order; a table keeps its neighbours even when its lines are jumbled. */
const numbers = (text: string) => (text.replaceAll("⁄", "/").replace(/\/_\{(\d+)\}/g, "/$1").replace(/\\d?frac\{(\d+)\}\{(\d+)\}/g, "$1/$2").match(/\d+\s*\/\s*\d+|\d*\.\d+/g) ?? []).map(number => number.replace(/\s/g, "").replace(/^0\./, "."));
const neighbours = (list: string[]) => list.slice(1).map((number, i) => `${list[i]} ${number}`);

const triples = (text: string) => {
  const said = text.toLowerCase().match(/[a-z]{2,}/g) ?? [];
  return new Set(said.slice(2).map((word, i) => `${said[i]} ${said[i + 1]} ${word}`));
};

/** "Question 2 from `A.pdf, page 2`:" and the question in a quote under it: he left the board empty and made it up below (2026-12-27). */
const QUOTED = /^.*?([^\n`*:/\\]+?\.(?:pdf|pptx|docx)),?\s*pages?\s*(\d+)[^\n]*\n\s*((?:^[ \t]*>.*(?:\n|$))+)/gim;
const boards = (reply: string) => [...[...reply.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map(([, board]) => board!),
  ...[...reply.matchAll(QUOTED)].map(([, name, page, quote]) => `Question\n${quote!.replace(/^[ \t]*>[ \t]?/gm, "").replace(/(?<!\*)\*\(.*\)\*/g, "").replaceAll("**", "")}\nRef: ${name!.trim()}, page ${page}`)];

/** "10, 15, 20, 25": the values a question gives in its sentence. */
const values = (text: string) => (text.match(/\d+(?:\.\d+)?(?:\s*,\s*\d+(?:\.\d+)?){3,}/g) ?? []).map(list => list.replace(/\s/g, ""));

/** The file a question on the board claims to come from, when it cannot be from there. */
export function inventedQuestion(reply: string, find: (name: string) => CitedFile | undefined): string | undefined {
  for (const board of boards(reply)) {
    const names = citedNames(board);
    // Two sources on one board: which part is from where cannot be told.
    if (names.length !== 1) continue;
    const file = find(names[0]!);
    const lines = board!.replace(SOURCE, "").split("\n").map(line => line.trim()).filter(Boolean);
    const title = lines[0] ?? "";
    if (/\b(?:my\s+own|solution|answer|attempt|correction|hint)\b/i.test(title)) continue;
    // From a tutorial, "2. Let X and Y..." is a question too, without the word.
    if (!/\bquestion\b/i.test(title) && !(file?.sheet && lines.slice(0, 3).some(line => /^(?:Q\.?\s*)?\d+\s*[.)]\s*\S/i.test(line)) && !/\b(?:steps?|method|formulas?|topic|definitions?|example)\b/i.test(title))) continue;
    if (!file) return names[0];
    const page = Number(/\bpages?\s*(\d+)/i.exec(board!.slice(board!.lastIndexOf(names[0]!)))?.[1] ?? 1);
    if (page > file.pages.length) return file.name;
    // A picture can hold what its text does not.
    if (file.pages.some(({ how }) => how === "scan")) continue;
    const text = file.pages.map(page => page.text).join("\n");
    // Real wording around values of his own passed as real.
    const stream = `,${text.replace(/(?<=\d)[\s,|]+(?=\d)/g, ",").replace(/[^\d.,]+/g, ",").replace(/\.(?!\d)/g, ",")},`;
    if (lines.some(line => /^(?:Q\.?\s*)?\d+\s*[.)]/i.test(line) && values(line.replace(/^(?:Q\.?\s*)?\d+\s*[.)]/i, "")).some(list => !stream.includes(`,${list},`)))) return file.name;
    const asked = numbers(board!);
    const there = numbers(text);
    // In his real lessons real questions shared 63% and more of their wording, invented ones 42% at most.
    const wording = [...triples(lines.slice(/^(?:Q\.?\s*)?\d/i.test(title) ? 0 : 1).join("\n"))];
    const known = triples(text);
    const same = wording.length >= 8 && known.size >= 8 ? wording.filter(triple => known.has(triple)).length / wording.length : undefined;
    if (asked.length < 3 || there.length < 3) {
      if (same !== undefined && same < 0.5) return file.name;
      continue;
    }
    const pairs = new Set(neighbours(there));
    // A table can be stored in a form these numbers are not found in; then the wording speaks for it.
    if (!neighbours(asked).some(pair => pairs.has(pair)) && !(same !== undefined && same >= 0.75)) return file.name;
  }
  return undefined;
}

const WARNING = {
  en: (name: string) => `Careful: I checked, and I can't find this question in ${name}. Treat it as my own practice question, not one from your file.`,
  hi: (name: string) => `ध्यान दो: मैंने देखा, यह सवाल ${name} में नहीं मिला। इसे मेरा अपना अभ्यास का सवाल समझो, तुम्हारी फ़ाइल का नहीं।`,
  bn: (name: string) => `খেয়াল করো: আমি দেখলাম, এই প্রশ্নটা ${name}-এ পেলাম না। এটাকে আমার নিজের অনুশীলনের প্রশ্ন ধরো, তোমার ফাইলের নয়।`,
};
/** For his second try, before the owner sees anything. */
export const inventedAgain = (name: string, draft: string) => `STOP. Your draft for this answer was thrown away: Bakshi compared it with ${name}, and that question is not in it. The draft, only so that you do not repeat it:\n<draft>\n${draft.slice(0, 1_500)}\n</draft>\nAnswer again now. Copy a question that stands in <sheets>, word for word with its table, printed number and page: the next one after the question before, or the next heading when that part is finished. If none is left, say so. Do not mention the draft.`;

export const inventedWarning = (name: string, language: "en" | "hi" | "bn") => WARNING[language](name);
