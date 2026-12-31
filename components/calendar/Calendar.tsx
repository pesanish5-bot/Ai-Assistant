"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { plus, type Task } from "../../core/dayPlan.ts";
import { GESTURE_EVENT, type HudGesture } from "../../lib/hudEvents.ts";
import { cells, dayOf, monthOf, type CalendarView } from "../../lib/calendarDays.ts";
import type { CalendarScene, Design } from "../../lib/calendarScene.ts";
import "./calendar.css";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ask = ({ text, subject, topic }: Task) => topic ? `Teach me ${topic} (${subject}) from the beginning, for my exam.` : `Help me with this for ${subject}: ${text}.`;

const localToday = () => new Date().toLocaleDateString("en-CA");

/** The days of the plan around Bakshi: a spiral to pull, or the month. Where there is no 3D, the same days are a plain month. The page around it puts its orb at --x, --y with the width --size. */
export default function Calendar({ load, onPlan, onStart, canStart }: { load: () => Promise<CalendarView>; onPlan: () => void; onStart: (question: string) => void; canStart: boolean }) {
  const [view, setView] = useState<CalendarView>();
  const [error, setError] = useState("");
  const [design, setDesign] = useState<Design>("spiral");
  const [chosen, setChosen] = useState("");
  const [flat, setFlat] = useState(false);
  const pull = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const heads = useRef<HTMLDivElement>(null);
  const when = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const scene = useRef<CalendarScene>(undefined);
  const [ready, setReady] = useState(false);

  useEffect(() => { load().then(answer => { setView(answer); setChosen(answer.days[0]?.date ?? localToday()); }, () => setError("Your days could not be loaded. Open the calendar again.")); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when it opens

  // Without an exam there is no plan yet: the next four weeks are shown empty.
  const today = view ? view.days[0]?.date ?? localToday() : "";
  const month = flat || design === "month";
  // The plan covers the next 60 days; a later exam is still in its month.
  const end = [view?.days.at(-1)?.date ?? (today && plus(today, 27)), ...(month ? view?.exams.map(({ date }) => date) ?? [] : [])].reduce((a, b) => a > b ? a : b);
  const [from, to] = !today ? ["", ""] : month ? monthOf(chosen) : [today, end];
  const list = useMemo(() => view && from ? cells(view.days, view.exams, today, from, to) : [], [view, today, from, to]);
  const at = Math.max(0, list.findIndex(({ date }) => date === chosen));
  /** No further than the months that have a plan. */
  const go = (date: string) => { const [first, last] = month ? [monthOf(today)[0], monthOf(end)[1]] : [today, end]; if (date >= first && date <= last) setChosen(date); };
  const turn = (months: 1 | -1) => { const [first] = monthOf(months === 1 ? plus(to, 1) : plus(from, -1)); go(first === monthOf(today)[0] ? today : first); };
  const now = useRef({ list, turn });
  useEffect(() => { now.current = { list, turn }; });

  const some = !!today;
  useEffect(() => {
    if (!some || flat) return;
    let gone = false;
    const { style } = document.documentElement;
    const phone = matchMedia("(max-width: 640px), (max-width: 900px) and (orientation: portrait)");
    void import("../../lib/calendarScene.ts").then(({ createCalendar }) => {
      if (gone) return;
      scene.current = createCalendar(pull.current!, labels.current!, {
        narrow: () => phone.matches,
        free: () => {
          const top = when.current!.getBoundingClientRect(), side = card.current!.getBoundingClientRect();
          return phone.matches ? { left: 6, top: top.bottom + 8, right: innerWidth - 6, bottom: side.top - 34 } : innerHeight <= 520 ? { left: 14, top: 58, right: side.left - 14, bottom: innerHeight - 10 } : { left: 28, top: 76, right: side.left - 24, bottom: innerHeight - 62 };
        },
        placed: (x, y, size, weekdays) => {
          for (const [name, value] of [["--x", x], ["--y", y], ["--size", size]] as const) style.setProperty(name, `${value}px`);
          weekdays.forEach(([left, top], i) => { (heads.current!.children[i] as HTMLElement).style.translate = `${left}px ${top}px`; });
        },
        choose: day => setChosen(now.current.list[day]!.date),
        turn: months => now.current.turn(months),
        lost: () => setFlat(true),
      });
      setReady(true);
    }).catch(() => setFlat(true)); // No 3D here, or it did not load.
    return () => { gone = true; setReady(false); scene.current?.dispose(); scene.current = undefined; };
  }, [some, flat]);

  useEffect(() => { if (ready && list.length) scene.current?.show(design, list, Math.max(0, list.findIndex(({ date }) => date === chosen))); }, [ready, list, design]); // eslint-disable-line react-hooks/exhaustive-deps -- a chosen day only moves it
  useEffect(() => { scene.current?.go(at); }, [at, list]);

  const keys = useRef<(event: KeyboardEvent) => void>(undefined);
  useEffect(() => {
    keys.current = event => {
      const days = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[event.key];
      if (!days || event.ctrlKey || event.altKey || event.metaKey || !chosen) return;
      event.preventDefault();
      go(plus(chosen, days));
    };
  });
  useEffect(() => { const press = (event: KeyboardEvent) => keys.current?.(event); addEventListener("keydown", press); return () => removeEventListener("keydown", press); }, []);
  // With the hand: a pinch turns the days, half the picture is about a week; an open hand turns the month or the week.
  const turned = useRef(0);
  const hand = useRef<(event: Event) => void>(undefined);
  useEffect(() => {
    hand.current = event => {
      const gesture = (event as CustomEvent<HudGesture>).detail;
      if (gesture.kind === "help" || !chosen) return;
      event.preventDefault();
      if (gesture.kind === "swipe") { const by = gesture.to === "next" ? 1 : -1; if (month) turn(by); else go(plus(chosen, by * 7)); return; }
      turned.current -= gesture.across * 3;
      const days = Math.trunc(turned.current);
      turned.current -= days;
      if (days) go(plus(chosen, days));
    };
  });
  useEffect(() => { const wave = (event: Event) => hand.current?.(event); addEventListener(GESTURE_EVENT, wave); return () => removeEventListener(GESTURE_EVENT, wave); }, []);
  // The keys move the focus along, so a screen reader says the day.
  useEffect(() => { if (labels.current?.contains(document.activeElement)) (labels.current.children[at] as HTMLElement | undefined)?.focus(); }, [at]);

  if (!some) return (
    <div className="calendar"><section className="day-card" aria-labelledby="day">
      <h2 id="day">My calendar</h2>
      {error ? <p role="alert">{error}</p> : <p role="status">One moment…</p>}
    </section></div>);

  const day = list[at]!;
  const next = view!.exams.find(({ left, date }) => left !== null && date > day.date);
  const left = next && (Date.parse(next.date) - Date.parse(day.date)) / 86_400_000;
  const first = day.tasks[0];
  return (
    <div className="calendar" data-flat={flat || undefined}>
      <div ref={pull} className="pull" aria-hidden="true" />
      <div className="heads" ref={heads} hidden={!month} aria-hidden="true">{WEEKDAYS.map(name => <span key={name}>{name}</span>)}</div>
      <div className="days" ref={labels} role="group" aria-label={month ? dayOf(from, { month: "long", year: "numeric" }) : "Your days"} style={{ "--lead": month ? WEEKDAYS.indexOf(dayOf(from, { weekday: "short" })) + 1 : undefined } as CSSProperties}>{list.map(({ date, exam, tasks, free, today: isToday }) => (
        <button key={date} type="button" tabIndex={date === day.date ? 0 : -1} aria-current={date === day.date ? "date" : undefined} data-exam={!!exam || undefined} data-planned={(tasks.length > 0 && !free) || undefined} aria-label={[dayOf(date, { weekday: "long", day: "numeric", month: "long" }), isToday && "today", exam && `${exam} exam`].filter(Boolean).join(", ")} onClick={() => setChosen(date)}>
          {Number(date.slice(8))}{(exam || !month) && <small>{exam ? <><span className="wide">{exam}</span>{month ? <span className="thin">Exam</span> : " exam"}</> : dayOf(date, { weekday: "short" })}</small>}
        </button>))}</div>

      <div className="when" ref={when}>
        {month ? <><button type="button" aria-label="Month before" disabled={from <= today} onClick={() => turn(-1)}>‹</button><h2>{dayOf(from, { month: "short", year: "numeric" })}</h2><button type="button" aria-label="Next month" disabled={to >= end} onClick={() => turn(1)}>›</button></> : <h2>Your days</h2>}
        {!flat && <button type="button" onClick={() => { if (month && !view!.days.some(({ date }) => date === chosen)) setChosen(today); setDesign(month ? "spiral" : "month"); }}>{month ? "Spiral" : "Month"}</button>}
      </div>
      <section className="day-card" ref={card} aria-live="polite" aria-labelledby="day">
        <h2 id="day">{day.today ? "Today" : day.date === plus(today, 1) ? "Tomorrow" : dayOf(day.date, { weekday: "long" })}, {dayOf(day.date, { day: "numeric", month: "short" })}</h2>
        <p className="quiet">{day.past ? "This day is over." : day.exam ? "Exam day" : next ? `${left} ${left === 1 ? "day" : "days"} to ${next.subject}` : !view!.days.length ? "Add an exam with its date, and your days until then fill up here." : "After your last exam"}</p>
        {!view!.days.length && <button type="button" className="main" onClick={onPlan}>Add an exam</button>}
        {day.tasks.length > 0 && <ul>{day.tasks.map(({ text, subject }, i) => <li key={i}><span>{text}</span><small>{subject}</small></li>)}</ul>}
        {first && !day.free && !day.exam && <button type="button" className="main" disabled={!canStart} onClick={() => onStart(ask(first))}>Start with this</button>}
      </section>
      {!flat && <p className="hint">{month ? "Tap a day to open it. Swipe for another month." : "Pull the days to move through them. One round is one week."}</p>}
    </div>
  );
}
