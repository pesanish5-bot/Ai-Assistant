"use client";

import { useEffect, useState } from "react";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import { TEST_CHECKS, TEST_CHECK_NOTE_LIMIT, WORKSHEET, WORKSHEET_TITLE, type TestCheckId, type TestCheckRecords } from "@/lib/testChecklist";
import s from "./Hud.module.css";

export default function TestChecklistPanel() {
  const [checks, setChecks] = useState<TestCheckRecords | null>(null);
  const [drafts, setDrafts] = useState<Partial<Record<TestCheckId, string>>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/test-checklist", { cache: "no-store", headers: deviceAuthHeaders(), signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const body = await response.json() as { checks: TestCheckRecords };
        if (!controller.signal.aborted) setChecks(body.checks);
      })
      .catch(() => { if (!controller.signal.aborted) setNotice("Checklist unavailable. Reload this window to try again."); });
    return () => controller.abort();
  }, []);

  async function mark(id: TestCheckId, status: "pass" | "fail" | "reset") {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/test-checklist", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
        body: JSON.stringify(status === "reset" ? { id, status } : { id, status, note: drafts[id] ?? checks?.[id]?.note ?? "" }),
      });
      if (!response.ok) throw new Error();
      setChecks(((await response.json()) as { checks: TestCheckRecords }).checks);
      setDrafts(current => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      setNotice(status === "reset" ? "Check reset." : "Check saved.");
    } catch {
      setNotice("Could not save the check. Your draft is still here.");
    } finally {
      setBusy(false);
    }
  }

  const steps = (list: ReadonlyArray<(typeof TEST_CHECKS)[number]>) => checks && <ol aria-busy={busy}>
          {list.map(({ id, label }) => {
            const row = checks[id];
            const value = drafts[id] ?? row?.note ?? "";
            return (
              <li key={id}>
                <p id={"check-title-" + id}>{label}</p>
                <div className={s.checkButtons} role="group" aria-labelledby={"check-title-" + id}>
                  <button type="button" className={s.smallBtn} aria-pressed={row?.status === "pass"} disabled={busy}
                    onClick={() => void mark(id, "pass")}>✓ Pass</button>
                  <button type="button" className={s.smallBtn} aria-pressed={row?.status === "fail"} disabled={busy}
                    onClick={() => void mark(id, "fail")}>✗ Fail</button>
                  <button type="button" className={s.smallBtn} disabled={busy || (!row && !value)}
                    onClick={() => void mark(id, "reset")}>Reset</button>
                </div>
                <input value={value} maxLength={TEST_CHECK_NOTE_LIMIT} disabled={busy}
                  aria-label={"Optional note: " + label} placeholder="Optional note"
                  onChange={event => setDrafts({ ...drafts, [id]: event.target.value })} />
              </li>
            );
          })}
        </ol>;

  return (
    <section className={s.panel} aria-label="Test checklist">
      <details className={s.checklist} open>
        <summary>{WORKSHEET_TITLE}</summary>
        <p className={s.panelHint}>Today&rsquo;s work, in the order to try it, about 30 minutes. Mark Pass or Fail after trying each step, and write what went wrong. Notes stay on this PC and are not printed in the beta report.</p>
        <p className={s.panelHint} role="status">{checks ? `${WORKSHEET.filter(({ id }) => checks[id]).length} of ${WORKSHEET.length} done. ${notice}` : notice || "Loading checklist…"}</p>
        {steps(WORKSHEET)}
      </details>
      <details className={s.checklist}>
        <summary>Earlier checks</summary>
        {steps(TEST_CHECKS.slice(WORKSHEET.length))}
      </details>
    </section>
  );
}
