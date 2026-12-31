"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { boardPage, CODE_KINDS, codeMessage, MOST_LINES, ONLY_WRITTEN, PYTHON_FILES, PYTHON_PAGE, RUN_LIMIT_MS, START_LIMIT_MS, STARTS, type CodeKind } from "@/lib/codeBoard";
import { deviceAuthHeaders } from "@/lib/deviceToken";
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
  return { kind: "python", code: STARTS };
}

let python: Promise<Record<string, ArrayBuffer>> | undefined;
/** Python's own files, fetched once from this PC. */
function pythonFiles() {
  python ??= Promise.all(PYTHON_FILES.map(async name => {
    const response = await fetch(`/python/${name}`);
    if (!response.ok) throw new Error();
    return [name, await response.arrayBuffer()] as const;
  })).then(Object.fromEntries);
  python.catch(() => { python = undefined; });
  return python;
}

/** The student writes here, beside the conversation; Bakshi only sees what they show him. */
export default function CodeView({ onOpen, onShow }: { onOpen: () => void; onShow: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const [codes, setCodes] = useState<Codes>({ kind: "python", code: STARTS });
  const [run, setRun] = useState<{ id: string; page?: string; give?: object; noLines?: boolean } | null>(null);
  /** The frame with Python in it: 0 is none, a new number is a fresh one. */
  const [box, setBox] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const python3 = useRef({ loaded: false, busy: false });
  const [typed, setTyped] = useState("");
  /** Only the newest press of Run may still start something. */
  const turn = useRef(0);
  const [lines, setLines] = useState<{ error: boolean; text: string }[]>([]);
  const [note, setNote] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const numbers = useRef<HTMLPreElement>(null);
  const { kind } = codes, code = codes.code[kind];

  useEffect(() => {
    const show = () => { setCodes(load()); setOpen(true); onOpen(); };
    const hide = () => { setOpen(false); setRun(null); setBox(0); };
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
    const end = () => { setRun(null); if (run.give) setBox(0); };
    const tooLong = () => { end(); setNote(`Stopped after ${RUN_LIMIT_MS / 1_000} seconds. Is there a loop that never ends?`); };
    let stop = run.give ? setTimeout(() => { end(); setNote("Python did not start. Press Run again."); }, START_LIMIT_MS) : setTimeout(tooLong, RUN_LIMIT_MS);
    const hear = ({ data }: MessageEvent) => {
      if (data?.run !== run.id) return;
      if (data.kind === "ready") { clearTimeout(stop); stop = setTimeout(tooLong, RUN_LIMIT_MS); setNote("Running…"); return; }
      if (data.kind === "end") { clearTimeout(stop); if (run.give) python3.current.busy = false; setNote("Finished."); return; }
      const text = `${data.line > 0 && !run.noLines ? `Line ${Number(data.line)}: ` : ""}${String(data.text).slice(0, 4_000)}`;
      setLines(now => now.length < MOST_LINES - 1 ? [...now, { error: data.kind === "error", text }]
        : now.length < MOST_LINES ? [...now, { error: false, text: `Only the first ${MOST_LINES - 1} lines are shown.` }] : now);
    };
    window.addEventListener("message", hear);
    if (run.give && python3.current.loaded) frame.current?.contentWindow?.postMessage(run.give, "*");
    return () => { clearTimeout(stop); window.removeEventListener("message", hear); };
  }, [run]);

  if (!open) return null;

  const start = async () => {
    const mine = ++turn.current, id = crypto.randomUUID();
    setLines([]); setRun(null); setNote("");
    if (ONLY_WRITTEN.includes(kind)) { setNote(`${CODE_KINDS[kind]} can't run in here. Press Copy, run it in your own editor, and tell Bakshi what it printed.`); return; }
    if (kind === "python" || kind === "sql") {
      setNote("Starting…");
      const files = await pythonFiles().catch(() => null);
      if (mine !== turn.current) return;
      if (!files) { setNote("Python could not be loaded. Press Run again."); return; }
      const warm = box > 0 && python3.current.loaded && !python3.current.busy;
      if (!warm) { python3.current.loaded = false; setBox(now => now + 1); }
      python3.current.busy = true;
      setRun({ id, give: { id, code, kind, input: typed, ...(warm ? {} : { files }) } });
    } else if (kind === "typescript") {
      setNote("Checking the types…");
      const response = await fetch("/api/code/typescript", { method: "POST", headers: { "Content-Type": "application/json", ...deviceAuthHeaders() }, body: JSON.stringify({ code }) }).catch(() => null);
      const found = await response?.json().catch(() => null) as { js: string | null; exact: boolean; errors: { line: number; text: string }[]; error?: string } | null | undefined;
      if (mine !== turn.current) return;
      if (!found?.errors) { setNote(found?.error ?? "TypeScript could not be checked right now."); return; }
      setLines(found.errors.map(({ line, text }) => ({ error: true, text: `Line ${line}: ${text}` })));
      if (found.js === null) setNote("Not run: this is not TypeScript yet."); else { setNote("Running…"); setRun({ id, page: boardPage("javascript", found.js, id), noLines: !found.exact }); }
    } else setRun({ id, page: boardPage(kind as "javascript" | "html", code, id) });
  };
  const wide = kind === "python" || ONLY_WRITTEN.includes(kind) ? "    " : "  ";
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const box = event.currentTarget;
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void start(); }
    else if (event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.altKey) { event.preventDefault(); document.execCommand("insertText", false, wide); }
    else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      const before = box.value.slice(0, box.selectionStart), line = before.slice(before.lastIndexOf("\n") + 1);
      const more = /[{([:]\s*$/.test(line) ? wide : "";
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
        <select value={kind} aria-label="Language" onChange={event => { setCodes({ ...codes, kind: event.target.value as CodeKind }); turn.current++; setRun(null); setLines([]); setNote(""); }}>
          {Object.entries(CODE_KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <button type="button" className={s.smallBtn} onClick={() => { setOpen(false); setRun(null); setBox(0); }}>Close</button>
      </header>
      <div className={s.codeBox}>
        <pre ref={numbers} aria-hidden="true">{code.split("\n").map((_, n) => n + 1).join("\n")}</pre>
        <textarea ref={area} value={code} wrap="off" spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Code. Tab makes a space; Shift and Tab leaves the box."
          onChange={event => setCodes({ ...codes, code: { ...codes.code, [kind]: event.target.value } })} onKeyDown={keys}
          onScroll={event => { numbers.current!.scrollTop = event.currentTarget.scrollTop; }} />
      </div>
      {kind === "python" && /\binput\s*\(/.test(code) && <label className={s.codeTyped}>What you type in, one line for each input()
        <textarea rows={2} value={typed} spellCheck={false} onChange={event => setTyped(event.target.value)} />
      </label>}
      <div className={s.codeActions}>
        <button type="button" className={s.smallBtn} title="Ctrl + Enter" onClick={() => void start()}>Run</button>
        <button type="button" className={s.smallBtn} onClick={showHim}>Show Bakshi</button>
        <button type="button" className={s.smallBtn} onClick={() => { navigator.clipboard.writeText(code).then(() => setNote("Copied."), () => setNote("Copying did not work. Select the code and press Ctrl + C.")); }}>Copy</button>
        <span role="status">{note}</span>
      </div>
      {lines.length > 0 && <pre className={s.codeOut} aria-label="What it printed">{lines.map(({ error, text }, n) => <span key={n} data-error={error || undefined}>{text}{"\n"}</span>)}</pre>}
      {run?.page && <iframe key={run.id} sandbox="allow-scripts" srcDoc={run.page} title="What your page shows" hidden={kind !== "html"} />}
      {box > 0 && <iframe key={`python-${box}`} ref={frame} sandbox="allow-scripts" srcDoc={PYTHON_PAGE} title="Python" hidden onLoad={event => { python3.current.loaded = true; if (run?.give) event.currentTarget.contentWindow?.postMessage(run.give, "*"); }} />}
    </section>
  );
}
