"use client";

import { useEffect, useState } from "react";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import type { FeatureKey, FeatureState } from "../../core/features";
import s from "./Hud.module.css";

const FEATURES: ReadonlyArray<{ key: FeatureKey; label: string; description: string }> = [
  { key: "screenShare", label: "Screen sharing", description: "One picture of the screen when you ask, watching one window until it is done, or a live talk about one window. You say yes first, each time." },
  { key: "windowRead", label: "Window text", description: "Preview visible text from one allowed app window." },
  { key: "uiAction", label: "Click or type", description: "Preview one click or one action that types into an empty field." },
  { key: "clipboardRead", label: "Clipboard text", description: "Preview one clipboard excerpt before sharing it." },
  { key: "webSearch", label: "Live Google search", description: "Quick answers from the web. Needs a Gemini key with billing, and Google may charge. Off: Bakshi looks things up in his own browser, free but slower." },
];

export default function FeaturesPanel() {
  const [features, setFeatures] = useState<FeatureState | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/features", { cache: "no-store", headers: deviceAuthHeaders(), signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const body = await response.json() as { features: FeatureState };
        if (!controller.signal.aborted) setFeatures(body.features);
      })
      .catch(() => { if (!controller.signal.aborted) setNotice("Feature settings unavailable. Reload this window to try again."); });
    return () => controller.abort();
  }, []);

  async function change(key: FeatureKey, enabled: boolean) {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/features", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
        body: JSON.stringify({ [key]: enabled }),
      });
      if (!response.ok) {
        setNotice(response.status === 409 ? "This feature is switched off in Bakshi's settings file, so it cannot be turned on here." : "Could not change the feature. Please try again.");
        return;
      }
      setFeatures(((await response.json()) as { features: FeatureState }).features);
    } catch {
      setNotice("Could not reach Bakshi to change the feature.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={s.panel} aria-label="Features">
      <h2>Features</h2>
      <p className={s.panelHint}>For the screen, windows, clicks and clipboard, a Windows approval is still required every time.</p>
      <dl aria-busy={busy}>
        {FEATURES.map(({ key, label, description }) => {
          const setting = features?.[key];
          return (
            <div className={s.settingRow} key={key}>
              <dt>{label}<small id={"feature-description-" + key}>{description}</small></dt>
              <dd>
                {setting ? (
                  <button type="button" className={s.smallBtn} aria-label={label} aria-pressed={setting.enabled}
                    aria-describedby={"feature-description-" + key} disabled={busy || !setting.available}
                    onClick={() => void change(key, !setting.enabled)}>
                    {setting.available ? setting.enabled ? "On" : "Off" : "Unavailable"}
                  </button>
                ) : "—"}
              </dd>
            </div>
          );
        })}
      </dl>
      <p className={s.panelHint} role="status">{notice || (!features ? "Checking feature settings…" : "")}</p>
    </section>
  );
}
