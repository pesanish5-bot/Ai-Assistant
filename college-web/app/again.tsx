"use client";

import { useEffect, useState } from "react";
import { markdown } from "../../core/studyPage.ts";
import type { Repeat } from "../lib/repeats.ts";
import { call, said } from "./call.ts";

interface Subject { subject: string; papers: string[]; repeats: Repeat[] }

// Everything in the text is escaped by markdown(); only its own tags come out.
const Question = ({ text }: { text: string }) => <div className="answer" dangerouslySetInnerHTML={{ __html: markdown(text) }} />;

export default function Again({ open, onFiles, onPractise }: { open: boolean; onFiles: () => void; onPractise: (question: string) => void }) {
  const [subjects, setSubjects] = useState<Subject[]>();
  const [error, setError] = useState("");
  // Each time it opens: a paper may have been added since.
  useEffect(() => { if (open) call<{ subjects: Subject[] }>("/api/repeats").then(answer => { setSubjects(answer.subjects); setError(""); }, problem => setError(said(problem))); }, [open]);

  return (
    <section className="again" aria-labelledby="again">
      <h2 id="again">What keeps coming back</h2>
      <p className="quiet">Questions from old papers that were asked again, the same or very similar, sometimes with other numbers. This is what already happened, not a promise about your exam.</p>
      {error ? <p className="error" role="alert">{error}</p> : !subjects ? <p role="status">Comparing the papers…</p> : !subjects.length && <p>There are no old papers yet. Add at least two of one subject.</p>}
      {subjects?.map(({ subject, papers, repeats }) => (
        <details key={subject} open={subjects.length === 1}>
          <summary>{subject} <small>{repeats.length ? `${repeats.length} asked again` : papers.length > 1 ? "nothing asked again" : "only one paper"}</small></summary>
          <p className="quiet">Compared: {papers.join(", ")}.{papers.length < 2 && " It takes at least two."}</p>
          <ul>{repeats.map(({ asked }) => (
            <li key={asked[0]!.paper + asked[0]!.question}><div>
              <Question text={asked[0]!.question} />
              <small>In {asked.length} papers: {asked.map(({ paper }) => paper).join(", ")}</small>
              <details><summary>How it was asked before</summary>{asked.slice(1).map(({ paper, question }) => <div key={paper}><small>{paper}</small><Question text={question} /></div>)}</details>
              <button type="button" aria-label={`Practise: ${asked[0]!.question.slice(0, 80)}`} onClick={() => onPractise(asked[0]!.question)}>Practise it</button>
            </div></li>))}</ul>
        </details>))}
      {subjects && <><p className="quiet">Only words are compared, so check the original paper: a badly read scan can hide a question or mix two. A paper is found by its file name, for example “Question paper 2025”.</p>
        <button type="button" onClick={onFiles}>Add old papers</button></>}
    </section>
  );
}
