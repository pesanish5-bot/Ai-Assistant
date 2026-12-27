import { boxOf } from "./drawing.ts";

/**
 * The small model writes a sum out correctly and then gets it wrong: "(1 * 0.20/0.45) + (2 * 0.10/0.45) = 4/9"
 * (it is 8/9; 2026-12-26). Every "sum = number" in a lesson is worked out here before the owner sees it.
 */
export interface WrongSum { sum: string; said: string; real: number }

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
  // Two groups of values: which one a quartile belongs to cannot be told.
  if (!data || data.length < 6 || !lists.every(list => list.every(number => data.includes(number)))) return undefined;
  const { five } = boxOf("", data);
  const drawn = /"five"\s*:\s*\[([^\]]+)\]/.exec(text)?.[1]?.split(",").map(Number);
  for (const [name, i] of [["Q1", 1], ["Q3", 3]] as const) {
    const said = [...text.replaceAll("**", "").replaceAll("₁", "1").replaceAll("₃", "3").matchAll(new RegExp(`^(.*?)\\b${name}\\s*(?:=|≈|:|\\bis\\b)((?:(?!\\band\\b|\\bQ[1-3])[^\\n,;])*)`, "gm"))]
      .filter(([, before]) => !/\S\s*[-+*/×−–]\s*$|\b(?:position|rank|place)\b/i.test(before!))
      .map(([, , after]) => /^\s*(\d+(?:\.\d+)?)\s*(?:$|[.)](?!\d)|\band\b)/.exec(after!.split(/[=≈]/).at(-1)!)?.[1]).filter(Boolean).map(Number);
    const wrong = [...said, ...(drawn ? [drawn[i]!] : [])].find(number => Math.abs(number - five[i]) > 0.051);
    if (wrong !== undefined) return { sum: `for these ${data.length} values Q1 = ${five[1]} and Q3 = ${five[3]}, at positions (n + 1)/4 and 3(n + 1)/4; ${name}`, said: String(wrong), real: five[i] };
  }
  return undefined;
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

export const sumAgain = ({ sum, said, real }: WrongSum, draft: string) => `STOP. Your draft for this answer was thrown away: Bakshi worked it out and ${sum} is ${real}, not ${said}. The draft:\n<draft>\n${draft.slice(0, 3_000)}\n</draft>\nWrite the whole answer again with every sum right, one small step per line, and correct everything that came from the wrong number. Do not mention the draft.`;

const NOTE = {
  en: ({ sum, said, real }: WrongSum) => `Careful, I worked it out again: ${sum} = ${real}, not ${said}.`,
  hi: ({ sum, said, real }: WrongSum) => `ध्यान दो, मैंने दोबारा हिसाब किया: ${sum} = ${real}, ${said} नहीं।`,
  bn: ({ sum, said, real }: WrongSum) => `খেয়াল করো, আমি আবার হিসাব করলাম: ${sum} = ${real}, ${said} নয়।`,
};
export const sumNote = (wrong: WrongSum, language: "en" | "hi" | "bn") => NOTE[language]({ ...wrong, sum: wrong.sum.replaceAll("*", "×") });
