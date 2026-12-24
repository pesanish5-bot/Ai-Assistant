/**
 * Study mode: while the owner studies, Bakshi looks at the name of the window in front, on this PC
 * only, and calls them back from YouTube and the like (owner, 2026-12-24). No picture is taken and
 * nothing about it is sent; the model only hears the numbers below in note(), and what he said
 * about a site stays in the window (cloudEligible false in runtime.ts).
 */
export interface FrontWindow { app: string; title: string }
/** Reports the window in front every few seconds, or once why it ended. The sign with Stop belongs to it. */
export type FrontEyes = (sign: string, onNews: (news: FrontWindow | "stopped" | "locked" | "broken") => void) => { close(): void };

const MINUTE = 60_000;
/** Long enough to look for a lecture. */
export const FIRST_CALL_MS = 20_000;
const SECOND_CALL_MS = 2 * MINUTE;
const LATER_CALL_MS = 5 * MINUTE;
const MAX_CALLS = 6;
/** Back at work this long, the slip is over and the next one starts from the friendly call; a glance at the notes does not end it. */
const BACK_MS = MINUTE;
export const MAX_STUDY_MS = 5 * 60 * MINUTE;
/** After they ended it, "let's continue studying" does not switch it on again; "study mode" does. */
const LEFT_ALONE_MS = 2 * 60 * MINUTE;
const JUST_MS = 30_000;

/** As the site names itself in the first or last part of a title. */
const SITES: ReadonlyArray<[string, RegExp]> = [
  ["YouTube", /^YouTube$/], ["Instagram", /^Instagram(?: photos and videos)?$/], ["Facebook", /^Facebook$/], ["Reddit", /^Reddit$/i], ["X", /^X$/],
  ["Netflix", /^Netflix(?: \w+| Official Site)?$/], ["Prime Video", /^Prime Video$/], ["Hotstar", /^(?:Jio|Disney\+ ?)?Hotstar$/i], ["Twitch", /^Twitch$/], ["Discord", /^Discord$/],
  ["Snapchat", /^Snapchat$/], ["Pinterest", /^Pinterest$/], ["TikTok", /^TikTok$/], ["9GAG", /^9GAG$/],
];
const BROWSERS = /^(?:msedge|chrome|brave|firefox|opera|vivaldi|arc|zen|applicationframehost)$/i;
const BROWSER_NAME = /^(?:Brave|Google Chrome|Microsoft Edge|(?:Mozilla )?Firefox|Opera|Vivaldi|Arc|Zen Browser)$/i;
const APPS: ReadonlyArray<[string, RegExp]> = [
  ["Steam", /^steam(?:webhelper)?$/i], ["Epic Games", /^epicgameslauncher$/i], ["Discord", /^discord$/i], ["Netflix", /^netflix$/i], ["Instagram", /^instagram$/i],
  ["a game", /^(?:valorant.*|riotclient.*|leagueclient.*|minecraft.*|roblox.*|fortnite.*|gta.*|cs2|dota2|genshinimpact|eldenring|hd-player|pubg.*|tslgame)$/i],
];
/** A video that teaches is studying. */
const LEARNING = /\b(?:lectures?|tutorials?|lessons?|(?<!ending )explained|chapter|unit|numericals?|derivations?|solved|questions?|exams?|pyqs?|nptel|engineering|one\s?shot|semester|syllabus|(?<!of )course|class\s*\d+|full\s+subject|physics|chemistry|math(?:s|ematics)?|algorithms?|programming|theorems?|formulas?)\b|\.pdf\b|कक्षा|अध्याय|पाठ|परीक्षा|प्रश्न|गणित|শ্রেণি|অধ্যায়|পরীক্ষা|প্রশ্ন|গণিত/iu;

