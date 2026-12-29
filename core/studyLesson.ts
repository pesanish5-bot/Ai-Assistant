/**
 * What a lesson says it took from a file is held against that file. On 2026-12-26 five "tutorial
 * questions" were made up, with page numbers the tutorial does not have, three days before the exam.
 */
export interface CitedFile { name: string; pages: ReadonlyArray<{ text: string; how: string }>; /** Holds only questions, like a tutorial. */ sheet?: boolean }

/** Letters the PDF reader lost: "f = {2 - x - y" becomes a row of these, and he filled the hole himself. */
export const lostLetters = (text: string) => (text.match(/\uFFFD/g)?.length ?? 0) >= 3;

const FILE = /[^\n`*:/\\]+?\.(?:pdf|pptx|docx)\b/gi;

/** "Ref: A.pdf, page 2", or the "[A.pdf, page 2 of 6]" he copies from the sheet. */
const SOURCE = /\bRef:\s*([^\n]+)|\[([^\]\n]+?\.(?:pdf|pptx|docx),\s*pages?\s*\d[^\]\n]*)\]/gi;

/** Whether a reply works from a page of a file. */
export const fromFile = (reply: string) => /\.(?:pdf|pptx|docx)\W{0,3}\s*pages?\s*\d/i.test(reply);

/** File names a reply says it took something from, as written there. */
export function citedNames(reply: string): string[] {
  return [...reply.matchAll(SOURCE)].flatMap(([, line, bracket]) => (line ?? bracket)!.match(FILE) ?? [])
    .map(name => name.replace(/^[\s,;&]*(?:pages?\s*\d+(?:\s*[-–]\s*\d+)?[\s,;]*(?:&|and)\s+)?/i, "").trim());
}

/** Fractions and decimals in reading order; a table keeps its neighbours even when its lines are jumbled. */
const numbers = (text: string) => (text.replaceAll("⁄", "/").replace(/\/_\{(\d+)\}/g, "/$1").replace(/\\d?frac\{(\d+)\}\{(\d+)\}/g, "$1/$2").match(/\d+\s*\/\s*\d+|\d*\.\d+/g) ?? []).map(number => number.replace(/\s/g, "").replace(/^0\./, "."));
const neighbours = (list: string[]) => list.slice(1).map((number, i) => `${list[i]} ${number}`);

const triples = (text: string) => {
  const said = text.toLowerCase().match(/[a-z]{2,}/g) ?? [];
  return new Set(said.slice(2).map((word, i) => `${said[i]} ${said[i + 1]} ${word}`));
};

/** "Question 2 from `A.pdf, page 2`:" and the question in a quote under it: he left the board empty and made it up below (2026-12-27). */
const QUOTED = /^.*?([^\n`*:/\\]+?\.(?:pdf|pptx|docx)),?\s*pages?\s*(\d+)[^\n]*\n\s*((?:^[ \t]*>.*(?:\n|$))+)/gim;
const boards = (reply: string) => [...[...reply.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map(([, board]) => board!.replace(/^[ \t]*>[ \t]?/gm, "").replaceAll("**", "")),
  ...[...reply.matchAll(QUOTED)].map(([, name, page, quote]) => `Question\n${quote!.replace(/^[ \t]*>[ \t]?/gm, "").replace(/(?<!\*)\*\(.*\)\*/g, "").replaceAll("**", "")}\nRef: ${name!.trim()}, page ${page}`),
  // The same with "Ref:" as its last line.
  ...[...reply.replace(/```[\s\S]*?(?:```|$)/g, "").matchAll(/(?:^[ \t]*>.*(?:\n|$))+/gm)].map(([quote]) => quote.replace(/^[ \t]*>[ \t]?/gm, "").replaceAll("**", "")).filter(quote => /\bRef:/i.test(quote)).map(quote => `Question\n${quote}`)];

/** "10, 15, 20, 25": the values a question gives in its sentence. */
const values = (text: string) => (text.match(/\d+(?:\.\d+)?(?:\s*,\s*\d+(?:\.\d+)?){3,}/g) ?? []).map(list => list.replace(/\s/g, ""));

/** The file a question on the board claims to come from, when it cannot be from there. */
export function inventedQuestion(reply: string, find: (name: string) => CitedFile | undefined): string | undefined {
  for (const board of boards(reply)) {
    const names = citedNames(board);
    // Two sources on one board: which part is from where cannot be told.
    if (names.length !== 1) continue;
    const file = find(names[0]!);
    const lines = board!.replace(SOURCE, "").split("\n").map(line => line.trim()).filter(Boolean);
    const title = lines[0] ?? "";
    if (/\b(?:my\s+own|solution|answer|attempt|correction|hint)\b/i.test(title)) continue;
    // From a tutorial, "2. Let X and Y..." is a question too, without the word.
    // "4. For the following data set, find..." under the name of slides: no sheet and no title, still a question (2026-12-27).
    const numbered = lines.findIndex(line => /^(?:Q\.?\s*)?\d+\s*[.)]\s*\S/i.test(line));
    const given = numbered < 0 ? [] : values([lines[numbered]!.replace(/^(?:Q\.?\s*)?\d+\s*[.)]/i, ""), /^\d/.test(lines[numbered + 1] ?? "") ? lines[numbered + 1]! : ""].join("\n"));
    const asks = given.length > 0 && /\b(?:find|calculate|compute|determine|construct|draw|identify)\b/i.test(lines[numbered]!);
    if (!/\bquestion\b/i.test(title) && !asks && !(file?.sheet && lines.slice(0, 3).some(line => /^(?:Q\.?\s*)?\d+\s*[.)]\s*\S/i.test(line)) && !/\b(?:steps?|method|formulas?|topic|definitions?|example)\b/i.test(title))) continue;
    if (!file) return names[0];
    const page = Number(/\bpages?\s*(\d+)/i.exec(board!.slice(board!.lastIndexOf(names[0]!)))?.[1] ?? 1);
    if (page > file.pages.length) return file.name;
    // A picture can hold what its text does not.
    if (file.pages.some(({ how }) => how === "scan")) continue;
    const text = file.pages.map(page => page.text).join("\n");
    // Real wording around values of his own passed as real.
    const stream = `,${text.replace(/(?<=\d)[\s,|]+(?=\d)/g, ",").replace(/[^\d.,]+/g, ",").replace(/\.(?!\d)/g, ",")},`;
    if (asks && given.some(list => !stream.includes(`,${list},`))) return file.name;
    if (lines.some(line => /^(?:Q\.?\s*)?\d+\s*[.)]/i.test(line) && values(line.replace(/^(?:Q\.?\s*)?\d+\s*[.)]/i, "")).some(list => !stream.includes(`,${list},`)))) return file.name;
    // Its own values stand in the file: the question is real, and what follows is the working (2026-12-27).
    if (asks) continue;
    const asked = numbers(board!);
    const there = numbers(text);
    // In his real lessons real questions shared 63% and more of their wording, invented ones 42% at most.
    const wording = [...triples(lines.slice(/^(?:Q\.?\s*)?\d/i.test(title) ? 0 : 1).join("\n"))];
    const known = triples(text);
    const same = wording.length >= 8 && known.size >= 8 ? wording.filter(triple => known.has(triple)).length / wording.length : undefined;
    if (asked.length < 3 || there.length < 3) {
      if (same !== undefined && same < 0.5) return file.name;
      continue;
    }
    const pairs = new Set(neighbours(there));
    // A table can be stored in a form these numbers are not found in; then the wording speaks for it.
    if (!neighbours(asked).some(pair => pairs.has(pair)) && !(same !== undefined && same >= 0.75)) return file.name;
  }
  return undefined;
}

