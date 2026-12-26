import { FREE, plus, type Day, type Task } from "./plan.ts";

/** One day as the calendar shows it. `exam`: the subjects with an exam on that day, or "". */
export interface Cell { date: string; tasks: Task[]; exam: string; free: boolean; past: boolean; today: boolean }

/** Every day from the first to the last one, also those without anything planned. */
export function cells(days: readonly Day[], exams: ReadonlyArray<{ subject: string; date: string }>, today: string, from: string, to: string): Cell[] {
  const all: Cell[] = [];
  for (let date = from; date <= to; date = plus(date, 1)) {
    const tasks = days.find(day => day.date === date)?.tasks ?? [];
    const exam = [...new Set(exams.filter(entry => entry.date === date).map(({ subject }) => subject))].join(", ");
    all.push({ date, tasks, exam, free: !exam && tasks[0]?.subject === FREE, past: date < today, today: date === today });
  }
  return all;
}

/** The first and the last day of the month a date is in. */
export function monthOf(date: string): [string, string] {
  const [year, month] = date.split("-").map(Number) as [number, number];
  return [`${date.slice(0, 7)}-01`, new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)];
}

/** 0 is Monday. */
export const weekdayOf = (date: string) => (new Date(date).getUTCDay() + 6) % 7;
