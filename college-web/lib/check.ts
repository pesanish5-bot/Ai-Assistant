import { plainMath } from "../../core/plainMath.ts";
import { inventedAgain, inventedQuestion, inventedWarning, type CitedFile } from "../../core/studyLesson.ts";
import { sumAgain, withRightSum, wrongSum } from "../../core/sums.ts";
import { languageOf } from "../app/aloud.ts";

/** Told to the teacher, so that a copied question can be found in the answer and held against its file. */
export const COPY_RULE = "A question you take from one of their files or a class file stands in a quote: every line of it begins with > , word for word with its table and its printed number, and its last line is > Ref: FILE NAME, page NUMBER. Only copied questions look like that. A question of your own is called your own and never gets a Ref.";

/** "You wrote 7 × 8 = 54" repeats the student's mistake to correct it. */
const THEIRS = /\b(?:you(?:'ve| have)?|your)\s+(?:\w+\s+)?(?:wrote|got|had|said|did|used|put|added|took|answer|result|work\w*|step|line|sum)\b|\b(?:wrong|incorrect|mistakes?|errors?|not quite|instead of|galat|tumne|tumhara|aapne)\b|गलत|ग़लत|तुमने|आपने|ভুল|তুমি|আপনি/i;

/** Fractions get brackets before they become "a/b": 10 ÷ ½ is 20, 10/1/2 is not. Code has rules of its own (7/2 is 3 in C). */
function sums(markdown: string): string {
  let text = markdown.replace(/```[\s\S]*?(?:```|$)/g, "\n").replace(/\\(?:begin|end)\{\w+\*?\}/g, "\n").replace(/&(?==)/g, "").replaceAll("{,}", ",");
  for (let i = 0, before = ""; i < 6 && before !== text; i++) {
    before = text;
    text = text.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "(($1)/($2))");
  }
  // A formula in a sentence is read apart from its words.
  text = text.split("\n").map(line => THEIRS.test(line) ? line : line.replace(/(?<!\$)\$(?!\$)[^$]+\$(?!\$)|\\\(.+?\\\)/g, formula => `\n${formula}\n`)).join("\n");
  return plainMath(text).replace(/\$/g, "").split("\n").map(line => /^\s*\|/.test(line) ? line.replaceAll("|", "\n") : line).join("\n");
}

/** Every quote with a "Ref:" as a board, the way lessons on the PC write them. */
const quotes = (markdown: string) => [...plainMath(markdown).matchAll(/(?:^[ \t]*>.*(?:\n|$))+/gm)]
  .map(([quote]) => quote.replace(/^[ \t]*>[ \t]?/gm, "").replaceAll("**", "")).filter(quote => /\bRef:/i.test(quote)).map(quote => `\`\`\`\nQuestion\n${quote}\n\`\`\``).join("\n");

/** "I focus on engineering subjects, so I have nothing on Class 10": the real model said it beside files of one college class (2026-12-26). */
const SENT_AWAY = /\b(?:I|we)(?:'m| am| are)?\s+(?:\w+\s+)?(?:focus(?:ed|ing)?|here)\b[^.!?\n]{0,60}\b(?:engineering|college|semester|your (?:current )?(?:subjects|courses))\b/i;

/** What is wrong with an answer: `again` asks for a better one; when that is wrong too, `note` stands under it, or `right` puts the right number on top. */
export function mistake(answer: string, find: (name: string) => CitedFile | undefined, /** Newest first. */ earlier: readonly string[] = []): { again: string; note: string; right?: (answer: string) => string } | undefined {
  if (SENT_AWAY.test(answer)) return { again: "Your last answer sent the student away to other subjects. You teach every subject of every class. Answer their question itself now, in full, from what you know.", note: "" };
  // "> Ref: Unit IV Tutorial.pdf, page 4" with no question above it (the real model, 2026-12-27).
  const said = answer.split("\n").filter(line => !/^[ \t>]*$/.test(line));
  if (said.some((line, i) => /^\s*>\s*Ref:/i.test(line) && !/^\s*>/.test(said[i - 1] ?? ""))) return { again: "Your last answer named a file and page but the question itself was missing. If the question is in the text you were given, write it out word for word above its Ref. If it is not, say plainly that you do not have it and ask them to add the file or type it; take none from another file in its place.", note: "" };
  // Also a quote whose file is named in the sentence above it, not in a Ref.
  const invented = inventedQuestion(quotes(answer), find) ?? inventedQuestion(plainMath(answer).replace(/```[\s\S]*?(?:```|$)/g, ""), find);
  if (invented) return { again: inventedAgain(invented, answer).replace("<sheets>", "<sheets> or <pages>"), note: inventedWarning(invented, languageOf(answer)) };
  // sums() leaves drawings out, and a drawing says its five numbers too.
  const drawn = [...answer.matchAll(/```draw[\s\S]*?("five"\s*:\s*\[[^\]]*\])/g)].map(([, five]) => five);
  const found = wrongSum([sums(answer), ...drawn].join("\n"), earlier.slice(0, 4).map(sums));
  const short = (sum: string) => sum.replace(/\(\(([\d.]+)\)\/\(([\d.]+)\)\)/g, "$1/$2");
  const wrong = found && { ...found, sum: short(found.sum), said: short(found.said) };
  return wrong && { again: sumAgain(wrong, answer), note: "", right: answer => withRightSum(answer, wrong, languageOf(answer)) };
}
