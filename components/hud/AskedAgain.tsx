"use client";

import { useState } from "react";
import { markdown } from "@/core/studyPage";
import type { SubjectRepeats } from "@/core/studyRepeats";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import s from "./Hud.module.css";

// Everything in the text is escaped by markdown(); only its own tags come out.
const Question = ({ text }: { text: string }) => <div dangerouslySetInnerHTML={{ __html: markdown(text) }} />;

/** Questions of old papers that were asked again. Compared on this PC; nothing is sent. */
export default function AskedAgain({ onPractise }: { onPractise: (question: string) => void }) {
  const [subjects, setSubjects] = useState<SubjectRepeats[]>();
  const [problem, setProblem] = useState("");

  async function load() {
    try {
      const response = await fetch("/api/study/repeats", { cache: "no-store", headers: deviceAuthHeaders() });
      if (!response.ok) throw new Error();
      setSubjects((await response.json() as { subjects: SubjectRepeats[] }).subjects);
      setProblem("");
    } catch { setProblem("The papers could not be compared. Close this and open it again."); }
  }

  return (
    <details className={s.askedAgain} onToggle={event => { if (event.currentTarget.open && event.target === event.currentTarget) void load(); }}>
      <summary>What keeps coming back</summary>
      <p className={s.fine}>Questions from your old papers that were asked again, the same or very similar. It is what already happened, not a promise about your exam. Bakshi only compares words, so check the original paper.</p>
      {problem ? <p role="alert">{problem}</p> : !subjects ? <p role="status">Comparing the papers…</p> : !subjects.length && <p>No old papers yet. Add at least two of one subject; Bakshi knows them by a name like “Question paper 2025” or a folder called “papers”.</p>}
      {subjects?.map(({ subject, papers, repeats }) => (
        <details key={subject}>
          <summary>{subject}: {repeats.length ? `${repeats.length} asked again` : papers.length > 1 ? "nothing asked again" : "only one paper"}</summary>
          <p className={s.fine}>Compared: {papers.join(", ")}.{papers.length < 2 && " It takes at least two."}</p>
          <ul className={s.list}>{repeats.map(({ asked }) => (
            <li key={asked[0]!.paper + asked[0]!.question}>
              <div>
                <Question text={asked[0]!.question} />
                <p className={s.fine}>In {asked.length} papers: {asked.map(({ paper }) => paper).join(", ")}</p>
                <details><summary>How it was asked before</summary>{asked.slice(1).map(({ paper, question }) => <div key={paper}><p className={s.fine}>{paper}</p><Question text={question} /></div>)}</details>
              </div>
              <button type="button" className={s.smallBtn} aria-label={`Practise: ${asked[0]!.question.slice(0, 80)}`} onClick={() => onPractise(asked[0]!.question)}>Practise it</button>
            </li>))}</ul>
        </details>))}
    </details>
  );
}
