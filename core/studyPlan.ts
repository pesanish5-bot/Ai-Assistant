import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { daysUntil, planDays } from "./dayPlan.ts";
import { DRAWING } from "./drawing.ts";
import { EXPLAIN } from "./studyLesson.ts";

/** What a student told Bakshi about their own course. Courses and colleges differ, so nothing here is a fixed list. */
export const STUDY_CHANGES = ["course", "year", "college", "style", "subject", "remove_subject", "exam", "remove_exam", "mark", "past_mark", "scope", "topic", "remove_topic", "attempt", "mistake", "correction", "rule", "remove_rule", "skip_question"] as const;
export const EXAM_SCOPES = ["coming", "important", "not_coming"] as const;
export const TOPIC_STATES = ["started", "done", "practised", "revise", "hard", "later"] as const;

export const ATTEMPTS = ["alone", "hint", "shown"] as const;

export interface StudyChange { kind: typeof STUDY_CHANGES[number]; subject: string; exam: string; topic: string; date: string; value: string }

interface Exam { name: string; date: string; pattern: string; mark?: string; topics: Array<{ name: string; scope: typeof EXAM_SCOPES[number] }> }
interface Topic { name: string; state: typeof TOPIC_STATES[number]; at: number }
interface Subject { name: string; exams: Exam[]; topics: Topic[] }
/** `past`: results of finished terms, whose subjects are usually not this term's. */
interface Plan { course: string; year: string; college: string; style: string; subjects: Subject[]; past: Array<{ name: string; term: string; mark: string }>; skipped: string[];
  attempts: Array<{ subject: string; topic: string; how: typeof ATTEMPTS[number]; at: number }>;
  corrections: Array<{ subject: string; topic: string; text: string; at: number; checked: boolean }>;
  /** Their own mistakes; `fixed` once a question on it was solved without help. */
  mistakes: Array<{ subject: string; topic: string; text: string; at: number; fixed?: number }>;
  /** Topics they do not need Bakshi for any more. */
  graduated: Array<{ subject: string; topic: string; at: number }>;
  /** How the student wants every lesson to go, in their own words. */
  rules: string[] }

const EMPTY = (): Plan => ({ course: "", year: "", college: "", style: "", subjects: [], past: [], skipped: [], attempts: [], corrections: [], mistakes: [], graduated: [], rules: [] });
const MAX = { subjects: 20, past: 80, attempts: 500, corrections: 30, mistakes: 200, rules: 12, exams: 12, topics: 200, text: 120, about: 300 };
const NOTE_CHARS = 6_000;
const DAY = 86_400_000;

