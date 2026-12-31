/**
 * The model misspelled a study link once (.end for .edu, 2026-12-31). Every link of an answer is held against the ones he was
 * really given: a misspelled one becomes the right one, and one from memory is named as that. Nothing is opened to find out:
 * an address a model wrote could carry private words to a stranger.
 */
const LINK = /https?:\/\/[^\s<>"'`\\|\]]+/gi;
const FENCE = /(```[^]*?(?:```|$))/;

/** The address without the sentence around it. */
function bare(found: string): string {
  let open = 0, end = found.length;
  for (let i = 0; i < found.length; i++) {
    if (found[i] === "(") open++;
    else if (found[i] === ")" && --open < 0) { end = i; break; }
  }
  return found.slice(0, end).replace(/[.,;:!?*।]+$/, "");
}
const linksIn = (text: string) => [...text.matchAll(LINK)].map(([found]) => bare(found));
interface Parts { host: string; path: string }
const partsOf = (link: string): Parts => {
  const [, host = "", path = ""] = /^https?:\/\/(?:www\.)?([^/?#]*)([^#]*)/i.exec(link) ?? [];
  return { host: host.toLowerCase(), path: path.replace(/\/+$/, "") };
};
const digits = (text: string) => text.replace(/\D/g, "");

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + Number(a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length]!;
}

/** A slip of the pen, not another page: another number is another page, and so is another short word. */
function misspelled(a: Parts, b: Parts): boolean {
  if (digits(a.host + a.path) !== digits(b.host + b.path)) return false;
  if (a.path === b.path) return b.host.length >= 10 && distance(a.host, b.host) <= 2;
  return a.host === b.host && Math.abs(a.path.length - b.path.length) < 3 && distance(a.path, b.path) <= Math.min(2, Math.floor(b.path.length / 12));
}

export class KnownLinks {
  private readonly links = new Map<string, Parts & { link: string }>();
  private readonly hosts = new Set<string>();
  /** The hosts of links that nobody gave him. */
  readonly unknown = new Set<string>();

  constructor(given: readonly string[]) {
    for (const link of given.flatMap(linksIn)) {
      const parts = partsOf(link);
      if (!parts.host.includes(".")) continue;
      this.links.set(parts.host + parts.path, this.links.get(parts.host + parts.path) ?? { ...parts, link });
      this.hosts.add(parts.host);
    }
  }

  /** Code is left as it is. In a draft the last link may be half written. */
  right(text: string, draft = false): string {
    return text.split(FENCE).map((part, i, all) => i % 2 ? part : part.replace(LINK, (found, at: number) => {
      const link = bare(found), rest = found.slice(link.length), parts = partsOf(link);
      if ((draft && i === all.length - 1 && at + found.length === part.length) || !parts.host.includes(".")) return found;
      if (this.links.has(parts.host + parts.path) || (!parts.path && this.hosts.has(parts.host))) return found;
      const meant = [...this.links.values()].filter(known => misspelled(parts, known));
      if (meant.length === 1) return meant[0]!.link + rest;
      if (!draft) this.unknown.add(parts.host);
      return found;
    })).join("");
  }

  /** The same for an answer that comes in pieces: a link is held back until it is whole. */
  async *stream(pieces: AsyncIterable<string>): AsyncIterable<string> {
    let held = "", code = false;
    const out = (text: string) => {
      const fenced = code ? "```" : "";
      if ((text.match(/```/g)?.length ?? 0) % 2) code = !code;
      return this.right(fenced + text).slice(fenced.length);
    };
    try {
      for await (const piece of pieces) {
        held += piece;
        const cut = held.search(/(?<![\p{L}\d])(?:h|ht|htt|https?:?\/?|https?:\/\/[^\s<>"'`\\|\]]{0,600})$|(?<!`)`{1,2}$/iu);
        if (cut === 0) continue;
        const ready = cut < 0 ? held : held.slice(0, cut);
        held = cut < 0 ? "" : held.slice(cut);
        yield out(ready);
      }
    } catch (error) {
      if (held) yield out(held); // what already came is kept when the stream breaks
      throw error;
    }
    if (held) yield out(held);
  }
}

const list = (hosts: ReadonlySet<string>) => [...hosts].slice(0, 5).join(", ");
export const FROM_MEMORY: Record<"en" | "hi" | "bn", (hosts: ReadonlySet<string>) => string> = {
  en: hosts => `From my memory, not checked: ${list(hosts)}. Look at the address before you trust it.`,
  hi: hosts => `यह लिंक मेरी याद से है, जाँचा नहीं गया: ${list(hosts)}. भरोसा करने से पहले पता देख लें।`,
  bn: hosts => `এই লিংক আমার স্মৃতি থেকে, যাচাই করা নয়: ${list(hosts)}. ভরসা করার আগে ঠিকানাটা দেখে নিন।`,
};
