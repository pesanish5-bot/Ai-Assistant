export type DiffLineKind = "header" | "hunk" | "add" | "remove" | "context";
export interface DiffLine { kind: DiffLineKind; text: string }

/** Classify only; never interpret markup or alter source characters/prefixes. */
export function parseDiffLines(diff: string): DiffLine[] {
  if (!diff) return [];
  const lines = diff.split("\n");
  if (diff.endsWith("\n")) lines.pop();
  let inHunk = false;
  return lines.map((text) => {
    let kind: DiffLineKind = "context";
    if (text.startsWith("@@ ")) { kind = "hunk"; inHunk = true; }
    else if (!inHunk && (text.startsWith("--- ") || text.startsWith("+++ "))) kind = "header";
    else if (text.startsWith("+")) kind = "add";
    else if (text.startsWith("-")) kind = "remove";
    return { text, kind };
  });
}
