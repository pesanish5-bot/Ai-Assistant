import { StudyPlan, type StudyChange } from "../../core/studyPlan.ts";
import { today } from "./db.ts";
import { asksToRemember, rulesToForget, type Loss } from "../../core/remember.ts";
import { ANY_TIME, daysUntil, GOAL, planDays, type Time } from "../../core/dayPlan.ts";

/** The last six are only for the website. */
type Kind = StudyChange["kind"] | "change_rule" | "time" | "day_off" | "day_on" | "agree" | "show_plan";
type Wanted = Omit<StudyChange, "kind"> & { kind: Kind; old: string };
/** `without`: the starting rules this student changed or deleted. */
type Plan = StudyPlan["plan"] & { time?: Time; without?: string[] };
type Subject = Plan["subjects"][number];
export class NotSaved extends Error {}

/** As much as on the PC (core/studyPlan.ts): 12 rules of 300 letters always fit. */
const NOTES = 6_000;
const RULES = 12;
const RULE = 300;
/** Also checked in code while a student keeps both (core/studyLesson.ts). */
export const ONE_AT_A_TIME = [
  "When I ask for a question, give me only that question, word for word. No answer, summary or hint until I have tried or ask for it.",
  "Never assume that I finished a question because you showed or solved it. Ask if it is clear, check once more, and go to the next one only when I say so. When I say “next” or name a question, go there at once.",
];
/** What the owner asked his own Bakshi to remember, for everyone until a student changes it (2026-12-26). */
export const STARTING_RULES: readonly string[] = [
  "In a lesson, explain the method and its formula before you ask a question about it or show an answer.",
  "When you think I want to skip a topic, tell me and ask whether I mean the next question or the next topic.",
  "After every topic, go through the questions about it in my tutorial, if there is one, before the next topic.",
  ...ONE_AT_A_TIME,
  "If a question looks like an earlier one, do not skip it: suggest it and let me decide.",
  "Solve with the method and formulas of my own notes or class files. If a book does it another way, tell me in one line.",
  // Last, so that "forget the rule about the last question" finds this one.
  "“The last question” is the last one you asked me, not the last one in the file.",
];
const NAME = 80;
/** So many days of a plan stand in a chat; all of it is under Exams. */
const IN_CHAT = 14;
const WEEK = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** What a student sees; "practised" and "revise" are only set on the PC. */
export const STATES = ["later", "started", "hard", "done"] as const;

// ---- The hidden lines at the end of an answer

