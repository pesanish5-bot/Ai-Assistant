"use client";

import { useEffect, useState } from "react";
import { postPremiumVoice, type PremiumVoiceState } from "@/lib/premiumVoice";
import { deviceAuthHeaders, isLikelyRemoteHud } from "@/lib/deviceToken";
import type { VoiceStatus } from "@/core/voiceStatus";
import s from "./Hud.module.css";

/**
 * The owner's switch for the paid voices (Grok, Fish), picked in "Bakshi's voice" above.
 * Off, or with today's minutes used up, Bakshi simply speaks with the local voice.
 */
export default function PaidVoiceSwitch() {
  const [state, setState] = useState<PremiumVoiceState | null>(null);
  const [notice, setNotice] = useState("");
  const [fallback, setFallback] = useState<VoiceStatus["premiumFallback"]>();
  const loaded = state !== null;
  useEffect(() => {
    void fetch("/api/live-voice", { cache: "no-store", headers: deviceAuthHeaders() })
      .then(async r => r.ok ? r.json() as Promise<PremiumVoiceState> : null)
      .then(body => { if (body && typeof body.enabled === "boolean") setState(body); })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    const controller = new AbortController();
    let timer: number | undefined;
    // The surrounding HUD also polls diagnostics. Keep within its shared request budget.
    const delay = isLikelyRemoteHud() ? 15_000 : 5_000;
    const refresh = async () => {
      try {
        const response = await fetch("/api/diagnostics", {
          cache: "no-store", headers: deviceAuthHeaders(), signal: controller.signal,
        });
        if (response.ok) {
          const body = await response.json() as { voice?: VoiceStatus };
          if (!controller.signal.aborted) setFallback(body.voice?.premiumFallback);
        }
      } catch {
        // Keep the last dated notice during a temporary connection failure.
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, delay);
      }
    };
    void refresh();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [loaded]);
  if (!state) return null; // a paired phone, or no paid voice set up
  return (
    <>
      <p className={s.panelHint}>
        <button type="button" className={s.smallBtn} aria-pressed={state.enabled} onClick={() => void (async () => {
          const response = await postPremiumVoice({ action: "switch", enabled: !state.enabled });
          const body = await response.json().catch(() => ({})) as PremiumVoiceState & { error?: string };
          if (!response.ok) { setNotice(body.error ?? "Could not change the switch."); return; }
          setNotice(""); setState(body);
        })()}>Paid voices: {state.enabled ? "On" : "Off"}</button>{" "}
        {state.secondsLeftToday !== null && <>Today: {Math.floor(state.secondsLeftToday / 60)} of {state.limits.dailyMinutes} min left. </>}
        Pick a Grok or Fish voice in &ldquo;Bakshi&rsquo;s voice&rdquo;. A Grok voice also hears your questions; &ldquo;Hey Bakshi&rdquo; and claps stay on this PC. {notice}
      </p>
      {fallback && (
        <p className={s.panelHint} role="status">
          {fallback.message}{" "}
          <time dateTime={new Date(fallback.at).toISOString()}>{new Date(fallback.at).toLocaleString()}</time>
        </p>
      )}
    </>
  );
}
