"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { preparePhoto } from "../../student-web/lib/photo.ts";
import { call, result, said } from "./call.ts";

export interface DeskFile { id: string; name: string; pages?: number; problem?: string }
export interface ClassFiles { subject: string; files: string[] }
interface List { files: DeskFile[]; reading: number; shared: ClassFiles[] }

const BIG = 40 * 1024 * 1024;

export default function Files({ files, setFiles, shared, setShared, google, onRead }: { files: DeskFile[]; setFiles: (files: DeskFile[]) => void; shared: ClassFiles[]; setShared: (shared: ClassFiles[]) => void; google: boolean; onRead: () => void }) {
  const [reading, setReading] = useState(0);
  const [sending, setSending] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const picker = useRef<HTMLInputElement>(null);

  const show = useCallback((list: List) => { setFiles(list.files); setReading(list.reading); setShared(list.shared); }, [setFiles, setShared]);
  const load = useCallback(() => call<List>("/api/files").then(show, problem => setProblems([said(problem)])), [show]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!reading) return; const timer = setInterval(load, 3_000); return () => clearInterval(timer); }, [reading, load]);
  // Scanned pages count, so what is left today is asked again once they are read.
  useEffect(() => { if (!reading && files.length) onRead(); }, [reading, files.length, onRead]);

  async function add(chosen: File[]) {
    const failed: string[] = [];
    setProblems([]);
    for (const [i, file] of chosen.entries()) {
      setSending(`Adding ${i + 1} of ${chosen.length}: ${file.name}`);
      try {
        let name = file.name;
        let body: Blob = file;
        if (file.type.startsWith("image/")) {
          const photo = await preparePhoto(file).catch(() => undefined);
          if (!photo) throw new Error("This photo could not be opened.");
          body = photo;
          name = `${name.replace(/\.\w+$/, "")}.jpg`;
        }
        if (body.size > BIG) throw new Error("It is bigger than 40 MB.");
        show(await result<List>(await fetch(`/api/files?name=${encodeURIComponent(name)}`, { method: "POST", body })));
      } catch (problem) { failed.push(`${file.name}: ${said(problem)}`); }
    }
    setSending("");
    setProblems(failed);
  }

  async function remove({ id, name }: DeskFile) {
    if (!confirm(`Remove “${name}”? Bakshi forgets what is in it. PDFs you made from it stay.`)) return;
    try { await call(`/api/files/${id}`, { method: "DELETE" }); await load(); } catch (problem) { setProblems([said(problem)]); }
  }

  return (
    <section className="files" aria-labelledby="files">
      <h2 id="files">Files</h2>
      <p className="quiet">Notes, slides, old papers and photos of pages. Other students can't see them.{google && " Google may read what is used for an answer, so nothing personal."}</p>
      <input ref={picker} type="file" multiple hidden accept=".pdf,.docx,.pptx,.txt,.md,.csv,.c,.h,.cpp,.py,.java,.js,image/*" onChange={event => { const chosen = [...event.target.files ?? []]; event.target.value = ""; if (chosen.length) void add(chosen); }} />
      <button type="button" disabled={!!sending} onClick={() => picker.current?.click()}>Add files</button>
      {sending && <p role="status">{sending}</p>}
      {!sending && reading > 0 && <p role="status">Reading {reading} {reading === 1 ? "file" : "files"}…</p>}
      {problems.map(problem => <p className="error" role="alert" key={problem}>{problem}</p>)}
      <ul>{files.map(file => (
        <li key={file.id}><div><span>{file.name}</span><small className={file.problem ? "bad" : undefined}>{file.problem ?? (file.pages ? `${file.pages} ${file.pages === 1 ? "page" : "pages"}` : "Waiting")}</small></div>
          <button className="drop" type="button" aria-label={`Remove ${file.name}`} onClick={() => remove(file)}>×</button></li>))}</ul>
      {shared.length > 0 && <>
        <h3>Class files</h3>
        <p className="quiet">Already here for everyone. Ask about them, or make a PDF from them. They can't be downloaded.</p>
        {shared.map(({ subject, files: names }) => <details key={subject}><summary>{subject} <small>{names.length} {names.length === 1 ? "file" : "files"}</small></summary><ul>{names.map((name, i) => <li key={i}>{name}</li>)}</ul></details>)}
      </>}
    </section>
  );
}
