"use client";

import { useEffect, useState } from "react";
import { postPremiumVoice, type PremiumVoiceState } from "@/lib/premiumVoice";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import s from "./Hud.module.css";

/**
 * The owner's switch for the paid voices (Grok, Fish), picked in "Bakshi's voice" above.
 * Off, or with today's minutes used up, Bakshi simply speaks with the local voice.
 */
export default function PaidVoiceSwitch() {
  const [state, setState] = useState<PremiumVoiceState | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    void fetch("/api/live-voice", { cache: "no-store", headers: deviceAuthHeaders() })
      .then(async r => r.ok ? r.json() as Promise<PremiumVoiceState> : null)
      .then(body => { if (body && typeof body.enabled === "boolean") setState(body); })
      .catch(() => undefined);
  }, []);
  if (!state) return null; // a paired phone, or no paid voice set up
  return (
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
  );
}
