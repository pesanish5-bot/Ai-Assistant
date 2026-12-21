/**
 * Split a tutor answer into plain text, bold and maths (GitHub #3, test A3).
 * The tutor is told to use $...$, but models also write **bold**, \(...\) and
 * \[...\]; before this the page showed those as raw symbols.
 */
export type MathPart =
  | { kind: "text"; value: string }
  | { kind: "bold"; value: string }
  | { kind: "math"; value: string; display: boolean };

// A price followed by prose or another amount must not use the next opening
// dollar as its closing delimiter. A single letter can be a maths variable.
// Maths can also contain words (e.g. units), followed by an operator or an
// explicit closing dollar. Allow those before applying the price heuristic.
const MATH_AFTER_WORD = String.raw`(?:[=+^/-]|\*(?!\*)|\\[a-zA-Z]|\$(?!\d)(?:[ \t]+\p{L}{2,}[ \t]+\$[ \t]*[\p{L}\p{N}\\(+\-][^\n$]*\$|(?![^\n$]*\$)))`;
const PRICE_WORD = String.raw`\p{L}{2,}(?=[ \t,.!?;:]|\$\d)(?![ \t]*${MATH_AFTER_WORD})`;
const PRICE = String.raw`\d+(?:[.,]\d+)*(?:[,.!?;:]?[ \t]+(?:${PRICE_WORD}|\*\*|\\[\[(])|[,.!?;:][ \t]*\$|[ \t]*\$\d)`;

// $$...$$ | \[...\] | \(...\) | $...$ | **bold**
const PATTERN = new RegExp(
  String.raw`\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$])\$(?!\$|${PRICE})(?=[^\S\n]*[^\s$])([^\n$]+?)(?<!\\)\$(?!\$)|\*\*([^*\n]+?)\*\*`,
  "gu",
);

export function mathParts(text: string): MathPart[] {
  const parts: MathPart[] = [];
  let at = 0;
  for (const match of text.matchAll(PATTERN)) {
    if (match.index > at) parts.push({ kind: "text", value: text.slice(at, match.index) });
    const [, display, bracket, paren, inline, bold] = match;
    if (bold !== undefined) parts.push({ kind: "bold", value: bold });
    else parts.push({ kind: "math", value: (display ?? bracket ?? paren ?? inline ?? "").trim(), display: display !== undefined || bracket !== undefined });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ kind: "text", value: text.slice(at) });
  return parts;
}