function siteOf(title: string): string | undefined {
  const parts = title.replace(/[\u200B-\u200F\uFEFF]/g, "").replace(/\u00A0/g, " ").replace(/^\(\d+\+?\)\s*/, "").split(/\s+[-–—|•·:/]\s+|:\s+/).map(part => part.replace(/ and \d+ more pages?$/, "").trim());
  // Edge puts the name of the profile before its own.
  const edge = /^Microsoft Edge$/i.test(parts.at(-1)!);
  if (parts.length > 1 && BROWSER_NAME.test(parts.at(-1)!)) parts.pop();
  const last = edge ? parts.slice(-2) : parts.slice(-1);
  return SITES.find(([name, pattern]) => last.some(part => pattern.test(part)) || (name !== "X" && pattern.test(parts[0]!)))?.[0];
}

/** What pulls them away, or undefined. `words`: from their subjects and topics; of a longer name two words must be there. */
export function distraction({ app, title }: FrontWindow, words: readonly string[]): string | undefined {
  const byApp = APPS.find(([, pattern]) => pattern.test(app))?.[0];
  if (byApp) return byApp;
  const site = BROWSERS.test(app) ? siteOf(title) : undefined;
  if (!site || LEARNING.test(title.normalize("NFC"))) return undefined;
  const parts = (text: string) => (text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).map(word => word.replace(/s$/, ""));
  const shown = new Set(parts(title));
  return words.some(name => { const wanted = parts(name); return wanted.length > 0 && wanted.filter(word => shown.has(word)).length >= Math.min(2, wanted.length); }) ? undefined : site;
}

