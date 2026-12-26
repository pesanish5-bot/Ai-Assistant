// Remembering what someone asks for, and asking twice before any of it is changed. For the PC and the website.
// shortcut: the warnings are in English only, until someone who studies in Hindi or Bengali needs them.

const whole = (list: string) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${list})(?![\\p{L}\\p{M}])`, "iu");
const LASTING = whole("from now on|from (?:the )?next time|next time onwards?|keep (?:this|that|it) in mind|yaad rakh\\p{L}*|agli baar se|aage se|याद रख[\\p{L}\\p{M}]*|आगे से|মনে রাখ[\\p{L}\\p{M}]*|এরপর থেকে");
/** An order to remember. "I can't remember", "how to remember" and "read and remember" are none. */
const ORDER = /(?:^|[,;:]|(?<!\bto \p{L}+ )\band|(?<!\bi )\balways|\b(?:also|so|ohk|okay|ok|please|pls|plz|just|time|bro|but|then|now|na|more))\s*remember\b(?!\s+(?:when|how|what|the time)\b)/iu;
const TOLD_YOU = /\b(?:want|need|asked|told|asking|telling|like) (?:you|u) to remember\b|\b(?:can|could|will|would) (?:you|u) (?:please )?remember (?:this|that|to|my)\b/i;
const MOST = 300;

/** The sentence they asked to have kept for good, in their own words, or undefined. A model said "Rule saved" twice and had saved nothing (owner, 2026-12-26). */
export function asksToRemember(said: string): string | undefined {
  const sentences = said.split(/(?<=[.!?।])\s+|\n+/).map(text => text.trim()).filter(Boolean);
  const at = sentences.findIndex(text => TOLD_YOU.test(text) || !text.endsWith("?") && (LASTING.test(text) || ORDER.test(text)));
  if (at < 0) return undefined;
  // "Explain the formula first. Remember this."
  const telling = (text: string) => (text.match(/[\p{L}\p{M}]+/gu) ?? []).filter(word => !/^(?:remember|this|that|it|please|always|ok|and|to|the|rule|bro|yaad|rakhna)$/i.test(word)).length;
  const text = telling(sentences[at]!) < 2 && at > 0 ? `${sentences[at - 1]} ${sentences[at]}` : sentences[at]!;
  return telling(text) < 2 || text.length > MOST ? undefined : text;
}

/** `what`: how things stand after it, as in "the rule “…” is deleted". */
export interface Loss { what: string; run: () => void }

const DOING = "(?:removed?|deleted?|forgotten|forgot|erased?|cleared?|updated?|changed?|moved?|replaced?|dropped)";
const CLAIM = new RegExp(`^\\W*(?:all )?(?:done|updated|removed|deleted|noted)\\W*$|\\bi(?:['’]ve| have|['’]ll| will)?(?: now| just| also| already| successfully)* ${DOING}\\b|\\byour?\\b[^.!?]*\\b(?:rule|exam|date|marks?|topic|subject)s?\\b[^.!?]*\\b(?:is|are|was|has been|have been)(?: now| successfully)* ${DOING}\\b`, "i");

/** An answer without "Done, I have removed it": the model says so while the change still waits for two yeses (real model, 2026-12-26). English only. */
export function withoutClaims(answer: string): string {
  let code = false;
  return answer.split("\n").flatMap(line => {
    if (line.trimStart().startsWith("```")) code = !code;
    if (code || !line.trim()) return [line];
    const kept = line.split(/(?<=[.!?])\s+/).filter(sentence => !CLAIM.test(sentence)).join(" ");
    return kept ? [kept] : [];
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const YES = /^\W*(?:yes|yeah|yep|yup|ok|okay|sure|do it|go ahead|haan|haa|ha|ji|theek|हाँ|हां|जी|ठीक|হ্যাঁ|ঠিক)(?![\p{L}\p{M}])/iu;
const NO = /^\W*(?:no|nope|nah|nahi|nhi|mat|don['’]?t|do not|stop|cancel|keep|wait|नहीं|मत|না|থাক)(?![\p{L}\p{M}])/iu;
const STILL_ASKING = 10 * 60_000;

/** Two warnings, then the change. Anything but a plain yes changes nothing. */
export class AskTwice {
  private open?: { chat: string | undefined; losses: Loss[]; last: boolean; until: number; text: string };

  start(chat: string | undefined, losses: Loss[]): string {
    const text = `Wait, this changes something I remember for you. If I do it, ${losses.map(({ what }) => what).join("; ")}, in every chat from now on. Nothing is changed yet. Are you sure? Say yes or no.`;
    this.open = { chat, losses, last: false, until: Date.now() + STILL_ASKING, text };
    return text;
  }

  /** The warning that waits for an answer in this chat. */
  waiting(chat: string | undefined): string | undefined { return this.open?.chat === chat ? this.open?.text : undefined; }
  /** A new chat gets its name only when its first answer is saved. */
  named(chat: string | undefined): void { if (this.open && this.open.chat === undefined) this.open.chat = chat; }
  drop(): void { this.open = undefined; }

  /** What to reply to a yes or a no, or undefined when the message is about something else: then the question is off the table. */
  hear(chat: string | undefined, said: string): string | undefined {
    const open = this.open;
    this.open = undefined;
    const short = said.trim().split(/\s+/).length <= 6 && !said.includes("?");
    if (!open || open.chat !== chat || open.until < Date.now() || !short) return undefined;
    const what = open.losses.map(loss => loss.what).join("; ");
    if (NO.test(said)) return "Okay, nothing is changed. I remember it as before.";
    if (!YES.test(said)) return undefined;
    if (!open.last) {
      const text = `Last check: ${what}. This can't be undone. Say yes once more to do it, or no to keep everything as it is.`;
      this.open = { ...open, last: true, until: Date.now() + STILL_ASKING, text };
      return text;
    }
    let failed = 0;
    for (const { run } of open.losses) try { run(); } catch { failed++; }
    return failed ? "That didn't work, or it was changed meanwhile. Look at what I remember and try again there." : `Done: ${what}.`;
  }
}
