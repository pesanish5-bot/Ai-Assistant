"use client";

import { useEffect, useRef, useState } from "react";
import type { HelperView } from "@/core/browserHelper";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import s from "./Hud.module.css";

type Action = { action: "connect" | "stop" } | { action: "disconnect"; id: string } | { action: "remove" | "stop-reading"; id: string; host: string };

/** The owner's own Brave, Edge or Chrome: connected or not, and the sites allowed there (D-163). */
export default function BrowserHelperSection() {
  const [view, setView] = useState<HelperView | null>(null);
  const [pairing, setPairing] = useState<{ code: string; until: number; known: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const mutation = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const version = mutation.current;
      try {
        const response = await fetch("/api/own-browser/helper", { cache: "no-store", headers: deviceAuthHeaders(), signal: controller.signal });
        const next = response.ok ? await response.json() as HelperView : null;
        if (next && !controller.signal.aborted && version === mutation.current) {
          setView(next);
          // The code is used up as soon as the browser is there.
          setPairing(current => current && Date.now() < current.until && !next.browsers.some(({ pairedAt }) => pairedAt > current.known) ? current : null);
        }
      } catch { /* The next round tries again. */ }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 2_000);
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);

  async function change(input: Action) {
    mutation.current++;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/own-browser/helper", { method: "POST", headers: { "Content-Type": "application/json", ...deviceAuthHeaders() }, body: JSON.stringify(input) });
      const answer = await response.json() as HelperView & { pairing?: { code: string; seconds: number }; error?: string };
      if (!response.ok) { setNotice(answer.error ?? "That did not work. Please try again."); return; }
      setView({ browsers: answer.browsers });
      setPairing(answer.pairing ? { code: answer.pairing.code, until: Date.now() + answer.pairing.seconds * 1_000, known: Math.max(0, ...answer.browsers.map(({ pairedAt }) => pairedAt)) } : null);
      if (input.action === "stop") setNotice("Stopped.");
    } catch { setNotice("That did not work. Please try again."); }
    finally { setBusy(false); }
  }

  return (
    <div aria-label="Your own browser">
      <h2>Your own browser</h2>
      <p className={s.panelHint}>With a small extension Bakshi can open a chat, press a button or type in the tabs of your own Brave, Edge or Chrome, only on sites you allow there. Before he sends, saves or deletes anything he asks for your click.</p>
      {view?.browsers.length === 0 && <p className={s.panelHint}>No browser connected.</p>}
      {view?.browsers.map(({ id, label, connected, sites }) => (
        <div key={id} className={s.brainField}>
          <strong>{label}: {connected ? "connected" : "not connected now"}</strong>
          {!connected && <p className={s.panelHint}>Open {label}; it connects by itself in about half a minute.</p>}
          {sites.length === 0 && <p className={s.panelHint}>No site allowed yet. Open the site in {label}, click Bakshi&apos;s icon next to the address bar, then Allow.</p>}
          {sites.map(({ host, read }) => (
            <div key={host} className={s.approvalActions}>
              <span>{host}</span>
              {read && <button type="button" disabled={busy} onClick={() => void change({ action: "stop-reading", id, host })}>Stop reading {host}</button>}
              <button type="button" disabled={busy} onClick={() => void change({ action: "remove", id, host })}>Remove {host}</button>
            </div>
          ))}
          <button type="button" className={s.smallBtn} disabled={busy} onClick={() => void change({ action: "disconnect", id })}>Disconnect {label}</button>
        </div>
      ))}
      {pairing ? (
        <ol className={s.panelHint}>
          <li>In that browser open its extensions page, turn on Developer mode, choose “Load unpacked” and pick the folder “browser-helper” in Bakshi&apos;s folder. Once is enough.</li>
          <li>Click Bakshi&apos;s icon there and type this code within 5 minutes: <strong>{pairing.code}</strong></li>
          <li>Open a site, click the icon again and press Allow.</li>
        </ol>
      ) : null}
      <div className={s.approvalActions}>
        <button type="button" disabled={busy || !view} onClick={() => void change({ action: "connect" })}>{pairing ? "New code" : "Connect my browser"}</button>
        {!!view?.browsers.some(({ connected }) => connected) && <button type="button" disabled={busy} onClick={() => void change({ action: "stop" })}>Stop now</button>}
      </div>
      <p className={s.panelHint} role="status">{notice}</p>
    </div>
  );
}
