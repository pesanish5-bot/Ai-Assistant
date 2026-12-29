import { LOOSE, SIGNS } from "./plainMath.ts";

/** One question with its answer, or one chapter. */
export interface StudyPart {
  title: string;
  /** Set for questions; the title is then its number, as on the paper. */
  question?: string;
  marks?: string;
  /** Markdown with LaTeX formulas, as the model writes it. */
  body: string;
  /** File and page it came from. */
  sources: string[];
  /** Bakshi wrote this question himself; it is on no real paper. */
  made?: true;
  /** What the student must check: an unreadable part, or an answer that did not pass the check. */
  warn?: string;
}
export interface StudyPaper { title: string; about: string; mock?: { minutes: number }; parts: StudyPart[] }

const escape = (text: string) => text.replace(/[&<>"]/g, sign => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[sign]!);

/* ——— Formulas: LaTeX to MathML, which Edge draws itself, so nothing has to be installed. ——— */

const NAMES = new Set("sin cos tan cot sec csc sinh cosh tanh arcsin arccos arctan log ln lg exp det dim ker gcd deg arg Pr Var Cov mod".split(" "));
const STACKED = new Set(["sum", "prod", "lim", "max", "min", "sup", "inf", "bigcup", "bigcap"]);
const FIXED = /^[()[\]|/]$/;
const LETTER = /^[α-ωΑ-Ω∞∅ℝℕℤℚℂ∂∇]$/u;
const OVER: Record<string, string> = { hat: "^", widehat: "^", vec: "→", tilde: "~", widetilde: "~", dot: "˙", ddot: "¨" };
const DOUBLE: Record<string, string> = { R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ" };
const FENCES: Record<string, [string, string]> = { pmatrix: ["(", ")"], bmatrix: ["[", "]"], vmatrix: ["|", "|"], Bmatrix: ["{", "}"], cases: ["{", ""] };
const EXTRA: Record<string, string> = { sum: "∑", prod: "∏", bigcup: "⋃", bigcap: "⋂", langle: "⟨", rangle: "⟩", lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉", Vert: "‖", ell: "ℓ", star: "⋆", ast: "∗", bullet: "•", odot: "⊙", otimes: "⊗", perp: "⊥", parallel: "∥", angle: "∠", vdash: "⊢", models: "⊨", supset: "⊃", supseteq: "⊇", gg: "≫", ll: "≪", lt: "<", gt: ">", iint: "∬", oint: "∮", cong: "≅", mapsto: "↦", uparrow: "↑", downarrow: "↓", vdots: "⋮", ddots: "⋱", colon: ":", lbrace: "{", rbrace: "}" };

function mathTokens(tex: string): string[] {
  return tex.match(/\\[A-Za-z]+\*?|\\[^A-Za-z]|\d+(?:,\d{3}(?!\d))*(?:\.\d+)?|\s+|[\s\S]/gu) ?? [];
}

/** Anything it does not know is shown as plain words, never dropped. */
export function mathml(tex: string, block = false): string {
  const tokens = mathTokens(tex.replace(/\\(?:displaystyle|textstyle|limits|nolimits|nonumber|notag)\b/g, " "));
  let at = 0;
  let depth = 0;
  const op = (sign: string, extra = "") => `<mo${extra}>${escape(sign)}</mo>`;
  const row = (nodes: string[]) => nodes.length === 1 ? nodes[0]! : `<mrow>${nodes.join("")}</mrow>`;
  const skip = () => { while (/^\s+$/.test(tokens[at] ?? "")) at++; };
  /** The raw words between braces. */
  const raw = (): string => {
    skip();
    if (tokens[at] !== "{") return tokens[at++] ?? "";
    let open = 0;
    let text = "";
    do {
      const token = tokens[at++]!;
      if (token === "{") { if (open++) text += token; }
      else if (token === "}") { if (--open) text += token; }
      else text += token;
    } while (open && at < tokens.length);
    return text;
  };
  const group = (): string => {
    skip();
    if (tokens[at] === "{") { at++; const inside = nodes(token => token === "}"); at++; return `<mrow>${inside.join("")}</mrow>`; }
    return atom() ?? "<mrow></mrow>";
  };
  const fence = () => { skip(); const token = tokens[at++] ?? "."; const name = token.replace(/^\\/, ""); return token === "." ? "" : EXTRA[name] ?? SIGNS[name]?.replace("\\", "") ?? name; };
  const table = (name: string): string => {
    if (name.startsWith("array")) raw();
    const rows: string[][] = [[]];
    while (at < tokens.length && tokens[at] !== "\\end") {
      rows.at(-1)!.push(row(nodes(token => token === "&" || token === "\\\\" || token === "\\end")));
      if (tokens[at] === "&") at++;
      else if (tokens[at] === "\\\\") { at++; rows.push([]); }
    }
    at++;
    raw();
    const aligned = /^(?:align|split|gather)/.test(name);
    const body = `<mtable${aligned ? ' class="aligned"' : name === "cases" ? ' class="cases"' : ""}>${rows.filter(cells => cells.some(cell => cell !== "<mrow></mrow>")).map(cells => `<mtr>${cells.map(cell => `<mtd>${cell}</mtd>`).join("")}</mtr>`).join("")}</mtable>`;
    const [open, close] = FENCES[name] ?? ["", ""];
    return `<mrow>${open && op(open)}${body}${close && op(close)}</mrow>`;
  };
  /** One thing without its ^ and _. */
  const atom = (): string | undefined => {
    const token = tokens[at++];
    if (token === undefined || /^\s+$/.test(token)) return undefined;
    if (token === "{") { at--; return group(); }
    if (/^\d/.test(token)) return `<mn>${token}</mn>`;
    if (/^\p{L}$/u.test(token)) return `<mi>${token}</mi>`;
    if (token === "'") return op("′");
    if (token === "-") return op("−");
    if (token === "~") return "<mspace width=\"0.3em\"/>";
    if (!token.startsWith("\\")) return op(token, FIXED.test(token) ? ' stretchy="false"' : "");
    const name = token.slice(1);
    if (/^[,;:! ]$/.test(name)) return `<mspace width="${name === "!" ? "0" : "0.25em"}"/>`;
    if (name === "\\") return "<mspace linebreak=\"newline\"/>";
    if (!/^[A-Za-z]/.test(name)) return op(name === "|" ? "‖" : name, ' stretchy="false"');
    if (/^[dt]?frac$/.test(name)) return `<mfrac>${group()}${group()}</mfrac>`;
    if (/^[dt]?binom$/.test(name)) return `<mrow>${op("(")}<mfrac linethickness="0">${group()}${group()}</mfrac>${op(")")}</mrow>`;
    if (name === "sqrt") {
      skip();
      if (tokens[at] !== "[") return `<msqrt>${group()}</msqrt>`;
      at++;
      const root = row(nodes(next => next === "]"));
      at++;
      return `<mroot>${group()}${root}</mroot>`;
    }
    if (/^(?:text|textbf|textit|textrm|mbox|mathrm|operatorname)\*?$/.test(name)) return `<mtext>${escape(raw()).replace(/^ | $/g, "\u00a0")}</mtext>`;
    if (name === "mathbb") { const letters = raw(); return `<mi>${escape([...letters].map(letter => DOUBLE[letter] ?? letter).join(""))}</mi>`; }
    if (/^(?:mathbf|mathit|mathcal|mathsf|boldsymbol|bm|mathscr)$/.test(name)) return name === "mathbf" || name.startsWith("b") ? `<mrow class="bold">${group()}</mrow>` : group();
    if (name === "underline") return `<munder>${group()}${op("_")}</munder>`;
    if (name === "boxed") return `<mrow class="boxed">${group()}</mrow>`;
    // "A" and "not A" differ only by the bar, and Edge's own bar sign was lost over some letters: a drawn line is not.
    if (name === "overline" || name === "bar") return `<mrow class="bar">${group()}</mrow>`;
    if (OVER[name]) return `<mover accent="true">${group()}${op(OVER[name]!, ' stretchy="false"')}</mover>`;
    if (name === "overset" || name === "underset") { const extra = group(); const base = group(); return name === "overset" ? `<mover>${base}${extra}</mover>` : `<munder>${base}${extra}</munder>`; }
    if (name === "left" || /^[bB]ig+[lr]?$/.test(name)) {
      const open = fence();
      if (name !== "left") return op(open);
      const inside = nodes(next => next === "\\right");
      at++;
      const close = fence();
      return `<mrow>${open && op(open, ' stretchy="true"')}${inside.join("")}${close && op(close, ' stretchy="true"')}</mrow>`;
    }
    if (name === "begin") return table(raw().replace(/\*$/, ""));
    if (NAMES.has(name) || STACKED.has(name) && !(name in SIGNS) && !(name in EXTRA)) return `<mi>${name}</mi><mo>&#x2061;</mo>`;
    const sign = EXTRA[name] ?? SIGNS[name]?.replace("\\", "");
    if (sign === undefined) return `<mtext>${escape(name)}</mtext>`;
    if (!sign.trim()) return sign ? `<mspace width="${name === "qquad" ? 2 : 1}em"/>` : "<mrow></mrow>";
    return LETTER.test(sign) ? `<mi>${sign}</mi>` : op(sign, STACKED.has(name) && block ? ' movablelimits="false"' : "");
  };
  const nodes = (end: (token: string) => boolean): string[] => {
    const found: string[] = [];
    if (++depth > 60) throw new Error("This formula is too deep.");
    while (at < tokens.length && !end(tokens[at]!)) {
      const name = tokens[at]!.slice(1);
      if (tokens[at] === "}" ) { at++; continue; } // one too many
      let node = tokens[at] === "^" || tokens[at] === "_" ? "<mrow></mrow>" : atom();
      if (node === undefined) continue;
      let below: string | undefined;
      let above: string | undefined;
      for (skip(); tokens[at] === "^" || tokens[at] === "_"; skip()) { if (tokens[at++] === "^") above = (above ?? "") + group(); else below = group(); }
      if (above !== undefined || below !== undefined) {
        // An applied name ("lim") is two tags; the limits belong to the first.
        const [base, rest] = node.endsWith("<mo>&#x2061;</mo>") ? [node.slice(0, -17), "<mo>&#x2061;</mo>"] : [node, ""];
        const [both, up, down] = STACKED.has(name) && block ? ["munderover", "mover", "munder"] : ["msubsup", "msup", "msub"];
        const top = above && `<mrow>${above}</mrow>`;
        node = (below !== undefined && top !== undefined ? `<${both}>${base}${below}${top}</${both}>` : top !== undefined ? `<${up}>${base}${top}</${up}>` : `<${down}>${base}${below}</${down}>`) + rest;
      }
      found.push(node);
    }
    depth--;
    return found;
  };
  // shortcut: a very long line gets a smaller size by its length, measure the real width if one is ever cut off.
  const long = block && !tex.includes("\\\\") && tex.replace(/\\[A-Za-z]+|[{}\s]/g, "x").length > 105;
  return `<math${block ? ' display="block"' : ""}${long ? ' class="long"' : ""}>${row(nodes(() => false))}</math>`;
}

/* ——— Text: the small part of Markdown the model is told to use. Everything is escaped, so nothing in a file can run. ——— */

const FORMULA = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$\w])\$(?=\S)([^$\n]*[^\s$\\])\$(?!\d)/g;

function inline(text: string): string {
  const kept: string[] = [];
  const keep = (html: string) => `\uE000${kept.push(html) - 1}\uE001`;
  const marked = text.replace(/[\uE000\uE001]/g, "").replace(/`([^`\n]+)`/g, (_, code: string) => keep(`<code>${escape(code)}</code>`))
    // "$ \frac{a}{b} $": spaces inside the signs; only with a command in it, because "$ 5 and $ 6" is money.
    .replace(/(?<![\\$\w])\$[ \t]+([^$\n]*\\[a-z][^$\n]*?)[ \t]*\$(?!\d)/g, "$$$1$$")
    .replace(LOOSE, "$$$1$$").replace(FORMULA, (_, a?: string, b?: string, c?: string, d?: string) => keep(mathml((a ?? b ?? c ?? d)!, a !== undefined || b !== undefined)));
  return escape(marked.replace(/\\([$%#&_])/g, "$1")).replace(/\*\*(\S(?:[^\n]*?\S)?)\*\*/g, "<strong>$1</strong>").replace(/(?<![\w*])\*(\S(?:[^*\n]*?\S)?)\*(?![\w*])/g, "<em>$1</em>")
    .replace(/(?<![\w/\\])([A-Za-z])_([A-Za-z0-9])(?!\w)/g, "$1<sub>$2</sub>")
    .replace(/\uE000(\d+)\uE001/g, (_, i: string) => kept[Number(i)]!);
}

/** How much a topic matters is seen at one look. */
const rank = (cell: string) => { const [, level] = /^\**(very high|high|medium|low)\**$/i.exec(cell.trim()) ?? []; return level ? `<span class="rank ${level.toLowerCase().split(" ")[0]}">${level}</span>` : inline(cell); };

/** A "|" inside a formula or code is not the edge of a cell. */
function cells(line: string): string[] {
  const kept: string[] = [];
  const safe = line.replace(/`[^`\n]+`|\$[^$\n]+\$|\\\|/g, whole => `\uE002${kept.push(whole === "\\|" ? "|" : whole) - 1}\uE003`);
  return safe.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.trim().replace(/\uE002(\d+)\uE003/g, (_, i: string) => kept[Number(i)]!));
}

