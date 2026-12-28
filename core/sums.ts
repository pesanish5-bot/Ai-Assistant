import { boxOf, drawValues, show } from "./drawing.ts";

/**
 * The small model writes a sum out correctly and then gets it wrong: "(1 * 0.20/0.45) + (2 * 0.10/0.45) = 4/9"
 * (it is 8/9; 2026-12-26). Every "sum = number" in a lesson is worked out here before the owner sees it.
 */
export interface WrongSum { sum: string; said: string; real: number; /** The values a wrong quartile belongs to. */ data?: number[] }

/** Numbers, + - * / ^ and brackets; anything else is not a sum and gives undefined. */
function value(text: string): number | undefined {
  const parts = text.match(/\d+(?:\.\d+)?|\.\d+|\S/g) ?? [];
  let at = 0;
  const atom = (): number => {
    const part = parts[at++];
    if (part === "-") return -power();
    if (part === "+") return power();
    if (part === "(") { const inner = sum(); if (parts[at++] !== ")") throw new Error("bracket"); return inner; }
    if (part === undefined || !/^[\d.]+$/.test(part)) throw new Error("not a number");
    return Number(part);
  };
  const power = (): number => { const base = atom(); return parts[at] === "^" ? (at++, base ** power()) : base; };
  const product = (): number => {
    let left = power();
    for (;;) {
      if (parts[at] === "*") { at++; left *= power(); }
      else if (parts[at] === "/") { at++; left /= power(); }
      else if (parts[at] === "(") left *= power(); // 2(3 + 4)
      else return left;
    }
  };
  const sum = (): number => { let left = product(); while (parts[at] === "+" || parts[at] === "-") left = parts[at++] === "+" ? left + product() : left - product(); return left; };
  try { const result = sum(); return at === parts.length && Number.isFinite(result) ? result : undefined; } catch { return undefined; }
}

