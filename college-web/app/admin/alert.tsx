"use client";

import { useEffect, useState } from "react";
import { call, said } from "../call.ts";

/** The switch for alerts on this device. */
export default function Alert({ alertKey }: { alertKey: string }) {
  const [on, setOn] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const able = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

  useEffect(() => {
    if (!able) { setOn(false); return; }
    navigator.serviceWorker.getRegistration("/").then(found => found?.pushManager.getSubscription()).then(found => setOn(!!found), () => setOn(false));
  }, [able]);

  async function turn() {
    setBusy(true);
    setNote("");
    try {
      if (on) {
        const old = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
        if (old) { await call("/api/admin", { method: "POST", body: { action: "alert", address: old.endpoint, off: true } }); await old.unsubscribe(); }
        setOn(false);
      } else if (!able) setNote("This browser can't show alerts. Open this page in Chrome on Android, or in Chrome or Edge on your PC.");
      else if (await Notification.requestPermission() !== "granted") setNote("The browser blocks notifications for this page. Allow them in the site settings, beside the address, and try again.");
      else {
        await navigator.serviceWorker.register("/alerts.js");
        const { pushManager } = await navigator.serviceWorker.ready;
        const made = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: alertKey }).catch(() => undefined);
        if (!made) setNote("Your browser did not allow alerts. In Brave, switch on “Use Google services for push messaging” under Settings, Privacy and security, restart it and try again.");
        else {
          try { await call("/api/admin", { method: "POST", body: { action: "alert", address: made.endpoint } }); }
          catch (problem) { await made.unsubscribe(); throw problem; }
          setOn(true);
          setNote("A test alert is on its way. If nothing shows up, check that notifications are on for your browser in your phone or Windows settings.");
        }
      }
    } catch (problem) { setNote(said(problem)); }
    setBusy(false);
  }

  if (on === undefined) return null;
  return <div className="alerts"><button type="button" aria-pressed={on} disabled={busy} onClick={turn}>{on ? "Stop alerts on this device" : "Alert me when someone asks"}</button>{note && <p role="status">{note}</p>}</div>;
}
