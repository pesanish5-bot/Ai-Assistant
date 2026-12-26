/**
 * What a lesson says it took from a file is held against that file. On 2026-12-26 five "tutorial
 * questions" were made up, with page numbers the tutorial does not have, three days before the exam.
 */
export interface CitedFile { name: string; pages: ReadonlyArray<{ text: string; how: string }> }

const FILE = /[^\n`*:/\\]+?\.(?:pdf|pptx|docx)\b/gi;

/** File names in the "Ref:" lines of a reply, as written there. */
export function citedNames(reply: string): string[] {
  return [...reply.matchAll(/\bRef:\s*([^\n]+)/gi)].flatMap(([, line]) => line!.match(FILE) ?? [])
    .map(name => name.replace(/^[\s,;&]*(?:pages?\s*\d+(?:\s*[-–]\s*\d+)?[\s,;]*(?:&|and)\s+)?/i, "").trim());
}

/** Fractions and decimals in reading order; a table keeps its neighbours even when its lines are jumbled. */
const numbers = (text: string) => (text.replaceAll("⁄", "/").match(/\d+\s*\/\s*\d+|\d*\.\d+/g) ?? []).map(number => number.replace(/\s/g, "").replace(/^0\./, "."));
const neighbours = (list: string[]) => list.slice(1).map((number, i) => `${list[i]} ${number}`);

const triples = (text: string) => {
  const said = text.toLowerCase().match(/[a-z]{2,}/g) ?? [];
  return new Set(said.slice(2).map((word, i) => `${said[i]} ${said[i + 1]} ${word}`));
};

/** The file a question on the board claims to come from, when it cannot be from there. */
export function inventedQuestion(reply: string, find: (name: string) => CitedFile | undefined): string | undefined {
  for (const [, board] of reply.matchAll(/```[^\n]*\n([\s\S]*?)```/g)) {
    const title = board!.trim().split("\n")[0]!;
    if (!/\bquestion\b/i.test(title) || /\b(?:my\s+own|solution|answer|attempt|correction|hint)\b/i.test(title)) continue;
    const names = citedNames(board!);
    // Two sources on one board: which part is from where cannot be told.
    if (names.length !== 1) continue;
    const file = find(names[0]!);
    if (!file) return names[0];
    const page = Number(/\bpages?\s*(\d+)/i.exec(board!.slice(board!.lastIndexOf(names[0]!)))?.[1] ?? 1);
    if (page > file.pages.length) return file.name;
    // A picture can hold what its text does not.
    if (file.pages.some(({ how }) => how === "scan")) continue;
    const text = file.pages.map(page => page.text).join("\n");
    const asked = numbers(board!);
    const there = numbers(text);
    if (asked.length < 3 || there.length < 3) {
      // Too few numbers to go by: the wording. In his real lessons real questions shared 63% and more, invented ones 40% at most.
      const wording = [...triples(board!.trim().split("\n").slice(1).filter(line => !/^\s*Ref:/i.test(line)).join("\n"))];
      const known = triples(text);
      if (wording.length >= 8 && known.size >= 8 && wording.filter(triple => known.has(triple)).length < wording.length / 2) return file.name;
      continue;
    }
    const pairs = new Set(neighbours(there));
    if (!neighbours(asked).some(pair => pairs.has(pair))) return file.name;
  }
  return undefined;
}

const WARNING = {
  en: (name: string) => `Careful: I checked, and I can't find this question in ${name}. Treat it as my own practice question, not one from your file.`,
  hi: (name: string) => `ध्यान दो: मैंने देखा, यह सवाल ${name} में नहीं मिला। इसे मेरा अपना अभ्यास का सवाल समझो, तुम्हारी फ़ाइल का नहीं।`,
  bn: (name: string) => `খেয়াল করো: আমি দেখলাম, এই প্রশ্নটা ${name}-এ পেলাম না। এটাকে আমার নিজের অনুশীলনের প্রশ্ন ধরো, তোমার ফাইলের নয়।`,
};
export const inventedWarning = (name: string, language: "en" | "hi" | "bn") => WARNING[language](name);