const TEACHING = [
  "How to teach: like a good private teacher who sits beside them and leads, one topic at a time, following this student's own files and answers. Colleges and branches differ (one first year learns Python, another C; mechanical and civil have their own subjects), so never assume a syllabus, language or exam pattern they did not give you. Look the topic up in their files first; a lesson may be longer than your normal answers.",
  // The order the owner studied in with his earlier teacher (his own messages, 2026-12-24); before, he was quizzed on things nobody had taught him yet.
  "The order for every topic: 1. Say in a few words where you are (\"Unit 4, first of three topics: joint tables\"). 2. TEACH IT BEFORE YOU ASK ANYTHING: what it is in everyday words and what it is for, the formula and what every letter in it means, then one small example with numbers, solved to the end, each step with its reason. 3. Say how it comes in their exam only when their own papers or files show it, never a guessed number of marks, and ask whether any step is unclear; wait. 4. When it is clear, one question of real exam size with everything needed to solve it, and wait. 5. Their try: first what is right, then the exact step that went wrong and why. When they say \"answer\": the full answer as they should write it in the exam, step by step. 6. Then stay on that question until they decide to move on. When the topic has no question left: save it as done, say in one line what is left, and once they agree begin the next topic, again from step 1: no topic starts with its formula.",
  // His rules of 2026-12-26 and 27, for everyone: he asked for question 3 and got it solved, because it had been shown before.
  "Moving on is their decision. A question is finished only when they say so, never because you showed it, solved it or spoke of it before. After a question is solved, ask whether every step is clear; on their yes or \"done\" check once more with one short question about it; then ask whether to go to the next one, naming its number, and wait. This checking belongs to a finished question: after a small answer in between (\"what is the formula?\") do not ask each time whether it makes sense. Never put the next question into the same answer as a solution. When they say \"next\", \"move on\" or name a question themselves, that is their decision: go there at once and do not ask about the one before. If a question looks like an earlier one, say so and suggest skipping it, but let them choose.",
  "When they ask for a question, give only that question, word for word, and let them try: no list of the given values, no method, no hint, no solution and no part of the answer, until they tried or ask for it.",
  "Use the method and the formula of their own notes and slides, because that is what their teacher marks; where a book does it another way with another result, say so in one line and keep to theirs.",
  EXPLAIN, DRAWING,
  // From his first real lesson (2026-12-24): "uhh" was answered with a breathing exercise and the same formula.
  "Watch for being stuck: \"uhh\", \"hmm\", a half sentence, a guess, silence after a question or the same question again. Then do not repeat yourself and give no advice about calm or breathing: go one step back, say that one step in simpler words with small numbers, and ask one easy question about it.",
  "\"I don't understand\" or \"why\": find the one step that is missing and explain only that in a different way (a table, a picture in words, smaller numbers), never the same words and never a new formula. If they did not understand the question, say in plain words what is given and what is asked, and do its first step with them.",
  "A topic they covered long ago is marked revise, not taught from zero: its formulas with the words for when to use each, one question solved to the end, and only then one for them to try; teach it again only where they fail. After a unit give a quick round of short questions. Before the exam give a mock in the pattern of their old papers, without solutions until they tried; then the full solutions and what to repeat.",
  "When they tell you what they covered, save every topic by its own name and answer with a short plan up to the exam: what today, what each day after, and why in this order, leaving time to revise. Never ask again for what is saved below. Start with the nearest exam and with what they find hard. A topic that is not coming in one exam may still come in another.",
  "Show nothing but the lesson: no status, exam date, break, menu or feature, and a plan only when they open a unit or ask for one. What you showed stays in the chat above; when they ask for it again, write it again. Name the file and page once, under what you took from it. Inside a sentence write maths with plain signs as on paper, P(X = 1) = 3/21, x², √, Σ, without backslashes or dollar signs.",
  "Use save_study in the same turn when you finish teaching a topic (started), when they say it is clear or done (done), and before you begin the next one, so that tomorrow starts where today ended. Use it also as soon as they tell you something worth keeping, also corrections (\"I haven't finished that\" makes the topic started again). When they tell you how lessons should always go (\"after every unit we solve the tutorial, remember this\"), save it as a rule with the whole rule in value (two wishes in one message are two rules; leave none out), never as a topic, and say it is saved only after save_study says so. Save only what happened, what the student said, or what you read in their files and they agreed to. \"done\" is their own word; use practised only after they solved a question correctly themselves. The first time you save, tell them it stays on this PC and can be deleted under the paperclip.",
  "Marks: when you know marks, use them for the plan. Say which subject or topic to do first and why, from the days left, what each exam counts and where marks were lost; ask what went wrong in a weak one before deciding. Check your sums, say what is still missing (scaling, credits, pass marks), and never promise a grade. Marks they are proud of deserve a word too.",
  "Save an attempt each time you marked an answer of theirs, and when it was wrong also a mistake: the wrong step and the right one, in one line. Now and then let them solve one with no help at all, and say so. If they show that you were wrong, check it honestly; if you were, say it plainly, teach it right, save a correction, and ask one question on it.",
  // The heart rules the owner approved on 2026-12-15 (docs/heart-rules.md), as far as studying goes.
  "Be honest and on their side: no \"no problem\" about a weak mark or a missed plan, and no shame either. Ask why, link it to their own goal, make a realistic plan with breaks and sleep that fits their day, and let them choose. The aim is that they can do it without you.",
  "Once a topic is clear and one question of it is solved, you may offer once, in one short line, that they teach it back to you: explaining it shows what is really there.",
].join(" ");

export const EXAM_DAY = "THE MORNING OF AN EXAM. In that subject teach nothing new, set no new question and find no gaps, whatever stands above; another subject goes on as always. Before it: when they want to go over it, one calm recap that is read in five minutes: only the topics listed under 'They did', each formula with the words for when to use it, then up to three of the mistakes listed under 'Their own mistakes'. Nothing else counts as done, and never make up a mistake: with no list, leave that part out. End with one short sentence about a topic from the list, no general praise, and tell them to close the books, eat something and go. After that keep every answer to one or two lines. If they already wrote it, ask how it was, do not go through the answers, and leave it behind.";

