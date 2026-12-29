/** A part needs this much text of its own; a lone heading or a last short question stays with its neighbour. */
const ENOUGH = 80;
const MOST = 5;
const MAIN = /^\s*(?:#{1,2}\s|---\s*$)/;
const SMALL = /^\s*(?:#{3,6}\s|\*\*[^*]+\*\*:?\s*$)/;

const words = (lines: string[]) => lines.filter(line => !MAIN.test(line) && !SMALL.test(line)).join("").trim().length;

/** Cuts an answer where he began a new part; the chat shows one depth after the other. Joined with line breaks they are the whole answer again. */
export function depths(text: string, finished = true): string[] {
  for (const start of [MAIN, SMALL]) {
    const parts: string[][] = [[]];
    let board = false; // Between ``` lines nothing is cut: that is one board or drawing.
    for (const line of text.split("\n")) {
      if (!board && parts.length < MOST && start.test(line) && words(parts.at(-1)!) >= ENOUGH) parts.push([]);
      if ((line.match(/```/g)?.length ?? 0) % 2) board = !board;
      parts.at(-1)!.push(line);
    }
    // While he still writes, a part that begins is short: judged now, it would show and then vanish.
    if (finished && parts.length > 1 && words(parts.at(-1)!) < ENOUGH) parts.at(-2)!.push(...parts.pop()!);
    if (parts.length > 1) return parts.map(lines => lines.join("\n"));
  }
  return [text];
}