/** "**8/9**" is a bold number; "2**3" is a power in code and stays unread. */
const plain = (text: string) => text.replace(/(?<!\d)\*\*|\*\*(?!\d)/g, "").replace(/[×·∙]/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-").replace(/⁄/g, "/").replace(/(\d),(?=\d{3}(?!\d))/g, "$1").trim();
/** How far a rounded or cut-off number may be from the real one; a fraction is not rounded. */
const rounding = (text: string) => { const number = /^-?\d*(?:\.(\d+))?$/.exec(text); return !number ? 0 : number[1] ? 1.01 * 10 ** -number[1].length : 0.51; };

const VALUES = /\d+(?:\.\d+)?(?:\s*,\s*\d+(?:\.\d+)?){5,}/;
/**
 * A quartile that does not belong to the values above it: he gave 15 and 28 where the class's (n + 1)/4 gives 14.5 and 27 (2026-12-27).
 * shortcut: always (n + 1)/4, like the drawings and this class; read the method from the student's notes when another class needs one.
 */
function wrongQuartile(text: string, earlier: readonly string[]): WrongSum | undefined {
  if (/\bfrequency\b|class interval/i.test(text)) return undefined;
  // "For question 4, Q1 = 15": the values stand in the answer before (the website, 2026-12-27).
  const from = [text, ...earlier.slice(0, 4)].find(said => VALUES.test(said)) ?? "";
  const lists = (from.match(/\d+(?:\.\d+)?(?:\s*,\s*\d+(?:\.\d+)?){4,}/g) ?? []).map(list => list.split(",").map(Number)).sort((a, b) => b.length - a.length);
  const data = lists[0];
  // His own "smallest, Q1, median, Q3, largest", in a sentence or a drawing: a claim about the values, not a second group.
  const claims = data && data.length > 5 ? lists.filter(list => list.length === 5 && list[0] === Math.min(...data) && list[4] === Math.max(...data) && list.every((number, i) => !i || number >= list[i - 1]!)) : [];
  // Two groups of values: which one a quartile belongs to cannot be told.
  if (!data || data.length < 6 || !lists.every(list => claims.includes(list) || list.every(number => data.includes(number)))) return undefined;
  const { five } = boxOf("", data);
  // The values may stand in an earlier answer and his five numbers in this one.
  const drawn = [...claims, ...[...text.matchAll(/"five"\s*:\s*\[([^\]]+)\]/g)].map(([, list]) => list!.split(",").map(Number))];
  const words = text.replaceAll("**", "").replaceAll("₁", "1").replaceAll("₃", "3");
  for (const [name, i] of [["Q1", 1], ["Q3", 3]] as const) {
    // "Third Quartile (Q3): the median of the upper half (8, 10, 15, 30), which is 11.5. (Note: ... 12.5)" (the real model, 2026-12-28).
    const told = [...words.matchAll(new RegExp(`(?<![-+*/×−–]\\s*)\\b${name}\\s*\\)?\\s*(?::|=|\\bis\\b)(?:(?!\\bQ[1-3]\\b|\\bIQR\\b|\\bposition|\\n\\s*(?:[-*•]\\s|[#|>]))[^]){0,200}?\\bwhich\\s+(?:is|gives|equals)\\s+(\\d+(?:\\.\\d+)?)(?=\\s*(?:$|\\n|[.,;)](?!\\s*\\d)))`, "g"))].map(([, number]) => Number(number));
    const said = [...words.matchAll(new RegExp(`^(.*?)\\b${name}\\s*(?:=|≈|:|\\bis\\b)((?:(?!\\band\\b|\\bQ[1-3])[^\\n,;])*)`, "gm"))]
      .filter(([, before]) => !/\S\s*[-+*/×−–]\s*$|\b(?:position|rank|place)\b/i.test(before!))
      .map(([, , after]) => /^\s*(\d+(?:\.\d+)?)\s*(?:$|[.)](?!\d)|\band\b)/.exec(after!.split(/[=≈]/).at(-1)!)?.[1]).filter(Boolean).map(Number);
    const wrong = [...said, ...told, ...drawn.map(list => list[i]!)].find(number => Math.abs(number - five[i]) > 0.051);
    if (wrong !== undefined) return { sum: name, said: String(wrong), real: five[i], data };
  }
  return undefined;
}

/** The way to the five numbers, worked out here: told only the right Q3, he wrote the wrong steps to it again (2026-12-28). */
function quartileSteps(data: readonly number[]): string {
  const sorted = [...data].sort((a, b) => a - b), n = sorted.length;
  const { five: [, q1, , q3], outliers = [] } = boxOf("", data);
  const step = (name: string, i: number) => {
    const place = i * (n + 1) / 4, low = Math.floor(place), [below, above] = [sorted[low - 1]!, sorted[low]!];
    return `${name}: position ${i === 1 ? "" : `${i} × `}(${n} + 1)/4 = ${show(place)}. ${place === low ? `Value number ${low} is ${show(below)}, so ${name} = ${show(below)}`
      : `Value number ${low} is ${show(below)} and number ${low + 1} is ${show(above)}, so ${name} = ${show(below)} + ${show(place - low)} × (${show(above)} − ${show(below)}) = ${show(below + (place - low) * (above - below))}`}`;
  };
  const reach = 1.5 * (q3 - q1);
  return [`In order: ${sorted.map(show).join(", ")} (n = ${n})`, step("Q1", 1), step("Median", 2), step("Q3", 3), `IQR = Q3 − Q1 = ${show(q3)} − ${show(q1)} = ${show(q3 - q1)}`,
    `Limits: ${show(q1)} − 1.5 × ${show(q3 - q1)} = ${show(q1 - reach)} and ${show(q3)} + 1.5 × ${show(q3 - q1)} = ${show(q3 + reach)}`, `Outliers: ${outliers.map(show).join(", ") || "none"}`].map(line => `- ${line}`).join("\n");
}