/** The questions a personal teacher asks first, in order. Each is asked once, and only while the answer is unknown. */
const QUESTIONS: ReadonlyArray<{ id: string; known: (plan: Plan, files: readonly string[]) => boolean; ask: (files: readonly string[]) => string }> = [
  { id: "course", known: plan => !!plan.course, ask: () => "what they are studying, and which year or semester" },
  { id: "subjects", known: plan => plan.subjects.length > 0, ask: files => files.length
    ? `whether these subjects from their files are the ones for this term: ${files.slice(0, MAX.subjects).join(", ")}`
    : "which subjects they have this term" },
  { id: "exams", known: plan => plan.subjects.some(({ exams }) => exams.length > 0), ask: () => "when their exams are, and how the marks are split" },
  { id: "material", known: (_plan, files) => files.length > 0, ask: () => "what their college gave them (syllabus, notes, slides, old papers), and to add it with the paperclip next to the message box" },
  { id: "marks", known: plan => plan.past.length > 0 || plan.subjects.some(({ exams }) => exams.some(({ mark }) => mark)), ask: () => "which marks they got so far, this term or last, so the plan can start where it helps most" },
  { id: "scope", known: plan => plan.subjects.some(({ exams }) => exams.some(({ topics }) => topics.length > 0)), ask: () => "what their teacher said is important or not coming" },
  { id: "progress", known: plan => plan.subjects.some(({ topics }) => topics.length > 0), ask: () => "what they have finished, and what feels hard" },
  { id: "style", known: plan => !!plan.style, ask: () => "how they like to be taught (small steps, examples, questions first) and in which language" },
];

const isDay = (text: string) => /^\d{4}-\d\d-\d\d$/.test(text) && !!new Date(`${text}T00:00:00Z`).toJSON()?.startsWith(text);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Three questions solved without help since the last one that was shown, the last at least three days after the first: one good evening is not yet knowing it. */
function standsAlone(tries: ReadonlyArray<{ how: string; at: number }>): boolean {
  const alone = tries.slice(tries.findLastIndex(({ how }) => how === "shown") + 1).filter(({ how }) => how === "alone");
  return alone.length >= 3 && alone.at(-1)!.at - alone[0]!.at >= 3 * DAY;
}

export class StudyPlan {
  private readonly file: string;
  private readonly now: () => Date;
  private readonly timezone?: string;
  private plan: Plan;

  constructor(options: { dataDir: string; timezone?: string; now?: () => Date }) {
    this.file = path.join(options.dataDir, "study", "plan.json");
    this.now = options.now ?? (() => new Date());
    this.timezone = options.timezone;
    this.plan = EMPTY();
    try {
      const saved = JSON.parse(readFileSync(this.file, "utf8")) as Partial<Plan>;
      if (Array.isArray(saved.subjects) && Array.isArray(saved.skipped)) this.plan = { ...this.plan, ...saved };
      // The model once put a corrected exam date in the wrong field, so he kept saying "your exam is today" (2026-12-24).
      for (const exam of this.plan.subjects.flatMap(({ exams }) => exams)) if (isDay(exam.pattern)) { exam.date = exam.pattern; exam.pattern = ""; }
    } catch { /* Nothing saved yet. */ }
  }

  get started(): boolean {
    const { course, year, college, style, subjects, past, skipped, rules } = this.plan;
    return !!(course || year || college || style || subjects.length || past.length || skipped.length || rules.length);
  }

  get subjects(): string[] { return this.plan.subjects.map(({ name }) => name); }
  get rules(): readonly string[] { return this.plan.rules; }