/** Not just "memory": #include <memory> is a line students need to see. */
const OPEN = /<student[-_ ]?memory[^>]*(?:>|$)/i;
const CLOSE = /<\/student[-_ ]?memory\s*>?/i;
/** The same lines when the model forgets the tag. */
const BARE = /^[ \t]*\[?[ \t]*\{[ \t]*"kind"[ \t]*:[ \t]*"(?:course|year|subject|exam|mark|past_mark|topic|rule|remove_exam|remove_topic|remove_rule|change_rule|time|day_off|day_on|agree|show_plan)".*$/gm;

/** An answer without its hidden lines. Whatever comes back wrong, the answer itself is kept. */
export function split(raw: string): { text: string; notes: string } {
  let text = "";
  let notes = "";
  let rest = raw;
  for (let open = OPEN.exec(rest); open; open = OPEN.exec(rest)) {
    let before = rest.slice(0, open.index);
    const inside = rest.slice(open.index + open[0].length);
    const close = CLOSE.exec(inside);
    notes += `${inside.slice(0, close?.index)}\n`;
    rest = close ? inside.slice(close.index + close[0].length) : "";
    // Written in a code box: the box goes too, but never the end of a real one.
    const box = /```\w*\s*$/.exec(before);
    if (box && (text + before).split("```").length % 2 === 0) { before = before.slice(0, box.index); rest = rest.replace(/^\s*```/, ""); }
    text += before;
  }
  text = (text + rest).replace(new RegExp(CLOSE, "gi"), "").replace(BARE, line => { notes += `${line}\n`; return ""; });
  return { text, notes };
}

/** What can be shown of an answer that is still being written: nothing that may turn out to be a hidden line. */
export function shown(raw: string): string {
  let { text } = split(raw);
  const from = text.lastIndexOf("<");
  if (from >= 0) {
    const tail = text.slice(from).toLowerCase().replace(/[-_ ]/g, "");
    if ("<studentmemory".startsWith(tail) || "</studentmemory>".startsWith(tail)) text = text.slice(0, from);
  }
  // A line is only judged when it is complete; split() has already taken out those that were.
  const line = text.slice(text.lastIndexOf("\n") + 1).replace(/\s/g, "");
  if (line && ['{"kind":', '[{"kind":'].some(start => start.startsWith(line) || line.startsWith(start))) text = text.slice(0, text.lastIndexOf("\n") + 1);
  return text.replace(/(?:^|\n)[ \t]*`{1,3}\w*\s*$/, "");
}

/** Each {…} is read by itself, so one bad line does not lose the others. */
function read(notes: string): Wanted[] {
  return (notes.match(/\{[^{}]*\}/g) ?? []).slice(0, 40).flatMap(line => {
    let found: Record<string, unknown>;
    try { found = JSON.parse(line) as Record<string, unknown>; } catch { return []; }
    const field = (name: string) => ["string", "number"].includes(typeof found[name]) ? String(found[name]).replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, 300) : "";
    return [{ kind: field("kind") as Kind, subject: field("subject"), exam: field("exam"), topic: field("topic"), date: field("date"), value: field("value"), old: field("old") }];
  });
}

// ---- Only the student's own words: a page from a file comes with the same question, so what the model writes proves nothing.

/** Whole words in any script; * stands for any ending. */
const any = (list: string) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${list.replaceAll("*", "[\\p{L}\\p{M}]*").replaceAll(" ?", "\\s*").replaceAll(" ", "\\s+")})(?![\\p{L}\\p{M}])`, "iu");
const DONE = any("done|finish*|complete*|clear|covered|understood|understand|know|learned|learnt|studied|revised|next|got it|ho ?gaya|ho ?gayi|kar liya|khatam|samajh gaya|samajh gayi|samajh aa ?gaya|shesh|हो गया|हो गई|हो गयी|पूरा|पूरी|खत्म|ख़त्म|समझ गया|समझ गई|समझ आ गया|कर लिया|শেষ|হয়ে গেছে|বুঝেছি|বুঝে গেছি");
const HARD = any("hard|harder|hardest|difficult|tough|confus*|stuck|weak|struggl*|(?:don['’]?t|do not|didn['’]?t|can['’]?t|cannot|not)(?: \\p{L}+)? (?:get|understand|clear|follow|remember)|mushkil|kathin|samajh nahi*|samajh nhi|nahi samajh*|मुश्किल|कठिन|समझ नहीं|नहीं समझ*|কঠিন|বুঝি না|বুঝতে পার*");
const GONE = any("remove|delete|forget|cancel*|drop|dropped|no longer|not|don['’]?t|stop|wrong|hata*|bhul*|हटा*|भूल*|रद्द|नहीं|মুছ*|ভুল*|বাতিল|না");
const MARKED = any("got|get|scored?|marks?|grade|result|cgpa|sgpa|gpa|percent|mile|mila|aaye|aaya|मिले|मिला|आए|आये|अंक|नंबर|পেয়েছি|নম্বর");
/** A yes at the start of a message: "yes, but not on Sunday" is one, "not good" is not. */
const YES = new RegExp(`^(?!\\W*(?:no|not|nahi|nhi|नहीं|না)(?![\\p{L}\\p{M}]))(?:[^\\s]+\\s+){0,3}?${any("yes|yeah|yep|yup|ok|okay|sure|good|great|perfect|fine|agreed|works|suits|go ahead|haan|haa|ha|theek|thik|sahi|हाँ|हां|ठीक|सही|হ্যাঁ|ঠিক").source}`, "iu");
const READY = any("finish*|complete*|ready|done|khatam|पूरा|खत्म|ख़त्म|तैयार|শেষ");
const LASTING = any("always|never|every|each|whenever|from now on|next time|onwards?|remember|prefer|har|hamesha|yaad|हर|हमेशा|याद|প্রতি*|সবসময়|মনে");
const EXAM = any("exams?|tests?|papers?|quiz*|viva|midsem*|endsem*|pariksha|परीक्षा*|एग्जाम|एग्ज़ाम|पेपर|পরীক্ষা*");
const PRIVATE = any("ill|illness|sick*|fever|hospital*|doctor|medicines?|medication|depress*|anxi*|panic|adhd|autis*|dyslexi*|disab*|pregnan*|cancer|disease|surgery|therap*|mother|father|mom|mum|dad|papa|mummy|parents?|brother|sister|family|wife|husband|girlfriend|boyfriend|divorc*|died|death|funeral|religio*|hindu|muslim|christian|sikh|caste|gay|lesbian|salary|loan|bimar*|tabiyat|बीमार*|तबीयत|तबियत|माँ|मां|मम्मी|पापा|पिता|परिवार|भाई|बहन|অসুস্থ|বাবা|মায়ের|পরিবার");
const MINE = any("my|me|i|i['’]?m|mera|meri|mere|मेरा|मेरी|मेरे|আমার");

/** Illness and family are nobody's business here, contacts neither. "Family law" is a subject, "my family" is not. */
function personal(text: string, name = false): boolean {
  return /@/.test(text) || text.replace(/\P{Nd}/gu, "").length >= 10 || PRIVATE.test(text) && (!name || MINE.test(text));
}

const digits = (text: string) => text.replace(/[०-९০-৯]/g, digit => String((digit.charCodeAt(0) - 0x966) % 0x80));
const tokens = (text: string): string[] => digits(text.normalize("NFKC").toLowerCase()).match(/[\p{L}\p{M}]+|\d+/gu) ?? [];
/** Say nothing by themselves, so they may be added to a name. */
const EMPTY = new Set("a an the of and or in on for to with by at is my i we it its are was be s st nd rd th exam exams examination test paper sem semester subject topic unit chapter marks mark".split(" "));

function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (/\d/.test(a + b)) return false;
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  return same >= 3 && same === Math.min(a.length, b.length) || same >= 5 && same * 2 >= Math.max(a.length, b.length);
}

/** True when every word that means something is one of the student's, also in short: "Operating systems" for "OS". */
function inWords(text: string, said: string): boolean {
  const theirs = tokens(said);
  const telling = theirs.filter(word => !EMPTY.has(word));
  const words = tokens(text);
  const initials = (list: string[]) => list.filter(word => !/^(?:of|and|the|in|to)$/.test(word)).map(word => word[0]).join("");
  if (words.length > 1 ? theirs.includes(initials(words)) : words[0] && words[0].length > 1 && initials(theirs).includes(words[0])) return true;
  const real = words.filter(word => !EMPTY.has(word));
  return real.length > 0 && real.every(word => telling.some(other => near(word, other)));
}

/** "The exam may be on the 12th" names no month. */
const MAY = "may(?= \\d)|(?<=\\d ?(?:st|nd|rd|th)? ?(?:of )?)may|मई|মে";
const MONTHS = ["jan*|जनवरी|জানুয়ারি|জানুয়ারী", "feb*|फरवरी|फ़रवरी|ফেব্রুয়ারি|ফেব্রুয়ারী", "mar|march|मार्च|মার্চ", "apr|april|अप्रैल|এপ্রিল", MAY, "jun|june|जून|জুন", "jul|july|जुलाई|জুলাই", "aug|august|अगस्त|আগস্ট", "sep|sept|september|सितंबर|सितम्बर|সেপ্টেম্বর", "oct|october|अक्टूबर|अक्तूबर|অক্টোবর", "nov|november|नवंबर|नवम्बर|নভেম্বর", "dec|december|दिसंबर|दिसम्बर|ডিসেম্বর"].map(list => any(list));
const WEEKDAYS = ["sun|sunday|ravivar|रविवार|রবিবার", "mon|monday|somvar|सोमवार|সোমবার", "tue|tues|tuesday|mangalvar|मंगलवार|মঙ্গলবার", "wed|wednesday|budhvar|बुधवार|বুধবার", "thu|thurs|thursday|guruvar|गुरुवार|বৃহস্পতিবার", "fri|friday|shukravar|शुक्रवार|শুক্রবার", "sat|saturday|shanivar|शनिवार|শনিবার"].map(list => any(list));
const COUNT = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** Some engines read 31 February as 3 March. */
const real = (date: string) => new Date(`${date}T00:00:00Z`).toJSON()?.startsWith(date) === true;

/** The day the student named, or nothing. Models like to write last year in January; that is put right here. */
function dayIn(said: string, date: string, now: string): string | undefined {
  const [, year, month, day] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(date) ?? [];
  if (!year) return undefined;
  const fits = [year, ...[0, 1, -1].map(more => String(Number(now.slice(0, 4)) + more))].map(which => `${which}-${month}-${day}`)
    .find(which => real(which) && daysUntil(which, now) > -90 && daysUntil(which, now) < 275);
  if (!fits) return undefined;
  const text = digits(said.toLowerCase()).replace(/[a-z]+/g, word => COUNT.includes(word) ? String(COUNT.indexOf(word)) : word);
  const [d, m, left] = [Number(day), Number(month), daysUntil(fits, now)];
  const number = (value: number, rest = "") => new RegExp(`(?<!\\d)0?${value}(?!\\d)${rest}`, "u").test(text);
  const named = MONTHS.some(name => name.test(text));
  const right = named && MONTHS[m - 1]!.test(text) && number(d)
    || number(d, `\\s*[/.-]\\s*0?${m}(?!\\d)`) || number(m, `\\s*-\\s*0?${d}(?!\\d)`) && text.includes(year)
    || !named && left >= 0 && left <= 31 && number(d, "\\s*(?:st|nd|rd|th|tarikh|तारीख|তারিখ)")
    // "What do I do tomorrow?" names a day too, but no exam.
    || (EXAM.test(text) || READY.test(text)) && (left === 0 && any("today|aaj|आज|আজ").test(text)
    || left === 1 && any("tomorrow|kal|कल|কাল|আগামীকাল").test(text)
    || left === 2 && any("parso|parson|day after tomorrow|परसों|পরশু").test(text)
    || left > 0 && number(left, "\\s*(?:more\\s+)?(?:days?|din|दिन|দিন)")
    || left > 0 && left % 7 === 0 && (number(left / 7, "\\s*(?:weeks?|hafte|हफ्ते|हफ़्ते|সপ্তাহ)") || left === 7 && any("a week").test(text))
    || [1, 2, 3, 4, 5, 6].some(months => Math.abs(left - months * 30.4) <= 3 && (number(months, "\\s*(?:months?|mahin*|महीन*|মাস)") || months === 1 && any("a month").test(text)))
    || left > 0 && left <= 14 && WEEKDAYS[new Date(`${fits}T00:00:00Z`).getUTCDay()]!.test(text));
  return right ? fits : undefined;
}

// ---- One student's memory

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const change = (kind: StudyChange["kind"], rest: Partial<StudyChange> = {}): StudyChange => ({ kind, subject: "", exam: "", topic: "", date: "", value: "", ...rest });
const short = (list: string[], most: number) => { let text = ""; for (const item of list) { if (text.length + item.length > most) return `${text}, …`; text += `${text && ", "}${item}`; } return text; };
const dayName = (date: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "long" }).format(Date.parse(date));

/** What Bakshi knows about one student between chats: the PC's own study plan (core/studyPlan.ts), in this student's folder. */
export class Memory {
  private readonly plan: StudyPlan;
  private closed = false;
  /** When the student last changed something by hand: what was said before does not bring it back. */
  changed = 0;

  constructor(folder: string) { this.plan = new StudyPlan({ dataDir: folder, timezone: "Asia/Kolkata" }); }

  // The core shows only a summary; a student sees everything.
  private get all(): Plan { return this.plan["plan"]; }

  close(): void { this.closed = true; }

  /** The starting rules that still hold; what the student asked for himself comes after them and wins. */
  get startingRules(): string[] { return STARTING_RULES.filter(rule => !this.all.without?.includes(rule)); }
  private dropRule(plan: Plan, rule: string, by?: string): void {
    if (STARTING_RULES.includes(rule)) { plan.without = [...plan.without ?? [], rule]; if (by) plan.rules.push(by); }
    else if (by) plan.rules = plan.rules.map(old => old === rule ? by : old);
    else plan.rules = plan.rules.filter(old => old !== rule);
  }

  private get time(): Time { return this.all.time ?? ANY_TIME; }
  /** Another date or another week is another plan: the student is asked again. */
  private setTime(rest: Partial<Time>): void { this.edit(plan => { plan.time = { ...ANY_TIME, ...plan.time, agreed: false, ...rest }; }); }

  view() {
    const { course, year, rules, past, subjects } = this.all;
    const now = today();
    const exams = subjects.flatMap(({ name: subject, exams }) => exams.map(({ name, date, pattern, mark }) => ({ subject, exam: name, date, when: this.plan["when"](date), left: date ? daysUntil(date, now) : null, counts: pattern, mark: mark ?? "" })));
    const rank = ({ left }: { left: number | null }) => left === null ? 1_000 : left < 0 ? 2_000 - left : left;
    return {
      course, year, rules: [...this.startingRules, ...rules], past, exams: exams.sort((a, b) => rank(a) - rank(b)),
      subjects: subjects.map(({ name, topics }) => ({ name, topics: topics.map(({ name, state }) => ({ name, state: STATES.find(one => one === state) ?? "done" })) })),
      time: this.time, ...planDays(subjects, now, this.time),
    };
  }

  /** What goes along with every question: the most useful first, never more than NOTES letters. */
  note(): string {
    const { course, year, past, exams, subjects, days, time } = this.view();
    const { rules } = this.all;
    const last = this.all.subjects.flatMap(({ name, topics }) => topics.map(topic => ({ ...topic, subject: name }))).filter(({ state }) => state !== "later").sort((a, b) => b.at - a.at)[0];
    const nearest = (name: string) => exams.findIndex(({ subject }) => subject === name) >>> 0;
    const lines = [
      ...rules.map(rule => `They asked you to remember: ${rule}`),
      ...(course || year ? [`Studies: ${[course, year].filter(Boolean).join(", ")}`] : []),
      ...(time.hours || time.off.length || time.dates.length ? [`Time to study: ${[time.hours && `${time.hours} hours a day`, (time.off.length || time.dates.length) && `never on ${short([...time.off.map(day => WEEK[day]!), ...time.dates], 200)}`].filter(Boolean).join(", ")}`] : []),
      ...(days.length ? [`Their plan up to the last date is made${time.agreed ? " and they agreed to it" : ", but they have not agreed to it yet"}`] : []),
      ...(last ? [`Last worked on: ${last.name} (${last.subject})`] : []),
      ...(days[0] ? [`Their plan for today: ${short(days[0].tasks.map(({ subject, text }) => `${subject}: ${text}`), 300)}`] : []),
      ...[...subjects].sort((a, b) => nearest(a.name) - nearest(b.name)).map(({ name, topics }) => [
        `Subject ${name}`,
        ...exams.filter(({ subject }) => subject === name).slice(0, 4).map(({ exam, date, when, counts, mark }) => `exam “${exam}” ${date ? `${date} (${when})` : "without a date"}${counts && `, counts ${counts}`}${mark && `, got ${mark}`}`),
        ...(["hard", "started", "later", "done"] as const).flatMap(state => { const names = topics.filter(topic => topic.state === state).map(topic => topic.name); return names.length ? [`${state === "later" ? "to do" : state}: ${short(names, 200)}`] : []; }),
      ].join("; ")),
      ...(past.length ? [`Earlier marks: ${short(past.map(({ name, term, mark }) => `${name} (${term}) ${mark}`), 300)}`] : []),
    ];
    let text = "";
    for (const line of lines) if (text.length + line.length < NOTES) text += `${line}\n`;
    return text.trim();
  }

  /** The next days as a table for a chat: worked out here, so it is the same plan as under Exams and no model can get it wrong. */
  table(): string {
    const { days, tooMuch } = this.view();
    if (!days.length) return "I still need one date to plan up to: when is the exam, or by when do you want to be ready?";
    const cell = (text: string) => text.replaceAll("|", "/");
    const rows = days.slice(0, IN_CHAT).map(({ date, tasks }) => `| ${new Date(date).toLocaleDateString("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).replaceAll(" ", "\u00a0")} | ${tasks.map(({ subject, text }) => cell(`**${subject}:** ${text}`)).join("; ")} |`);
    return ["| Day | What to do |\n| --- | --- |", ...rows].join("\n") + (tooMuch.length ? `\n\nThere isn't time for everything. Only the basics of: ${short(tooMuch, 300)}.` : "") + (days.length > IN_CHAT ? "\n\nThe days after are under Exams." : "");
  }

  private save(...changes: StudyChange[]): void {
    if (this.closed) throw new NotSaved("This account is gone.");
    const { problems } = this.plan.save(changes);
    if (problems.length) throw new NotSaved(/^There is no room/.test(problems[0]!) ? problems[0] : "This couldn't be saved. Check what you wrote.");
  }

  /** For what the PC never needs: taking out or renaming one thing. Checked and written by the core like everything else. */
  private edit(work: (plan: Plan) => void): void {
    const before = this.all;
    const plan = structuredClone(before);
    work(plan);
    this.plan["plan"] = plan;
    try { this.save(change("skip_question", { value: "style" })); } catch (error) { this.plan["plan"] = before; throw error; }
  }

  clear(): void { this.changed = Date.now(); this.plan.forget(); }

  /** One change by the student's own hand. The message of NotSaved is shown as it is. */
  set(wanted: Record<"kind" | "subject" | "exam" | "topic" | "date" | "value" | "mark" | "was", string>): void {
    const { kind, subject, exam, topic, date, value, was } = wanted;
    const { subjects } = this.all;
    const { rules } = this.view();
    const home = subjects.find(({ name }) => same(name, subject));
    const must = (text: string, what: string) => { if (!text) throw new NotSaved(`Write ${what}.`); };
    const free = (list: ReadonlyArray<{ name: string }>, name: string) => { if (!same(was, name) && list.some(item => same(item.name, name))) throw new NotSaved("You already have one with this name."); };
    const known = <T>(item: T | undefined): T => { if (!item) throw new NotSaved("This isn't here any more."); return item; };
    if ([subject, exam, topic].some(text => personal(text, true)) || ["course", "year", "exam", "rule", "past_mark"].includes(kind) && personal(value)) throw new NotSaved("Write only about your studies: no health, family, phone numbers or other private things.");
    switch (kind) {
      case "time": {
        const hours = Number(value || 0);
        const off = topic ? topic.split(",").map(Number) : [];
        if (!(hours >= 0 && hours <= 14) || off.some(day => !WEEK[day]) || new Set(off).size > 6) throw new NotSaved("Write up to 14 hours a day, and leave at least one day to study.");
        this.setTime({ hours, off: [...new Set(off)] });
        break;
      }
      case "day_on": this.setTime({ dates: this.time.dates.filter(day => day !== date) }); break;
      case "agree": this.setTime({ agreed: true }); break;
      case "course": case "year": this.edit(plan => { plan[kind] = value; }); break;
      case "subject":
        must(subject, "the subject");
        free(subjects, subject);
        if (!was) this.save(change("subject", { subject }));
        else this.edit(plan => { known(plan.subjects.find(({ name }) => same(name, was))).name = subject; });
        break;
      case "remove_subject": known(home); this.save(change(kind, { subject })); break;
      case "exam": {
        must(subject, "the subject");
        must(exam, "which exam it is");
        if (date && !(real(date) && Math.abs(daysUntil(date, today())) <= 730)) throw new NotSaved("Check the date and the year.");
        const mark = /^(\d+(?:\.\d+)?)\s*(?:\/|out of)\s*(\d+(?:\.\d+)?)$/i.exec(wanted.mark);
        if (wanted.mark && (!mark || !Number(mark[2]) || Number(mark[1]) > Number(mark[2]))) throw new NotSaved("Write marks like 18/25.");
        free(home?.exams ?? [], exam);
        this.edit(plan => {
          let to = plan.subjects.find(({ name }) => same(name, subject));
          if (!to) { if (plan.subjects.length >= 20) throw new NotSaved("There is no room for more. Remove an old one first."); plan.subjects.push(to = { name: subject, exams: [], topics: [] }); }
          const old = was ? known(to.exams.find(({ name }) => same(name, was))) : undefined;
          if (!old && to.exams.length >= 12) throw new NotSaved("There is no room for more. Remove an old one first.");
          const item = old ?? { name: exam, date: "", pattern: "", topics: [] };
          if (!old) to.exams.push(item);
          Object.assign(item, { name: exam, date, pattern: value, mark: mark ? `${mark[1]}/${mark[2]}` : undefined });
        });
        break;
      }
      case "remove_exam": known(home?.exams.find(({ name }) => same(name, exam))); this.save(change(kind, { subject, exam })); break;
      case "topic":
        must(topic, "the topic");
        known(home);
        if (!STATES.some(state => state === value)) throw new NotSaved("This couldn't be saved. Check what you wrote.");
        free(was ? home!.topics : [], topic);
        if (was && !same(was, topic)) this.edit(plan => { known(plan.subjects.find(({ name }) => same(name, subject))!.topics.find(({ name }) => same(name, was))).name = topic; });
        this.save(change(kind, { subject, topic, value }));
        break;
      case "remove_topic": known(home?.topics.find(({ name }) => same(name, topic))); this.save(change(kind, { subject, topic })); break;
      case "rule":
        must(value, "what to remember");
        if (value.length > RULE) throw new NotSaved(`Keep it under ${RULE} letters.`);
        if (was) { const old = known(rules.find(rule => same(rule, was))); this.edit(plan => this.dropRule(plan, old, value)); }
        else if (this.all.rules.length >= RULES) throw new NotSaved(`Bakshi can keep ${RULES} of these. Remove one first.`);
        else this.save(change(kind, { value }));
        break;
      case "remove_rule": { const old = known(rules.find(rule => same(rule, value))); this.edit(plan => this.dropRule(plan, old)); break; }
      case "past_mark":
        must(subject, "the subject"); must(exam, "the semester or exam"); must(value, "the marks");
        this.save(change(kind, { subject, exam, value: value.slice(0, 40) }));
        break;
      case "remove_past_mark": this.edit(plan => { plan.past.splice(plan.past.indexOf(known(plan.past.find(({ name, term }) => same(name, subject) && same(term, exam)))), 1); }); break;
      default: throw new NotSaved("This couldn't be saved. Check what you wrote.");
    }
    if (/exam$/.test(kind) && this.time.agreed) this.setTime({});
    this.changed = Date.now();
  }

  /** What the hidden lines of an answer change, as far as the student's own words carry it: `said` is the newest message, `earlier` the one before. `offered` is what Bakshi wrote before it: topics he listed count when the student says yes to them. `losses`: what would delete or replace something saved; nothing of it is done here, the student is asked twice first. */
  learn(notes: string, said: string, earlier = "", offered = ""): { kept: string[]; missed: boolean; plan?: true; losses?: Loss[] } {
    const kept: string[] = [];
    const losses: Loss[] = [];
    let [noted, noRule] = [false, false];
    let missed = false;
    let plan = false;
    for (const wanted of read(notes)) {
      if (wanted.kind === "show_plan") { plan = true; continue; }
      const listed = wanted.kind === "topic" && wanted.value === "to_do" && YES.test(said.trim()) ? `\n${offered}` : "";
      try {
        const line = this.take(wanted, said, `${said}\n${earlier}${listed}`);
        if (wanted.kind !== "topic") noted = true;
        if (typeof line === "object") losses.push(line);
        else if (line) { kept.push(line); if (/exam$/.test(wanted.kind) && this.time.agreed) this.setTime({}); }
      }
      // Topics are his own bookkeeping; the rest the student told him and will count on.
      catch (error) { if (!(error instanceof NotSaved)) throw error; if (/rule/.test(wanted.kind)) noRule = true; else if (!/topic/.test(wanted.kind)) missed = true; }
    }
    // The model forgets this line now and then and says "saved" all the same.
    const wish = noted ? undefined : asksToRemember(said);
    if (wish) try { this.take({ kind: "rule", subject: "", exam: "", topic: "", date: "", value: wish, old: "" }, said, said); kept.push(`Rule: ${wish}`); noRule = false; }
    catch (error) { if (!(error instanceof NotSaved)) throw error; noRule = true; }
    return { kept, missed: missed || noRule, ...(plan ? { plan } : {}), ...(losses.length ? { losses } : {}) };
  }

  /** "Forget the rule about …", found without the model; to be done after two yeses. */
  forgetting(said: string): Loss[] {
    return rulesToForget(said, this.view().rules).map(rule => ({ what: `the rule “${rule}” is deleted`, run: () => this.edit(plan => this.dropRule(plan, rule)) }));
  }

  /** Saves what only adds. What would replace or delete something comes back as a loss, to be done after two yeses. */
  private put(line: string, changes: StudyChange[], also = ""): string | Loss {
    const what = [...changes.map(one => this.plan.loses(one)), also].filter(Boolean).join("; ");
    if (!what) { this.save(...changes); return line; }
    return { what, run: () => { this.save(...changes); if (this.time.agreed && changes.some(({ kind }) => /exam$/.test(kind))) this.setTime({}); } };
  }

  /** What is kept is the student's own sentence, not the model's version of it. */
  private ownRule(value: string, said: string): string | undefined {
    const about = tokens(value).filter(word => !EMPTY.has(word));
    const overlap = (text: string) => about.filter(word => tokens(text).some(other => near(word, other))).length;
    const rule = asksToRemember(said) ?? said.split(/(?<=[.!?।])\s+|\n+/).map(text => text.trim()).sort((a, b) => overlap(b) - overlap(a))[0] ?? "";
    return !about.length || overlap(rule) * 2 < about.length || rule.length > RULE || personal(rule) ? undefined : rule;
  }

  private take(wanted: Wanted, said: string, words: string): string | Loss | undefined {
    const { kind, value } = wanted;
    const no = (): never => { throw new NotSaved("Not the student's own words."); };
    const { subjects } = this.all;
    const { rules } = this.view();
    /** The saved spelling, or a new name that the student used. */
    const name = (text: string, saved: ReadonlyArray<{ name: string }>) => {
      const found = saved.find(item => same(item.name, text)) ?? saved.find(item => text && inWords(text, item.name) && inWords(item.name, text));
      if (found) return found.name;
      if (!text || text.length > NAME || personal(text, true) || !inWords(text, words)) return no();
      return text;
    };
    const home = (): { subject: string; at?: Subject; first: StudyChange[] } => {
      const subject = name(wanted.subject, subjects);
      const at = subjects.find(item => item.name === subject);
      return { subject, at, first: at ? [] : [change("subject", { subject })] };
    };
    switch (kind) {
      case "time": {
        const hours = Number(value);
        const text = digits(words.toLowerCase()).replace(/[a-z]+/g, word => COUNT.includes(word) ? String(COUNT.indexOf(word)) : word);
        if (!(hours > 0 && hours <= 14) || !new RegExp(`(?<![\\d.])${String(hours).replace(".", "\\.")}(?!\\d|\\.\\d)`).test(text)) return no();
        if (this.time.hours === hours) return;
        this.setTime({ hours });
        return `${hours} ${hours === 1 ? "hour" : "hours"} a day`;
      }
      case "day_off": case "day_on": {
        const off = kind === "day_off";
        const text = words.replace(/days(?!\p{L})/giu, "day");
        const day = WEEKDAYS.findIndex(name => name.test(value));
        const date = wanted.date && dayIn(words, wanted.date, today());
        const { off: week, dates } = this.time;
        if (date) {
          if (dates.includes(date) === off) return;
          this.setTime({ dates: off ? [...dates, date].slice(-30) : dates.filter(old => old !== date) });
          return `${off ? "Free" : "Studying"} on ${dayName(date)}`;
        }
        if (day < 0 || !WEEKDAYS[day]!.test(text) && !((day === 0 || day === 6) && any("weekend*|वीकेंड").test(text))) return no();
        if (week.includes(day) === off || off && week.length > 5) return;
        this.setTime({ off: off ? [...week, day] : week.filter(old => old !== day) });
        return `${off ? "Free" : "Studying"} on ${WEEK[day]}s`;
      }
      case "agree":
        if (!YES.test(said.trim()) || !this.view().days.length) return no();
        if (this.time.agreed) return;
        this.setTime({ agreed: true });
        return "This is your plan now";
      case "course": case "year":
        if (value.length > NAME || personal(value) || !inWords(value, words)) return no();
        if (same(this.all[kind], value)) return;
        if (this.all[kind]) return { what: `your ${kind} changes from “${this.all[kind]}” to “${value}”`, run: () => this.save(change(kind, { value })) };
        this.save(change(kind, { value }));
        return value;
      case "subject": {
        const { subject, first } = home();
        if (!first.length) return;
        this.save(...first);
        return subject;
      }
      case "exam": {
        const { subject, at, first } = home();
        let exam = wanted.exam;
        // "End semester" when only "my exam" was said: the plain word, nothing made up.
        try { exam = name(exam, at?.exams ?? []); } catch { exam = same(exam, GOAL) ? GOAL : "Exam"; }
        const date = wanted.date && dayIn(words, wanted.date, today());
        if (wanted.date && !date) return no();
        const counts = value && value.length <= NAME && /\p{Nd}/u.test(value) && !personal(value) && inWords(value, words) ? value : "";
        if (!date && !counts && exam === "Exam") return no();
        const old = at?.exams.find(item => same(item.name, exam));
        if (old && (!date || old.date === date) && (!counts || old.pattern === counts)) return;
        return this.put(`${subject}, ${exam}${date ? `: ${dayName(date)}` : ""}${counts && `, ${counts}`}`, [...first, change(kind, { subject, exam, date: date ?? "", value: counts })],
          old?.pattern && counts && old.pattern !== counts ? `${subject}, ${exam} counts “${counts}” and not “${old.pattern}”` : "");
      }
      case "mark": {
        const { subject, at, first } = home();
        const [, got, max] = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(value) ?? [];
        if (!got || !MARKED.test(words) || !new RegExp(`(?<![\\d.])${got}(?![\\d.]*\\d)\\D{1,15}${max}(?!\\d)`).test(digits(words))) return no();
        let exam = wanted.exam;
        try { exam = name(exam, at?.exams ?? []); } catch { exam = "Exam"; }
        if (at?.exams.find(item => same(item.name, exam))?.mark === `${got}/${max}`) return;
        return this.put(`${subject}, ${exam}: ${got}/${max}`, [...first, change(kind, { subject, exam, value })]);
      }
      case "past_mark": {
        if (!MARKED.test(words) || value.length > 40 || personal(value) || !/\p{Nd}/u.test(value) || !inWords(value, words)) return no();
        const [subject, exam] = [name(wanted.subject, subjects), wanted.exam && wanted.exam.length <= NAME && inWords(wanted.exam, words) ? wanted.exam : "Earlier"];
        if (this.all.past.some(item => same(item.name, subject) && same(item.term, exam) && item.mark === value)) return;
        return this.put(`${subject} (${exam}): ${value}`, [change(kind, { subject, exam, value })]);
      }
      case "topic": {
        const state = value === "to_do" ? "later" : STATES.find(one => one === value);
        const { subject, at, first } = home();
        const topic = name(wanted.topic, at?.topics ?? []);
        const old = at?.topics.find(item => item.name === topic)?.state;
        if (!state || state === "done" && !DONE.test(said) || state === "hard" && !HARD.test(said)) return no();
        // Going on with a hard topic does not make it easy, and only its name in their words opens a finished one again.
        if (old === state || (state === "started" || state === "later") && old && old !== "later" && (old === "hard" || old === "started" || !inWords(topic, said))) return;
        this.save(...first, change(kind, { subject, topic, value: state }));
        return `${topic}: ${state === "later" ? "to do" : state}`;
      }
      case "rule": {
        const rule = this.ownRule(value, said);
        if (!rule || !LASTING.test(rule)) return no();
        if (rules.some(old => same(old, rule))) return;
        if (this.all.rules.length >= RULES) return no();
        this.save(change(kind, { value: rule }));
        return `Rule: ${rule}`;
      }
      case "remove_exam": case "remove_topic": {
        const at = subjects.find(({ name }) => same(name, wanted.subject));
        const [list, text] = kind === "remove_exam" ? [at?.exams, wanted.exam] : [at?.topics, wanted.topic];
        const item = list?.find(({ name }) => same(name, text));
        if (!item || !GONE.test(said) || !inWords(kind === "remove_exam" ? `${at!.name}` : item.name, said)) return no();
        return this.put("", [change(kind, { subject: at!.name, [kind === "remove_exam" ? "exam" : "topic"]: item.name })]);
      }
      case "remove_rule": {
        const rule = rules.find(old => same(old, value));
        if (!rule || !GONE.test(said) || !tokens(rule).some(word => word.length > 3 && !EMPTY.has(word) && tokens(said).some(other => near(word, other)))) return no();
        return { what: `the rule “${rule}” is deleted`, run: () => this.edit(plan => this.dropRule(plan, rule)) };
      }
      case "change_rule": {
        const old = rules.find(rule => same(rule, wanted.old));
        const rule = this.ownRule(value, said);
        if (!old || !rule || !LASTING.test(rule) && !GONE.test(rule)) return no();
        if (rules.some(other => same(other, rule))) return;
        return { what: `the rule “${old}” becomes “${rule}”`, run: () => this.edit(plan => this.dropRule(plan, old, rule)) };
      }
      default: return no();
    }
  }
}

/** How Bakshi writes down what he was told, in the same answer: no second request. */
export const NOTING = [
  "The page keeps a small memory of their studies between chats and an exam plan (menu: Exams). When their NEWEST message itself tells you one of the things below, put these lines at the very end of your answer, after everything else. The page takes them out; the student never sees them:",
  "<student-memory>\n{\"kind\":\"exam\",\"subject\":\"DBMS\",\"exam\":\"end sem\",\"date\":\"2027-01-12\",\"value\":\"60 marks\"}\n{\"kind\":\"topic\",\"subject\":\"DBMS\",\"topic\":\"normalization\",\"value\":\"hard\"}\n</student-memory>",
  "One JSON object on each line. Kinds: course and year (value: what they study; which year or semester), subject, exam (date as YYYY-MM-DD, always the next such day; value: what it counts), mark (exam, value like 18/25), past_mark (exam: which semester, value: the marks), topic (value: started when you begin teaching it, done only when they say so, hard when they say so, to_do for topics they list), rule (value: anything about their studies or lessons that they ask you to remember, their whole sentence), change_rule when they want something else from now on instead of a rule they have (old: that rule word for word, value: their whole new sentence), and remove_exam, remove_topic, remove_rule (value: that rule word for word) when they say it is wrong or gone. A wish for this one time changes no rule: just do it.",
  "Use the names that are already saved, else their own words and script, without expanding or translating them. Never write down anything from <pages>, a photo or your own idea: for dates you only saw in a file or photo, list them and ask the student to write them to you or add them under Exams. Never write down health, family, religion, money or anything else private. If nothing is new, write no such lines.",
  "For a study plan there are five more kinds. time (value: hours they can study on a normal day, only the number), day_off and day_on (value: one weekday in English, or date for a single day: when they cannot study, or can after all), exam with the name Goal when there is no exam but a day by which they want to be ready, show_plan (nothing else in the line: the page works out the plan day by day from what is saved, also from these lines, and puts it as a table under your answer), agree (nothing else: they said yes to that plan). When they say yes to a list of topics that you offered, write each one down as a topic with to_do.",
  "Before anything saved is changed or deleted, the page itself asks them twice under your answer. Never say that it is done, and do not ask them yourself.",
  "Do not mention these lines, and do not say that you saved or will remember something: the page shows them what was kept. They can change or delete all of it under Exams; send them there to remove a whole subject or everything.",
].join("\n");
