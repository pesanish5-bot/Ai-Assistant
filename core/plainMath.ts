/**
 * Models write maths as LaTeX ("$\frac{x+y}{21}$"); the window showed the code and the voice
 * read "dollar" aloud (owner, 2026-12-24). This turns it into signs a person writes: (x+y)/21.
 */
export const SIGNS: Record<string, string> = {
  times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", equiv: "≡", sim: "~", propto: "∝",
  in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆", cup: "∪", cap: "∩", setminus: "∖", emptyset: "∅", varnothing: "∅", forall: "∀", exists: "∃", neg: "¬", lnot: "¬",
  land: "∧", wedge: "∧", lor: "∨", vee: "∨", oplus: "⊕", mid: "|", vert: "|", to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", implies: "⇒", Leftrightarrow: "⇔", iff: "⇔",
  leftrightarrow: "↔", infty: "∞", partial: "∂", nabla: "∇", sum: "Σ", prod: "Π", int: "∫", dots: "…", ldots: "…", cdots: "…", therefore: "∴", because: "∵", degree: "°", circ: "°", prime: "′",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ",
  sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  quad: " ", qquad: " ", left: "", right: "", big: "", Big: "", bigg: "", displaystyle: "", limits: "", lbrace: "\\{", rbrace: "\\}",
};
const UP = new Map([..."0123456789+-=()n"].map((sign, i) => [sign, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ"][i]!]));
const DOWN = new Map([..."0123456789"].map((sign, i) => [sign, [..."₀₁₂₃₄₅₆₇₈₉"][i]!]));
const small = (text: string, signs: Map<string, string>) => [...text].every(sign => signs.has(sign)) ? [...text].map(sign => signs.get(sign)).join("") : undefined;
/** "x+y", "2a" and "n(n²-1)" need brackets in a fraction, "21" or "f(x)" does not. */
const group = (text: string) => /^(?:\p{L}[\p{L}\p{M}\p{N}′]*|[\d.]+|\p{L}+\([^()+\-−*/×·]*\))$/u.test(text) ? text : `(${text})`;

const ARG = String.raw`\{((?:[^{}\\]|\\[{}_])*)\}`;
/** Commands with something in braces; every other one is a sign or a name. */
const WITH_BRACES = /^(?:[dt]?frac|[dt]?binom|sqrt|boxed|text|textbf|textit|mathrm|mathbf|mathit|mathbb|mathcal|operatorname|overline|bar|hat|vec)$/;
const [FRACTION, CHOOSE, ROOT, WORDS] = [String.raw`\\[dt]?frac\s*${ARG}\s*${ARG}`, String.raw`\\[dt]?binom\s*${ARG}\s*${ARG}`, String.raw`\\sqrt\s*${ARG}`,
  String.raw`\\(?:boxed|text|textbf|textit|mathrm|mathbf|mathit|mathbb|mathcal|operatorname)\s*${ARG}`].map(source => new RegExp(source, "g"));

const OVER = new RegExp(String.raw`\\(overline|bar|hat|vec)\s*(?:${ARG}|(\p{L}))`, "gu");
/** A bar changes the meaning: x̄ is the mean, (A ∪ B)′ is "not A or B". */
function marked(kind: string, inner: string): string {
  if (/^\p{L}$/u.test(inner)) return inner + (kind === "hat" ? "\u0302" : kind === "vec" ? "\u20D7" : "\u0304");
  if (kind === "hat" || kind === "vec") return `${kind}(${inner})`;
  return /\p{Lu}/u.test(inner) && !/\p{Ll}/u.test(inner) ? `(${inner})′` : `bar(${inner})`;
}

function plain(tex: string): string {
  // Signs first: "\\mu" inside a fraction must be a sign before the braces around it are read.
  let text = tex.replace(/(?<!\\)\\[,;:! ]/g, " ").replace(/(?<!\\)\\([%$#&|])/g, "$1")
    .replace(/(?<!\\)\\([A-Za-z]+) ?/g, (whole, name: string) => WITH_BRACES.test(name) ? whole
      : name in SIGNS ? (/[×·÷±∓≤≥≠≈≡∝∈∉⊂⊆∪∩∧∨⊕→←⇒⇔↔|]/u.test(SIGNS[name]!) ? `${SIGNS[name]} ` : SIGNS[name]!) : `${name} `);
  // From the inside out, so a fraction in a fraction works; the limit ends anything malformed.
  for (let i = 0, before = ""; i < 12 && before !== text; i++) {
    before = text;
    text = text.replace(WORDS!, "$1").replace(OVER, (_, kind: string, many?: string, one?: string) => marked(kind, (many ?? one)!.trim())).replace(FRACTION!, (_, top: string, bottom: string) => `${group(top.trim())}/${group(bottom.trim())}`)
      .replace(CHOOSE!, (_, n: string, k: string) => `C(${n.trim()}, ${k.trim()})`).replace(ROOT!, (_, inner: string) => `√${group(inner.trim())}`)
      .replace(/\^\s*(?:\{([^{}\\]*)\}|([\p{L}\p{N}]))/gu, (_, many?: string, one?: string) => small((many ?? one)!, UP) ?? (/^(?:st|nd|rd|th)$/.test(many ?? "") ? many! : undefined) ?? `^${group((many ?? one)!)}`)
      .replace(/_\s*(?:\{([^{}\\]*)\}|([\p{L}\p{N}]))/gu, (_, many?: string, one?: string) => small((many ?? one)!, DOWN) ?? `_${(many ?? one)!}`);
  }
  return text.replace(/\\\\/g, "\n").replace(/\\_/g, "_").replace(/\\([A-Za-z]+) ?/g, "$1 ")
    .replace(/\^(?=[°′])/g, "").replace(/(?<!\\)[{}]/g, "").replace(/\\([{}])/g, "$1").replace(/[^\S\n]{2,}/g, " ").trim();
}

// "$5 to $10" is money and "$HOME/$USER" is code: the closing sign follows a space, or a number or name follows it.
const MATHS = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![$\\])\$(?=\S)([^$\n]*[^\s$])\$(?![\d{_]|(?!(?:th|st|nd|rd|s)\b)[A-Za-z])/g;
/** Sentences or a price between two signs ("5, he has 10"), or a search pattern (\d+), are not a formula. */
const notMaths = (inner: string) => /\\[dwsDWSbB](?![A-Za-z])/.test(inner)
  || (![...inner.matchAll(/\\([A-Za-z]+)/g)].some(([, name]) => name! in SIGNS || WITH_BRACES.test(name!)) && /(?:^|\s)[A-Za-z]{2,},?\s+[A-Za-z]{2,}\b|^\d[\d,.]*\s+[A-Za-z]{2,}\b|[.?!]\s+[A-Z][a-z]/.test(inner));

export const LOOSE = /(?<![$\\\w])\$([A-Za-z](?:_\{?\w+\}?)?\s*=)\s+\$(?=\s)/g;

export function plainMath(text: string): string {
  if (!/[$\\]/.test(text)) return text;
  // "$n = $ number of values": the sign closes after a space.
  return text.replace(LOOSE, (_, inner: string) => plain(inner)).replace(MATHS, (whole, a?: string, b?: string, c?: string, d?: string) => {
    const inner = (a ?? b ?? c ?? d)!;
    return notMaths(inner) ? whole : plain(inner);
  })
    .replace(/\\[dt]?frac\s*\{[^{}]*\}\s*\{[^{}]*\}|\\sqrt\s*\{[^{}]*\}/g, plain);
}

/** The real model boxed "6 Σd_2" and worked with d² below (2026-12-28). A letter with a small 2 under it, never a 1 or 3, that is squared elsewhere in the same answer, is meant squared. */
export function squares(text: string): string {
  return text.replace(/\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]/g, formula => formula.replace(/(?<![\\A-Za-z])([A-Za-z])_(?:2(?!\d)|\{2\})(?!\s*\^)/g, (whole, letter: string) =>
    new RegExp(`(?<![A-Za-z])${letter}(?:²|\\^2(?!\\d)|\\^\\{2\\})`).test(text) && !new RegExp(`(?<![A-Za-z])${letter}(?:[₁₃]|_\\{?[13])`).test(text) ? `${letter}^2` : whole));
}

/** For the chat window, which draws formulas: one on its own line ($$…$$) stays, the others become plain signs. A formula that is still being written waits. */
export function plainWords(text: string, growing = false): string {
  const parts = text.split(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/);
  if (growing) parts[parts.length - 1] = parts.at(-1)!.replace(/(?:\$\$|\\\[)[\s\S]*$|\$$/, "");
  return parts.map((part, i) => i % 3 === 0 ? plainMath(part ?? "") : part === undefined ? "" : `$$${part.trim()}$$`).join("");
}

/** The same for a streamed answer: only an unfinished formula is held back, and never past its line. */
export async function* plainMathStream(deltas: AsyncIterable<string>, clean: (text: string) => string = plainMath): AsyncIterable<string> {
  let held = "";
  try {
    for await (const delta of deltas) {
      held += delta;
      const cut = openFormula(held);
      if (cut === 0) continue;
      const ready = held.slice(0, cut);
      held = held.slice(cut);
      yield clean(ready);
    }
  } catch (error) {
    if (held) yield clean(held); // what already came is kept, as without this step
    throw error;
  }
  if (held) yield clean(held);
}

function openFormula(text: string): number {
  // Blank out what is complete, then look for an opening sign that is left.
  const rest = text.replace(MATHS, whole => " ".repeat(whole.length));
  // A closing "$" at the very end may still turn out to be money ("$5=$10").
  const last = [...text.matchAll(MATHS)].at(-1);
  if (last && last.index + last[0].length === text.length) return last.index;
  // "$n$t" may become "$n$th".
  const ending = text.search(/(?<![$\\])\$[^\s$][^$\n]*\$(?:th?|st?|nd?|rd?)$/);
  if (ending !== -1) return ending;
  // "\\b" at the end may become "\\binom".
  const soFar = (from: number) => text.slice(from).replace(/\\[A-Za-z]?$/, "");
  const block = rest.search(/\$\$|\\\[|\\\(/);
  if (block !== -1 && text.length - block <= 1_500 && !notMaths(soFar(block + 2))) return block;
  const at = rest.search(/\$(?!\s)[^$\n]*$|\\[A-Za-z]*(?:\{[^\n]*)?$/);
  return at === -1 || text.length - at > 300 || (text[at] === "$" && notMaths(soFar(at + 1))) ? text.length : at;
}
