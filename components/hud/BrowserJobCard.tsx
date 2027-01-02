"use client";

import { useEffect, useState } from "react";
import type { BrowserJobView } from "@/core/browserJob";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import s from "./Hud.module.css";

/** The job in Bakshi's browser, asked for once a second while the HUD is on screen. */
export function useBrowserJob() {
  const [job, setJob] = useState<BrowserJobView | null>(null);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      if (!document.hidden) {
        try {
          const response = await fetch("/api/own-browser/job", { cache: "no-store", headers: deviceAuthHeaders(), signal: AbortSignal.timeout(4_000) });
          if (response.ok && !stopped) setJob((await response.json() as { job: BrowserJobView | null }).job);
        } catch { /* Keep the last news; the next look is a second away. */ }
      }
      if (!stopped) timer = setTimeout(poll, 1_000);
    }
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, []);
  return [job, setJob] as const;
}

const CHECKED = { yes: "Done and checked", no: "Not done", unknown: "Could not be checked" };

export default function BrowserJobCard({ job, onChange }: { job: BrowserJobView; onChange: (job: BrowserJobView | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const { question } = job;
  const ended = job.phase === "done" || job.phase === "stopped";

  async function send(body: object) {
    setBusy(true);
    const response = await fetch("/api/own-browser/job", {
      method: "POST", headers: { "Content-Type": "application/json", ...deviceAuthHeaders() }, body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    if (response?.ok) onChange((await response.json() as { job: BrowserJobView | null }).job);
    setNotice(response?.ok ? "" : response?.status === 409 ? "That question is no longer open." : "That did not work. Please try again.");
  }

  if (question) return (
    <div className={s.jobCard} role="alertdialog" aria-label={`Should Bakshi press ${question.label}?`}>
      <h2>Press “{question.label}” on {job.host}?</h2>
      {question.filled.length > 0 && (
        <dl>
          {question.filled.map(({ label, text }) => <div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}
        </dl>
      )}
      <p className={s.panelHint}>This may send, save or change something there. Look at the page first. Without an answer in 2 minutes he leaves it.</p>
      <div className={s.approvalActions}>
        <button type="button" className={s.primary} disabled={busy} onClick={() => void send({ action: "answer", id: question.id, allowed: true })}>Yes, press it</button>
        <button type="button" disabled={busy} onClick={() => void send({ action: "answer", id: question.id, allowed: false })}>No</button>
      </div>
      <p className={s.panelHint} role="status">{notice}</p>
    </div>
  );

  return (
    <div className={s.jobCard}>
      <p className={s.panelHint}>{job.goal}</p>
      {ended && job.checked && <p><strong>{CHECKED[job.checked]}</strong></p>}
      <p role="status">{ended ? job.answer : job.steps.at(-1) ?? "Opening the page…"}</p>
      {job.steps.length > 0 && (
        <details>
          <summary>{job.steps.length} {job.steps.length === 1 ? "step" : "steps"}</summary>
          <ol>{job.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
        </details>
      )}
      {ended && <button type="button" className={s.smallBtn} disabled={busy} onClick={() => void send({ action: "dismiss", id: job.id })}>Close result</button>}
      {notice && <p className={s.panelHint} role="status">{notice}</p>}
    </div>
  );
}