const NAMED = /\bstud(?:y|ying)\s+mode\b|स्टडी\s*मोड|স্টাডি\s*মোড/iu;
const ON = String.raw`\b(?:start|begin|turn\s+on|switch\s+on|enable|activate|enter|open|go|on|continue|resume|chalu|shuru)\b|चालू|शुरू|ऑन|চালু|শুরু|অন\s*কর`;
const OFF = String.raw`\b(?:stop|end|finish|done|exit|quit|leave|close|cancel|disable|off|band|bandh)\b|बंद|बन्द|खत्म|रोक|বন্ধ|শেষ`;
const PAUSE = String.raw`\b(?:pause|break)\b`;
/** At most two words between it and the name: "study mode ko band karo"; "study mode and close YouTube" is about YouTube. */
const justAfter = (words: string) => new RegExp(String.raw`^(?!\s*(?:and|then|aur|so)\b)(?:\s*[^\s,.?!।]+){0,2}?\s*(?:${words})`, "iu");
const justBefore = (words: string) => new RegExp(String.raw`(?:${words})(?:\s+[^\s,.?!।]+){0,2}\s*$`, "iu");
const [ON_AFTER, OFF_AFTER, PAUSE_AFTER] = [ON, OFF, PAUSE].map(justAfter) as [RegExp, RegExp, RegExp];
const [OFF_BEFORE, PAUSE_BEFORE] = [OFF, PAUSE].map(justBefore) as [RegExp, RegExp];
const ON_BEFORE = new RegExp(String.raw`(?:${ON})\s+(?:(?:the|my|to|in|into)\s+)*$|\b(?:want|need|put\s+me|let'?s\s+(?:do|go|have)|give\s+me|use)\s+(?:(?:the|my|to|in|into)\s+)*$`, "iu");
/** Nothing but the name and polite words around it. */
const POLITE = /^(?:[\s\p{P}]|\b(?:hey|hi|hello|ok|okay|yes|bakshi|please|now|the|a|and|so|short)\b)*$/iu;
const BEGIN = /\b(?:start|begin|continue|resume)\s+(?:(?:the|my|our|with)\s+)*(?:stud(?:y|ying|ies)|revision|revising|exam\s+preparation|lesson)\b|\blet'?s\s+(?:study|revise)\b|\bI(?:'m| am)\s+studying\s+(?:right\s+)?now\b|पढ़ाई\s*शुरू|পড়া(?:শোনা)?\s*শুরু/iu;
/** "When should I start studying?", "I don't need a break": in the same part of the sentence, before the wish. */
const ASKS = /\b(?:when|how|why|what|whether|should|before|until|if|about|don'?t|do\s+not|not|never|can'?t|won'?t|does|did|is|explain|remind)\b[^,.?!]*$/i;
const NO = /^[^,.?!।]*(?:नहीं|मत(?=$|\s)|(?:^|\s)না(?=$|[\s।?!]))/iu;
/** "start studying tomorrow", "... at 6"; but "for tomorrow's exam" and "because my exam is tomorrow" are about now. */
function later(after: string): boolean {
  const near = /^[^,.?!।]*/u.exec(after)![0].split(/\b(?:for|because|since|as|so|and|but)\b/i)[0]!;
  return /\b(?:tomorrow|tonight|later|after(?!\s+(?:the|this|my|a)\s+break)|once|when|yesterday|at\s+\d|in\s+(?:\d+|an?|half)\s+(?:min|h))|कल|बाद|আগামী|কাল|পরে/iu.test(near);
}
const HERE = String.raw`(?=\s*(?:$|[,.!?;।]|(?:for\s+(?:today|now|tonight)|now|today|tonight|please|here|session|bakshi|and|then|already)\b))`;
const END = new RegExp(String.raw`\b(?:stop|end|finish|exit|quit|leave|(?:turn|switch)\s+off)\s+(?:(?:the|my|this)\s+)?(?:stud(?:y|ying)|lesson)${HERE}|\b(?:done|finished)\s+(?:with\s+)?studying${HERE}|\b(?:that(?:'s|\s+is)\s+)?(?:all|enough)\s+(?:studying\s+)?for\s+(?:today|now|tonight)\b(?!')|पढ़ाई\s*(?:बंद|खत्म)|পড়া(?:শোনা)?\s*(?:বন্ধ|শেষ)`, "iu");
const MINUTES: Record<string, number> = { five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, half: 30 };
const COUNT = String.raw`(?:\d+|${Object.keys(MINUTES).join("|")})`;
const BREAK = new RegExp(String.raw`\b(?:take|need|have|want|on|give\s+me)\s+(?:(?:an?|the|my|one|some)\s+(?:[\w-]+\s+){0,3}break\b(?!\s*-?\s*(?:statement|point|even|up|down|keyword|in|of|it|this|that)\b)|break(?=\s*(?:$|[,.!?]|now\b|please\b|for\s+\d)))|\bbreak\s+time\b|\bbreak\s+for\s+(?:${COUNT}|an?\s+(?:few|bit|while|minute|hour))\b|\b${COUNT}\s*-?\s*min(?:ute)?s?\s+(?:ka\s+)?break\b|ब्रेक\s*(?:ले|लूं|लूँ|चाहिए|दो(?=$|[\s।])|दे)|मिनट\s*(?:का\s*)?ब्रेक|ব্রেক\s*(?:নি|নে|চাই|দাও|লাগবে)|মিনিটের?\s*ব্রেক`, "iu");
const BREAK_WORD = /\bbreak\b|ब्रेक|ব্রেক/iu;
const BACK = /\bI(?:'m|\s+am)\s+back\b|\bbreak\s+(?:is\s+)?over\b/i;

export type StudyModeWish = "named" | "begin" | "end" | "break" | "back";
export function studyModeWish(message: string): StudyModeWish | undefined {
  const text = message.normalize("NFC").replace(/’/g, "'");
  const around = (pattern: RegExp) => {
    const found = pattern.exec(text);
    return found && { before: text.slice(0, found.index), after: text.slice(found.index + found[0].length) };
  };
  /** Said as a wish: not a question, not a no. */
  const said = (pattern: RegExp) => { const at = around(pattern); return at && !ASKS.test(at.before) && !NO.test(at.after) ? at : undefined; };

  const name = around(NAMED);
  if (name) {
    if (/\b(?:turn|switch)\s+(?:it|this|that)\s+off\b/i.test(name.after)) return "end";
    if (/\b(?:don'?t|do\s+not|no\s+longer)\s+(?:want|need)\s+(?:(?:the|this|your|any)\s+)*$/i.test(name.before)) return "end";
    if (ASKS.test(name.before) || /\b(?:can|could|will|has|have)\s+(?:the\s+|your\s+)?$/i.test(name.before) || NO.test(name.after)
      || /क्या\s*(?:है|होता|करता)|कैसे|কীভাবে|কি\s*[?।]?\s*$/u.test(text)) return undefined;
    const start = ON_BEFORE.test(name.before);
    if (!start && (OFF_BEFORE.test(name.before) || OFF_AFTER.test(name.after))) return "end";
    if (!start && (PAUSE_BEFORE.test(name.before) || PAUSE_AFTER.test(name.after))) return "break";
    return !later(name.after) && (start || ON_AFTER.test(name.after) || POLITE.test(name.before + name.after)) ? "named" : undefined;
  }
  if (said(END)) return "end";
  const begin = said(BEGIN);
  // "I will start studying" is a plan, unless it is now.
  if (begin && !later(begin.after) && (!/\bwill\s+$|'ll\s+$/i.test(begin.before) || /\bnow\b/i.test(text))) return "begin";
  const pause = said(BREAK);
  if (pause && !/^\s*(?:later|tomorrow|tonight)\b/i.test(pause.after)) return "break";
  const alone = around(BREAK_WORD);
  if (alone && POLITE.test(alone.before + alone.after)) return "break";
  return said(BACK) ? "back" : undefined;
}
function breakMinutes(message: string): number {
  const found = new RegExp(String.raw`(${COUNT})\s*-?\s*(?:an?\s+)?(?:min|hour|मिनट|মিনিট)`, "iu").exec(message)?.[1]?.toLowerCase();
  return Math.min(60, Math.max(1, found ? MINUTES[found] ?? Number(found) : 10));
}

interface Session {
  eyes: { close(): void };
  startedAt: number;
  /** Time on such sites in this slip, and time back at work since. */
  slipMs: number;
  workMs: number;
  calls: number;
  calledAt: number;
  slips: number;
  awayMs: number;
  seenAt: number;
  breakUntil: number;
}

export class StudyMode {
  private session?: Session;
  private endedAt = 0;
  private ended = "";
  private readonly options: {
    eyes: FrontEyes;
    /** The next exam, and words that show a page belongs to their subjects. */
    about: () => { subject?: string; when?: string; words: readonly string[] };
    /** Spoken like a reminder and kept in the chat. */
    tell: (text: string) => Promise<unknown>;
    now?: () => number;
  };

  constructor(options: StudyMode["options"]) { this.options = options; }
  private now(): number { return this.options.now?.() ?? Date.now(); }

  /** Starts, pauses or ends it when the message says so; saying it twice changes nothing. */
  hear(message: string): void {
    const wish = studyModeWish(message);
    const { session } = this;
    if (!session) {
      if (wish === "named" || (wish === "begin" && this.now() - this.endedAt > LEFT_ALONE_MS)) this.start();
    } else if (wish === "end") this.end("");
    else if (wish === "break") { this.settle(session); session.breakUntil = this.now() + breakMinutes(message) * MINUTE; }
    else if (wish && session.breakUntil) session.breakUntil = 0;
  }

  view(): { minutes: number; subject?: string; onBreak: boolean } | null {
    const { session } = this;
    const { subject } = this.options.about();
    return session ? { minutes: Math.floor((this.now() - session.startedAt) / MINUTE), ...(subject ? { subject } : {}), onBreak: session.breakUntil > 0 } : null;
  }

  /** For his own answers. */
  note(): string {
    const { session } = this;
    const now = this.now();
    if (!session) return now - this.endedAt < JUST_MS && this.ended ? `Study mode just ended. ${this.ended} Tell them in one or two honest, warm sentences.` : "";
    const { subject, when } = this.options.about();
    const facts = `Study mode is on for ${Math.round((now - session.startedAt) / MINUTE)} minutes${subject ? `; next exam: ${subject}${when ? ` ${when}` : ""}` : ""}; pulled away ${session.slips} times, ${Math.round(session.awayMs / MINUTE)} minutes in all.`;
    if (session.breakUntil) return `${facts} They are on a break for ${Math.max(1, Math.round((session.breakUntil - now) / MINUTE))} more minutes; you will call them back. Do not teach until they are back.`;
    const called = session.calledAt && now - session.calledAt < 2 * MINUTE ? " You called them back a moment ago." : "";
    return facts + called + (now - session.startedAt < JUST_MS
      ? " It started with this message. Say so in one short sentence first: you look only at the name of the window in front, on this PC, and call them back from YouTube, social media or games; \"break\" pauses it, \"stop study mode\" ends it. Then go straight into studying."
      : " You call them back by yourself when they drift to YouTube, social media or games. Keep to studying; answer other things briefly and lead back.");
  }

  private start(): void {
    const now = this.now();
    this.ended = "";
    const { subject } = this.options.about();
    const session: Session = { eyes: { close() {} }, startedAt: now, slipMs: 0, workMs: 0, calls: 0, calledAt: 0, slips: 0, awayMs: 0, seenAt: now, breakUntil: 0 };
    this.session = session;
    session.eyes = this.options.eyes(`Study mode${subject ? `: ${subject}` : ""}`, news => this.see(session, news));
  }

  private end(say: string): void {
    const { session } = this;
    if (!session) return;
    this.settle(session);
    this.session = undefined;
    this.endedAt = this.now();
    const minutes = Math.round((this.endedAt - session.startedAt) / MINUTE);
    this.ended = `It ran ${minutes} minutes${session.slips ? `, with ${session.slips} ${session.slips === 1 ? "slip" : "slips"} of ${Math.max(1, Math.round(session.awayMs / MINUTE))} minutes in all` : ", without one slip"}.`;
    session.eyes.close();
    if (say) this.say(`${say} ${this.ended}`);
  }

  private say(text: string): void { void this.options.tell(text).catch(() => undefined); }

  private settle(session: Session): void {
    if (session.slipMs >= FIRST_CALL_MS) session.awayMs += session.slipMs;
    session.slipMs = session.workMs = session.calls = 0;
  }

  private see(session: Session, news: FrontWindow | "stopped" | "locked" | "broken"): void {
    if (this.session !== session) return;
    const now = this.now();
    if (news === "stopped") return this.end("Study mode is off.");
    if (news === "locked") return this.end("The PC was locked, so study mode ended.");
    if (news === "broken") return this.end("I can no longer see which window is in front, so study mode ended.");
    if (now - session.startedAt >= MAX_STUDY_MS) return this.end("Study mode ran for five hours, that is enough for one go. Get some rest.");
    // Reports come every 2 s; after a longer gap the PC slept, and that time was not spent on the site.
    const passed = Math.min(now - session.seenAt, 10_000);
    session.seenAt = now;
    if (session.breakUntil) {
      if (now < session.breakUntil) return;
      session.breakUntil = 0;
      const { subject } = this.options.about();
      this.say(`Break is over. Come, let's go back to ${subject ?? "your books"}.`);
    }
    const { subject, when, words } = this.options.about();
    const site = distraction(news, words);
    if (!site) {
      session.workMs += passed;
      if (session.workMs >= BACK_MS) this.settle(session);
      return;
    }
    session.workMs = 0;
    const away = session.slipMs += passed;
    const due = session.calls === 0 ? FIRST_CALL_MS : session.calls === 1 ? SECOND_CALL_MS : SECOND_CALL_MS + (session.calls - 1) * LATER_CALL_MS;
    if (away < due || session.calls >= MAX_CALLS) return;
    session.calls++;
    session.calledAt = now;
    const minutes = Math.max(1, Math.round(away / MINUTE));
    if (session.calls === 1) {
      session.slips++;
      return this.say(`Hey, ${site} is open. We were studying${subject ? ` ${subject}${when ? `, the exam is ${when}` : ""}` : ""}. Come back?`);
    }
    if (session.calls === 2) return this.say(`You are still on ${site}, ${minutes} minutes now. Close it and come back. If you are tired, say break and I will time it.`);
    this.say(session.calls === MAX_CALLS
      ? `${minutes} minutes on ${site}. I will stop calling now, it is your choice. I am here when you want to go on.`
      : `Listen, I am on your side, so I say it straight: ${minutes} minutes on ${site} will not help you${when ? ` ${when}` : ""}. Come back, we do just one small question together.`);
  }
}