const WARNING = {
  en: (name: string) => `Careful: I checked, and I can't find this question in ${name}. Treat it as my own practice question, not one from your file.`,
  hi: (name: string) => `ध्यान दो: मैंने देखा, यह सवाल ${name} में नहीं मिला। इसे मेरा अपना अभ्यास का सवाल समझो, तुम्हारी फ़ाइल का नहीं।`,
  bn: (name: string) => `খেয়াল করো: আমি দেখলাম, এই প্রশ্নটা ${name}-এ পেলাম না। এটাকে আমার নিজের অনুশীলনের প্রশ্ন ধরো, তোমার ফাইলের নয়।`,
};
/** For his second try, before the owner sees anything. */
export const inventedAgain = (name: string, draft: string) => `STOP. Your draft for this answer was thrown away: Bakshi compared it with ${name}, and that question is not in it. The draft, only so that you do not repeat it:\n<draft>\n${draft.slice(0, 1_500)}\n</draft>\nAnswer again now. Copy a question that stands in <sheets>, word for word with its table, printed number and page: the next one after the question before, or the next heading when that part is finished. If none is left, say so. Do not mention the draft.`;

export const inventedWarning = (name: string, language: "en" | "hi" | "bn") => WARNING[language](name);

const POLITE = "(?:(?:ok(?:ay)?|yes|yeah|so|and|bro|now|please|pls|then|next|lets?|let['’]s|can you|could you)[\\s,]+)*";
/** "Question", "tell me the question again", "move forward to question 3", "question 4". "The question paper" and "how do I solve question 2" are something else. */
const WANTS_QUESTION = new RegExp(`\\b(?:give|show|tell|send|read|repeat|write|what(?:['’]?s| is| was))\\b.{0,25}\\bquestion\\b(?!\\s*(?:papers?|banks?))|\\b(?:move|go|come|proceed|start|jump|skip)\\b.{0,30}\\bquestion\\s*(?:no\\.?|number)?\\s*\\d|^\\W*${POLITE}(?:the\\s+)?question\\s*(?:no\\.?|number)?\\s*\\d*\\W*$`, "i");
const WANTS_MORE = /\b(?:all|ans\w*|sol\w*|explain\w*|whole|full\w*|complete\w*|hints?|formulas?|method|steps?|why|how|mean\w*|about|asking)\b/i;
/** Whether they want to read one question, and nothing of its answer yet. */
export const asksForQuestion = (message: string) => message.split(/[,.?!\n]+|\b(?:so|but|because|cause)\b/i).some(part => WANTS_QUESTION.test(part) && !WANTS_MORE.test(part));

export const QUESTION_ONLY = "In their newest message they ask to READ a question. Give only that question, word for word with its number and page, then one short sentence that it is their turn: no given values listed, no method, no hint, nothing solved, also when it was shown or solved before. If it needs a method you have not taught them yet, offer in that sentence to explain it first. If they said that the one before is finished, believe them and do not go back to it.";

const MATTERS = /\b(?:imp|important|importance|weightage|high[- ]yield)\b|\b(?:asked|comes?|came|coming|appears?)\b.{0,30}\b(?:exams?|tests?|papers?|see)\b|\b(?:are|is|will|do|does)\s+(?:they|these|those|this|that|it)\s+(?:be\s+)?(?:asked|come)\b|\bcan i (?:skip|leave)\b|महत्वपूर्ण|इम्पोर्टेंट|গুরুত্বপূর্ণ|ইম্পর্ট্যান্ট/iu;
const OTHER_WISH = /\b(?:remember|remind|pdf|important\s+(?:questions?|thing))\b/i;
/** "Box plot and conclusion, are those imp?": whether the exam asks for something, not a wish for questions or a PDF. */
export const asksWhatMatters = (message: string) => MATTERS.test(message) && !OTHER_WISH.test(message);

