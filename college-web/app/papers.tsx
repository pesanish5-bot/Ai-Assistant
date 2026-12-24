"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { call, said } from "./call.ts";
import type { ClassFiles, DeskFile } from "./files.tsx";

interface Paper { id: string; title: string; pages: number; parts: string[]; notes: string[] }
interface View { making?: { title: string; step: string; waiting: number }; papers: Paper[]; said: string[] }

const KINDS = [["important_questions", "Important questions with answers"], ["solved_questions", "Solve the questions in my files"], ["formulas", "Formula sheet"], ["revision", "Last-minute revision"], ["notes", "Notes"], ["guide", "Complete exam guide"], ["mock_exam", "Mock exam"]] as const;

export default function Papers({ files, shared, left, onMade }: { files: DeskFile[]; shared: ClassFiles[]; left?: number; onMade: () => void }) {
  const [view, setView] = useState<View>({ papers: [], said: [] });
  const [kind, setKind] = useState<string>(KINDS[0][0]);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [from, setFrom] = useState<"own" | "class">("own");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const making = view.making !== undefined;
  const was = useRef(false);

  const load = useCallback(() => call<View>("/api/papers").then(setView, problem => setError(said(problem))), []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (was.current && !making) onMade();
    was.current = making;
    if (!making) return;
    const timer = setInterval(load, 3_000);
    return () => clearInterval(timer);
  }, [making, load, onMade]);

  const usable = files.filter(file => !file.problem);
  const own = usable.length > 0 && (from === "own" || !shared.length);
  async function make(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      setView(await call<View>("/api/papers", { method: "POST", body: { kind, subject: fields.get("subject"), topics: fields.get("topics"), count: Number(fields.get("count")), wishes: fields.get("wishes"), files: own ? usable.filter(({ id }) => !skipped.has(id)).map(({ id }) => id) : [] } }));
      setOpen(false);
      onMade();
    } catch (problem) { setError(said(problem)); }
    setBusy(false);
  }
  async function act(path: string) { try { await call(path, { method: "DELETE" }); await load(); } catch (problem) { setError(said(problem)); } }

  return (
    <section className="pdfs" aria-labelledby="pdfs">
      <h2 id="pdfs">PDFs</h2>
      <p className="quiet">Made from your files and checked a second time. {left !== undefined && `${left} left today.`}</p>
      {!open && <button type="button" disabled={left === 0} onClick={() => setOpen(true)}>Make a PDF</button>}
      {open && (
        <form onSubmit={make}>
          <label>What<select value={kind} onChange={event => setKind(event.target.value)}>{KINDS.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
          <label>Subject<input name="subject" required maxLength={60} list="class-subjects" /></label>
          <datalist id="class-subjects">{shared.map(({ subject }) => <option key={subject} value={subject} />)}</datalist>
          {usable.length > 0 && shared.length > 0 && <label>Made from<select value={from} onChange={event => setFrom(event.target.value === "class" ? "class" : "own")}><option value="own">My own files</option><option value="class">The class files of this subject</option></select></label>}
          <label>Topics or units<input name="topics" maxLength={400} aria-describedby="topics-hint" /><small id="topics-hint">With commas between them. Empty means everything.</small></label>
          {/questions|exam|guide/.test(kind) && <label>How many questions<input name="count" type="number" min={1} max={40} inputMode="numeric" /><small>Empty: Bakshi chooses.</small></label>}
          <label>Anything else<input name="wishes" maxLength={500} /></label>
          {own ? (
            <fieldset><legend>From these files</legend>{usable.map(({ id, name }) => <label className="tick" key={id}><input type="checkbox" checked={!skipped.has(id)} onChange={({ target }) => setSkipped(old => { const next = new Set(old); if (target.checked) next.delete(id); else next.add(id); return next; })} /><span>{name}</span></label>)}</fieldset>
          ) : <p className="quiet">{shared.length ? `Class files: ${shared.map(({ subject }) => subject).join(", ")}. Any other subject comes from general knowledge.` : "You have no files yet, so this will come from general knowledge, not from your course."}</p>}
          <div className="row"><button type="button" onClick={() => setOpen(false)}>Cancel</button><button className="main" type="submit" disabled={busy}>{busy ? "Starting…" : "Make it"}</button></div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {view.said.map(text => <p className="error" role="status" key={text}>{text}</p>)}
      {view.making && <div className="making" role="status"><span className="orb" aria-hidden="true" /><div><strong>{view.making.title}</strong><small>{view.making.step}{view.making.waiting ? `, ${view.making.waiting} waiting` : ""}</small></div><button type="button" onClick={() => act("/api/papers")}>Stop</button></div>}
      {making && <p className="quiet">This takes a few minutes. You can go on studying, or close the page.</p>}
      <ul>{view.papers.map(paper => (
        <li key={paper.id}><div><a href={`/api/papers/${paper.id}`} target="_blank" rel="noopener">{paper.title}</a><small>{paper.pages} {paper.pages === 1 ? "page" : "pages"}{paper.notes.length ? `. ${paper.notes.join(" ")}` : ""}</small></div>
          <a className="button" href={`/api/papers/${paper.id}?download`} aria-label={`Download ${paper.title}`}>Download</a>
          <button className="drop" type="button" aria-label={`Delete ${paper.title}`} onClick={() => { if (confirm(`Delete “${paper.title}”? This can't be undone.`)) void act(`/api/papers/${paper.id}`); }}>×</button></li>))}</ul>
    </section>
  );
}
