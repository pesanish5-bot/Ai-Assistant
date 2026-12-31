"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { boardPage, CODE_KINDS, codeMessage, RUN_LIMIT_MS, STARTS, type CodeKind } from "@/lib/codeBoard";
import { OPEN_CODE_EVENT, OPEN_PDF_EVENT } from "@/lib/hudEvents";
import s from "./Hud.module.css";

const KEPT = "bakshi-code";
type Codes = { kind: CodeKind; code: Record<CodeKind, string> };
export const hasCode = () => { try { return localStorage.getItem(KEPT) !== null; } catch { return false; } };
function load(): Codes {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? "") as Codes;
    if (kept.kind in CODE_KINDS) return { kind: kept.kind, code: { ...STARTS, ...kept.code } };
  } catch { /* Nothing kept yet. */ }
  return { kind: "javascript", code: STARTS };
}

/** The student writes here, beside the conversation; Bakshi only sees what they show him. */
export default function CodeView({ onOpen, onShow }: { onOpen: () => void; onShow: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const [codes, setCodes] = useState<Codes>({ kind: "javascript", code: STARTS });
  const [run, setRun] = useState<{ id: string; page: string } | null>(null);
  const [lines, setLines] = useState<{ error: boolean; text: string }[]>([]);
  const [note, setNote] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const numbers = useRef<HTMLPreElement>(null);
  const { kind } = codes, code = codes.code[kind];

  useEffect(() => {
    const show = () => { setCodes(load()); setOpen(true); onOpen(); };
    const hide = () => { setOpen(false); setRun(null); };
    window.addEventListener(OPEN_CODE_EVENT, show);
    window.addEventListener(OPEN_PDF_EVENT, hide);
    return () => { window.removeEventListener(OPEN_CODE_EVENT, show); window.removeEventListener(OPEN_PDF_EVENT, hide); };
  }, [onOpen]);

  useEffect(() => {
    if (!open) return;
    try { localStorage.setItem(KEPT, JSON.stringify(codes)); } catch { /* A full or closed storage: the code stays on the screen. */ }
  }, [open, codes]);

  useEffect(() => {
    if (!run) return;
    const stop = setTimeout(() => { setRun(null); setNote(`Stopped after ${RUN_LIMIT_MS / 1_000} seconds. Is there a loop that never ends?`); }, RUN_LIMIT_MS);
    const hear = ({ data }: MessageEvent) => {
      if (data?.run !== run.id) return;
      if (data.kind === "end") { clearTimeout(stop); setNote(now => now || "Finished."); return; }
      const text = `${data.line > 0 ? `Line ${Number(data.line)}: ` : ""}${String(data.text).slice(0, 2_000)}`;
      setLines(now => now.length < 200 ? [...now, { error: data.kind === "error", text }] : now);
    };
    window.addEventListener("message", hear);
    return () => { clearTimeout(stop); window.removeEventListener("message", hear); };
  }, [run]);

  if (!open) return null;

  const start = () => {
    setLines([]);
    if (kind === "python") { setRun(null); setNote("Python can't run in here yet. Press Copy, run it in your own Python, and tell Bakshi what it printed."); return; }
    setNote("");
    const id = crypto.randomUUID();
    setRun({ id, page: boardPage(kind, code, id) });
  };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const box = event.currentTarget;
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); start(); }
    else if (event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.altKey) { event.preventDefault(); document.execCommand("insertText", false, kind === "python" ? "    " : "  "); }
    else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      const before = box.value.slice(0, box.selectionStart), line = before.slice(before.lastIndexOf("\n") + 1);
      const more = /[{([:]\s*$/.test(line) ? (kind === "python" ? "    " : "  ") : "";
      event.preventDefault();
      // This keeps Ctrl+Z working, which setting the value does not.
      document.execCommand("insertText", false, `\n${/^\s*/.exec(line)![0]}${more}`);
    }
  };
  const showHim = () => {
    const box = area.current!, chosen = box.value.slice(box.selectionStart, box.selectionEnd);
    const message = codeMessage(kind, chosen.trim() ? chosen : code, lines.map(({ text }) => text).join("\n"));
    if (message) onShow(message); else setNote(code.trim() ? "That is too long for one message. Select the part you are stuck on, then press Show Bakshi." : "There is no code yet.");
  };

  return (
    <section className={`${s.pdfView} ${s.codeView}`} aria-label="Your code">
      <header>
        <strong>Your code</strong>
        <select value={kind} aria-label="Language" onChange={event => { setCodes({ ...codes, kind: event.target.value as CodeKind }); setRun(null); setLines([]); setNote(""); }}>
          {Object.entries(CODE_KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <button type="button" className={s.smallBtn} onClick={() => { setOpen(false); setRun(null); }}>Close</button>
      </header>
      <div className={s.codeBox}>
        <pre ref={numbers} aria-hidden="true">{code.split("\n").map((_, n) => n + 1).join("\n")}</pre>
        <textarea ref={area} value={code} wrap="off" spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Code. Tab makes a space; Shift and Tab leaves the box."
          onChange={event => setCodes({ ...codes, code: { ...codes.code, [kind]: event.target.value } })} onKeyDown={keys}
          onScroll={event => { numbers.current!.scrollTop = event.currentTarget.scrollTop; }} />
      </div>
      <div className={s.codeActions}>
        <button type="button" className={s.smallBtn} title="Ctrl + Enter" onClick={start}>Run</button>
        <button type="button" className={s.smallBtn} onClick={showHim}>Show Bakshi</button>
        <button type="button" className={s.smallBtn} onClick={() => { navigator.clipboard.writeText(code).then(() => setNote("Copied."), () => setNote("Copying did not work. Select the code and press Ctrl + C.")); }}>Copy</button>
        <span role="status">{note}</span>
      </div>
      {lines.length > 0 && <pre className={s.codeOut} aria-label="What it printed">{lines.map(({ error, text }, n) => <span key={n} data-error={error || undefined}>{text}{"\n"}</span>)}</pre>}
      {run && <iframe key={run.id} sandbox="allow-scripts" srcDoc={run.page} title="What your page shows" hidden={kind !== "html"} />}
    </section>
  );
}
