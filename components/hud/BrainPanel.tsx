"use client";

import { useEffect, useState } from "react";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import { brainPrivacy } from "@/lib/brainPrivacy";
import s from "./Hud.module.css";

interface BrainState {
  default: { provider: string; model: string | null };
  chosen: string | null;
  active: { provider: string; model: string | null };
}

/**
 * Shows the brain in use. The OpenRouter model list was removed (2026-12-21, owner):
 * free OpenRouter models were slower and some refused every request. A choice saved
 * before then can still be cleared here.
 */
export default function BrainPanel() {
  const [state, setState] = useState<BrainState | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/brain", { cache: "no-store", headers: deviceAuthHeaders(), signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        if (!controller.signal.aborted) setState(await response.json() as BrainState);
      })
      .catch(() => { if (!controller.signal.aborted) setNotice("Brain settings unavailable. Reload this window to try again."); });
    return () => controller.abort();
  }, []);

  async function useDefault() {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/brain", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
        body: JSON.stringify({ model: null }),
      });
      const body = await response.json() as Partial<BrainState> & { error?: string };
      if (!response.ok) { setNotice(body.error ?? "Could not change the brain."); return; }
      setState(previous => previous ? { ...previous, ...body } : previous);
      setNotice("Changed. Your next message uses this brain.");
    } catch {
      setNotice("Could not reach Bakshi to change the brain.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={s.panel} aria-label="Brain">
      <h2>Brain</h2>
      <p className={s.panelHint}>
        {state ? <>Now: <strong>{state.active.model ?? "none"}</strong> ({state.active.provider})</> : "Checking the brain…"}
      </p>
      {state && brainPrivacy(state.active.provider) && <p className={s.panelHint}>{brainPrivacy(state.active.provider)!.long}</p>}
      {state?.chosen && (
        <button type="button" className={s.smallBtn} disabled={busy} onClick={() => void useDefault()}>
          Switch back to {state.default.model ?? "the default brain"}
        </button>
      )}
      <p className={s.panelHint} role="status">{notice}</p>
    </section>
  );
}
