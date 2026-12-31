import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { plus } from "./dayPlan.ts";
import { fits, OPENING_KINDS, type Opening, type OpeningKind, type Openings } from "./openings.ts";
import { ADMISSION, ahead, choices, DIRECTIONS, openingWords, stagesOf, TASTES } from "./paths.ts";
import { EVENING, RETURN } from "./ways.ts";

export const PROGRESS = ["skill", "goal", "year", "hours", "direction", "made", "step", "own", "checked"] as const;
export interface Progress { kind: typeof PROGRESS[number]; name: string; step: string; value: string }

const HOW = ["alone", "hint", "shown"];
interface State {
  /** Never sent to a model. */
  letters: Array<{ text: string; at: number }>;
  message?: { text: string; at: number };
  skills: Array<{ name: string; step: string; how: string; at: number }>;
  own: Array<{ text: string; at: number }>;
  path: { goal: string; year: string; hours: string; direction: string; made: Array<{ stage: string; what: string; at: number }>; step?: { text: string; at: number; asked?: true }; checked?: Array<{ by: string; said: string; at: number }> };
  /** The weekly look for openings; only when they asked for it. */
  news?: { kinds: OpeningKind[]; words: string[]; nextAt: number; seen: number[] };
  /** The last days he was talked to, for the day off. */
  days: string[];
  off?: { date: string; back?: true; asked?: true };
  offered?: string;
  evening: boolean;
  tips: boolean;
  /** Tips and evening questions already given, with their day. */
  given: Record<string, string>;
}
const EMPTY = (): State => ({ letters: [], skills: [], own: [], path: { goal: "", year: "", hours: "", direction: "", made: [] }, days: [], evening: true, tips: true, given: {} });
const MAX = { letters: 10, skills: 300, own: 60, letter: 8_000, text: 300 };
const WAITS = 10 * 60_000, DAY = 86_400_000;

