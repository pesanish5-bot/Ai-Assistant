/** Which questions of old exam papers were asked again? Only compares words: no model, no cost, and nothing is predicted. */
export interface OldPaper { name: string; text: string }
/** The newest first, each in its own words: the student can see whether it really is the same question. */
export interface Repeat { asked: Array<{ paper: string; question: string }> }

export interface SubjectRepeats { subject: string; papers: string[]; repeats: Repeat[] }

/** Stands on every paper and is no question. */
const PRINTED = /\b(?:question paper for future|maximum (?:marks|duration)|time allowed|answer (?:any|all) |is compulsory|missing data|usual meaning|calculators?\b.{0,30}\b(?:permitted|allowed)|use (?:only|of) (?:si|sl|data)\b|data handbook|reg(?:istration|\.)? ?no\b|roll no|course (?:code|title|outcome)|programme|department|faculty|university|b\. ?tech|(?:semester|term test|examination)\b.{0,30}(?:[|:/-]|20\d\d)|question paper|date of|questions?\b.{0,6}\bmarks|course ?leader|\bdean\b|^\W*no\W*$|^\W*c[o0][-\s]?[\dil][\s.:|]+[a-z]{3}|page \d+ of|q\. ?no|instructions)/i;
/** What the course wants to teach stands beside the questions in the same words every year. It ends where the paper goes on. */
const AIMS = /will be able to|course outcomes?\s*:?\s*$/i;
const ON = /page\b.{0,4}\d|q\. ?no|questions?\b.{0,10}\bmarks|instructions/i;
/** Marks and course outcomes beside a question: "10 | 2, 3", "5 C03". */
const MARKS = /\s*\b\d{0,2}\s+C[O0]S?[-\s]?[\dI]?(?:[,\s]+\d)*\b/gi;
/** "1.", "Q2)", "| 3 |", "a)", "ii." before a capital letter, or a script without capitals: with a small letter it is an answer to choose from. */
const START = /^[\s|>*#-]*(?:(?:q(?:uestion)?\.?\s*)?\d{1,2}[\s*]*(?:[.):|]|\s{2,}|(?=\())[\s|*]*)?(?:\(?(?:[a-h]|[ivx]{1,4})\s*[.)][\s|*]*)?(?=[\p{Lu}\p{Lo}])/iu;
/** Scans lose the numbers; then a line that begins like a question begins one. */
const TASK = /^(?:analyse|analyze|apply|build|calculate|classify|compare|compute|consider|construct|convert|define|demonstrate|derive|describe|design|determine|develop|differentiate|discuss|distinguish|draw|evaluate|examine|explain|find|give|identify|illustrate|implement|justify|list|obtain|prove|show|simplify|solve|state|trace|use|verify|what|write)\b/i;
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
/** So much of the shorter question must stand in the longer one. */
const SAME = 0.5;
const SHORTEST = 6;

/** Without numbers, marks and formula signs: the same question with other numbers is the same question. */
const wordsOf = (text: string) => text.replace(/\\[a-z]+/gi, " ").toLowerCase().match(/[\p{L}\p{M}]{2,}/gu) ?? [];
const threes = (words: string[]) => new Set(words.slice(2).map((word, i) => `${words[i]} ${words[i + 1]} ${word}`));

function questions(text: string): string[] {
  const found: string[] = [];
  let open = false;
  let aims = false;
  // Two columns of a scan stand on one line with a gap between them.
  for (const line of text.replace(/<br\s*\/?>/gi, " ").split(/\n|(?<=\p{Ll}) {2,}(?=\p{Lu})/u)) {
    aims = !ON.test(line) && (aims || AIMS.test(line));
    if (aims) { open = false; continue; }
    if (PRINTED.test(line) || /^[\s|:-]*$/.test(line)) { open = false; continue; }
    const start = START.exec(line)?.[0] ?? "";
    const last = found.at(-1) ?? "";
    const begins = /[\da-z]/i.test(start) || TASK.test(line.trim()) && /^\s*\p{Lu}/u.test(line) && wordsOf(last).length >= SHORTEST;
    if (begins || !open) found.push(line.slice(start.length)); else found[found.length - 1] += ` ${line.trim()}`;
    open = true;
  }
  return found.map(question => question.replace(MARKS, " ").replace(/\s*\|(?:[\s\d,|*+CO'-]*)$/i, "").replace(/\s*\|\s*/g, " ").replace(/\s+/g, " ").trim()).filter(question => wordsOf(question).length >= SHORTEST + 2);
}

/** Newest first, by the date in the file's name; the date printed on a paper is often last year's. */
function when(name: string): number {
  const year = /(?<!\d)20\d\d(?!\d)/.exec(name)?.[0];
  const months = MONTHS.map(month => name.toLowerCase().search(new RegExp(`(?<![a-z])${month}`)));
  return Number(year ?? 0) * 12 + months.reduce((last, at, month) => at >= 0 ? month : last, 0);
}

export function repeats(papers: readonly OldPaper[]): { papers: string[]; repeats: Repeat[] } {
  const read = papers.map(({ name, text }) => ({ name, when: when(name), all: threes(wordsOf(text)), questions: questions(text).map(question => ({ question, parts: threes(wordsOf(question)) })) }))
    .filter(paper => paper.questions.length).sort((a, b) => b.when - a.when || a.name.localeCompare(b.name));
  const share = (a: Set<string>, b: Set<string>, of = Math.min) => a.intersection(b).size / Math.max(1, of(a.size, b.size));
  // The same paper added twice would repeat every question.
  const kept = read.filter((paper, i) => !read.slice(0, i).some(other => share(paper.all, other.all, Math.max) > 0.9));
  const groups: Array<{ parts: Set<string>; asked: Repeat["asked"] }> = [];
  for (const { name, questions } of kept) for (const { question, parts } of questions) {
    const best = groups.map(group => ({ group, part: share(parts, group.parts) })).sort((a, b) => b.part - a.part)[0];
    if (!best || best.part < SAME) groups.push({ parts, asked: [{ paper: name, question }] });
    else if (best.group.asked.every(({ paper }) => paper !== name)) best.group.asked.push({ paper: name, question });
  }
  return { papers: kept.map(({ name }) => name), repeats: groups.filter(({ asked }) => asked.length > 1).sort((a, b) => b.asked.length - a.asked.length).map(({ asked }) => ({ asked })) };
}
