/**
 * Split a tutor answer into plain text, bold and maths (GitHub #3, test A3).
 * The tutor is told to use $...$, but models also write **bold**, \(...\) and
 * \[...\]; before this the page showed those as raw symbols.
 */
export type MathPart =
  | { kind: "text"; value: string }
  | { kind: "bold"; value: string }
  | { kind: "math"; value: string; display: boolean };

// $$...$$ | \[...\] | \(...\) | $...$ (not "$5 and $10": no space inside the
// edges, no word right outside) | **bold**
const PATTERN = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$\w])\$(?![\s$])([^\n$]+?)(?<![\s\\])\$(?![\w$])|\*\*([^*\n]+?)\*\*/g;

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