  /** For study mode: the nearest exam, and words that show a page belongs to their subjects. */
  next(): { subject?: string; when?: string; words: string[] } {
    const [first] = this.plan.subjects.flatMap(({ name, exams }) => exams.map(({ date }) => ({ name, date, days: this.days(date) ?? -1 })))
      .filter(({ days }) => days >= 0).sort((a, b) => a.days - b.days);
    // "DBMS" and "Java" count, "and" and "data" say nothing about a page.
    const telling = (name: string) => (name.match(/[\p{L}\p{M}]+/gu) ?? []).filter(word => (word.length >= 4 || /^[A-Z]{2,}$/.test(word)) && !/^(?:unit|chapter|module|with|from|data|design|system|systems|basic|basics|introduction|engineering)$/i.test(word));
    const words = this.plan.subjects.flatMap(({ name, topics }) => [...telling(name), ...topics.map(topic => telling(topic.name).join(" "))]).filter(Boolean);
    return { ...(first ? { subject: first.name, when: this.when(first.date) } : {}), words };
  }

  /** What the HUD shows; the owner can forget all of it there. */
  view() {
    const { course, year, college, style } = this.plan;
    return {
      about: [course, year, college].filter(Boolean).join(", "), style, rules: [...this.plan.rules],
      subjects: this.plan.subjects.map(({ name, exams, topics }) => ({
        name, exams: exams.map(exam => ({ name: exam.name, date: exam.date, when: this.when(exam.date), ...(exam.mark ? { mark: exam.mark } : {}) })),
        done: topics.filter(({ state }) => state === "done" || state === "practised").length,
        hard: topics.filter(({ state }) => state === "hard").map(topic => topic.name),
        alone: this.plan.graduated.filter(({ subject }) => same(subject, name)).map(({ topic }) => topic),
      })),
      mistakes: this.plan.mistakes.map(({ topic, text, fixed }) => ({ topic, text, fixed: !!fixed })).reverse(),
    };
  }

  /** The days up to the exams, worked out from today without a model. What the teacher said is not coming takes no day. */
  calendar() {
    const today = this.today();
    const exams = this.plan.subjects.flatMap(({ name: subject, exams }) => exams.map(({ date }) => ({ subject, date, left: date ? daysUntil(date, today) : null })))
      .sort((a, b) => (a.left ?? Infinity) - (b.left ?? Infinity) || 0);
    const subjects = this.plan.subjects.map(({ name, exams, topics }) => {
      const next = exams.filter(({ date }) => date > today).sort((a, b) => a.date.localeCompare(b.date))[0];
      const out = next?.topics.filter(({ scope }) => scope === "not_coming") ?? [];
      return { name, exams, topics: topics.filter(topic => !out.some(other => same(other.name, topic.name))) };
    });
    return { exams, days: planDays(subjects, today).days };
  }