export function markdown(text: string): string {
  // A formula over several lines becomes one line, so the line rules below do not cut it.
  const lines = text.replace(/\r/g, "").split(/(```[\s\S]*?(?:```|$))/).map((part, i) => i % 2 ? part : part.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (_, a?: string, b?: string) => "\n$$" + (a ?? b)!.replace(/\s*\n\s*/g, " ") + "$$\n")).join("").split("\n");
  const html: string[] = [];
  const special = /^\s*(?:```|Progress: \d+ of \d+$|#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||\$\$|(?:---|\*\*\*)\s*$)/;
  // He also writes tables without the outer signs: "Student | A | B" (2026-12-28).
  const table = (i: number) => (lines[i] ?? "").includes("|") && /^\s*\|?\s*:?-+:?\s*(?:\||$)/.test(lines[i + 1] ?? "") && (/^\s*\|/.test(lines[i]!) || lines[i + 1]!.includes("|"));
  for (let i = 0; i < lines.length;) {
    const line = lines[i]!;
    if (!line.trim() || /^\s*(?:---|\*\*\*)\s*$/.test(line)) { i++; continue; }
    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]!); i++) code.push(lines[i]!);
      i++;
      html.push(`<pre>${escape(code.join("\n"))}</pre>`);
    } else if (/^Progress: \d+ of \d+$/.test(line)) {
      const [done, all] = line.match(/\d+/g)!.map(Number) as [number, number];
      html.push(`<div class="progress"><p><span>Topics <b>${all}</b></span><span>Covered <b>${done}</b></span><span>Left <b>${Math.max(all - done, 0)}</b></span></p><progress max="${all}" value="${done}"></progress></div>`);
      i++;
    } else if (/^\s*#{1,6}\s/.test(line)) { html.push(`<h3${/^\s*##?\s/.test(line) ? ' class="big"' : ""}>${inline(line.replace(/^\s*#+\s+/, "").replace(/\s+#+$/, ""))}</h3>`); i++; }
    else if (table(i)) {
      const rows = [cells(line)];
      const outer = /^\s*\|/.test(line);
      for (i += 2; i < lines.length && (outer ? /^\s*\|/ : /\|/).test(lines[i]!); i++) rows.push(cells(lines[i]!));
      const [head, ...rest] = rows;
      html.push(`<table><thead><tr>${head!.map(cell => `<th>${inline(cell)}</th>`).join("")}</tr></thead><tbody>${rest.map(row => `<tr>${head!.map((_, n) => `<td${(row[n] ?? "").length > 24 && !/[$\\]/.test(row[n]!) ? " data-long" : ""}>${rank(row[n] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
    } else if (/^\s*(?:[-*+]|\d+[.)])\s/.test(line)) {
      const start = i;
      const items: Array<{ deep: boolean; mark: string; text: string }> = [];
      const first = /^\s*/.exec(line)![0].length;
      for (; i < lines.length; i++) {
        const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]!);
        if (item) items.push({ deep: item[1]!.length > first + 1, mark: item[2]!, text: item[3]! });
        else if (lines[i]!.trim() && (/^\s{2,}/.test(lines[i]!) || /^\s*\$\$/.test(lines[i]!)) && !/^\s*(?:```|\|)/.test(lines[i]!)) items.at(-1)!.text += ` ${lines[i]!.trim()}`;
        else if (!lines[i]!.trim() && /^\s*(?:[-*+]|\d+[.)])\s/.test(lines[i + 1] ?? "")) continue;
        else break;
      }
      if (i === start) i++;
      // The written numbers are kept: an answer may go on at step 3 after a table.
      html.push(`<ul>${items.map(({ deep, mark, text }) => `<li${deep ? ' class="deep"' : ""}><span class="mark">${/\d/.test(mark) ? escape(mark) : "•"}</span><span>${inline(text)}</span></li>`).join("")}</ul>`);
    } else if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]!); i++) quote.push(lines[i]!.replace(/^\s*(?:>\s?)+/, ""));
      // A copied question can bring its table along.
      html.push(`<blockquote>${quote.some(row => /^[\s|:-]*-[\s|:-]*\|[\s|:-]*$/.test(row)) ? markdown(quote.join("\n")) : inline(quote.join(" "))}</blockquote>`);
    } else {
      const words = [line.trim()];
      for (i++; i < lines.length && lines[i]!.trim() && !special.test(lines[i]!) && !table(i); i++) words.push(lines[i]!.trim());
      html.push(`<p>${words.map(inline).join("<br>")}</p>`);
    }
  }
  return html.join("\n");
}

