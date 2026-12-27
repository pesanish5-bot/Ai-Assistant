import { PAGE_LINE } from "../../core/studyLesson.ts";
import { plainMath } from "../../core/plainMath.ts";

/** Signs a voice skips or misreads (the PC's list: voice/speech_text.py). */
const SIGNS: Record<string, string> = { "=": "equals", "≤": "is at most", "≥": "is at least", "≠": "is not equal to", "≈": "is about", "×": "times", "·": "times", "÷": "divided by", "√": "the square root of", "²": "squared", "³": "cubed", "Σ": "the sum of", "∪": "union", "∩": "intersection", "∞": "infinity", "→": "goes to" };
const BOARD = /```[\s\S]*?(?:```|$)|\$\$[\s\S]*?(?:\$\$|$)|\\\[[\s\S]*?(?:\\\]|$)/g;

const speakable = (line: string) => {
  const text = plainMath(line).replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)+/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "").replace(/[*`~]+|(?<!\w)_|_(?!\w)/g, "").replace(/\p{Extended_Pictographic}\uFE0F?/gu, "");
  // Hindi and Bengali voices know the signs in their own words.
  return (/[\u0900-\u09FF]/.test(text) ? text : text.replace(/\bP\(([^()|]+)\|([^()|]+)\)/g, "P of $1 given $2").replace(/[=≤≥≠≈×·÷√²³Σ∪∩∞→]/g, sign => ` ${SIGNS[sign]} `).replace(/(?<![\d/])(\d{1,4})\/(\d{1,4})(?![\d/])/g, "$1 over $2")).replace(/\s+/g, " ").trim();
};

/** What is said of an answer, sentence by sentence. Formulas, tables, lists, quotes, headings and code are for the eyes: read aloud they sound like a page. */
export function aloud(markdown: string): string[] {
  return markdown.replace(BOARD, "\n").split("\n").filter(line => !PAGE_LINE.test(line) && !/^\s*[-*_]{3,}\s*$/.test(line)).map(speakable)
    .flatMap(line => line.split(/(?<=[.!?:।])\s+/)).flatMap(sentence => sentence.match(/.{1,180}(?:[,;]\s|\s|$)|.{180}/g) ?? []).map(part => part.trim()).filter(part => /[\p{L}\p{N}]/u.test(part));
}

/** The part of a growing answer that will not change any more: up to the last full sentence or line, never inside a formula, a table or bold words. */
export function finished(text: string): string {
  const ends = [...text.matchAll(/\n|(?:(?<!\d)\.|[!?।])\s/g)].map(({ index }) => index + 1);
  for (const end of ends.reverse()) {
    const part = text.slice(0, end);
    const open = part.replace(/```[\s\S]*?```|\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]/g, "");
    if (!/```|\$\$|\\\[/.test(open) && (open.split("\n").at(-1)!.match(/\$/g)?.length ?? 0) % 2 === 0 && open.split("\n").at(-1)!.split("**").length % 2) return part;
  }
  return "";
}

export const languageOf = (text: string) => /[\u0980-\u09FF]/.test(text) ? "bn" : /[\u0900-\u097F]/.test(text) ? "hi" : "en";
