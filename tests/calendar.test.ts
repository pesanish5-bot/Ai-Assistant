import assert from "node:assert/strict";
import { test } from "node:test";
import { cells, monthOf, weekdayOf } from "../lib/calendarDays.ts";
import { planDays } from "../core/dayPlan.ts";

test("the calendar has every day, with exams, free days and days that are over", () => {
  assert.deepEqual([monthOf("2027-01-14"), monthOf("2028-02-10"), monthOf("2026-12-31")], [["2027-01-01", "2027-01-31"], ["2028-02-01", "2028-02-29"], ["2026-12-01", "2026-12-31"]]);
  assert.deepEqual([weekdayOf("2027-01-04"), weekdayOf("2027-01-10")], [0, 6]);

  const exams = [{ subject: "DBMS", date: "2027-01-10" }, { subject: "OS", date: "2027-01-10" }, { subject: "DBMS", date: "2027-01-02" }, { subject: "Maths", date: "" }];
  const { days } = planDays([{ name: "DBMS", exams: [{ name: "End", date: "2027-01-10" }], topics: [{ name: "Joins", state: "hard" }] }, { name: "OS", exams: [{ name: "End", date: "2027-01-10" }], topics: [] }], "2027-01-04", { hours: 3, off: [0, 3], dates: [], agreed: true });
  const month = cells(days, exams, "2027-01-04", ...monthOf("2027-01-04"));
  assert.equal(month.length, 31);
  const on = (day: number) => month[day - 1]!;
  assert.deepEqual([on(2).past, on(2).exam, on(2).tasks], [true, "DBMS", []]);
  assert.deepEqual([on(4).today, on(4).past, on(4).tasks[0]!.topic], [true, false, "Joins"]);
  assert.equal(on(6).free, true);
  assert.deepEqual([on(10).exam, on(10).free], ["DBMS, OS", false], "an exam on a free weekday is still an exam");
  assert.deepEqual([on(20).tasks, on(20).exam, on(20).past], [[], "", false]);
  assert.deepEqual(cells(days, exams, "2027-01-04", "2027-01-04", days.at(-1)!.date).map(({ date }) => date), days.map(({ date }) => date));
});
