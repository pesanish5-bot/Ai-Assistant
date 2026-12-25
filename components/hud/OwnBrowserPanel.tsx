"use client";

import { useEffect, useRef, useState } from "react";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import { parseOwnBrowserState, suggestedBrowserSites, type OwnBrowserState } from "./ownBrowserPanelState";
import BrowserHelperSection from "./BrowserHelperSection";
import s from "./Hud.module.css";

type BrowserAction =
  | { action: "add"; domain: string; label: string }
  | { action: "remove"; id: string }
  | { action: "sign-in"; id: string; domain: string }
  | { action: "login"; id: string; allowed: boolean; daily: boolean }
  | { action: "play"; id: string; allowed: boolean }
  | { action: "jobs"; id: string; allowed: boolean }
  | { action: "stop" }
  | { action: "switch"; enabled: boolean };

const FAILURE = {
  add: "Could not add that site. Check the domain and whether it is already listed.",
  remove: "Could not remove that site. Please try again.",
  "sign-in": "Could not open the window to sign in. Check the site and try again.",
  login: "Could not save your answer. Please try again.",
  play: "Could not save your answer. Please try again.",
  jobs: "Could not save your answer. Please try again.",
  stop: "Could not stop the browser. Please try again.",
  switch: "Could not change the switch. Please try again.",
};

