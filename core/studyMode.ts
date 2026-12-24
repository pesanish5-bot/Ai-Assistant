/**
 * Study mode: while the owner studies, Bakshi looks at the name of the window in front, on this PC
 * only, and calls them back from YouTube and the like (owner, 2026-12-24). No picture is taken and
 * nothing about it is sent; the model only hears the numbers below in note().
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
/** Back at work this long, the next slip starts from the first, friendly call again. */
const BACK_MS = MINUTE;
export const MAX_STUDY_MS = 5 * 60 * MINUTE;
/** After they ended it, "let's continue studying" does not switch it on again; "study mode" does. */
const LEFT_ALONE_MS = 2 * 60 * MINUTE;
const JUST_MS = 30_000;

const SITES: ReadonlyArray<[string, RegExp]> = [
  ["YouTube", /\bYouTube\b(?!\s+(?:Music|Studio))/], ["Instagram", /\bInstagram\b/], ["Facebook", /\bFacebook\b/], ["Reddit", /\breddit\b/i], ["X", /(?:\/|on) X(?:$| [-–:])/],
  ["Netflix", /\bNetflix\b/], ["Prime Video", /\bPrime Video\b/], ["Hotstar", /hotstar/i], ["Twitch", /\bTwitch\b/], ["Discord", /\bDiscord\b/], ["Snapchat", /\bSnapchat\b/],
  ["Pinterest", /\bPinterest\b/], ["TikTok", /\bTikTok\b/], ["9GAG", /\b9GAG\b/],
];
const BROWSERS = /^(?:msedge|chrome|brave|firefox|opera|vivaldi|arc|zen|applicationframehost)$/i;
const APPS: ReadonlyArray<[string, RegExp]> = [
  ["Steam", /^steam(?:webhelper)?$/i], ["Epic Games", /^epicgameslauncher$/i], ["Discord", /^discord$/i], ["Netflix", /^netflix$/i], ["Instagram", /^instagram$/i],
  ["a game", /^(?:valorant.*|riotclient.*|leagueclient.*|minecraft.*|roblox.*|fortnite.*|gta.*|cs2|dota2|genshinimpact|eldenring|hd-player|pubg.*|tslgame)$/i],
];
/** A video that teaches is studying. */
const LEARNING = /\b(?:lectures?|tutorials?|lessons?|explained|chapter|unit|numericals?|derivations?|solved|questions?|exams?|pyqs?|nptel|engineering|one\s?shot|semester|syllabus|course|class\s*\d+|full\s+subject)\b|\.pdf\b/i;

/** What pulls them away, or undefined. `words`: from the names of their subjects and topics. */
export function distraction({ app, title }: FrontWindow, words: readonly string[]): string | undefined {
  const byApp = APPS.find(([, pattern]) => pattern.test(app))?.[0];
  if (byApp) return byApp;
  const site = BROWSERS.test(app) ? SITES.find(([, pattern]) => pattern.test(title))?.[0] : undefined;
  if (!site || LEARNING.test(title)) return undefined;
  const shown = new Set(title.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu));
  return words.some(word => word.length > 3 && shown.has(word.toLowerCase())) ? undefined : site;
}