/** `earlier`: what was said before, newest first. */
export function wrongSum(text: string, earlier: readonly string[] = []): WrongSum | undefined {
  const quartile = wrongQuartile(text, earlier);
  if (quartile) return quartile;
  // Another base, a remainder or rounding down has rules of its own.
  if (/\b(?:binary|octal|hexa\w*|bcd|base\s*\d+|mod(?:ulo|ulus)?|xor|boolean|complement|integer\s+division)\b/i.test(text)) return undefined;
  for (const line of text.replace(/\n\s*(?=[=≈])/g, " ").split("\n")) {
    const sides = line.split(/([=≈])/);
    for (let i = 0; i + 2 < sides.length; i += 2) {
      const left = plain(sides[i]!.split(/:|->|→|⇒|;|,\s/).at(-1)!);
      const right = plain(sides[i + 2]!.split(/:|->|→|⇒|;|,\s|\.(?!\d)/)[0]!);
      if (!/\d\s*\)*\s*[-+*/^(]/.test(left)) continue;
      // "1/6 / 3/6" and "10 ÷ 1/2" are read in two ways.
      if (/\/\s*[\d.]+\s*\//.test(left) || /\/\s*[\d.]+\s*\//.test(right)) continue;
      const [real, said] = [value(left), value(right)];
      if (real === undefined || said === undefined) continue;
      // 1 + 1 = 1 and 11 + 1 = 100 are right in logic design; 7/2 = 3 is right in C.
      if (/^[01\s+*()-]+$/.test(left + right) || (left.includes("/") && Math.trunc(real) === said && /^\d+$/.test(right))) continue;
      const rounded = sides[i + 1] === "≈" || /\./.test(left + right);
      const room = rounded ? Math.max(Math.abs(real) * 0.01, rounding(right)) : 1e-9 * Math.max(1, Math.abs(real));
      if (Math.abs(real - said) > room) return { sum: left, said: right, real: Number(real.toPrecision(5)) };
    }
  }
  return undefined;
}

export const sumAgain = ({ sum, said, real, data }: WrongSum, draft: string) => `STOP. Your draft for this answer was thrown away: Bakshi worked it out and ${sum} is ${real}, not ${said}.${data ? ` This is the right working; take every position and number from it:\n${quartileSteps(data)}\n` : ""} The draft:\n<draft>\n${draft.slice(0, 3_000)}\n</draft>\nWrite the whole answer again with every sum right, one small step per line, and correct everything that came from the wrong number. Do not mention the draft.`;

const NOTE = {
  en: ({ sum, said, real }: WrongSum) => `Careful, one number below is wrong. I worked it out again: ${sum} = ${real}, not ${said}.`,
  hi: ({ sum, said, real }: WrongSum) => `ध्यान दो, नीचे एक संख्या ग़लत है। मैंने दोबारा हिसाब किया: ${sum} = ${real}, ${said} नहीं।`,
  bn: ({ sum, said, real }: WrongSum) => `খেয়াল করো, নিচে একটা সংখ্যা ভুল। আমি আবার হিসাব করলাম: ${sum} = ${real}, ${said} নয়।`,
};
const STEPS = { en: "The right steps:", hi: "सही कदम:", bn: "ঠিক ধাপগুলো:" };
/** When the second try is wrong too. The right number comes first: under a long answer nobody saw it, and the steps and the drawing showed the wrong one (2026-12-28). */
export function withRightSum(answer: string, wrong: WrongSum, language: "en" | "hi" | "bn"): string {
  const note = NOTE[language]({ ...wrong, sum: wrong.sum.replaceAll("*", "×") });
  return wrong.data ? `${note} ${STEPS[language]}\n\n\`\`\`show\n${quartileSteps(wrong.data)}\n\`\`\`\n\n${drawValues(answer, [], wrong.data)}` : `${note}\n\n${answer}`;
}
