"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import { OPEN_PDF_EVENT } from "@/lib/hudEvents";
import AskedAgain from "./AskedAgain";
import s from "./Hud.module.css";

interface StudyView {
  sources: Array<{ id: string; label: string; folder?: string; files: number; pages: number; problems: Array<{ name: string; problem: string }> }>;
  waiting: number;
  made: {
    making?: { title: string; step: string; waiting: number };
    papers: Array<{ id: string; title: string; pages: number; version: number }>;
  };
  /** What the student told Bakshi; null until they do. */
  plan: {
    about: string; style: string; rules: string[];
    subjects: Array<{ name: string; exams: Array<{ name: string; date: string; when: string; mark?: string }>; done: number; hard: string[]; alone: string[] }>;
    mistakes: Array<{ topic: string; text: string; fixed: boolean }>;
  } | null;
}

const ACCEPT = ".pdf,.docx,.pptx,.txt,.md,.csv,.c,.h,.cpp,.py,.java,.js,.png,.jpg,.jpeg,.zip";

/** The Files button and card in the chat. Files can be pasted or dropped anywhere on the screen. */
export default function StudyFiles({ onPractise }: { onPractise: (question: string) => void }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<StudyView | null>(null);
  const [held, setHeld] = useState<File[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/study", { cache: "no-store", headers: deviceAuthHeaders(), signal });
      if (response.ok) setView(await response.json() as StudyView);
      else setNotice("Course files are unavailable. Reload this window to try again.");
    } catch { if (!signal?.aborted) setNotice("Course files are unavailable. Reload this window to try again."); }
  }, []);

  useEffect(() => {
    // On the window: in a voice talk nothing has the focus, and the message box is locked while he thinks.
    const take = (event: Event, data: DataTransfer | null) => {
      // Text copied from Word brings a picture of itself along; that is still a text paste.
      if (!data?.types.includes("Files") || data.types.includes("text/plain")) return;
      event.preventDefault();
      const items = [...data.items].filter(item => item.kind === "file");
      const files = items.filter(item => !item.webkitGetAsEntry()?.isDirectory).flatMap(item => item.getAsFile() ?? []);
      setHeld(files);
      setNotice(files.length < items.length || !items.length ? "A folder can't be pasted or dropped. Press “Add a folder” and choose it there." : "");
      setOpen(true);
    };
    const onPaste = (event: ClipboardEvent) => take(event, event.clipboardData);
    const onDrop = (event: DragEvent) => take(event, event.dataTransfer);
    // Without this the browser leaves Bakshi to show the dropped file.
    const onDragOver = (event: DragEvent) => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); };
    window.addEventListener("paste", onPaste);
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragover", onDragOver);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragover", onDragOver);
    };
  }, []);

  const making = view?.made.making;
  const waiting = (view?.waiting ?? 0) + (making ? 1 : 0);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void load(controller.signal);
    const timer = waiting ? setInterval(() => void load(controller.signal), 3_000) : undefined;
    return () => { controller.abort(); clearInterval(timer); };
  }, [open, waiting, load]);

  async function change(body: { action: "folder" | "forget-plan" | "stop-pdf" } | { action: "remove" | "delete-pdf"; id: string }) {
    setBusy(true);
    setNotice(body.action === "folder" ? "Choose the folder in the Windows window that opened." : "");
    try {
      const response = await fetch("/api/study", { method: "POST", headers: { "Content-Type": "application/json", ...deviceAuthHeaders() }, body: JSON.stringify(body) });
      const result = await response.json() as StudyView & { error?: string };
      if (response.ok) setView(result);
      setNotice(response.ok ? "" : result.error ?? "That did not work. Please try again.");
    } catch { setNotice("That did not work. Please try again."); }
    setBusy(false);
  }

  async function upload(files: File[]) {
    setBusy(true);
    setHeld([]);
    const problems: string[] = [];
    let added = 0;
    let skipped = 0;
    for (const [i, file] of files.entries()) {
      setNotice(`Adding ${file.name} (${i + 1} of ${files.length})…`);
      try {
        const response = await fetch("/api/study/upload", { method: "POST", body: file,
          headers: { "Content-Type": "application/octet-stream", "X-Bakshi-File-Name": encodeURIComponent(file.name), ...deviceAuthHeaders() } });
        const result = await response.json() as StudyView & { added: number; skipped: number; error?: string };
        if (!response.ok) { problems.push(`${file.name}: ${result.error ?? "not added."}`); continue; }
        setView(result);
        added += result.added;
        skipped += result.skipped;
      } catch { problems.push(`${file.name}: not added.`); }
    }
    setNotice([added ? `Added ${added} file${added === 1 ? "" : "s"}.` : "", skipped ? `${skipped} inside the zip can't be read by Bakshi.` : "", ...problems].filter(Boolean).join(" "));
    setBusy(false);
  }

  const isNew = !view?.sources.length;
  return (
    <>
      {open && (
        <section className={s.studyCard} aria-label="Course files">
          <h2>Course files</h2>
          {(isNew || held.length > 0) && (
            <p>Give Bakshi your notes, slides and old papers. He reads them on this PC. When you ask about them or want a PDF from them, the pages it needs go to Gemini.</p>
          )}
          {held.length > 0 && (
            <div className={s.approvalActions}>
              <button type="button" className={s.primary} disabled={busy} onClick={() => void upload(held)}>
                Add {held.length === 1 ? held[0].name : `${held.length} files`}
              </button>
              <button type="button" disabled={busy} onClick={() => setHeld([])}>Cancel</button>
            </div>
          )}
          {view && view.sources.length > 0 && (
            <ul className={s.list}>
              {view.sources.map(source => (
                <li key={source.id}>
                  <span title={source.folder}>
                    {source.label}: {source.files} {source.files === 1 ? "file" : "files"}, {source.pages} {source.pages === 1 ? "page" : "pages"}
                    {source.problems.length > 0 && (
                      <details><summary>{source.problems.length} could not be read</summary>
                        {source.problems.map(({ name, problem }) => <p key={name}>{name}: {problem}</p>)}
                      </details>
                    )}
                  </span>
                  <button type="button" className={s.smallBtn} disabled={busy} onClick={() => {
                    // One click here erased a whole semester (owner, 2026-12-26).
                    const count = `${source.files} ${source.files === 1 ? "file" : "files"}`;
                    if (window.confirm(source.folder ? `Forget “${source.label}” (${count})? The folder itself stays as it is.` : `Delete all ${count} you added in the chat? This can't be undone.`)) void change({ action: "remove", id: source.id });
                  }}>
                    {source.folder ? "Forget" : "Delete all"}<span className={s.srOnly}> {source.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {view && (making || view.made.papers.length > 0) && (
            <details open>
              <summary>PDFs Bakshi made</summary>
              <ul className={s.list}>
                {making && (
                  <li>
                    <span role="status">{making.title}. {making.step}…{making.waiting > 0 && ` ${making.waiting} more after this one.`}</span>
                    <button type="button" className={s.smallBtn} disabled={busy} onClick={() => void change({ action: "stop-pdf" })}>Stop</button>
                  </li>
                )}
                {view.made.papers.map(({ id, title, pages, version }) => (
                  <li key={id}>
                    <span>{title}, {pages} {pages === 1 ? "page" : "pages"}{version > 1 && `, corrected ${version - 1} ${version === 2 ? "time" : "times"}`}</span>
                    <button type="button" className={s.smallBtn} onClick={() => { setOpen(false); window.dispatchEvent(new CustomEvent(OPEN_PDF_EVENT, { detail: { id } })); }}>
                      Open<span className={s.srOnly}> {title}</span>
                    </button>
                    <button type="button" className={s.smallBtn} disabled={busy} onClick={() => { if (window.confirm(`Delete “${title}” with all its versions?`)) void change({ action: "delete-pdf", id }); }}>
                      Delete<span className={s.srOnly}> {title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!isNew && <AskedAgain onPractise={question => { setOpen(false); onPractise(question); }} />}
          {view?.plan && (
            <details>
              <summary>What Bakshi knows about your studies</summary>
              {view.plan.about && <p>{view.plan.about}</p>}
              {view.plan.rules.length > 0 && <p>Your rules: {view.plan.rules.join(" ")}</p>}
              <ul className={s.list}>
                {view.plan.subjects.map(({ name, exams, done, hard, alone }) => (
                  <li key={name}>
                    <span>
                      {[name, ...exams.map(exam => `${exam.name}: ${exam.mark ?? exam.when}`)].join(", ")}
                      {done > 0 && `, ${done} ${done === 1 ? "topic" : "topics"} done`}
                      {hard.length > 0 && `, hard: ${hard.join(", ")}`}
                      {alone.length > 0 && `. You don't need Bakshi for: ${alone.join(", ")}`}
                    </span>
                  </li>
                ))}
              </ul>
              {view.plan.mistakes.length > 0 && (
                <details>
                  <summary>Your mistakes: {view.plan.mistakes.filter(({ fixed }) => fixed).length} of {view.plan.mistakes.length} solved alone since</summary>
                  <ul className={s.list}>{view.plan.mistakes.map(({ topic, text, fixed }, i) => <li key={i}><span>{fixed ? "Solved. " : ""}{topic}: {text}</span></li>)}</ul>
                </details>
              )}
              <p className={s.fine}>To correct something, just tell him. This stays on this PC and goes to Gemini only when you study with him.</p>
              <button type="button" className={s.smallBtn} disabled={busy} onClick={() => { if (window.confirm("Forget your course, exams, marks, rules and progress? Your files stay.") && window.confirm("Last check: Bakshi forgets all of it and this can't be undone. Really forget it?")) void change({ action: "forget-plan" }); }}>
                Forget all of it
              </button>
            </details>
          )}
          {held.length === 0 && (
            <div className={s.approvalActions}>
              <button type="button" className={isNew ? s.primary : undefined} disabled={busy} onClick={() => void change({ action: "folder" })}>Add a folder</button>
              <button type="button" disabled={busy} onClick={() => picker.current?.click()}>Add files or a zip</button>
            </div>
          )}
          <p className={s.fine} role="status">
            {notice || (view?.waiting ? `Reading… ${view.waiting} left. You can already ask; scanned pages take longest.` : isNew ? (view?.plan ? "" : "Or just say “Help me study for my exams”, and he asks what he needs.") : "Try: “Make a PDF of the important questions with answers.”")}
          </p>
        </section>
      )}
      <input ref={picker} type="file" multiple accept={ACCEPT} hidden
        onChange={event => { const files = [...event.target.files ?? []]; event.target.value = ""; if (files.length) void upload(files); }} />
      <button type="button" className={s.attach} aria-label="Course files" title="Course files" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5 12 19.4a5 5 0 0 1-7.1-7.1l8.3-8.2a3.4 3.4 0 0 1 4.8 4.8l-8.2 8.2a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4" /></svg>
      </button>
    </>
  );
}