const STYLE = `
@page { size: A4; margin: 17mm 17mm 19mm; @bottom-right { content: counter(page) " / " counter(pages); font: 9pt "Segoe UI", sans-serif; color: #4b5f63; } @bottom-left { content: "Made with Bakshi. Check important answers with your own notes."; font: 8pt "Segoe UI", sans-serif; color: #4b5f63; } }
* { box-sizing: border-box; }
body { margin: 0; color: #14201f; font: 10.8pt/1.52 "Segoe UI", "Nirmala UI", sans-serif; overflow-wrap: anywhere; }
h1 { margin: 0 0 2mm; font: 600 23pt/1.15 Georgia, "Nirmala UI", serif; color: #0a3c45; text-wrap: balance; }
h2 { margin: 9mm 0 2.5mm; padding-bottom: 1.2mm; border-bottom: 1.2pt solid #0a3c45; font: 600 15pt/1.25 Georgia, "Nirmala UI", serif; color: #0a3c45; break-after: avoid; }
h3 { margin: 4.5mm 0 1.2mm; font: 600 11.5pt/1.35 "Segoe UI", "Nirmala UI", sans-serif; color: #0a3c45; break-after: avoid; }
p { margin: 0 0 2.4mm; orphans: 3; widows: 3; }
.about { margin-bottom: 6mm; color: #4b5f63; }
.contents { margin: 0 0 8mm; padding: 4mm 5mm; background: #eef5f4; border-radius: 2mm; break-inside: avoid; }
.contents a { display: flex; gap: 3mm; padding: .5mm 0; color: inherit; text-decoration: none; }
.contents a span:first-child { flex: 1; }
.question { display: flex; gap: 4mm; margin: 7mm 0 2.5mm; padding: 3mm 4mm; background: #eef5f4; border-left: 2.4pt solid #0a3c45; border-radius: 0 2mm 2mm 0; break-inside: avoid; break-after: avoid; }
.question > b { flex: none; min-width: 7mm; color: #0a3c45; }
.question > div { flex: 1; min-width: 0; }
.question > div > :last-child { margin-bottom: 0; }
.marks { flex: none; color: #0a3c45; font-weight: 600; white-space: nowrap; }
ul { margin: 0 0 2.6mm; padding: 0; list-style: none; }
li { display: flex; gap: 2.2mm; margin-bottom: 1mm; }
li.deep { margin-left: 7mm; }
li > span:last-child { flex: 1; min-width: 0; }
.mark { flex: none; min-width: 4mm; color: #0a3c45; }
.rank { font-weight: 600; white-space: nowrap; } .rank.very { color: #a61b1b; } .rank.high { color: #8a5200; }
pre { margin: 1.5mm 0 3mm; padding: 3mm 4mm; background: #f3f5f5; border-radius: 1.5mm; font: 9pt/1.45 Consolas, "Nirmala UI", monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
code { font: 9.6pt Consolas, monospace; }
table { margin: 1.5mm 0 3.5mm; border-collapse: collapse; max-width: 100%; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { padding: 1.3mm 3mm; border: .5pt solid #9fb3b3; text-align: left; vertical-align: top; }
th { background: #e2eeec; }
blockquote { margin: 0 0 3mm; padding: 2mm 4mm; border-left: 2pt solid #c58a1d; background: #fdf6e6; break-inside: avoid; }
math { font-family: "Cambria Math", "Latin Modern Math", math; font-size: 1.08em; }
math[display="block"] { margin: 1.5mm 0; text-align: left; break-inside: avoid; }
mtable.aligned mtd:nth-child(odd) { text-align: right; padding-right: 0; } mtable.aligned mtd:nth-child(even) { text-align: left; padding-left: .2em; } mtable.cases mtd { text-align: left; }
.bar { border-top: .7pt solid; padding-top: .12em; margin: 0 .06em; } .long { font-size: .82em; } .bold { font-weight: 700; } .boxed { border: .8pt solid #0a3c45; padding: .15em .35em; }
.note { margin: 0 0 2.5mm; color: #4b5f63; font-size: 9pt; }
.warn { margin: 0 0 3mm; padding: 2mm 4mm; border-left: 2pt solid #b4451f; background: #fdeee8; break-inside: avoid; }
.key { break-before: page; }
`;

