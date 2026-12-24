/**
 * Models write maths as LaTeX ("$\frac{x+y}{21}$"); the window showed the code and the voice
 * read "dollar" aloud (owner, 2026-12-24). This turns it into signs a person writes: (x+y)/21.
 */
const SIGNS: Record<string, string> = {
  times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", equiv: "≡", sim: "~", propto: "∝",
  in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆", cup: "∪", cap: "∩", setminus: "\\", emptyset: "∅", varnothing: "∅", forall: "∀", exists: "∃", neg: "¬", lnot: "¬",
  land: "∧", wedge: "∧", lor: "∨", vee: "∨", oplus: "⊕", mid: "|", vert: "|", to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", implies: "⇒", Leftrightarrow: "⇔", iff: "⇔",
  leftrightarrow: "↔", infty: "∞", partial: "∂", nabla: "∇", sum: "Σ", prod: "Π", int: "∫", dots: "…", ldots: "…", cdots: "…", therefore: "∴", because: "∵", degree: "°", circ: "°", prime: "′",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ",
  sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  quad: " ", qquad: " ", left: "", right: "", big: "", Big: "", bigg: "", displaystyle: "", limits: "", lbrace: "{", rbrace: "}",
};
const UP = new Map([..."0123456789+-=()n"].map((sign, i) => [sign, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ"][i]!]));
const DOWN = new Map([..."0123456789"].map((sign, i) => [sign, [..."₀₁₂₃₄₅₆₇₈₉"][i]!]));
const small = (text: string, signs: Map<string, string>) => [...text].every(sign => signs.has(sign)) ? [...text].map(sign => signs.get(sign)).join("") : undefined;
/** "x+y" needs brackets in a fraction, "21" or "f(x)" does not. */
const group = (text: string) => /^(?:[\p{L}\p{N}.′]+|[\p{L}]+\([^()]*\))$/u.test(text) ? text : `(${text})`;

const ARG = String.raw`\{((?:[^{}\\]|\\[{}])*)\}`;
const [FRACTION, CHOOSE, ROOT, WORDS] = [String.raw`\\[dt]?frac\s*${ARG}\s*${ARG}`, String.raw`\\[dt]?binom\s*${ARG}\s*${ARG}`, String.raw`\\sqrt\s*${ARG}`,
  String.raw`\\(?:text|textbf|textit|mathrm|mathbf|mathit|mathbb|mathcal|operatorname|overline|bar|hat|vec)\s*${ARG}`].map(source => new RegExp(source, "g"));

function plain(tex: string): string {
  let text = tex;
  // From the inside out, so a fraction in a fraction works; the limit ends anything malformed.
  for (let i = 0, before = ""; i < 12 && before !== text; i++) {
    before = text;
    text = text.replace(WORDS!, "$1").replace(FRACTION!, (_, top: string, bottom: string) => `${group(top.trim())}/${group(bottom.trim())}`)
      .replace(CHOOSE!, (_, n: string, k: string) => `C(${n.trim()}, ${k.trim()})`).replace(ROOT!, (_, inner: string) => `√${group(inner.trim())}`)
      .replace(/\^\s*(?:\{([^{}\\]*)\}|([\p{L}\p{N}]))/gu, (_, many?: string, one?: string) => small((many ?? one)!, UP) ?? `^${group((many ?? one)!)}`)
      .replace(/_\s*(?:\{([^{}\\]*)\}|([\p{L}\p{N}]))/gu, (_, many?: string, one?: string) => small((many ?? one)!, DOWN) ?? `_${(many ?? one)!}`);
  }
  return text.replace(/\\\\/g, "\n").replace(/\\[,;:! ]/g, " ").replace(/\\([%$#&_|])/g, "$1")
    .replace(/\\([A-Za-z]+) ?/g, (_, name: string) => name in SIGNS ? (/[×·÷±∓≤≥≠≈≡∝∈∉⊂⊆∪∩∧∨⊕→←⇒⇔↔|]/u.test(SIGNS[name]!) ? `${SIGNS[name]} ` : SIGNS[name]!) : `${name} `)
    .replace(/\^(?=[°′])/g, "").replace(/(?<!\\)[{}]/g, "").replace(/\\([{}])/g, "$1").replace(/[^\S\n]{2,}/g, " ").trim();
}

// "$5 to $10" is money: the closing sign follows a space or stands before a digit.
const MATHS = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<!\$)\$(?=\S)([^$\n]*[^\s$])\$(?!\d)/g;

export function plainMath(text: string): string {
  if (!/[$\\]/.test(text)) return text;
  return text.replace(MATHS, (_, a?: string, b?: string, c?: string, d?: string) => plain((a ?? b ?? c ?? d)!))
    .replace(/\\[dt]?frac\s*\{[^{}]*\}\s*\{[^{}]*\}|\\sqrt\s*\{[^{}]*\}/g, plain);
}

/** The same for a streamed answer: only an unfinished formula is held back, and never past its line. */
export async function* plainMathStream(deltas: AsyncIterable<string>): AsyncIterable<string> {
  let held = "";
  for await (const delta of deltas) {
    held += delta;
    const cut = openFormula(held);
    if (cut === 0) continue;
    yield plainMath(held.slice(0, cut));
    held = held.slice(cut);
  }
  if (held) yield plainMath(held);
}

function openFormula(text: string): number {
  // Blank out what is complete, then look for an opening sign that is left.
  const rest = text.replace(MATHS, whole => " ".repeat(whole.length));
  // A closing "$" at the very end may still turn out to be money ("$5=$10").
  const last = [...text.matchAll(MATHS)].at(-1);
  if (last && last.index + last[0].length === text.length) return last.index;
  const block = rest.search(/\$\$|\\\[|\\\(/);
  if (block !== -1) return text.length - block > 1_500 ? text.length : block;
  const at = rest.search(/\$(?!\s)[^$\n]*$|\\[A-Za-z]*(?:\{[^\n]*)?$/);
  return at === -1 || text.length - at > 300 ? text.length : at;
}