const NAMED = /\bstudy(?:ing)?\s+mode\b|स्टडी\s*मोड|স্টাডি\s*মোড/iu;
const BEGIN = /\b(?:start|begin|continue|resume)\s+(?:(?:the|my|our|with)\s+)*(?:stud(?:y|ying|ies)|revision|revising|exam\s+preparation|lesson)\b|\blet'?s\s+(?:study|revise)\b|\bI(?:'m| am)\s+studying\s+(?:right\s+)?now\b|पढ़ाई\s*शुरू|পড়া(?:শোনা)?\s*শুরু/iu;
/** "When should I start studying?", "what is study mode?" ask about it. */
const ASKS = /\b(?:when|how|why|what|whether|should|before|about|don'?t|does|is|explain|has|have)\b[^,.?!]*$/i;
const END = /\b(?:stop|end|finish|exit|quit|leave|close|disable|(?:turn|switch)\s+off)\s+(?:(?:the|my|this)\s+)?(?:stud(?:y|ying)|lesson)\b|\bstudy(?:ing)?\s+mode\s+off\b|\b(?:turn|switch)\s+(?:the\s+)?study\s+mode\s+off\b|\b(?:done|finished)\s+(?:with\s+)?studying\b|\b(?:that'?s\s+)?(?:all|enough)\s+(?:studying\s+)?for\s+(?:today|now|tonight)\b|पढ़ाई\s*(?:बंद|खत्म)|পড়া(?:শোনা)?\s*(?:বন্ধ|শেষ)/iu;
const BREAK = /\b(?:take|need|have|want|on|give\s+me)\s+(?:an?\s+)?(?:[\w-]+\s+){0,3}break\b|\bbreak\s+(?:time|for)\b|^\W*(?:a\s+)?break\W*$|ब्रेक|ব্রেক/iu;
const BACK = /\bI(?:'m|\s+am)\s+back\b|\bbreak\s+(?:is\s+)?over\b/i;

export type StudyModeWish = "named" | "begin" | "end" | "break" | "back";
export function studyModeWish(message: string): StudyModeWish | undefined {
  if (END.test(message)) return "end";
  for (const [wish, pattern] of [["named", NAMED], ["begin", BEGIN]] as const) {
    const found = pattern.exec(message);
    if (found && !ASKS.test(message.slice(0, found.index))) return wish;
  }
  return BREAK.test(message) ? "break" : BACK.test(message) ? "back" : undefined;
}
const breakMinutes = (message: string) => Math.min(60, Math.max(1, Number(/(\d{1,2})\s*-?\s*min/i.exec(message)?.[1] ?? 10)));

interface Session {
  eyes: { close(): void };
  startedAt: number;
  slipSince: number;
  slip: string;
  calls: number;
  workSince: number;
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
    return facts + (now - session.startedAt < JUST_MS
      ? " It started with this message. Say so in one short sentence first: you look only at the name of the window in front, on this PC, and call them back from YouTube, social media or games; \"break\" pauses it, \"stop study mode\" ends it. Then go straight into studying."
      : " You call them back by yourself when they drift to YouTube, social media or games. Keep to studying; answer other things briefly and lead back.");
  }

  private start(): void {
    const now = this.now();
    this.ended = "";
    const { subject } = this.options.about();
    const session: Session = { eyes: { close() {} }, startedAt: now, slipSince: 0, slip: "", calls: 0, workSince: now, slips: 0, awayMs: 0, seenAt: now, breakUntil: 0 };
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
    const away = session.slipSince ? this.now() - session.slipSince : 0;
    if (away >= FIRST_CALL_MS) session.awayMs += away;
    session.slipSince = 0;
  }

  private see(session: Session, news: FrontWindow | "stopped" | "locked" | "broken"): void {
    if (this.session !== session) return;
    const now = this.now();
    if (news === "stopped") return this.end("Study mode is off.");
    if (news === "locked") return this.end("The PC was locked, so study mode ended.");
    if (news === "broken") return this.end("I can no longer see which window is in front, so study mode ended.");
    if (now - session.startedAt >= MAX_STUDY_MS) return this.end("Study mode ran for five hours, that is enough for one go. Get some rest.");
    // The PC slept in between: that time was not spent on the site.
    if (now - session.seenAt > MINUTE && session.slipSince) session.slipSince += now - session.seenAt;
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
      if (session.slipSince) { this.settle(session); session.workSince = now; }
      if (session.calls && now - session.workSince >= BACK_MS) session.calls = 0;
      return;
    }
    if (!session.slipSince) session.slipSince = now;
    session.slip = site;
    const away = now - session.slipSince;
    const due = session.calls === 0 ? FIRST_CALL_MS : session.calls === 1 ? SECOND_CALL_MS : SECOND_CALL_MS + (session.calls - 1) * LATER_CALL_MS;
    if (away < due || session.calls >= MAX_CALLS) return;
    session.calls++;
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