export default function OwnBrowserPanel() {
  const [state, setState] = useState<OwnBrowserState | null>(null);
  const [domain, setDomain] = useState("");
  const [label, setLabel] = useState("");
  const [pending, setPending] = useState<BrowserAction["action"] | null>(null);
  const [notice, setNotice] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const mutation = useRef(0);

  useEffect(() => {
    if (pending) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      let poll = true;
      try {
        const response = await fetch("/api/own-browser", { cache: "no-store", headers: deviceAuthHeaders(), signal: controller.signal });
        const next = response.ok && parseOwnBrowserState(await response.json());
        if (!next) throw new Error();
        poll = next.enabled;
        if (!controller.signal.aborted) {
          setState(next);
          setUnavailable(false);
        }
      } catch {
        if (!controller.signal.aborted) setUnavailable(true);
      } finally {
        if (poll && !controller.signal.aborted) timer = setTimeout(refresh, 2000);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [pending]);

  async function change(action: BrowserAction) {
    const version = ++mutation.current;
    setPending(action.action);
    setNotice("");
    try {
      const response = await fetch("/api/own-browser", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
        body: JSON.stringify(action),
      });
      const next = response.ok && parseOwnBrowserState(await response.json());
      if (version !== mutation.current) return;
      if (!next) { setNotice(FAILURE[action.action]); return; }
      setState(next);
      setUnavailable(false);
      if (action.action === "sign-in") setNotice("Sign in in the window that opened, then close it.");
      if (action.action === "stop") setNotice("Browser stopped.");
      if (action.action === "add") {
        setDomain("");
        setLabel("");
        setNotice("Site added.");
      }
      if (action.action === "remove") setNotice("Site removed.");
    } catch {
      if (version === mutation.current) setNotice(FAILURE[action.action]);
    } finally {
      if (version === mutation.current) setPending(null);
    }
  }

  const suggestions = state ? suggestedBrowserSites(state) : [];

  return (
    <section className={s.panel} aria-label="Bakshi's browser">
      <h2>Bakshi&apos;s browser</h2>
      <p className={s.panelHint}>Bakshi&apos;s own browser. You sign in yourself; Bakshi never sees your passwords. He reads pages behind your login only on sites where you say Yes; what he reads goes to his AI model. It can&apos;t pay, buy or change security settings.</p>
      {state === null && <p className={s.panelHint}>{unavailable ? "Browser settings unavailable. Retrying…" : "Checking browser settings…"}</p>}
      {state && !state.enabled && <p className={s.panelHint}>Off, so Bakshi can't open websites. Tap to turn it on. He still asks before opening a new site.</p>}
      {state && (
        <div className={s.brainField}>
          <button type="button" className={s.smallBtn} aria-pressed={state.enabled} disabled={!!pending || unavailable}
            onClick={() => void change({ action: "switch", enabled: !state.enabled })}>Browser: {state.enabled ? "On" : "Off"}</button>
        </div>
      )}
      {state?.enabled && (
        <>
          <p className={s.panelHint} aria-live="polite">{pending === "sign-in" ? "Opening the browser…" : state.isOpen ? "Browser open" : "Browser closed"}</p>
          {(state.isOpen || pending === "sign-in" || pending === "stop") && (
            <div className={s.brainField}>
              <button type="button" className={s.stopBtn} disabled={pending === "stop"} onClick={() => void change({ action: "stop" })}>
                {pending === "stop" ? "Stopping…" : "Stop"}
              </button>
            </div>
          )}
          <p className={s.panelHint}>Allowed sites. Ask Bakshi to open any website: the first time you click Allow, and it is added here.</p>
          {state.sites.length === 0 && <p className={s.panelHint}>No sites added yet.</p>}
          {state.sites.map(site => (
            <div key={site.id} className={s.brainField}>
              <strong>{site.label}</strong>
              {site.domains.map(host => (
                <button type="button" key={host} className={s.smallBtn} disabled={!!pending || state.isOpen || unavailable}
                  onClick={() => void change({ action: "sign-in", id: site.id, domain: host })}>
                  Sign in at {host}
                </button>
              ))}
              <button type="button" className={s.smallBtn} aria-pressed={site.login === true} disabled={!!pending || unavailable}
                onClick={() => void change({ action: "login", id: site.id, allowed: !site.login, daily: false })}>Bakshi may use my login: {site.login ? "Yes" : "No"}</button>
              <button type="button" className={s.smallBtn} aria-pressed={site.jobs === true} disabled={!!pending || unavailable}
                onClick={() => void change({ action: "jobs", id: site.id, allowed: !site.jobs })}>Bakshi may do jobs here: {site.jobs ? "Yes" : "No"}</button>
              {site.domains.includes("music.youtube.com") && (
                <button type="button" className={s.smallBtn} aria-pressed={site.play === true} disabled={!!pending || unavailable}
                  onClick={() => void change({ action: "play", id: site.id, allowed: !site.play })}>Bakshi may play songs: {site.play ? "Yes" : "No"}</button>
              )}
              {site.login && (
                <button type="button" className={s.smallBtn} aria-pressed={site.daily === true} disabled={!!pending || unavailable}
                  onClick={() => void change({ action: "login", id: site.id, allowed: true, daily: !site.daily })}>Check every day: {site.daily ? "On" : "Off"}</button>
              )}
              <button type="button" className={s.smallBtn} disabled={!!pending || unavailable} aria-label={`Remove ${site.label}`}
                onClick={() => void change({ action: "remove", id: site.id })}>Remove site</button>
            </div>
          ))}
          <form onSubmit={event => { event.preventDefault(); void change({ action: "add", domain, label }); }}>
            <label className={s.brainField}>
              <span>Site domain</span>
              <input value={domain} onChange={event => setDomain(event.target.value)} placeholder="example.com or *.example.com"
                maxLength={253} required disabled={!!pending || unavailable} />
            </label>
            <label className={s.brainField}>
              <span>Site name (optional)</span>
              <input value={label} onChange={event => setLabel(event.target.value)} maxLength={80} disabled={!!pending || unavailable} />
            </label>
            <button type="submit" className={s.smallBtn} disabled={!!pending || unavailable || !domain.trim()}>Add site</button>
          </form>
          {suggestions.length > 0 && (
            <div className={s.approvalActions} aria-label="Suggested sites">
              {suggestions.map(site => (
                <button type="button" key={site.domain} disabled={!!pending || unavailable}
                  onClick={() => void change({ action: "add", ...site })}>Add {site.label} ({site.domain})</button>
              ))}
            </div>
          )}
          <p className={s.panelHint} role="status">{unavailable ? "Browser settings unavailable. Retrying…" : notice}</p>
        </>
      )}
      <BrowserHelperSection />
    </section>
  );
}