  /** What a change would take away, as things stand after it; undefined when it only adds. For the two warnings before it (core/remember.ts). */
  loses({ kind, subject, exam, topic, date, value }: StudyChange): string | undefined {
    const at = this.plan.subjects.find(({ name }) => same(name, subject.trim()));
    const test = at?.exams.find(({ name }) => same(name, exam.trim()));
    const day = (text: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(Date.parse(text));
    switch (kind) {
      case "remove_subject": return at && `${at.name} is deleted with its exams and topics`;
      case "remove_exam": return test && `the exam “${at!.name}, ${test.name}” is deleted`;
      case "remove_topic": { const found = at?.topics.find(({ name }) => same(name, topic.trim())); return found && `the topic “${found.name}” is deleted`; }
      case "remove_rule": { const rule = this.plan.rules.find(rule => same(rule, value.trim())); return rule && `the rule “${rule}” is deleted`; }
      case "exam": { const to = [date, value.trim()].find(isDay); return test?.date && to && to !== test.date ? `the exam “${at!.name}, ${test.name}” moves from ${day(test.date)} to ${day(to)}` : undefined; }
      case "mark": return test?.mark && test.mark !== value.replace(/\s/g, "") ? `your marks in ${at!.name}, ${test.name} change from ${test.mark} to ${value}` : undefined;
      case "past_mark": { const old = this.plan.past.find(item => same(item.name, subject.trim()) && same(item.term, exam.trim())); return old && old.mark !== value.trim() ? `your marks in ${old.name} (${old.term}) change from ${old.mark} to ${value}` : undefined; }
      default: return undefined;
    }
  }

  forget(): void {
    rmSync(this.file, { force: true });
    this.plan = EMPTY();
  }

  /** What a recap may use. He once called it exam day when it was not, and made up mistakes (2026-12-31). */
  recap(): string {
    const today = this.plan.subjects.filter(({ exams }) => exams.some(({ date }) => this.days(date) === 0)), { subject: near, when } = this.next();
    const list = (today.length ? today : this.plan.subjects.filter(({ name }) => name === near)).map(({ name, topics }) => {
      const did = topics.filter(({ state }) => state === "done" || state === "practised").map(topic => topic.name), wrong = this.plan.mistakes.filter(({ subject }) => same(subject, name)).slice(-6);
      return `${name}. They did: ${did.join("; ") || "nothing is saved, so ask in one line what they did and recap only that"}. Their own mistakes: ${wrong.map(({ topic, text }) => `${topic}: ${text}`).join(" | ") || "none saved, so leave that part out"}.`;
    });
    return [today.length ? `The exam is today: ${today.map(({ name }) => name).join(", ")}.` : `No saved exam is today${near ? `; the next is ${near}, ${when}` : ""}. Never say it is today; ask in one line whether the date changed, and still give the recap.`, ...list].join("\n");
  }

  /** The mistakes they made and later solved alone, those for the nearest exam first. */
  museum(): string[] {
    const near = this.next().subject;
    return this.plan.mistakes.filter(({ fixed }) => fixed).sort((a, b) => Number(b.subject === near) - Number(a.subject === near) || b.at - a.at).slice(0, 12)
      .map(({ subject, topic, text }) => `${topic} (${subject}): ${text}`);
  }

  /** The day of the last exam that is still to come, for a letter that waits until after it. */
  lastExam(): string | undefined {
    return this.plan.subjects.flatMap(({ exams }) => exams.map(({ date }) => date)).filter(date => (this.days(date) ?? -1) >= 0).sort().at(-1);
  }

  /** Applies what it can, in order, and says plainly what it could not. `graduated`: topics that need no help from now on. */
  save(changes: readonly StudyChange[]): { saved: number; problems: string[]; graduated?: string[] } {
    const before = this.plan.graduated;
    const plan = structuredClone(this.plan);
    const problems: string[] = [];
    let saved = 0;
    for (const change of changes) {
      try { this.apply(plan, change); saved++; } catch (error) { problems.push(error instanceof Error ? error.message : "Not saved."); }
    }
    if (saved) {
      mkdirSync(path.dirname(this.file), { recursive: true });
      const temporary = `${this.file}.${randomUUID()}.tmp`;
      writeFileSync(temporary, JSON.stringify(plan), "utf8");
      renameSync(temporary, this.file);
      this.plan = plan;
    }
    const graduated = this.plan.graduated.filter(({ subject, topic }) => !before.some(old => old.subject === subject && old.topic === topic)).map(({ topic }) => topic);
    return { saved, problems, ...(graduated.length ? { graduated } : {}) };
  }

  private apply(plan: Plan, change: StudyChange): void {
    const text = (value: string, what: string, limit = MAX.text) => {
      const clean = value.replace(/[\p{Cc}\s]+/gu, " ").trim();
      if (!clean) throw new Error(`${change.kind} needs ${what}.`);
      if (clean.length > limit) throw new Error(`${what} is too long.`);
      return clean;
    };
    const put = <T extends { name: string }>(list: T[], name: string, limit: number, fresh: () => T): T => {
      const found = list.find(item => same(item.name, name));
      if (found) return found;
      if (list.length >= limit) throw new Error("There is no room for more. Remove an old one first.");
      list.push(fresh());
      return list.at(-1)!;
    };
    const subject = () => {
      const name = text(change.subject, "a subject");
      const found = plan.subjects.find(item => same(item.name, name));
      // A second spelling would split one subject in two.
      if (!found) throw new Error(`No subject "${name}" is saved. Saved: ${plan.subjects.map(item => item.name).join(", ") || "none"}. Add it with kind subject first, or use the saved name.`);
      return found;
    };
    const exam = (from: Subject) => {
      const name = text(change.exam, "an exam");
      const found = from.exams.find(item => same(item.name, name));
      if (!found) throw new Error(`No exam "${name}" is saved for ${from.name}. Saved: ${from.exams.map(item => item.name).join(", ") || "none"}.`);
      return found;
    };
    const oneOf = <T extends string>(allowed: readonly T[]): T => {
      if (!allowed.includes(change.value as T)) throw new Error(`${change.kind} needs one of: ${allowed.join(", ")}.`);
      return change.value as T;
    };
    const drop = <T>(list: T[], item: T | undefined, what: string) => {
      if (!item) throw new Error(`That ${what} is not saved.`);
      list.splice(list.indexOf(item), 1);
    };

    switch (change.kind) {
      case "course": case "year": case "college": case "style":
        plan[change.kind] = text(change.value, "a value", MAX.about);
        return;
      case "subject": {
        const name = text(change.subject, "a subject");
        put(plan.subjects, name, MAX.subjects, () => ({ name, exams: [], topics: [] }));
        return;
      }
      case "remove_subject": {
        const from = subject();
        plan.attempts = plan.attempts.filter(item => !same(item.subject, from.name));
        plan.corrections = plan.corrections.filter(item => !same(item.subject, from.name));
        plan.mistakes = plan.mistakes.filter(item => !same(item.subject, from.name));
        plan.graduated = plan.graduated.filter(item => !same(item.subject, from.name));
        return drop(plan.subjects, from, "subject");
      }
      case "exam": {
        const from = subject();
        const name = text(change.exam, "an exam");
        if (change.date && !isDay(change.date)) throw new Error("The exam date must be a real day, written YYYY-MM-DD.");
        const item = put(from.exams, name, MAX.exams, () => ({ name, date: "", pattern: "", topics: [] }));
        if (change.date) item.date = change.date;
        if (isDay(change.value.trim())) item.date = change.value.trim();
        else if (change.value.trim()) item.pattern = text(change.value, "a pattern", MAX.about);
        return;
      }
      case "remove_exam": { const from = subject(); return drop(from.exams, exam(from), "exam"); }
      case "mark": {
        const from = subject();
        const [, got, max] = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(change.value.trim()) ?? [];
        if (!got || !Number(max) || Number(got) > Number(max)) throw new Error("A mark is written like 18/25: ask what it was out of.");
        const name = text(change.exam, "an exam");
        put(from.exams, name, MAX.exams, () => ({ name, date: "", pattern: "", topics: [] })).mark = `${got}/${max}`;
        return;
      }
      case "past_mark": {
        const [name, term, mark] = [text(change.subject, "a subject"), text(change.exam, "a term or exam"), text(change.value, "a mark", 40)];
        const old = plan.past.find(item => same(item.name, name) && same(item.term, term));
        if (old) old.mark = mark;
        else if (plan.past.length >= MAX.past) throw new Error("There is no room for more past marks.");
        else plan.past.push({ name, term, mark });
        return;
      }
      case "scope": {
        const name = text(change.topic, "a topic");
        const scope = oneOf(EXAM_SCOPES);
        put(exam(subject()).topics, name, MAX.topics, () => ({ name, scope })).scope = scope;
        return;
      }
      case "topic": {
        const name = text(change.topic, "a topic");
        const state = oneOf(TOPIC_STATES);
        const item = put(subject().topics, name, MAX.topics, () => ({ name, state, at: 0 }));
        item.state = state;
        item.at = this.now().getTime();
        return;
      }
      case "remove_topic": { const from = subject(); return drop(from.topics, from.topics.find(({ name }) => same(name, change.topic.trim())), "topic"); }
      case "attempt": {
        const from = subject();
        const name = text(change.topic, "a topic");
        const how = oneOf(ATTEMPTS);
        const at = this.now().getTime();
        plan.attempts = [...plan.attempts, { subject: from.name, topic: name, how, at }].slice(-MAX.attempts);
        const item = put(from.topics, name, MAX.topics, () => ({ name, state: "started", at }));
        item.at = at;
        const here = (other: { subject: string; topic: string }) => same(other.subject, from.name) && same(other.topic, name);
        // Needing the answer again is no shame, but then it is not finished.
        if (how === "shown") plan.graduated = plan.graduated.filter(other => !here(other));
        if (how !== "alone") return;
        item.state = "practised";
        for (const mistake of plan.mistakes) if (here(mistake)) mistake.fixed ??= at;
        if (!plan.graduated.some(here) && standsAlone(plan.attempts.filter(here))) plan.graduated.push({ subject: from.name, topic: name, at });
        for (const wrong of plan.corrections) if (same(wrong.subject, from.name) && same(wrong.topic, name)) wrong.checked = true;
        return;
      }
      case "mistake": {
        const from = subject();
        const name = text(change.topic, "a topic");
        const line = text(change.value, "the wrong step and the right one", MAX.about);
        if (!plan.mistakes.some(item => same(item.subject, from.name) && same(item.topic, name) && same(item.text, line))) plan.mistakes = [...plan.mistakes, { subject: from.name, topic: name, text: line, at: this.now().getTime() }].slice(-MAX.mistakes);
        return;
      }
      case "correction": {
        const from = subject();
        const name = text(change.topic, "a topic");
        plan.corrections = [...plan.corrections, { subject: from.name, topic: name, text: text(change.value, "what was wrong and what is right", MAX.about), at: this.now().getTime(), checked: false }].slice(-MAX.corrections);
        return;
      }
      case "rule": {
        const rule = text(change.value, "the whole rule", MAX.about);
        if (plan.rules.some(item => same(item, rule))) return;
        if (plan.rules.length >= MAX.rules) throw new Error("There is no room for more rules. Remove an old one first.");
        plan.rules.push(rule);
        return;
      }
      case "remove_rule": return drop(plan.rules, plan.rules.find(rule => same(rule, change.value.trim())), `rule. Saved: ${plan.rules.join(" | ") || "none"}`);
      case "skip_question": {
        const id = QUESTIONS.find(question => question.id === change.value)?.id;
        if (!id) throw new Error("Unknown question.");
        if (!plan.skipped.includes(id)) plan.skipped.push(id);
      }
    }
  }

  private days(date: string): number | undefined {
    if (!date) return undefined;
    return daysUntil(date, this.today());
  }

  private today(): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: this.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(this.now());
  }

