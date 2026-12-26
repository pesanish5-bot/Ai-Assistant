/** What a plan is made from: topics in the order to do them are worked out here. */
export interface PlanSubject { name: string; exams: Array<{ name: string; date: string }>; topics: Array<{ name: string; state: string }> }
/** `topic` only where it can be ticked off as done. */
export interface Task { text: string; subject: string; topic?: string }
export interface Day { date: string; tasks: Task[] }
/** When a student can study: hours on a normal day (0: not said), weekdays (0 is Sunday) and single dates without studying. */
export interface Time { hours: number; off: number[]; dates: string[]; agreed: boolean }
export const ANY_TIME: Time = { hours: 0, off: [], dates: [], agreed: false };
/** An exam with this name is only a day to be ready by. */
export const GOAL = "Goal";

/** What stands for the subject on a day without studying. */
export const FREE = "Your free day";

const DAY = 86_400_000;
/** Two topics a day leave room for lectures, meals and sleep; three only when it does not fit otherwise. */
const USUAL = 2;
const MOST = 3;
/** shortcut: every topic counts as an hour and a half, until students can say how long one takes. */
const inHours = (hours: number) => Math.min(5, Math.max(1, Math.round(hours / 1.5)));
const SHOWN = 60;

export const daysUntil = (date: string, today: string) => Math.round((Date.parse(date) - Date.parse(today)) / DAY);
export const plus = (today: string, days: number) => new Date(Date.parse(today) + days * DAY).toISOString().slice(0, 10);
const ORDER = ["hard", "started", "later"];
const VERB: Record<string, string> = { hard: "Work through", started: "Finish", later: "Learn" };

/** Day by day up to the last exam: nearest exam first, hard topics first in each subject, the days before an exam only to revise. Always from today, so what was not done moves on by itself. Free days stay free. */
export function planDays(subjects: readonly PlanSubject[], today: string, time = ANY_TIME): { days: Day[]; tooMuch: string[] } {
  const free = (day: number) => time.off.includes(new Date(plus(today, day)).getUTCDay()) || time.dates.includes(plus(today, day));
  /** The last two days before an exam that can be used, or the last one when it is near. */
  const reviseFrom = (left: number) => { let day = left; for (let need = left >= 7 ? 2 : 1; day > 0 && need; ) if (!free(--day)) need--; return day; };
  const exams = subjects.flatMap(subject => subject.exams.filter(({ date }) => date).map(exam => ({ subject, name: exam.name, left: daysUntil(exam.date, today) })))
    .filter(({ left }) => left >= 0).sort((a, b) => a.left - b.left).map(exam => ({ ...exam, revise: reviseFrom(exam.left) }));
  if (!exams.length) return { days: [], tooMuch: [] };
  // What is still open in a subject is due for its next exam.
  const ahead = exams.filter(({ left }) => left > 0);
  const next = ahead.filter(({ subject }, i) => ahead.findIndex(other => other.subject === subject) === i);
  const work = next.flatMap(({ subject, revise }) => {
    const open = subject.topics.filter(({ state }) => ORDER.includes(state)).sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
    const tasks: Task[] = open.map(({ name, state }) => ({ text: `${VERB[state]} ${name}`, subject: subject.name, topic: name }));
    if (!subject.topics.length) for (const part of ["first", "second", "third"]) tasks.push({ text: `Learn the ${part} part of what is in the exam`, subject: subject.name });
    return tasks.map(task => ({ task, before: revise }));
  });

  const fill = (perDay: number) => {
    const waiting = [...work];
    const tooMuch: string[] = [];
    const days: Day[] = [];
    for (let day = 0; day <= exams.at(-1)!.left; day++) {
      const now = exams.filter(({ left }) => left === day);
      if (free(day) && !now.length) { days.push({ date: plus(today, day), tasks: [{ text: "No studying today", subject: FREE }] }); continue; }
      const soon = exams.filter(({ left, revise }) => day >= revise && day < left);
      const tasks: Task[] = now.map(({ subject, name }) => ({ text: name === GOAL ? "Be ready by today" : name === "Exam" ? name : `Exam: ${name}`, subject: subject.name }));
      for (const { subject } of soon) {
        // Everything not done yet comes first; it is the last chance.
        const topics = [...subject.topics].sort((a, b) => (ORDER.indexOf(a.state) + 9) % 9 - (ORDER.indexOf(b.state) + 9) % 9).slice(0, 4).map(({ name }) => name);
        tasks.push({ text: `Revise${topics.length ? `: ${topics.join(", ")}` : " everything once"}, then solve an old paper`, subject: subject.name });
      }
      while (waiting[0] && waiting[0].before <= day) { const { topic, subject } = waiting.shift()!.task; if (topic) tooMuch.push(`${topic} (${subject})`); }
      let room = now.length || soon.length ? Math.max(0, MOST - 2 * (now.length + soon.length)) : perDay;
      const learned = room > 0 && waiting.length > 0;
      for (; room > 0 && waiting.length; room--) tasks.push(waiting.shift()!.task);
      if (!learned && !tasks.length) {
        const later = next.filter(({ revise }) => revise > day);
        const { subject } = later[day % later.length] ?? exams.find(({ left }) => left > day)!;
        tasks.push({ text: "Practise: solve questions from an old paper without looking, then repeat what went wrong", subject: subject.name });
      }
      days.push({ date: plus(today, day), tasks });
    }
    return { days: days.slice(0, SHOWN), tooMuch };
  };
  if (time.hours) return fill(inHours(time.hours));
  const usual = fill(USUAL);
  return usual.tooMuch.length ? fill(MOST) : usual;
}
