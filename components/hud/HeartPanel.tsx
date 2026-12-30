"use client";

import { useCallback, useEffect, useState } from "react";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import s from "./Hud.module.css";

interface HeartView {
  /** null: not answered yet. */
  on: boolean | null;
  notes: Array<{ id: string; kind: string; text: string }>;
  plans: Array<{ id: string; what: string; at: string }>;
  kept: { done: number; total: number };
  worry: { level: string; why: string } | null;
  solved: Record<"now" | "before", { alone: number; total: number }>;
}

const KIND: Record<string, string> = {
  goal: "Goal", likes: "Likes", hard: "Finds hard", proud: "Proud of", upset: "Upset by", helps: "Helps you", hurts: "Doesn't help you",
};

/** What Bakshi remembers about how you are doing: his question first, then everything he wrote, each with a delete. */
export default function HeartPanel() {
  const [view, setView] = useState<HeartView | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (init?: RequestInit) => {
    try {
      const response = await fetch("/api/heart", { cache: "no-store", ...init, headers: { ...deviceAuthHeaders(), ...(init?.body ? { "Content-Type": "application/json" } : {}) } });
      const body = await response.json() as HeartView & { error?: string };
      if (response.ok) setView(body);
      setNotice(response.ok ? "" : body.error ?? "That did not work. Please try again.");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setNotice("Bakshi's notes are unavailable. Reload this window to try again.");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load({ signal: controller.signal });
    // He writes only after a talk, so a slow look is enough.
    const timer = setInterval(() => void load({ signal: controller.signal }), 60_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [load]);

  async function change(body: { action: "switch"; on: boolean } | { action: "forget"; id: string }) {
    setBusy(true);
    await load({ method: "POST", body: JSON.stringify(body) });
    setBusy(false);
  }

  const remove = (id: string, what: string) => (
    <button type="button" className={s.smallBtn} disabled={busy} aria-label={`Delete: ${what}`} onClick={() => void change({ action: "forget", id })}>Delete</button>
  );
  const share = ({ alone, total }: { alone: number; total: number }) => `${alone} of ${total}`;
  const empty = !!view && !view.notes.length && !view.plans.length && !view.worry && !view.kept.total;

  return (
    <section className={s.panel} aria-label="Heart">
      <h2>Heart</h2>
      {view?.on === null && <p className={s.panelHint}>May Bakshi remember how you&rsquo;re doing? Then he knows your goals, what helps you and what you planned, and asks how it went.</p>}
      {view?.on !== true && view && (
        <p className={s.panelHint}>
          After a talk he writes himself a few short notes, using the brain you picked. The notes are saved on this PC and go to that brain when you talk with him. You see every note here and can delete it.
          He is told to leave out health, religion, politics, money and passwords, so look now and then and delete what doesn&rsquo;t belong. Anyone who uses this PC can read them, and talks with other people nearby can end up in them too.
        </p>
      )}
      {view?.on === null && (
        <p className={s.panelHint}>
          <button type="button" className={s.smallBtn} disabled={busy} onClick={() => void change({ action: "switch", on: true })}>Yes, remember</button>{" "}
          <button type="button" className={s.smallBtn} disabled={busy} onClick={() => void change({ action: "switch", on: false })}>No</button>
        </p>
      )}
      {view && view.solved.now.total > 0 && (
        <p>Solved without help this week: {share(view.solved.now)}{view.solved.before.total > 0 && `. The four weeks before: ${share(view.solved.before)}`}</p>
      )}
      {view && view.kept.total > 0 && <p>Plans you kept this month: {share({ alone: view.kept.done, total: view.kept.total })}</p>}
      {view?.on === true && empty && <p className={s.panelHint}>Nothing yet. He writes a few minutes after you talk, and only when there is something worth remembering.</p>}
      {view && !empty && (
        <ul className={s.list}>
          {view.worry && <li><span>He is {view.worry.level} worried{view.worry.why && `: ${view.worry.why}`}</span>{remove("worry", "his worry")}</li>}
          {view.plans.map(({ id, what, at }) => (
            <li key={id}><span>Plan: {what}, {new Date(at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}</span>{remove(id, what)}</li>
          ))}
          {view.notes.map(({ id, kind, text }) => <li key={id}><span>{KIND[kind] ?? kind}: {text}</span>{remove(id, text)}</li>)}
        </ul>
      )}
      {typeof view?.on === "boolean" && (
        <p className={s.panelHint}>
          <button type="button" className={s.smallBtn} aria-pressed={view.on} disabled={busy} onClick={() => void change({ action: "switch", on: !view.on })}>Remember how I&rsquo;m doing: {view.on ? "On" : "Off"}</button>{" "}
          {!empty && <button type="button" className={s.smallBtn} disabled={busy} onClick={() => { if (window.confirm("Delete everything Bakshi noted about you? Your course and marks stay.") && window.confirm("Last check: this can't be undone. Really delete it?")) void change({ action: "forget", id: "all" }); }}>Forget everything</button>}
        </p>
      )}
      <p className={s.panelHint} role="status">{notice}</p>
    </section>
  );
}