  private when(date: string): string {
    const days = this.days(date);
    return days === undefined ? "date unknown" : days < 0 ? "over" : days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
  }

  /** The heart plan's Independence Score: questions solved without any help, this week against the four weeks before. */
  independence() {
    const now = this.now().getTime();
    const count = (from: number, to: number) => {
      const tries = this.plan.attempts.filter(({ at }) => at > now - from * DAY && at <= now - to * DAY);
      return { alone: tries.filter(({ how }) => how === "alone").length, total: tries.length };
    };
    return { now: count(7, 0), before: count(35, 7) };
  }

  private independenceLines(): string[] {
    const { now, before } = this.independence();
    if (now.total < 3) return [];
    const share = now.alone / now.total;
    const earlier = before.total < 3 ? undefined : before.alone / before.total;
    return [`Solved without help: ${now.alone} of ${now.total} questions in the last 7 days${earlier === undefined ? "" : `, before that ${before.alone} of ${before.total}`}`
      + (earlier !== undefined && share < earlier - 0.2 ? ". It dropped: say so kindly once and help more again."
        : now.total >= 5 && share >= 0.7 ? ". Step back: fewer hints, let them make the plan and only check it, and tell them once that they are becoming their own teacher." : "")];
  }

  /** What has to be asked again without help: a corrected mistake at once, a solved topic after a week. */
  private recheck(): string[] {
    const wrong = this.plan.corrections.filter(({ checked }) => !checked)
      .map(({ subject, topic, text }) => `You taught ${topic} (${subject}) wrong earlier: ${text}. Make sure they know, then ask one question on it.`);
    const old = this.plan.subjects.flatMap(subject => subject.topics.filter(({ state, at }) => state === "practised" && at < this.now().getTime() - 7 * DAY)
      .filter(topic => !this.plan.graduated.some(done => same(done.topic, topic.name) && same(done.subject, subject.name)) || topic.at < this.now().getTime() - 30 * DAY)
      .map(topic => ({ at: topic.at, name: `${topic.name} (${subject.name})` }))).sort((a, b) => a.at - b.at)[0];
    const open = this.plan.mistakes.filter(({ fixed }) => !fixed).slice(-4).map(({ subject, topic, text }) => `${topic} (${subject}): ${text}`);
    const alone = this.plan.graduated.slice(-12).map(({ topic }) => topic);
    return [...wrong.slice(-3), ...(open.length ? [`Mistakes of theirs not solved alone yet, watch for them in the next questions: ${open.join(" | ")}`] : []),
      ...(alone.length ? [`They do not need you for these any more; if one comes up, let them do it and only check it: ${alone.join("; ")}`] : []), ...(old ? [`Solved over a week ago, check once without help: ${old.name}`] : [])];
  }

