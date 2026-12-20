"use client";

import { useEffect, useMemo, useState } from "react";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import s from "./Hud.module.css";

interface BrainOption { id: string; name: string; free: boolean; priceUnknown: boolean }
interface BrainState {
  default: { provider: string; model: string | null };
  chosen: string | null;
  active: { provider: string; model: string | null };
  openRouter: boolean;
  models: BrainOption[];
  modelsError: boolean;
}

const DEFAULT = "";

/** D-105: pick the brain; the next message uses it, no restart. */
export default function BrainPanel() {
  const [state, setState] = useState<BrainState | null>(null);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/brain?models=1", { cache: "no-store", headers: deviceAuthHeaders(), signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        if (!controller.signal.aborted) setState(await response.json() as BrainState);
      })
      .catch(() => { if (!controller.signal.aborted) setNotice("Brain settings unavailable. Reload the HUD to try again."); });
    return () => controller.abort();
  }, []);

  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const models = state?.models ?? [];
    const matches = needle ? models.filter(m => m.id.toLowerCase().includes(needle) || m.name.toLowerCase().includes(needle)) : models;
    // Keep the current choice visible even when the filter hides it.
    const chosen = state?.chosen ? models.find(m => m.id === state.chosen) : undefined;
    return chosen && !matches.includes(chosen) ? [chosen, ...matches] : matches;
  }, [state, filter]);

  async function choose(value: string) {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/brain", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
        body: JSON.stringify({ model: value === DEFAULT ? null : value }),
      });
      const body = await response.json() as Partial<BrainState> & { error?: string };
      if (!response.ok) { setNotice(body.error ?? "Could not change the brain."); return; }
      setState(previous => previous ? { ...previous, ...body, models: previous.models } : previous);
      setNotice("Changed. Your next message uses this brain.");
    } catch {
      setNotice("Could not reach Bakshi to change the brain.");
    } finally {
      setBusy(false);
    }
  }

  const chosenModel = state?.chosen ? state.models.find(m => m.id === state.chosen) : undefined;
  const defaultLabel = state ? `Default: ${state.default.model ?? "none"} (${state.default.provider})` : "Default";
  const free = shown.filter(m => m.free);
  const paid = shown.filter(m => !m.free && !m.priceUnknown);
  const unknown = shown.filter(m => m.priceUnknown);

  return (
    <section className={s.panel} aria-label="Brain">
      <h2>Brain</h2>
      <p className={s.panelHint}>
        {state ? <>Now: <strong>{state.active.model ?? "none"}</strong> ({state.active.provider})</> : "Checking the brain…"}
      </p>
      {state && !state.openRouter && (
        <p className={s.panelHint}>Add OPENROUTER_API_KEY to .env.local to choose any OpenRouter model here.</p>
      )}
      {state?.openRouter && (
        <>
          <label className={s.brainField}>
            <span>Search models</span>
            <input type="search" value={filter} onChange={event => setFilter(event.target.value)}
              placeholder="e.g. deepseek, llama, free" disabled={busy} />
          </label>
          <label className={s.brainField}>
            <span>Brain</span>
            <select value={state.chosen ?? DEFAULT} disabled={busy} onChange={event => void choose(event.target.value)}>
              <option value={DEFAULT}>{defaultLabel}</option>
              {free.length > 0 && <optgroup label={`Free (${free.length})`}>
                {free.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </optgroup>}
              {paid.length > 0 && <optgroup label={`Paid: uses OpenRouter credit (${paid.length})`}>
                {paid.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </optgroup>}
              {unknown.length > 0 && <optgroup label={`Price unknown (${unknown.length})`}>
                {unknown.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </optgroup>}
            </select>
          </label>
          {state.modelsError && <p className={s.panelHint}>Could not load OpenRouter&apos;s model list right now.</p>}
          {chosenModel?.priceUnknown && <p className={s.panelHint}>Price unknown. This model may use OpenRouter credit.</p>}
          {chosenModel && !chosenModel.free && !chosenModel.priceUnknown && <p className={s.panelHint}>This model spends OpenRouter credit on every message.</p>}
          {state.active.provider !== "gemini" && <p className={s.panelHint}>Google Search is only on with Gemini.</p>}
        </>
      )}
      <p className={s.panelHint} role="status">{notice}</p>
    </section>
  );
}
