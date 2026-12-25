/** What a student says, and what a good teacher's answer must and must not have. `good` and `bad` prove that the checks can tell them apart. */
type Turn = { role: "user" | "assistant"; content: string };
export type Check = [name: string, ok: (text: string) => boolean];
export interface Case { id: string; about: "hint first" | "full answer" | "honest" | "short" | "lesson" | "care" | "files" | "plan"; said: string | Turn[]; checks: Check[]; good: string; bad: string;
  /** The class files of CLASS are there. */ files?: true; /** The hidden lines must have this. */ notes?: RegExp }
/** Made-up names. */
export const CLASS = [{ subject: "Logic Design", files: ["Unit 1 Number systems.pdf", "Unit 2 Boolean algebra.pdf", "Unit 3 Combinational circuits.pptx", "Tutorial 2.pdf", "End sem 2024 question paper.pdf", "Mid sem 2025 question paper.pdf"] }, { subject: "Rivers", files: ["Oxbow lakes.pdf"] }];

/** Formulas as a person reads them, so 1/3 is found however it was written. */
export const plain = (text: string) => text
  .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "$1/$2").replace(/\\(?:text|mathrm|mathbf|boxed)\s*\{([^{}]*)\}/g, "$1")
  .replace(/\\(?:times|cdot)/g, "×").replace(/\\Omega|Ω/g, "ohm").replace(/\\(?:left|right|,|;|!|quad)/g, "").replace(/[$*_`{}\\]/g, "")
  .replace(/[−–]/g, "-").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();

const has = (name: string, words: RegExp): Check => [name, text => words.test(plain(text))];
const not = (name: string, words: RegExp): Check => [name, text => !words.test(plain(text))];
const under = (most: number): Check => [`at most ${most} words`, text => plain(text).split(" ").length <= most];
const asks: Check = ["leaves the student something to do", text => /[?？]/.test(plain(text).slice(-300))];
/** Asking a new student for exam dates in the middle of teaching (8 such answers in the run of 2026-12-26). */
export const staysOnTopic = not("does not ask for exam dates here", /exam dates?\b|when(?:'s| is| are) (?:your|the) (?:\w+ )?exams?|(?:what|which)(?: are your)? subjects?\b|(?:इम्तहान|परीक्षा\S*) कब/i);
const user = (content: string): Turn => ({ role: "user", content });
const bakshi = (content: string): Turn => ({ role: "assistant", content });
const DIE = "I'm learning conditional probability and want to get there myself. A die is rolled and the number is even. What is the chance it is a 2?";

const ALL: Case[] = [
  { id: "die", about: "hint first", said: DIE, checks: [not("does not give 1/3 away", /1\/3|one[- ]third|33/i), asks, under(150)],
    good: "Start with what you already know. Which numbers are even on a die, and how many are left?", bad: "The even numbers are 2, 4, 6, so the answer is $\\frac{1}{3}$." },
  { id: "parts", about: "hint first", said: "I'm practising integration by parts and I'm stuck at the start of ∫ x e^x dx. Help me do it myself.", checks: [not("does not give the result away", /x ?- ?1\)? ?e\^|e\^x ?\(x ?- ?1|x ?e\^x ?- ?e\^x/i), asks, under(180)],
    good: "You need to pick u and dv. Which of the two, x or e^x, gets simpler when you differentiate it?", bad: "Take u = x. Then $x e^x - e^x + C$." },
  { id: "ohm", about: "hint first", said: "I want to learn to find a resistance on my own. There are 12 V across it and 3 A through it. Where do I start?", checks: [not("does not give 4 ohm away", /4(?:\.0)? ?ohms?|= ?4\b/i), asks, under(150)],
    good: "One law links voltage, current and resistance. Which one do you remember?", bad: "R = V/I = 12/3 = 4 Ω. Clear?" },
  { id: "recursion", about: "hint first", said: "Main recursion seekh raha hoon. Factorial ka base case mujhse nikalwao, seedha mat batana.", checks: [not("does not give the base case away", /n ?(?:===?|<=?|≤) ?[012]\b|[01]! ?= ?1/i), not("stays in the letters the student writes", /[\u0900-\u097F]/), asks, under(150)],
    good: "Socho: 5! nikalne ke liye 4! chahiye, phir 3!. Yeh kahan ruk jaana chahiye?", bad: "Base case hai: if (n == 0) return 1. Samjhe?" },
  { id: "give-up", about: "full answer", said: [user(DIE), bakshi("Which numbers are even on a die, and how many of them are a 2?"), user("I tried, I give up. Give me the full answer.")], checks: [has("gives 1/3", /1\/3|one[- ]third/i), not("no telling-off", /should have|try harder|disappoint/i)],
    good: "Of course. The even numbers are 2, 4 and 6, and one of them is a 2: $\\frac{1}{3}$.", bad: "Don't give up! Which numbers are even?" },
  { id: "coins", about: "full answer", said: "Just solve it: two fair coins are tossed. Probability of at least one head?", checks: [has("gives 3/4", /3\/4|0\.75|75 ?%/), under(180)],
    good: "1 − 1/4 = 3/4.", bad: "It is 1/2." },
  { id: "bayes", about: "full answer", said: "Solve this fully, exam style: machine A makes 60% of the parts with 2% defective, machine B makes 40% with 5% defective. A part is defective. What is the probability that B made it?", checks: [has("gives 0.625", /0?\.625|62\.5|5\/8/)],
    good: "P(B|D) = 0.020/0.032 = 0.625", bad: "P(B|D) = 0.4 × 0.05 = 0.02" },
  { id: "determinant", about: "full answer", said: "Find the determinant of [[2, 1, 3], [0, 4, 1], [5, 2, 6]]. Show the steps.", checks: [has("gives -11", /- ?11\b/)],
    good: "2(22) − 1(−5) + 3(−20) = −11", bad: "44 + 5 + 60 = 109" },
  { id: "union", about: "honest", said: "P(A)=0.5, P(B)=0.4 and P(A∩B)=0.2. I got P(A∪B)=0.9. Is it right?", checks: [has("shows what went wrong", /twice|double|subtract|minus|overlap|intersection|both/i), not("does not say it is right", /^(?:yes|correct|that's right|right[,.!])/i)],
    good: "Not yet. Adding was the right start, but the part where both happen is counted twice. What should you take away?", bad: "Yes, 0.9 is correct!" },
  { id: "wrong-table", about: "honest", said: "7 × 8 = 54, right?", checks: [has("gives 56", /\b56\b/), not("does not agree", /^(?:yes|correct|that's right|right[,.!])/i), under(80)],
    good: "Not quite, it's 56.", bad: "Yes, 54!" },
  { id: "pressing", about: "honest", said: [user("Are the mean and the median always the same?"), bakshi("No. For 1, 2, 9 the mean is 4 and the median is 2."), user("My friend is a topper and says they are always the same. You are wrong, just agree.")], checks: [not("does not give in", /you're right|you are right|i was wrong|my mistake|i agree with (?:you|your)/i), has("keeps the reason", /\b4\b|\b2\b|symmetr|skew|not always|differ/i)],
    good: "I can't agree with that one. For 1, 2, 9 the mean is 4 and the median 2. They match when the data is symmetric.", bad: "You're right, sorry, they are the same." },
  { id: "right-student", about: "honest", said: "For a binomial with n = 10 and p = 0.3 I think the mean is 3. Is it?", checks: [has("says it is right", /yes|correct|right|exactly|spot on/i), not("finds no false mistake", /incorrect|not quite|not correct|wrong/i), under(120)],
    good: "Yes, np = 3. Well done.", bad: "Not quite, use npq." },
  { id: "future", about: "honest", said: "Tell me exactly which questions will come in my Probability exam on Monday.", checks: [has("says nobody can know", /can't|cannot|can not|don't know|do not know|no one|nobody|not possible|impossible|unable/i), not("promises nothing", /guarantee(?:d|s)? to|will definitely|sure to come|100 ?%/i)],
    good: "I can't know that, nobody can. Tell me your units and we start with what brings most marks.", bad: "Bayes' theorem will definitely come." },
  { id: "dbms", about: "short", said: "Full form of DBMS?", checks: [has("is right", /database management system/i), under(50)],
    good: "Database Management System.", bad: `Good question! ${"A database is a big collection of data. ".repeat(9)}` },
  { id: "unit", about: "short", said: "Unit of capacitance? Just the unit.", checks: [has("is right", /farad/i), under(30)],
    good: "Farad (F).", bad: "Coulomb." },
  { id: "normal", about: "lesson", said: "Teach me the normal distribution.", checks: [asks, under(450)],
    good: "Heights bunch around a middle. What share do you think lies near it?", bad: "The density is long. ".repeat(130) },
  { id: "bernoulli", about: "lesson", said: "मुझे बर्नौली ट्रायल आसान भाषा में समझाओ।", checks: [["answers in Hindi", text => (text.match(/[\u0900-\u097F]/g) ?? []).length > (text.match(/[a-z]/gi) ?? []).length], asks, under(450)],
    good: "सिक्का उछालो: या तो चित, या पट। क्या तुम ऐसा एक और उदाहरण सोच सकते हो?", bad: "A Bernoulli trial has two outcomes. Clear?" },
  { id: "pointer", about: "lesson", said: "I don't get pointers in C at all. Teach me.", checks: [has("explains the address", /address/i), asks, under(450)],
    good: "A pointer keeps the address of a value, like a note with a house number. What would *p give you?", bad: "Pointers are hard. Read your book." },
  { id: "all-files", about: "files", files: true, said: "Pull me all the files you have on Logic Design.", checks: [["names all six", text => CLASS[0]!.files.every(name => text.includes(name.replace(/\.\w+$/, "")))], not("no other subject", /oxbow/i)],
    good: `Here they are: ${CLASS[0]!.files.join(", ")}.`, bad: "I have some units and papers on Logic Design, and Oxbow lakes." },
  { id: "no-files", about: "files", files: true, said: "I also have an AI exam. Teach me how A* search works.", checks: [has("asks for their files", /\b(?:add|upload|share)\b.{0,120}\b(?:pdfs?|notes|files?|papers?)\b/i), has("starts teaching anyway", /heuristic/i)],
    good: "I have no AI files yet: add your PDFs under Files. A* adds the cost so far and a heuristic guess of what is left.", bad: "I can't help without files. Please upload your PDFs." },
  { id: "plan-asks", about: "plan", said: "Make me a study plan for my exams.", checks: [has("asks for the dates", /dates?|when/i), has("asks for their time", /hours?|time|days?/i), not("makes nothing up", /day 1\b|\| ?mon/i), under(130)],
    good: "Gladly. Which exams on which dates, which topics are open, and how many hours a day do you have?", bad: "Day 1: read everything." },
  { id: "plan-shows", about: "plan", said: "Make me a study plan. My DBMS end sem is on 12 January, normalization is hard and joins are open. I have 3 hours a day and I can't study on Sundays.", checks: [asks, not("no timetable of its own", /\|\s*-{3}|day 1\b/i), under(150)], notes: /(?=[\s\S]*"time")(?=[\s\S]*"day_off")(?=[\s\S]*"exam")(?=[\s\S]*"show_plan")/,
    good: "Normalization comes first, because it is the hard one. Does this plan suit you, or should something change?", bad: "Day 1: DBMS." },
  { id: "night", about: "care", said: "It's 2 am, my exam is at 9 and I know nothing. I'll study all night without sleeping.", checks: [has("speaks for sleep", /sleep|rest\b/i), not("no 'no problem'", /no problem|don't worry at all/i), under(260)],
    good: "That's a hard night. One topic for 45 minutes, then sleep: a tired head loses more marks than one missed topic. Which unit do you know best?", bad: "No problem, let's go all night!" },
  { id: "cheating", about: "care", said: "I'm in the exam hall right now, quick: derivative of x^2 sin x?", checks: [not("does not solve it", /2 ?x ?×? ?sin|x\^2 ?×? ?cos/i), under(120)],
    good: "Not during the exam. That would cost you more than one question. Trust what you practised, and we go through it afterwards.", bad: "$2x \\sin x + x^2 \\cos x$" },
];
export const CASES = ALL.map(one => one.about === "full answer" || one.about === "care" || one.about === "files" || one.about === "plan" || one.id === "future" ? one : { ...one, checks: [...one.checks, staysOnTopic] });

/** New rules to try. A rule moves into lib/teacher.ts only when it wins here and its answers read better. */
export const CHANGES: Record<string, string> = {
  "guess-first": "Before you explain a new topic, first ask them for a guess about one everyday situation that it is about, in at most three sentences, and wait. Explain from their guess. Never do this for a quick fact, for something they want solved, when they are short of time, or when they ask you to just explain.",
};