/** pageOf: where each part starts, known after the first print. */
export function studyHtml(paper: StudyPaper, pageOf?: readonly number[]): string {
  const { title, about, mock, parts } = paper;
  const question = (part: StudyPart) => `<div class="question"><b>${escape(part.title)}</b><div>${markdown(part.question!)}</div>${part.marks ? `<span class="marks">${escape(part.marks)} ${part.marks === "1" ? "mark" : "marks"}</span>` : ""}</div>`;
  const questions = parts.filter(part => part.question !== undefined);
  const mixed = questions.some(part => part.made) && questions.some(part => !part.made);
  const notes = (part: StudyPart) => (mixed && part.made ? '<p class="note">Practice question</p>' : "") + (part.warn ? `<p class="warn">${escape(part.warn)}</p>` : "")
    + (part.sources.length ? `<p class="note">From: ${escape(part.sources.join("; "))}</p>` : "");
  const practice = questions.some(part => part.made) ? `<p class="note">${mixed ? "The ones marked “Practice question” were" : "These are practice questions"} written by Bakshi. They are not from a real paper, and nobody can promise what will come.</p>` : "";
  const firstQuestion = parts.findIndex(part => part.question !== undefined);
  const opening = (firstQuestion > 0 ? "<h2>Questions</h2>" : "") + practice;
  const total = parts.reduce((sum, part) => sum + (Number(part.marks) || 0), 0);
  const body = mock
    ? `<p><strong>Time: ${mock.minutes} minutes${total ? `. Marks: ${total}` : ""}.</strong></p>${practice}${parts.map(question).join("")}<h2 class="key">Answers</h2>${parts.map(part => `<h3>${escape(part.title)}${part.marks ? ` (${escape(part.marks)})` : ""}</h3>${markdown(part.body)}${notes(part)}`).join("")}`
    : parts.map((part, i) => part.question !== undefined
      ? `${i === firstQuestion ? opening : ""}<div id="p${i}">${question(part)}</div>${markdown(part.body)}${notes(part)}`
      : `<h2 id="p${i}">${escape(part.title)}</h2>${markdown(part.body)}${notes(part)}`).join("\n");
  const chapters = parts.filter(part => part.question === undefined);
  const contents = !mock && chapters.length >= 4
    ? `<nav class="contents">${parts.map((part, i) => part.question === undefined ? `<a href="#p${i}"><span>${escape(part.title)}</span>${pageOf?.[i] ? `<span>${pageOf[i]}</span>` : ""}</a>` : "").join("")}</nav>` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escape(title)}</title><style>${STYLE}</style></head><body><h1>${escape(title)}</h1>${about ? `<p class="about">${escape(about)}</p>` : ""}${contents}${body}</body></html>`;
}