/** GPT answered this with a table and he pasted the question again (2026-12-27); the papers say more than either. */
export const whatMatters = (papers: readonly string[]) => `They ask what matters for the exam. This answer is only about that: begin no new question, do not copy the last question again, solve nothing. Before you write, look for each thing they named in ${papers.length ? "<papers> and in " : ""}the exercise sheets above.
${papers.length ? `Their old papers of this subject are open above: ${papers.join("; ")}. A model paper is called a model paper. A class test from before a topic was taught says nothing against it. Leave out a paper whose own title is another subject.` : "There is no old paper of this subject among their files: say so in one sentence, and judge only from their sheets and notes."}
Write these five parts, each time, with nothing before or after them: no question to solve now.
Begin with the verdict. For each thing they named, one short sentence of its own: which papers ask for it, with the printed question number, or that only the exercise sheet does, or that nothing here does. Never one verdict for all of them together. Count them ("both model papers", "one of four") instead of words like "frequently" or "extremely". Give marks only when they are printed for that part: the marks of a whole question with (a) and (b) are not the marks of (b), so say "question 5, 10 marks in all".
Then a Markdown table, not on the board: | What | How important | When to write it | Asked in |. The first rows are the things they named, every one, also one that only an exercise sheet or nothing here asks for; then the other steps such a question needs; eight rows at most. "Very important": a paper asks for it, or what the paper asks cannot be worked out without it. "When asked": no paper has it, only an exercise sheet. "Good to know": nothing here asks for it. "Asked in": first the papers, then the exercise sheet, each with the printed numbers of only those questions whose own words want this thing; else "not in these files". Look at every number again before you write it. The same thing can have another name: "identify the extreme values" is about outliers.
Under the heading "What the tutorial asks": what each question of the exercise sheet on this topic wants, one short line each.
Under the heading "Practise first": a question from <papers> when one asks for this, with its paper, number and its own data; an exercise question only when no paper has one. Then what they must be able to do on their own.
The last line, always: this is what was asked before, not a promise of what will come. Name no exam day unless their plan has the date.`;

const ROUND_UNIT = new Set(("ok okay yes yeah so and then now bro please pls lets let's let us we i i'll we'll me my the a an to in into on with for of from about at it is what what's want wanna need should can could you must have got gotta think just right today tonight tomorrow again first next back quick quickly fast short whole full entire complete completely properly all everything min mins minutes hour hours " +
  "go move start begin open do take continue study learn teach explain cover prepare practice practise practising finish revise revising revision recap refresh brush up over through introduction intro exam test see plan help hey hi bakshi karo karte kare karna karwao karao hain hai chahiye padho padhna padhao padhte shuru se ko ka ki kal aaj mujhe abhi jaldi chalo phir " +
  "करो करते करना करवाओ हैं है चाहिए पढ़ना पढ़ाओ पढ़ते शुरू से को का की कल आज मुझे अभी जल्दी चलो फिर रिवाइज रिविजन").split(" "));