/** Someone in need always gets an answer, day off or not. */
export const NEED = /\b(?:(?:kill|hurt|harm|cut)(?:ing)? myself|suicid\p{L}*|want(?:ed)? to die|end (?:my life|it all)|emergency|not safe|unsafe|(?:beating|hitting|hurting|touching|threatening) me|can'?t breathe|ambulance|police)\b|आत्महत्या|मर(?:ना| जाऊ)|जान दे|মরতে চাই|আত্মহত্যা/iu;

const LETTER = /^(?:(?:i want to |let me |help me )?(?:write|start|record|make)\s+(?:a |my |the )?)?letter to (?:the |my )?(?:future (?:me|myself|self|you)|me in the future)\b[\s:,.\-–]*([\s\S]*)$/i;
const OPEN_LETTER = /^(?:open|read|play|show)(?: me)? (?:back )?(?:my|the) letters?\b.{0,30}$/i;
const DROP_LETTER = /^(yes,? )?(?:delete|throw away|remove) my letters?$/i;
const SLEEP = /^(?:(?:i want to |let me |let's )?sleep on (?:it|this)|keep (?:this|it|my message|this message) (?:until|till) (?:the )?(?:morning|tomorrow)(?: morning)?)\b[\s:,.\-–]*([\s\S]*)$/i;
const SHOW_MESSAGE = /^(?:show|read)(?: me)? (?:my|the) (?:kept |angry )?message$/i;
const DROP_MESSAGE = /^(?:delete|throw away|remove) (?:my|the) (?:kept |angry )?message$/i;
const OFF = /^(?:yes,? |ok(?:ay)?,? )?(?:you can |go ahead,? )?(?:take|have) (?:the day|a day|tomorrow|today) off\b.{0,20}$/i;
const NOT_OFF = /^(?:come back|i need you|don'?t take (?:the|a) day off|no day off)\b.{0,20}$/i;
const EVENING_OFF = /^(?:no(?: more)?|stop|don'?t ask|turn off|switch off)\b.{0,24}\b(?:evening|end.of.(?:the.)?day) questions?$/i;
const EVENING_ON = /^(?:ask|start|turn on|switch on)\b.{0,24}\b(?:evening|end.of.(?:the.)?day) questions?$/i;
const TIPS_OFF = /^(?:no(?: more)?|stop|turn off|switch off)\b.{0,16}\b(?:tips?|suggest(?:ions?|ing)(?: features)?)$/i;
const FORGET = /^(yes,? )?(?:forget|delete) my (path|skills?(?: ladder)?)$/i;

/** One feature, shown once, at the moment it helps. */
const NEWS_ON = /^(?:please )?(?:keep me (?:posted|updated) (?:on|about) |(?:tell|show|send) me (?=.*(?:every week|weekly)$))(?:new )?(.{0,40}?) ?\b(internships?|hackathons?)(?: (?:and|or) (internships?|hackathons?))?(?: every week| weekly)?$/i;
const NEWS_OFF = /^(?:no(?: more)?|stop|turn off|switch off)(?: the)? (?:internships?|hackathons?)(?: and (?:internships?|hackathons?))? (?:news|updates?)$/i;
const WEEK = 7 * 86_400_000;
const TIPS: ReadonlyArray<{ id: string; when: RegExp; text: string }> = [
  { id: "news", when: /\binternships?\b/i, text: "Say “keep me posted on internships” and I look once a week by myself." },
  { id: "rehearsal", when: /\bmy (?:job )?(?:interview|viva|presentation|speech)\b|\b(?:interview|viva|presentation) (?:is )?(?:today|tomorrow|on)\b/i, text: "If you like, we can practise it once before it's real. Say “rehearse my interview”." },
  { id: "sleep", when: /\b(?:so|very|really) (?:angry|furious|mad)\b|\b(?:angry|furious) (?:message|text|email|reply)\b/i, text: "If you want to write something to them, I can keep it until morning first. Say “sleep on it” and then your message. It stays on this PC." },
  { id: "letter", when: /\b(?:scared|afraid|nervous|worried|anxious)\b.{0,40}\b(?:exams?|results?|tests?|viva)\b|\b(?:exams?|results?|tests?|viva)\b.{0,40}\b(?:scares?|scared|afraid|nervous|worried|anxious)\b/i, text: "You can write that down for yourself and read it after the results. Say “letter to future me”. Only this PC keeps it." },
  { id: "decision", when: /^\W*should i (?!(?:ask|call you|say|type|press|click)\b)/i, text: "If it's a bigger decision, I can ask you a few good questions instead of answering. Say “help me decide”." },
  { id: "path", when: /\bplacements?\b|\bafter (?:my )?(?:college|graduation|degree)\b|\bget a job\b/i, text: "If you're not sure where to go after college, say “show my path”. We'd start with what you like." },
  { id: "empty", when: /\b(?:overwhelmed|too much to do|so much (?:to do|work)|don'?t know where to (?:start|begin))\b/i, text: "Want to get it all out first? Say “empty my head” and tell me everything in any order." },
  { id: "teach", when: /\b(?:i (?:get|got|understand|understood) it(?: now)?|makes sense now)\b/i, text: "Want to check that it stays? Say “let me teach it back”: you explain, I ask." },
];

export interface Around { examIn?: number; worried: boolean; lastExam?: string }

/** What stays between them: letters, a message kept until morning, skills, the path, and the day he takes off. All of it on this PC. */
export class Together {
  private readonly file: string;
  private readonly options: { dataDir: string; timezone?: string; now?: () => Date; around: () => Around; remind: (text: string, at: Date) => Promise<unknown>;
    openings?: Pick<Openings, "find">; tell?: (text: string, details: string) => Promise<unknown> };
  private lookedAt = 0;
  private state: State;
  /** Their next message is the letter or the message itself. */
  private waiting?: { for: "letter" | "message"; until: number };

  constructor(options: Together["options"]) {
    this.options = options;
    this.file = path.join(options.dataDir, "together", "together.json");
    this.state = EMPTY();
    try {
      const saved = JSON.parse(readFileSync(this.file, "utf8")) as Partial<State>;
      if (Array.isArray(saved.letters) && Array.isArray(saved.skills) && saved.path) this.state = { ...this.state, ...saved };
    } catch { /* Nothing saved yet. */ }
  }

  private now(): Date { return this.options.now?.() ?? new Date(); }
  private today(): string { return new Intl.DateTimeFormat("en-CA", { timeZone: this.options.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(this.now()); }
  private hour(): number { return Number(new Intl.DateTimeFormat("en-GB", { timeZone: this.options.timezone, hour: "2-digit", hourCycle: "h23" }).format(this.now())); }
  /** This hour on that day, on the clock of this PC. */
  private at(date: string, hour: number): Date { return new Date(`${date}T${String(hour).padStart(2, "0")}:00:00`); }

  private save(): void {
    mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    writeFileSync(temporary, JSON.stringify(this.state), "utf8");
    renameSync(temporary, this.file);
  }

  private get away(): boolean { return this.state.off?.date === this.today() && !this.state.off.back; }

  /** Whether this message is answered here, before any model sees it. */
  wants(message: string): boolean {
    const said = clean(message);
    if (this.waiting && this.waiting.until > this.now().getTime() && !NEED.test(message)) return true;
    return (LETTER.test(said) || SLEEP.test(said) || [OPEN_LETTER, SHOW_MESSAGE, DROP_MESSAGE, DROP_LETTER, OFF, EVENING_OFF, EVENING_ON, TIPS_OFF, FORGET, NEWS_ON, NEWS_OFF].some(pattern => pattern.test(said)))
      || (NOT_OFF.test(said) && this.state.off !== undefined && this.state.off.date >= this.today());
  }

  /** On his day off he says so once; who says it again, or needs help, has him back at once. */
  dayOff(message: string): string | undefined {
    if (!this.away) return undefined;
    this.state.off!.back = true;
    this.save();
    return NEED.test(message) ? undefined : "I'm off today, and you've got this. Your reminders still come. If you'd rather have me, just say it again and I'm here.";
  }

  async command(message: string): Promise<string> {
    const said = clean(message);
    const open = this.waiting && this.waiting.until > this.now().getTime() ? this.waiting.for : undefined;
    this.waiting = undefined;
    if (open) return /^(?:cancel|stop|never ?mind|no)$/i.test(said) ? "Okay, nothing is kept." : open === "letter" ? this.keepLetter(message.trim()) : this.keepMessage(message.trim());

    const letter = LETTER.exec(said)?.[1];
    if (letter !== undefined) return letter.length >= 10 ? this.keepLetter(letter) : this.waitFor("letter", "Go ahead. Your next message is the letter: what scares you, what you hope, what you want to remember. I keep it on this PC and give it to no AI. Type it if you use an online voice, because that one hears what you say. Say “cancel” to stop.");
    const kept = SLEEP.exec(said)?.[1];
    if (kept !== undefined) return kept.length >= 5 ? this.keepMessage(kept) : this.waitFor("message", "Write it now, just as you feel it. Your next message is kept on this PC until morning; no AI and nobody else gets it. Type it if you use an online voice, because that one hears what you say. Say “cancel” to stop.");
    if (OPEN_LETTER.test(said)) {
      const { letters } = this.state;
      return letters.length ? letters.map(({ text, at }) => `You wrote this on ${day(at)}:\n\n${text}`).join("\n\n") : "There is no letter yet. Say “letter to future me” and write one.";
    }
    const drop = DROP_LETTER.exec(said);
    if (drop) {
      if (!this.state.letters.length) return "There is no letter.";
      if (!drop[1]) return "This can't be undone. If you're sure, say “yes, delete my letters”.";
      this.state.letters = []; this.save();
      return "Your letters are deleted. They are still in this chat until you delete the chat.";
    }
    if (SHOW_MESSAGE.test(said)) {
      const { message: held } = this.state;
      return held ? `You wrote this on ${day(held.at)}:\n\n${held.text}\n\nDo you still want to send it? Then copy it and send it yourself. If not, say “delete my message”.` : "I'm not keeping a message for you.";
    }
    if (DROP_MESSAGE.test(said)) { delete this.state.message; this.save(); return "It's gone, and nobody got it. It is still in this chat until you delete the chat."; }
    if (OFF.test(said)) {
      const date = /\btoday\b/i.test(said) ? this.today() : plus(this.today(), 1);
      this.state.off = { date }; this.save();
      return `Thank you. ${date === this.today() ? "I'm off for today" : "I'm off tomorrow"}. Your reminders still come, and if you need me, saying it twice is enough. You've got this.`;
    }
    if (NOT_OFF.test(said)) { if (this.away) this.state.off!.back = true; else delete this.state.off; this.save(); return "I'm here."; }
    if (EVENING_OFF.test(said) || EVENING_ON.test(said)) { this.state.evening = EVENING_ON.test(said); this.save(); return this.state.evening ? "I'll ask you in the evening what you worked out on your own." : "Okay, no more evening question. Say “ask me the evening question” to have it back."; }
    if (TIPS_OFF.test(said)) { this.state.tips = false; this.save(); return "Okay, no more tips. Ask “what can you do?” whenever you want to know."; }
    if (NEWS_OFF.test(said)) { delete this.state.news; this.save(); return "Okay, no more news about openings. Ask me whenever you want to look."; }
    const news = NEWS_ON.exec(said);
    if (news) return this.newsOn(news);
    const forget = FORGET.exec(said);
    if (forget) {
      const what = /path/i.test(forget[2]!) ? "path" : "skills";
      if (!forget[1]) return `This can't be undone. If you're sure, say “yes, forget my ${what}”.`;
      Object.assign(this.state, { [what]: EMPTY()[what] }); this.save();
      return `I forgot your ${what}.`;
    }
    return "Say “letter to future me”, “sleep on it” or “take the day off”.";
  }

  private async newsOn([, about, ...said]: RegExpExecArray): Promise<string> {
    const kinds = OPENING_KINDS.filter(kind => said.some(word => word && kind.startsWith(word.toLowerCase().replace(/s$/, ""))));
    const words = about?.trim() ? [about.trim().toLowerCase()] : openingWords(this.state.path.direction);
    if (!words.length) return "For which field? Say it with the field, for example “keep me posted on web development internships”, or say “show my path” first and I'll take yours.";
    this.state.news = { kinds, words, nextAt: this.now().getTime() + WEEK, seen: [] };
    this.save();
    const often = `Once a week I look on Unstop for new ${kinds.join(" and ")} (${words[0]}) and tell you, at most three each time. Say “no more internship news” to end it.`;
    try {
      const found = await this.newOnes();
      return `${often}\n\n${found.length ? `Open now:\n\n${openingLines(found)}` : "Right now none is open that fits these words."}`;
    } catch {
      this.state.news.nextAt = this.now().getTime(); this.save();
      return `${often} The site does not answer right now; I'll try again later.`;
    }
  }

  /** At most three that they have not seen, paid ones first. */
  private async newOnes(): Promise<Opening[]> {
    const { news } = this.state;
    if (!news || !this.options.openings) return [];
    const found = (await Promise.all(news.kinds.map(kind => this.options.openings!.find({ kind, about: news.words[0]! })))).flat();
    const fresh = found.filter(({ id, title }) => fits(title, news.words) && !news.seen.includes(id)).sort((a, b) => Number(/^\d/.test(b.pay)) - Number(/^\d/.test(a.pay))).slice(0, 3);
    news.seen = [...news.seen, ...fresh.map(({ id }) => id)].slice(-300);
    this.save();
    return fresh;
  }

  /** Called often by the voice host; looks once a week, by day, and never on his day off. */
  async lookForNews(): Promise<void> {
    const { news } = this.state, now = this.now().getTime();
    if (!news || news.nextAt > now || now - this.lookedAt < 60_000 || this.away || this.hour() < 9 || this.hour() >= 21) return;
    this.lookedAt = now;
    // Saved first: a site that is down is asked again in two hours, not every minute.
    news.nextAt = now + 2 * 3_600_000; this.save();
    const fresh = await this.newOnes();
    if (this.state.news !== news) return;
    news.nextAt = now + WEEK; this.save();
    if (fresh.length) await this.options.tell?.(fresh.length === 1 ? "There is one new opening for you. The link is in our chat." : `There are ${fresh.length} new openings for you. The links are in our chat.`, `\n\n${openingLines(fresh)}`);
  }

  private waitFor(what: "letter" | "message", reply: string): string {
    this.waiting = { for: what, until: this.now().getTime() + WAITS };
    return reply;
  }

  private async keepLetter(text: string): Promise<string> {
    if (text.length > MAX.letter) return "That is too long for one letter. Nothing was kept; please send a shorter one.";
    if (this.state.letters.length >= MAX.letters) return "You already have ten letters. Nothing new was kept. Read them, or say “delete my letters”.";
    this.state.letters.push({ text, at: this.now().getTime() });
    this.save();
    const last = this.options.around().lastExam;
    const back = plus(last ?? this.today(), last ? 1 : 30);
    // The letter is safe even when the reminder is not.
    const told = await this.options.remind("You wrote a letter to yourself. When you're ready, for example when your results are there, say: open my letter.", this.at(back, 18)).then(() => true, () => false);
    return `Kept, on this PC only. ${told ? `On ${day(Date.parse(back))} I'll remind you that it is there.` : "I could not set the reminder."} Say “open my letter” whenever you want it.`;
  }

  private async keepMessage(text: string): Promise<string> {
    if (text.length > MAX.letter) return "That is too long to keep. Nothing was kept.";
    if (this.state.message) return "I'm already keeping a message for you. Say “show my message” or “delete my message” first; the new one was not kept.";
    this.state.message = { text, at: this.now().getTime() };
    this.save();
    const morning = this.at(this.hour() < 5 ? this.today() : plus(this.today(), 1), 9);
    const told = await this.options.remind("Good morning. You wrote a message and wanted to sleep on it. Say: show my message.", morning).then(() => true, () => false);
    return `I'm keeping it, on this PC only, and nobody gets it. ${told ? "In the morning I'll ask you whether you still want to send it." : "I could not set the reminder, so think of it in the morning: say “show my message”."} Sleep well.`;
  }

  /** At most one line under an answer: back from his day off, the evening question, the offer of a day off, or a tip. */
  after(message: string, busy: boolean): string | undefined {
    const today = this.today(), { state } = this;
    if (state.days.at(-1) !== today) state.days = [...state.days, today].slice(-14);
    const line = busy || NEED.test(message) ? undefined : this.line(message, today);
    try { this.save(); } catch { /* An answer never fails over this. */ }
    return line;
  }

  private line(message: string, today: string): string | undefined {
    const { state } = this, { off } = state, { examIn, worried } = this.options.around();
    if (off && !off.asked && !off.back && off.date < today) {
      off.asked = true;
      // After a week nobody remembers that day.
      if (off.date >= plus(today, -7)) return `I'm back. ${RETURN}`;
    }
    if (worried) return undefined;
    const { step } = state.path, age = step ? this.now().getTime() - step.at : 0;
    if (step && !step.asked && age > 7 * DAY && age < 30 * DAY) { step.asked = true; return `A week ago you wanted to do this for your path: ${step.text}. How did it go? Say “show my path” to tell me.`; }
    const hour = this.hour(), given = (id: string) => state.given[id];
    // Not to someone who only just met him.
    if (state.evening && hour >= 20 && state.days.length > 2 && given("evening") !== today) { state.given.evening = today; return EVENING; }
    const recent = state.days.filter(date => date > plus(today, -7)).length;
    const free = examIn === undefined || examIn > 3;
    if (hour >= 17 && recent >= 5 && free && !(off && off.date >= today) && (state.offered ?? "") <= plus(today, -7)) {
      state.offered = today;
      return "We've talked on most days this week. How about I take tomorrow off, and you do it without me? You've got this. Say “take the day off” if you like; otherwise I'm here as always.";
    }
    const tip = state.tips && given("tip") !== today ? TIPS.find(({ id, when }) => !given(`tip.${id}`) && when.test(message.replace(/’/g, "'"))) : undefined;
    if (!tip) return undefined;
    state.given.tip = state.given[`tip.${tip.id}`] = today;
    return tip.text;
  }

  /** For save_progress. */
  keep(items: readonly Progress[]): { saved: number; problems: string[] } {
    const { path: way } = this.state, at = this.now().getTime(), problems: string[] = [];
    let saved = 0;
    for (const { kind, ...raw } of items) {
      const [name, step, value] = [raw.name, raw.step, raw.value].map(text => text.replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, MAX.text)) as [string, string, string];
      if (kind === "skill") {
        if (!name || !step || !HOW.includes(value)) { problems.push("skill needs name, step, and value alone, hint or shown."); continue; }
        this.state.skills = [...this.state.skills.filter(old => !(same(old.name, name) && same(old.step, step))), { name, step, how: value, at }].slice(-MAX.skills);
      } else if (kind === "direction") {
        const to = [name, value].map(text => text.toLowerCase()).find(text => (DIRECTIONS as readonly string[]).includes(text));
        if (!to) { problems.push(`direction needs name, one of ${DIRECTIONS.join(", ")}.`); continue; }
        way.direction = to;
      } else if (!value) { problems.push(`${kind} needs value.`); continue; }
      else if (kind === "own") this.state.own = [...this.state.own, { text: value, at }].slice(-MAX.own);
      else if (kind === "step") way.step = { text: value.replace(/[.\s]+$/, ""), at };
      else if (kind === "made") {
        if (!way.direction) { problems.push("Save their direction first."); continue; }
        const stage = stagesOf(way.direction).find(stage => same(stage.name, name));
        if (!stage) { problems.push(`No stage "${name}". Stages: ${stagesOf(way.direction).map(({ name }) => name).join(", ")}.`); continue; }
        delete way.step;
        way.made = [...way.made.filter(old => old.stage !== stage.name), { stage: stage.name, what: value, at }];
      } else if (kind === "checked") {
        if (!name) { problems.push("checked needs name: who looked at it, as a role, not a person's name."); continue; }
        way.checked = [...way.checked ?? [], { by: name, said: value, at }].slice(-5);
      } else way[kind] = value;
      saved++;
    }
    if (saved) this.save();
    return { saved, problems };
  }

  /** What a way of talking needs to know. */
  facts(id: string): string {
    const { skills, path: way } = this.state;
    if (id === "skill" || id === "fix_it") return `What they did so far:\n${skills.slice(-60).map(({ name, step, how }) => `${name}: ${step} (${how})`).join("\n") || "nothing is saved yet"}${this.state.own.length ? `\nWorked out on their own: ${this.state.own.slice(-20).map(({ text }) => text).join("; ")}` : ""}`;
    if (id === "college") return `Known: goal: ${way.goal || "not known"}; year and course: ${way.year || "not known"}; direction: ${way.direction || "not chosen"}.\nOfficial pages: ${ADMISSION.join("; ")}.`;
    if (id === "resume") return [
      `Known: goal: ${way.goal || "not known"}; year and course: ${way.year || "not known"}; direction: ${way.direction || "not chosen"}.`,
      `Things they MADE on their path: ${way.made.map(({ what }) => what).join("; ") || "nothing saved yet"}.`,
      `Things they did alone: ${[...skills.filter(({ how }) => how === "alone").slice(-20).map(({ name, step }) => `${name}: ${step}`), ...this.state.own.slice(-10).map(({ text }) => text)].join("; ") || "nothing saved yet"}.`,
    ].join("\n");
    if (id === "judge") return way.direction ? [
      `Goal: ${way.goal || "not known"}; year and course: ${way.year || "not known"}; direction: ${way.direction}.`, "THE SHEET:",
      ...stagesOf(way.direction).map(({ name, make, pages }, n) => `${n + 1}. ${name}. Made at its end: ${make}. Pages: ${pages.join("; ") || "none, a person helps"}. Right? Yes / No, better: ____`),
      "Questions: What is missing? What is out of date or not needed any more? What should a beginner make first? Who in this field could the student talk to?",
    ].join("\n") : "No direction is saved, so there is no plan to check yet. Tell them to say \"show my path\" first.";
    if (id !== "path") return "";
    const done = new Map(way.made.map(({ stage, what }) => [stage, what]));
    const stages = stagesOf(way.direction), now = stages.find(({ name }) => !done.has(name));
    return [
      `Known: goal: ${way.goal || "not known"}; year and course: ${way.year || "not known"}; free hours a week: ${way.hours || "not known"}; direction: ${way.direction || "not chosen"}.`,
      way.direction ? "" : `Directions:\n${choices()}\nTastes: ${TASTES.join("; ")}.`,
      way.step ? `Agreed on ${day(way.step.at)} as their next step: ${way.step.text}. Ask first how it went.` : "",
      ...(way.checked ?? []).map(({ by, said, at }) => `On ${day(at)} a person of the field (${by}) looked at this plan and said: ${said}. This counts more than the list.`),
      ...way.made.map(({ stage, what }) => `Finished: ${stage}. They made: ${what}`),
      now ? `Stage now: ${now.name}. Made at its end: ${now.make}. Pages: ${now.pages.join("; ") || "none, a person helps more here"}. After it: ${stages.slice(stages.indexOf(now) + 1).map(({ name }) => name).join(", ") || "nothing, this is the last one"}.` : way.direction ? "Every stage is finished: they do not need this path any more. Tell them so." : "No direction is saved, so you do not have the stages. When they named something that fits, save goal, year, hours and direction now: the tool answers with the real stage. Until then name no stage, no page and nothing to make.",
      way.direction ? `Looking ahead, only when they ask or in their last two years: ${ahead(way.direction).join("; ")}` : "",
      this.state.news ? "News about openings is on: you look once a week by yourself." : "If they want openings to come by themselves, they say \"keep me posted on internships\" and you look once a week.",
      way.checked?.length || !way.direction ? "" : "Nobody of the field has checked this plan; \"let a teacher check my path\" makes a sheet for one.",
      "MONEY: you know no salary. Name no amount, not even a range or \"typically\", unless a tool gave it in this answer; then say the source and the year. Otherwise say that you have no checked number, and that seniors who took such a job last year and the placement office know it.",
    ].filter(Boolean).join("\n");
  }
}

/** A sentence sign at the end is not part of a command; inside a letter everything stays. */
function clean(message: string): string { return message.replace(/’/g, "'").trim().replace(/^([^\n]{0,60}?)[.!?]+$/, "$1"); }
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const day = (at: number) => new Date(at).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
const openingLines = (found: readonly Opening[]) => `${found.map(({ title, by, where, lastDay, pay, link }) => `- [${title}](${link}), ${by}. ${[where, pay].filter(Boolean).join(", ")}. Last day: ${day(Date.parse(lastDay))}.`).join("\n")}\n\nI did not check these companies. Look each one up before you apply, and never pay for an internship.`;
