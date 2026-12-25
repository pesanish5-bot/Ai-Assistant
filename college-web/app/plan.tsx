"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Memory } from "../lib/memory.ts";
import { call, said } from "./call.ts";

type View = ReturnType<Memory["view"]>;
type Exam = View["exams"][number];
const STATES = [["later", "To do"], ["started", "Started"], ["hard", "Hard"], ["done", "Done"]] as const;
const WEEK = 7;

const dayOf = (date: string, words: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", ...words });

/** The days up to the exams, and everything Bakshi remembers: all of it can be changed or deleted here. */
export default function Plan({ open, google, onAgain }: { open: boolean; google: boolean; onAgain: () => void }) {
  const [view, setView] = useState<View>();
  const [form, setForm] = useState<Exam | "new">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => call<View>("/api/memory").then(setView, problem => setError(said(problem))), []);
  // Each time it is opened: a chat may have changed it, and tomorrow the plan is another one.
  useEffect(() => { if (open) { setError(""); void load(); } }, [open, load]);

  async function save(...changes: Array<Record<string, unknown>>): Promise<boolean> {
    setBusy(true); setError("");
    try { for (const body of changes) setView(await call<View>("/api/memory", { method: "POST", body })); return true; }
    catch (problem) { setError(said(problem)); return false; }
    finally { setBusy(false); }
  }
  /** Sends a small form and empties it when it was saved. */
  const submit = (changes: (field: (name: string) => string) => Array<Record<string, unknown>>, after?: () => void) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const at = event.currentTarget;
    const fields = new FormData(at);
    if (await save(...changes(name => String(fields.get(name) ?? "").trim()))) { at.reset(); after?.(); }
  };
  function rename(title: string, old: string, change: (text: string) => Record<string, unknown>) {
    const text = prompt(title, old)?.trim();
    if (text && text !== old) void save(change(text));
  }
  const remove = (what: string, change: Record<string, unknown>) => { if (confirm(`Delete ${what}? Bakshi forgets it.`)) void save(change); };
  async function forget() {
    if (!confirm("Delete everything Bakshi remembers about your studies, with your exams and topics? This can't be undone. Your chats, files and PDFs stay.")) return;
    setError("");
    try { setView(await call<View>("/api/memory", { method: "DELETE" })); setForm(undefined); } catch (problem) { setError(said(problem)); }
  }

  if (!view) return <section aria-labelledby="plan"><h2 id="plan">Exam plan</h2>{error ? <p className="error" role="alert">{error}</p> : <p role="status">One moment…</p>}</section>;
  const { exams, subjects, days, tooMuch, course, year, rules, past } = view;
  const ahead = exams.filter(({ left }) => left === null || left >= 0);
  const over = exams.filter(({ left }) => left !== null && left < 0);
  const dated = ahead.some(({ left }) => left !== null);
  const editing = form === "new" ? undefined : form;

  const day = ({ date, tasks }: View["days"][number], i: number) => (
    <li key={date}><div><strong>{i === 0 ? "Today" : i === 1 ? "Tomorrow" : dayOf(date)}</strong><ul>{tasks.map(({ text, subject, topic }, n) => (
      <li key={n}><div><span>{text}</span><small>{subject}</small></div>
        {i === 0 && topic && <button type="button" disabled={busy} aria-label={`${topic} is done`} onClick={() => save({ kind: "topic", subject, topic, value: "done" })}>Done</button>}</li>))}</ul></div></li>);
  const exam = (entry: Exam) => (
    <li key={`${entry.subject}/${entry.exam}`}><div><span>{entry.subject}, {entry.exam}</span><small>{[entry.date ? `${dayOf(entry.date)}, ${entry.when}` : "No date yet", entry.counts && `counts ${entry.counts}`, entry.mark && `you got ${entry.mark}`].filter(Boolean).join(", ")}</small></div>
      <button type="button" aria-label={`Change ${entry.subject}, ${entry.exam}`} onClick={() => setForm(entry)}>Change</button>
      <button className="drop" type="button" disabled={busy} aria-label={`Delete ${entry.subject}, ${entry.exam}`} onClick={() => remove(`the exam “${entry.subject}, ${entry.exam}”`, { kind: "remove_exam", subject: entry.subject, exam: entry.exam })}>×</button></li>);

  return (
    <section className="plan" aria-labelledby="plan">
      <h2 id="plan">Exam plan</h2>
      <p className="quiet">Your days until the exams, and everything Bakshi remembers about your studies. Other students and the person who invited you don't see it on this site. A short version goes to {google ? "Google" : "the AI company"} with each question, so nothing private.</p>
      <button type="button" onClick={onAgain}>What keeps coming back in old papers</button>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="part">
        <h3>Exams</h3>
        {ahead.length ? <ul>{ahead.map(exam)}</ul> : <p className="quiet">{over.length ? "No exam ahead. Add the next one." : "Add your exams here, or tell Bakshi in a chat: “My DBMS exam is on 12 January.”"}</p>}
        {!form && <button type="button" className={ahead.length ? undefined : "main"} onClick={() => setForm("new")}>Add an exam</button>}
        {form && (
          <form key={editing ? `${editing.subject}/${editing.exam}` : "new"} onSubmit={submit(field => [{ kind: "exam", subject: editing?.subject ?? field("subject"), exam: field("exam"), date: field("date"), value: field("counts"), mark: field("mark"), was: editing?.exam ?? "" }], () => setForm(undefined))}>
            {editing ? <strong>{editing.subject}</strong> : <label>Subject<input name="subject" required maxLength={80} list="my-subjects" autoFocus /></label>}
            <datalist id="my-subjects">{subjects.map(({ name }) => <option key={name} value={name} />)}</datalist>
            <label>Which exam<input name="exam" required maxLength={80} defaultValue={editing?.exam ?? "End semester"} /></label>
            <label>Date<input name="date" type="date" defaultValue={editing?.date} /></label>
            <div className="pair">
              <label>What it counts<input name="counts" maxLength={80} defaultValue={editing?.counts} placeholder="60 marks" /></label>
              <label>Your marks, if you have them<input name="mark" maxLength={20} defaultValue={editing?.mark} placeholder="18/25" /></label>
            </div>
            <div className="row"><button type="button" onClick={() => setForm(undefined)}>Cancel</button><button className="main" type="submit" disabled={busy}>Save</button></div>
          </form>
        )}
        {over.length > 0 && <details><summary>Exams that are over <small>{over.length}</small></summary><ul>{over.map(exam)}</ul></details>}
      </div>

      {days.length > 0 ? (
        <div className="part">
          <h3>Day by day</h3>
          <ul className="days">{days.slice(0, WEEK).map(day)}</ul>
          {days.length > WEEK && <details><summary>The days after <small>{days.length - WEEK}</small></summary><ul className="days">{days.slice(WEEK).map((entry, i) => day(entry, i + WEEK))}</ul></details>}
          {tooMuch.length > 0 && <p>There isn't time for everything. Learn only the basics of: {tooMuch.join(", ")}.</p>}
          <p className="quiet">Nearest exam and hard topics first, then time to revise. What you don't finish moves to the next day.</p>
        </div>
      ) : ahead.length > 0 && !dated && <p className="quiet">Add a date to an exam and the plan appears here.</p>}

      <div className="part">
        <h3>Subjects and topics</h3>
        {subjects.map(({ name, topics }) => (
          <details key={name} open={dated && !topics.length || undefined}>
            <summary>{name} <small>{topics.length ? `${topics.filter(({ state }) => state === "done").length} of ${topics.length} topics done` : "No topics yet"}</small></summary>
            <ul className="topics">{topics.map(({ name: topic, state }) => (
              <li key={topic}><button className="name" type="button" disabled={busy} aria-label={`Rename ${topic}`} onClick={() => rename("New name for this topic", topic, text => ({ kind: "topic", subject: name, topic: text, value: state, was: topic }))}>{topic}</button>
                <select aria-label={`How far you are with ${topic}`} value={state} disabled={busy} onChange={event => save({ kind: "topic", subject: name, topic, value: event.target.value })}>{STATES.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select>
                <button className="drop" type="button" disabled={busy} aria-label={`Delete ${topic}`} onClick={() => remove(`“${topic}”`, { kind: "remove_topic", subject: name, topic })}>×</button></li>))}</ul>
            <form onSubmit={submit(field => field("topics").split(/[,;]/).map(text => text.trim()).filter(text => text && !topics.some(topic => topic.name.toLowerCase() === text.toLowerCase())).map(topic => ({ kind: "topic", subject: name, topic, value: "later" })))}>
              <label>Add topics<input name="topics" required maxLength={600} aria-describedby={`hint-${name}`} /><small id={`hint-${name}`}>With commas between them.</small></label>
              <div className="row"><button type="submit" disabled={busy}>Add</button></div>
            </form>
            <div className="row"><button type="button" disabled={busy} onClick={() => rename("New name for this subject", name, text => ({ kind: "subject", subject: text, was: name }))}>Rename subject</button>
              <button type="button" disabled={busy} onClick={() => remove(`${name} with its exams and topics`, { kind: "remove_subject", subject: name })}>Delete subject</button></div>
          </details>))}
        <form onSubmit={submit(field => [{ kind: "subject", subject: field("subject") }])}>
          <label>Add a subject<input name="subject" required maxLength={80} /></label>
          <div className="row"><button type="submit" disabled={busy}>Add</button></div>
        </form>
      </div>

      <div className="part">
        <h3>What else Bakshi remembers</h3>
        <form key={`${course}/${year}`} onSubmit={submit(field => [{ kind: "course", value: field("course") }, { kind: "year", value: field("year") }])}>
          <div className="pair">
            <label>Course<input name="course" maxLength={80} defaultValue={course} /></label>
            <label>Year or semester<input name="year" maxLength={80} defaultValue={year} /></label>
          </div>
          <div className="row"><button type="submit" disabled={busy}>Save</button></div>
        </form>
        {past.length > 0 && <><h4>Earlier marks</h4><ul>{past.map(({ name, term, mark }) => (
          <li key={`${name}/${term}`}><button className="name" type="button" disabled={busy} aria-label={`Change the marks of ${name}, ${term}`} onClick={() => rename(`Marks for ${name}, ${term}`, mark, value => ({ kind: "past_mark", subject: name, exam: term, value }))}>{name}, {term}: {mark}</button>
            <button className="drop" type="button" disabled={busy} aria-label={`Delete the marks of ${name}, ${term}`} onClick={() => remove(`the marks of ${name}, ${term}`, { kind: "remove_past_mark", subject: name, exam: term })}>×</button></li>))}</ul></>}
        <h4>Rules for your lessons</h4>
        {rules.length > 0 && <ul>{rules.map(rule => (
          <li key={rule}><button className="name" type="button" disabled={busy} aria-label={`Change the rule ${rule}`} onClick={() => rename("Your rule", rule, value => ({ kind: "rule", value, was: rule }))}>{rule}</button>
            <button className="drop" type="button" disabled={busy} aria-label={`Delete the rule ${rule}`} onClick={() => remove("this rule", { kind: "remove_rule", value: rule })}>×</button></li>))}</ul>}
        <form onSubmit={submit(field => [{ kind: "rule", value: field("rule") }])}>
          <label>How should every lesson go?<input name="rule" required maxLength={160} placeholder="After every topic we solve its tutorial" /></label>
          <div className="row"><button type="submit" disabled={busy}>Add</button></div>
        </form>
      </div>

      <div className="part">
        <button type="button" onClick={forget}>Delete everything Bakshi remembers</button>
        <p className="quiet">What you wrote in a chat stays in that chat until you delete the chat.</p>
      </div>
    </section>
  );
}