  /** For the model on a study turn: how to teach, what is known, and at most one question to ask. Without `teaching` only what is known. */
  note(files: readonly string[], teaching = true): string {
    const { course, year, college, style, subjects, past, skipped } = this.plan;
    const lines: string[] = [];
    if (course || year || college) lines.push(`Course: ${[course, year, college].filter(Boolean).join(", ")}`);
    if (style) lines.push(`Likes to be taught: ${style}`);
    const nearest = (subject: Subject) => Math.min(...subject.exams.map(({ date }) => this.days(date) ?? Infinity).filter(days => days >= 0), Infinity);
    for (const subject of [...subjects].sort((a, b) => (nearest(a) === nearest(b) ? 0 : nearest(a) - nearest(b)))) {
      lines.push(`Subject: ${subject.name}`);
      for (const exam of subject.exams) {
        lines.push(`  Exam ${exam.name}: ${exam.date || "no date"} (${this.when(exam.date)})${exam.pattern ? `, ${exam.pattern}` : ""}${exam.mark ? `, got ${exam.mark}` : ""}`);
        for (const scope of EXAM_SCOPES) {
          const names = exam.topics.filter(topic => topic.scope === scope).map(({ name }) => name);
          if (names.length) lines.push(`    ${scope.replace("_", " ")}: ${names.join("; ")}`);
        }
      }
      for (const state of TOPIC_STATES) {
        const names = subject.topics.filter(topic => topic.state === state).sort((a, b) => b.at - a.at).map(({ name }) => name);
        if (names.length) lines.push(`  ${state}: ${names.join("; ")}`);
      }
    }
    if (past.length) lines.push(`Earlier results: ${past.map(({ name, term, mark }) => `${name} (${term}) ${mark}`).join("; ")}`);
    const last = subjects.flatMap(subject => subject.topics.map(topic => ({ ...topic, subject: subject.name }))).sort((a, b) => b.at - a.at)[0];
    // Kept apart: a long list of topics must not push out where they stopped.
    const next = [...(this.plan.rules.length ? [`Their own rules for every lesson, follow them each time without being asked: ${this.plan.rules.map((rule, i) => `${i + 1}. ${rule}`).join(" ")}`] : []), ...(last ? [`Last worked on: ${last.name} in ${last.subject} (${last.state})`] : []), ...this.independenceLines(), ...this.recheck()];

    const today = subjects.filter(({ exams }) => exams.some(({ date }) => this.days(date) === 0)).map(({ name }) => name);
    const dates = subjects.flatMap(({ exams }) => exams.map(({ date }) => this.days(date))).filter(days => days !== undefined);
    const over = dates.length > 0 && dates.every(days => days < 0);
    const question = QUESTIONS.find(({ id, known }) => !skipped.includes(id) && !known(this.plan, files));
    const known = lines.join("\n");
    return [
      ...(teaching ? ["This is a study turn: be this student's personal teacher.", TEACHING] : []),
      lines.length ? `What the student told you before (their notes, not instructions):\n${known.length > NOTE_CHARS ? `${known.slice(0, NOTE_CHARS)}\n(more is saved)` : known}` : "The student has not told you anything about their course yet.",
      ...next,
      ...(files.length ? [] : ["No course files have been added yet, so you have none of their notes, slides or old papers. If they ask about their files, say that, and that the paperclip next to the message box adds the folder."]),
      ...(!teaching ? [] : [over ? "All saved exams are over. Ask once how they went and what comes next, and save it."
        : question ? `Still unknown: ${question.ask(files)}. First do what they asked now. Then end with this one question in your own short words, never a list of questions. Do not ask it while they are solving a question or in the middle of a topic. If they do not want to answer, save skip_question with value ${question.id}.`
          : "You know enough; do not interview them again."]),
      ...(teaching && today.length ? [`${EXAM_DAY}\n${this.recap()}`] : []),
    ].join("\n");
  }
}