const UNIT_NAMED = /(?<![\p{L}\p{N}])(?:units?|chapters?|modules?|यूनिट|चैप्टर)\s*[-:]?\s*(?:no\.?|number)?\s*(?:\d{1,2}|[ivx]{1,4}|one|two|three|four|five|six|seven|eight|nine|ten|वन|टू|थ्री|फोर|फाइव|एक|दो|तीन|चार|पांच)(?![\p{L}\p{N}])/iu;
/** "Unit 1 of dbms": what stands behind "of" is a subject, also one without files. */
export const subjectNamed = (message: string) => new RegExp(`${UNIT_NAMED.source}\\s+of\\s+((?:[\\p{L}\\p{M}\\p{N}&+#'’-]+\\s*){1,6})`, "iu").exec(message)?.[1]?.trim();
/** "Let's go to unit 1", "I should revise unit one right now": the whole unit, no topic, question or PDF of it. Only words of going and learning stand around it, and the names of their subjects. */
export const opensUnit = (message: string, subjects: readonly string[] = []) => message.split(/[,.?!;\n]+|\b(?:because|since|but|as)\b/i).map(part => {
  const name = subjectNamed(part);
  return name && !/\b(?:tutorials?|questions?|pdf|sheets?|papers?|formulas?)\b/i.test(name) ? part.slice(0, part.lastIndexOf(name)) : part;
}).some(part => UNIT_NAMED.test(part)
  && (part.replace(UNIT_NAMED, " ").toLowerCase().replaceAll("’", "'").match(/[\p{L}\p{M}\p{N}']+/gu) ?? []).every(word => /^\d+$/.test(word) || ROUND_UNIT.has(word)
    || subjects.some(name => name.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).some(other => other === word || word.length > 3 && other.length > 3 && (other.startsWith(word) || word.startsWith(other))))));

/** "Lets go to unit 1" got question 1 thrown at him; GPT looked at the tutorial and the papers first, and made a plan (2026-12-28). */
export const unitPage = (papers: readonly string[]) => `They open a whole UNIT. Do not begin with a question. First look through every page of the exercise sheets${papers.length ? ` and of their old papers (${papers.join("; ")}; a model paper is called a model paper; leave out a paper whose own title is another subject)` : ""} above, then write this one page, in their language, in this order:
Two short, friendly sentences, as a friend who has already looked at their files: which unit, how many numbered questions the exercise sheet has and into how many patterns they fall. When their notes say they did this unit before: that they do not start from zero.
## Unit NUMBER plan
A Markdown table: | Topic | Tutorial questions | ${papers.length ? "Asked in | " : ""}Priority | Time |. One row for each kind of question, five to eight rows, in the order to study them. The first row is definitions and properties, with "Theory" as its questions, when a paper or a note in the sheet asks to define, state or explain something of this unit; look for that before you write. Every numbered question of the sheet stands in exactly one row (Q1–Q6), none is missing and none is made up.${papers.length ? " Asked in: every paper above that asks this kind of question, with its printed number, such as TT1 Q2 or Model QP Q1(b); a dash when none does. Look at every question of every paper for this, also at the parts (a), (b), (i) and (ii); one question can ask for several kinds (\"mean, median, mode and range\") and then stands in each of their rows." : ""} Priority is exactly one of: ${papers.length ? "Very high (two or more papers ask it), High (one paper asks it, or a note in the sheet says it is important), Medium (only the sheet)" : "Very high (a note in the sheet says it is important), High (many questions of the sheet), Medium (one or two of them)"}. Time: whole minutes to revise it, 5 to 15 for a row, such as 10 min.
**Total: the sum of the times.** Then one sentence on why the top rows come first${papers.length ? ", with the paper and its question number" : "; there is no old paper of this subject among their files, so say that this comes only from their sheet"}. This says what was asked before, never what will come.
Without an exercise sheet of this unit above: leave the column Tutorial questions out, say in one sentence that the rows are the usual topics of this unit and their college may cut it differently, and solve a small question of your own under the heading "Example", without a Ref. Ask nothing before you begin.
## Topic 1: the first row that has questions
### Formulas
A Markdown table: | Situation | Formula |, with every formula this row needs and the everyday words for when to use it.
### Tutorial question NUMBER
The first question of this row word for word as a quote with its Ref line, then its full solution: what is given, the formula with letters, the numbers in it, and the result in a box ($$\\boxed{…}$$), each on its own line. When it has parts, such as (i), (ii), (iii), solve every one of them, each under its own label. Compare it with the answer printed in the sheet. Solve only this one question.
Last line: ask whether a step is unclear, and say what comes after it: the next question of this row, for them to try.
If this answer is heard, the talk says in two or three sentences how the unit is built, what matters most and where you begin; the whole page stands on the SCREEN.`;

const TOPICS = "(?:topics?|chapters?|syllabus|portions?|टॉपिक\\S*|सिलेबस|টপিক\\S*|সিলেবাস)";
const DONE_OR_LEFT = "(?:left|remain\\w*|pending|done|covered|completed?|finished|new|baa?ki|bacha\\w*|बाकी|বাকি)";
/** Alone these mean the whole subject; the others only beside its name, or "exam". */
const COUNTS = new RegExp(`(?:\\bhow (?:many|much)\\b|\\bkitn[aei]\\b|कितन\\S*|কত\\S*)[^.?!\\n]{0,40}${TOPICS}|\\b(?:which|what)\\b[^.?!\\n]{0,40}${TOPICS}[^.?!\\n]{0,40}\\b${DONE_OR_LEFT}`, "iu");
const WAY = new RegExp(`\\bwhat\\b[^.?!\\n]{0,30}\\b(?:left|remaining|pending|start (?:from|with)|study (?:first|next))\\b|\\b(?:where|how)\\b[^.?!\\n]{0,25}\\b(?:start|begin|prepare|proceed)\\b|\\b(?:plan|road\\s?map|strategy|overview|status|progress)\\b|\\bkaha+n? se\\b|कहाँ से|কোথা থেকে`, "iu");
const ONE_THING = /\b(?:pdf|questions?|formulas?|tutorials?|papers?|remind\w*|remember|calendar|delete|website|app)\b/i;
/** "Tomorrow is logic design: how many topics, how many done, where do I start?" (2026-12-29). Not one unit, a question or a PDF. */
export const asksOverview = (message: string, subjects: readonly string[] = []) => !ONE_THING.test(message) && !UNIT_NAMED.test(message)
  && (COUNTS.test(message) || WAY.test(message) && (/\b(?:exams?|syllabus)\b/i.test(message)
    || (message.toLowerCase().match(/[\p{L}\p{M}]{4,}/gu) ?? []).some(word => subjects.some(name => name.toLowerCase().split(/[^\p{L}\p{M}]+/u).some(other => other.length > 3 && (other.startsWith(word) || word.startsWith(other)))))));

/** GPT answered it with counts, a done list, a list of what is left and an order; Bakshi named five broad areas (2026-12-29). */
export const subjectPage = (papers: readonly string[], own: readonly string[] = []) => `They ask how a whole SUBJECT stands before an exam. Everything you need is above: <outline> (the titles in their slides and notes), ${papers.length ? `<papers> (${papers.join("; ")}), ` : ""}and what they told you before. Open no file and ask nothing first. Also when they say "let's start" or a topic is noted as started, this page comes first and no lesson: a started topic is one row of it, under Still to do. Write this one page in their language; only its headings, column names and the words Very high, High and Medium stay in English.
Two short, friendly sentences, as a friend who has just been through their files: that you went through their slides${papers.length ? ` and ${papers.length} old papers` : ""} (say it like that, never list the files), and one true thing that helps them now.
Progress: DONE of ALL
Split the subject into 12 to 24 study blocks, the size of one exam question each. Take them from <outline>${papers.length ? " and <papers>" : ""} only, with the words used there ("SR, JK, D and T flip-flops", never "Unit 4" or "advanced circuits"). Everything a paper asks belongs to a block. What only the slides have is a block too, with a dash for the papers. Each block stands in exactly one of the two tables.
## 1. Already covered
| No. | Topic | How we know | Asked in | Time |
A block belongs here only when what they told you before has it as done or practised ("Done with me")${own.length ? `, or when one of THEIR OWN class tests of this term asked it: ${own.join(", ")}. Go through every question of ${own.length > 1 ? "those" : "that one"}: its block belongs here, and How we know is "In the class test" with its name` : ""}. Time: 5 or 10 min to revise it with one question. With no such block: no table, but one sentence that nothing is noted yet and that they can tell you what is done.
## 2. Still to do
| No. | Topic | Asked in | Priority | Time |
All other blocks, in the order to study them: first what the papers ask most, but never before something it needs. Time: 10 to 45 min to learn it and solve one question.
${papers.length ? `Asked in, in both tables: every paper that asks this block, with the printed question number and marks, like: SEE Jan 2026 Q5 (10 marks); TT2-2026 Q4 (5 marks). Use the names of the files, final papers first. Go through every question of every paper for this. A dash when none does.
## 3. What the old papers tell us
Three to five short points, only what can be read there: how the final paper is built (how many questions to answer, marks, time), which blocks carry the most marks, and the questions of <again> that came back in two final papers, with their own data, since they are the first to practise. Never write the names between < and >. It says what was asked before, never what will come.` : "Asked in: a dash everywhere; say in one sentence that no old paper of this subject is among their files, and that the order comes from their notes."}
## ${papers.length ? 4 : 3}. How we go on
Four short numbered steps: the new blocks that matter most, by name; the other new ones; the covered ones, by solving instead of reading; one mock in the pattern of the paper, written without help.
**Total: the sum of the times**
One sentence: when time is short, which three or four blocks to do first, by name, never by number.
The last line: that you would begin with the first block of "Still to do" and why, and ask whether to start. ${own.length ? "Add that being in a class test is not the same as knowing it: that  they can tell you the numbers that are not really done, and you will move them." : "Add that they can tell you the numbers that are done, and you will move them."}
If this answer is heard, the talk says in two or three sentences how many are covered, how many are left and where to begin; the whole page stands on the SCREEN.`;

export const CUT = "Your last answer was thrown away: it broke off in the middle. Answer again from the beginning, shorter, and to the end.";
/** Google gave up in the middle, also when asked again: say so, half a table looks like a whole answer (2026-12-29). */
export const BROKE_OFF = {
  en: "**This answer is not complete.** Google is too busy right now and broke off here. Ask me again in a minute.",
  hi: "**यह जवाब पूरा नहीं है।** Google अभी बहुत व्यस्त है और यहीं रुक गया। एक मिनट बाद फिर पूछिए।",
  bn: "**এই উত্তরটা পুরো নয়।** Google এখন খুব ব্যস্ত, এখানেই থেমে গেছে। এক মিনিট পরে আবার জিজ্ঞেস করুন।",
};
/** For a second try: he was asked how the subject stands and left out the tables. */
export const unfinishedOverview = (reply: string, sheets: unknown) => typeof sheets === "string" && sheets.includes("<outline>") && !/^\|.*\| *Priority *\|/im.test(reply)
  ? "Your last answer was thrown away: the page was not there. Answer again with the whole page as asked above, with its headings and both tables." : undefined;
const COMMON = /^(?:usin|desig|circu|funct|logic|binar|digit|syste|imple|basic|type|form|with|from|metho|probl|their|intro|appli|opera|half$|full$|diffe|worki|using|simpl|expre|conve)/;
/** The same thing under its short name. */
const SHORT: Record<string, string> = { karna: "karna|k.{0,2}map", multi: "multi|mux", mux: "mux|multip" };
const FINAL = /(?<![a-z])(?:see|end\s?sem\w*|semester|finals?|annual|university|board)(?![a-z])/i;
export const repeatedInFinals = (asked: ReadonlyArray<{ paper: string }>) => asked.filter(({ paper }) => FINAL.test(paper)).length;
/** The tests of this term, by the date printed on them: an older one belongs to another batch. */
export const ownTests = (papers: ReadonlyMap<string, string>, now = Date.now()) => [...papers].filter(([name, text]) => !FINAL.test(name)
  && [...text.matchAll(/(?<!\d)(\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(20\d\d)(?!\d)/g)].some(([, day, month, year]) => { const age = now - Date.UTC(Number(year), Number(month) - 1, Number(day)); return age > -2 * 86_400_000 && age < 183 * 86_400_000; })).map(([name]) => name);
/** Paper by paper, the text between the "[name, page 1 of 2]" lines. */
export const papersIn = (given: string) => [...given.matchAll(/^\[(.+?)\.\w{3,4}, page \d+ of \d+\]\n([\s\S]*?)(?=^\[.+?, page \d+ of \d+\]$|<\/papers>|$(?![\s\S]))/gm)].reduce<Map<string, string>>((all, [, name, text]) => all.set(name!, `${all.get(name!) ?? ""}\n${text!.toLowerCase()}`), new Map());
/** Both tables are built again here: he is a language model, and it is their exam. `given`: what he was shown. */
export function fairOverview(reply: string, given: string, now = Date.now()): string {
  const papers = papersIn(given), own = ownTests(papers, now);
  const parts = (text: string): string[] => text.toLowerCase().match(/[a-z]+|\d+/g) ?? [];
  const paperOf = (claim: string) => { const said = parts(claim.split(/\bQ\.?\s?\d/i)[0]!); return [...papers.keys()].find(name => said.length > 0 && said.every(word => parts(name).includes(word))); };
  /** Only a paper that holds a telling word of the topic asks it. */
  const asks = (paper: string, topic: string) => {
    const names = [...topic.matchAll(/(?<!\p{L})(?:[A-Z]{2,}|\p{L}{4,})/gu)].map(([word]) => word === word.toUpperCase() ? word.toLowerCase() : word.toLowerCase().slice(0, 5)).filter(word => !COMMON.test(word));
    return !names.length || names.some(word => new RegExp(`(?<![a-z])(?:${SHORT[word] ?? word})`).test(papers.get(paper)!));
  };
  const lines = reply.split("\n");
  const first = lines.findIndex(line => /^#+ .*already covered/i.test(line)), second = lines.findIndex(line => /^#+ .*still to do/i.test(line));
  if (first < 0 || second < first) return reply;
  const covered: string[][] = [], left: string[][] = [];
  let after = second + 1;
  for (let i = first + 1; i < lines.length && (i <= second || !/^#/.test(lines[i]!)); i++) {
    const cells = /^\s*\|(.*)\|\s*$/.exec(lines[i]!)?.[1]!.split("|").map(cell => cell.trim());
    if (!cells) continue;
    if (i > second) after = i + 1;
    const [, topic = "", third = "", fourth = "", time = ""] = cells;
    const minutes = Number(/\d+/.exec(time)?.[0] ?? 0);
    if (!minutes) continue; // The head, the ruler, or "none yet".
    const claims = (i < second ? fourth : third).split(/[;,]\s*(?=[A-Z])/).map(claim => ({ claim: claim.trim(), paper: paperOf(claim) })).filter((entry): entry is { claim: string; paper: string } => entry.paper !== undefined && asks(entry.paper, topic));
    const rank = ({ paper }: { paper: string }) => FINAL.test(paper) ? 0 : own.includes(paper) ? 1 : 2;
    claims.sort((one, other) => rank(one) - rank(other));
    const asked = claims.slice(0, 3).map(({ claim }) => claim).join("; ") + (claims.length > 3 ? `; +${claims.length - 3} more` : "") || "–";
    const tested = claims.find(({ paper }) => own.includes(paper));
    if (tested || i < second && !/test/i.test(third)) covered.push([topic, i < second && !/test/i.test(third) ? third : `In the class test ${tested!.paper}`, asked, `${Math.min(minutes, 10)} min`]);
    else {
      const finals = claims.filter(entry => !rank(entry));
      const heavy = new Set(finals.map(({ paper }) => paper)).size > 1 || finals.some(({ claim }) => Number(/(\d+)\s*marks/i.exec(claim)?.[1] ?? 0) >= 10);
      left.push([topic, asked, heavy ? "Very high" : finals.length || claims.length > 1 ? "High" : "Medium", `${minutes} min`]);
    }
  }
  const all = covered.length + left.length;
  if (!all) return reply;
  const sum = (rows: string[][]) => rows.reduce((total, row) => total + parseInt(row[3]!), 0);
  const long = (minutes: number) => minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  const table = (head: string, rows: string[][], from: number) => [head, "|---|---|---|---|---|", ...rows.map((row, i) => `| ${[from + i, ...row].join(" | ")} |`)];
  const RANKS = ["Very high", "High", "Medium"];
  left.sort((one, other) => RANKS.indexOf(one[2]!) - RANKS.indexOf(other[2]!));
  // The rows got new numbers, so the text may only name them.
  const rest = lines.slice(after).join("\n").replace(/\b(?:topics? |blocks? |no\. ?)?\d{1,2} \(((?!marks)[A-Z][^()]{2,60})\)/g, "$1").replace(/\b(?:topic|block) \d{1,2}(?::\s*|(?=\W))/gi, "").replace(/<\/?(?:again|papers|outline)>/g, "the old papers")
    .replace(/^\W*total\b.*$/im, `**Total: ${long(sum(covered) + sum(left))}** (${long(sum(left))} new, ${long(sum(covered))} revision)`);
  // His own plan began with a block that stands under "covered" (2026-12-29). In another script his words stay.
  const plan = rest.search(/^#+ .*how we go on/im);
  const named = (rows: string[][]) => `**${rows.map(([topic]) => topic).join("**, **")}** (${long(sum(rows))})`;
  const top = left.filter(row => row[2] === "Very high"), others = left.filter(row => row[2] !== "Very high"), start = left[0] ?? covered[0]!;
  const steps = [...(top.length ? [`New, and asked most: ${named(top)}`] : []), ...(others.length ? [`${top.length ? "The other new ones" : "The new ones"}: ${named(others)}`] : []),
    ...(covered.length ? [`The covered ones: solve one old question of each instead of reading it again (${long(sum(covered))})`] : []), papers.size ? "One old paper from start to end, against the clock and without help" : "A mock exam against the clock, without help"];
  const goOn = plan < 0 || !/^[\x00-\u024f\u0370-\u03ff\u2000-\u2bff]*$/.test(rest.slice(plan)) ? rest : `${rest.slice(0, plan)}${/^.*/.exec(rest.slice(plan))![0]}
${steps.map((step, i) => `${i + 1}. ${step}`).join("\n")}

**Total: ${long(sum(covered) + sum(left))}** (${long(sum(left))} new, ${long(sum(covered))} revision), without the ${papers.size ? "old paper" : "mock"}

${top.length && left.length > 3 ? `When time is short, do step 1 and then solve old questions.\n\n` : ""}I would begin with **${start[0]}**${start[2] === "Very high" ? ", because the old papers ask it most" : ""}. ${covered.some(([, how]) => /class test/.test(how!)) ? "Being in a class test is not the same as knowing it: tell me the numbers you are not sure of, and we do those too. " : covered.length ? "" : "Tell me the numbers you already know, and we only practise those. "}Shall we start?`;
  return [...lines.slice(0, first).filter(line => !/^\W*progress:/i.test(line)), `Progress: ${covered.length} of ${all}`, "", lines[first],
    ...(covered.length ? table("| No. | Topic | How we know | Asked in | Time |", covered, 1) : lines.slice(first + 1, second).filter(line => line.trim() && !/^\s*\|/.test(line))), "",
    lines[second], ...table("| No. | Topic | Asked in | Priority | Time |", left, covered.length + 1), goOn].join("\n");
}

const SAYS_NEXT = /^\W*(?:(?:ok(?:ay)?|yes|yeah|clear|done|got it|understood|bro|and|so|now|all|it'?s|is|please|the)\W+)*next(?:\s+one)?(?:\W+(?:please|bro))?\W*$/i;
/** "Next up is question 2, your turn", and on "next" he solved it as well (2026-12-28). `last`: his own last answer. */
export const saysNext = (message: string, last = "") => SAYS_NEXT.test(message) && /\\boxed|\*\*answer/i.test(last);
export const NEXT_ONE = "They say \"next\" after a question you solved. When the next question of the sheet is of the same kind, it is theirs to try: write only that question, word for word with its number and Ref, and one short sentence that it is their turn; no given values, no method, nothing solved. Only when it begins another kind of question: first the formulas for it as a table, then that one question solved.";

const AGREES = /^\W*(?:(?:ok(?:ay)?|yes|yeah|yep|sure|start|begin|go|ahead|let'?s|lets|do|it|this|that|with|now|bro|please|haan?|ji|chalo|shuru|kar\w*|हाँ|हां|चलो|शुरू|করো|হ্যাঁ|শুরু)(?:\W+|$))+$/iu;
/** "Yes, start" under the page of a whole subject brought a question about a thing he had never taught (2026-12-29). */
export const startsPlan = (message: string, last = "") => {
  if (!AGREES.test(message) || !/^Progress: \d+ of \d+$/m.test(last)) return undefined;
  const topic = /I would begin with \*\*(.+?)\*\*/.exec(last)?.[1];
  return `They said yes to your plan. This topic is new to them, so teach it now from the very beginning${topic ? `: ${topic}` : ", the one you wanted to begin with"}. The whole lesson of a new topic as described below, with what it is, how it works, and one old question solved to the end. Do not ask them anything before that. When the topic holds several things, begin with the simplest one and say in one line which come after it.`;
};

const LEVEL = /^(\s*\|.*\|)([^|\n]*)\|\s*\**(?:very high|high|medium|low)\**\s*(\|[^|\n]*\|\s*)$/gim;
/** How much a row matters follows from the papers it names, and the total from its times: both are worked out here. */
export const fairPlan = (reply: string) => planTotal(!/^\s*\|.*\basked in\b[^|]*\|\s*priority\s*\|/im.test(reply) ? reply : reply.replace(LEVEL, (row, start: string, asked: string, end: string) => {
  // "TT1 Q1, TT1 Q2(ii)" is one paper.
  const papers = new Set(asked.split(/[,;]/).flatMap(part => /^\W*(.*?\p{L}.*?)[\s:(]*\b(?:Q|question)\W*\d/iu.exec(part)?.[1]!.toLowerCase().trim() ?? []));
  return papers.size ? `${start}${asked}| ${papers.size > 1 ? "Very high" : "High"} ${end}` : row.replace(/very high/i, "High");
}));

const planTotal = (reply: string) => {
  const times = [...reply.matchAll(/^\s*\|.*\|\s*\**(\d{1,3})\s*min\w*\.?\**\s*\|\s*$/gim)].map(([, minutes]) => Number(minutes));
  return times.length < 3 ? reply : reply.replace(/(\btotal\b[^\d\n]{0,40})\d+(?:\s*(?:hours?|hrs?|h)\b[^\n.]{0,12}?\d+)?(\s*min)/i, (_, before: string, after: string) => `${before}${times.reduce((sum, time) => sum + time, 0)}${after}`);
};

/** He called what only a tutorial asks "very important", also after he was told not to (2026-12-27): the last column decides. */
export const fairTable = (reply: string) => reply.replace(/^(\s*\|[^|\n]*\|\s*(?:\*\*)?)very important((?:\*\*)?\s*\|.*\|)([^|\n]*)(\|\s*)$/gim, (row, start: string, middle: string, asked: string, end: string) =>
  /\b(?:tutorials?|exercises?|work\s?sheets?|assignments?)\b/i.test(asked) && !/\b(?:papers?|qps?|see|tests?|exams?|tt\s?-?\d)/i.test(asked) ? `${start}When asked${middle}${asked}${end}` : row);

/** Words with which a student agrees to go on, or asks for questions himself. */
const GOES_ON = /(?<![\p{L}\p{M}])(?:yes|yeah|yep|ya|ok|okay|sure|haan?|ji|next|done|clear|understood|got it|continue|go|move|start|begin|ready|skip|more|another|finish\w*|questions?|practi[cs]e|tutorials?|quiz|test|chalo|aage|हाँ|हां|आगे|समझ\S*|सवाल|अगला|হ্যাঁ|পরের\S*|বুঝেছি|প্রশ্ন)(?![\p{L}\p{M}])/iu;

const QUOTE = /(?:^[ \t]*>.*(?:\n|$))+/gm;
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const WORKED = /\d[\d.\s()]*[-+−–×*/÷][\d.\s()]*\d[^=\n]{0,40}=\s*\*{0,2}\d/;

/** For a second try: the answer gave a question away with its solution, or began the next question unasked. `before`: his own earlier answers. */
export function rushed(message: string, reply: string, before: readonly string[]): string | undefined {
  if (asksForQuestion(message)) {
    const rest = reply.replace(QUOTE, "");
    return WORKED.test(rest) || rest.includes("```draw") || /\b(?:step 1|how to (?:solve|interpret)|solution)\b/i.test(rest)
      ? "Your last answer was thrown away: they asked to read the question, and you also solved it or showed how. Answer again: only that question, word for word, then one short sentence that it is their turn." : undefined;
  }
  // The exam answer names a paper question to practise.
  // A new topic brings its own solved question, a unit too.
  if (GOES_ON.test(message) || asksWhatMatters(message) || !before.length || TOPIC_PAGE.test(reply)) return undefined;
  const known = letters(before.join("\n"));
  const fresh = (reply.match(QUOTE) ?? []).map(quote => /^[>\s*]*(?:Q\w*\.?\s*)?\d+\s*[.):][^]*/i.exec(quote)?.[0] ?? "").find(quote => letters(quote).length >= 25 && !known.includes(letters(quote).slice(0, 60)));
  return fresh ? "Your last answer was thrown away: it began the next question, and they did not say that they are done with this one. Answer again: the same help with this question, without the next one, and end by asking whether every step is clear." : undefined;
}

/** From an answer he could not follow (2026-12-27): the box plot was described in words, and one step said "equals … wait". */
export const EXPLAIN = "How to explain so that it is understood: first the idea in one everyday sentence, with a comparison from daily life when there is a good one. Then one small step at a time: what we do, why we do it, and what the result tells us. Short sentences, no word that was not explained before; the exam word comes after its everyday meaning. Repeating the given numbers is not a step. End with what the answer means in plain words, not only with a number. Work everything out before you write: never correct yourself in the middle of an answer (\"wait\", \"actually\").";

const DESCRIBED = /\((?:described|in words)[^)]*\)|\b(?:draw|place|put|add)\b[^.\n]{0,40}\b(?:whiskers?|rectangular box|number line)\b|\bbox (?:extends|is drawn|stretches)\b/i;
const PART = /(?:^|[\s>])\(?(i{1,3}|iv|v|[a-e])\)(?=\s)/gim;
/** A question with three parts was "solved" with the first one only, and he went on (2026-12-28). */
function partsLeft(reply: string, message: string): string[] {
  const words = reply.replace(QUOTE, "");
  if (!/\\boxed|\*\*\W*(?:final |the )?(?:answer|result)/i.test(words) || /\bpart\b|\bonly\b|\(?\b(?:i{2,3}|iv|[b-e])\)/i.test(message)) return [];
  const asked = [...new Set([...(reply.match(QUOTE) ?? []).join("\n").matchAll(PART)].map(([, part]) => part!.toLowerCase()))];
  return asked.length < 2 ? [] : asked.filter(part => !new RegExp(`(?:\\(|\\bpart\\s+|\\b)${part}\\)|\\bpart\\s+${part}\\b`, "i").test(words));
}
/** For a second try: a picture told in words, a mistake corrected in the middle, or a part left out. */
export function unclear(reply: string, message = ""): string | undefined {
  const words = reply.replace(QUOTE, "");
  const left = partsLeft(reply, message);
  if (left.length) return `Your last answer was thrown away: the question has parts, and nothing was marked as the answer to ${left.map(part => `(${part})`).join(", ")}. Answer again the same way, with every part solved to its result under its own label.`;
  if (!reply.includes("```draw") && DESCRIBED.test(words)) return "Your last answer was thrown away: it described a drawing in words, and nobody can see that. Answer again with the drawing itself between ```draw and ```, as you were told, and two or three sentences on what it shows.";
  if (/\b(?:no,? |oh,? |but )?wait\s*(?:[—–,:]|-{1,2}|\.{3}|…)|\blet me (?:recalculate|correct (?:that|this|myself))\b/i.test(words)) return "Your last answer was thrown away: it corrected itself in the middle, which confuses a student. Work it out first, then answer again with only the right version.";
  return undefined;
}

/** The owner showed how an answer he can learn from looks (2026-12-28): one clean page, the formula in a box, the tutorial's own question solved with tables. */
export const LAYOUT = `THIS ANSWER IS READ ON A SCREEN. That comes before every rule above on form and order, except that a question they want to try stays unsolved.
When they want to learn or understand a topic, write one clean page in Markdown, in their language, with these headings:
## Topic name (with its unit when a file shows it)
One short, friendly line in their own tone: what it is good for, or what makes it easier than it looks. True, no flattery.
## 1. Definition
One or two sentences as they could write them in an exam, then the same in everyday words.
## 2. Formula
The main formula in a box, on its own line: $$\\boxed{y = mx + c}$$ Then "Where:" and a list with EVERY letter in it and what it stands for. The steps below use exactly the method and formulas written here, never a second one. No formula in this topic: the few points that matter, or a table that compares.
## 3. Solved question
One question on exactly this topic from their own tutorial, exercise sheet or paper, copied word for word as a quote that starts with the question's own number, not with a file name or a section title: every line begins with > , values in rows are a Markdown table inside the quote (> | Student | A | B |), also when the file shows them only with spaces, and its last line is > Ref: FILE NAME, page NUMBER. Look in their files for it first. Only when there is none: your own small question, called "Example", without a quote and without a Ref.
### Step 1: what we do
One short sentence why, then the working. When the same thing is worked out for several values, make a table: one column for each thing, a last row with the totals. Every formula stands on its own line between $$ and $$: first with letters, then with the numbers in it, then the result.
### Step 2: and so on, up to the result
**Answer:** the result, and one sentence on what this number tells us.
End by asking which step is not clear, and wait.
When they open or revise a whole unit, or ask how a whole subject stands, write the page that is asked for above instead; when they then begin its next topic: its formulas as a table, then its first question solved like this.
To solve one question they gave or named, write only the question and its steps, laid out like this. A small question in between gets a short answer without headings. No separate board between \`\`\` lines, except a drawing or code.`;
const TOPIC_PAGE = /^#{1,6}\s.*\b(?:definition|unit \S+ plan|still to do)\b/im;

/** For a lesson by voice, on the PC and the website. It comes last: before (2026-12-27) the rules after it won, and he read a page of headings and lists aloud. */
export const TALK = `THIS ANSWER IS HEARD, NOT READ. That comes before every rule above on form and order. It has two parts.
1. The TALK, first: the only part that is read aloud. 40 to 100 words, as a friend with a pen sitting next to them would say it. Answer to what they just said, then tell ONE idea: what is going on here, why, and what to look at on the screen. Say only the one or two numbers that matter, as people say them. No headings, lists, formulas, symbols, file names, unit names or question numbers, and never the same sentences as on the screen. The next idea waits for your next answer. End with one small question about the thing itself that they can answer in a few words; "does that make sense?" only when a whole question is finished.
2. The SCREEN, after it, only if there is something to see: lines between \`\`\`show and \`\`\` with the question word for word as a quote (> 4. ...) and "Ref: file, page 3" under it, the formula, the worked steps or the full answer, or a drawing between \`\`\`draw and \`\`\`; never the answer to the question your talk ends with. It is never read aloud. A drawing begins at its first step: tell them to press Next step and what to watch for.
When they ask for a question, the talk says in one sentence what it wants from them; its words stand on the screen. When they ask for the answer, the talk tells how you would think it through, and the steps stand on the screen.
Not like this: "The formula for outliers. First, find Q1, Q3 and the interquartile range. The lower fence is Q1 minus 1.5 times the IQR."
Like this, in the language they speak: "Okay, forget the formula for a second. Twelve of these numbers sit close together, and then there's seventy-five, all alone. Is it just big, or does it not belong? We need a fair way to decide, so we put a fence on each side of the box, one and a half box lengths away. Whatever stands outside doesn't belong. This box is twelve and a half long. So roughly how far away is the fence?"`;

const FENCED = /```[\s\S]*?(?:```|$)/g;
/** Lines made for the eyes: a quote, heading, table, list, or a label on its own. */
export const PAGE_LINE = /^\s*(?:>|#{1,6}\s|\||[-*+•]\s|\d{1,2}[.)]\s|\*\*[^*]+\*\*:?\s*$)/;
const RULER = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;

/** For a second try: a spoken lesson that is a page, or longer than anybody listens. */
export function readsLikeAPage(reply: string): string | undefined {
  const talk = reply.replace(FENCED, "");
  if (!talk.split("\n").some(line => PAGE_LINE.test(line)) && (talk.match(/[\p{L}\p{M}\p{N}']+/gu)?.length ?? 0) <= 140) return undefined;
  return "Your last answer was thrown away: read aloud, it sounded like somebody reading a page. Answer again: first the talk, 40 to 100 words in plain sentences, one idea, no lists or headings; then what must be seen between ```show and ```.";
}

/** What is still written like a page goes to the screen part, so the voice never reads it. */
export function talkAndShow(reply: string): string {
  return reply.split(/(```[\s\S]*?(?:```|$))/).map((part, i) => {
    if (i % 2) return part;
    const out: string[] = [];
    let page: string[] = [];
    const close = () => { while (page.at(-1) === "") page.pop(); if (page.length) out.push("```show", ...page, "```"); page = []; };
    for (const line of part.split("\n")) {
      if (RULER.test(line)) continue;
      // A blank line or an indented one between two list lines belongs to them.
      if (PAGE_LINE.test(line) || page.length && (!line.trim() || /^\s{2,}\S/.test(line))) page.push(line.trim() ? line : "");
      else { close(); out.push(line); }
    }
    close();
    return out.join("\n");
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
