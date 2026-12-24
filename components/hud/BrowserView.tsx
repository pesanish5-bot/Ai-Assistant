"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import BrowserJobCard, { useBrowserJob } from "./BrowserJobCard";
import s from "./Hud.module.css";

const post = (url: string, body: object) => fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
  body: JSON.stringify(body),
}).then(response => response.ok, () => false);

/** Bakshi's browser, live inside the HUD. Asking for pictures also tells Bakshi that someone is watching here. */
export default function BrowserView({ onOpen }: { onOpen: () => void }) {
  const [showing, setShowing] = useState(false);
  const [host, setHost] = useState("");
  const [picture, setPicture] = useState("");
  const [notice, setNotice] = useState("");
  const [ask, setAsk] = useState<{ about: string; id: string; host: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useBrowserJob();
  const running = job?.phase === "working" || job?.phase === "asking";
  const questionId = job?.question?.id;
  const image = useRef<HTMLImageElement>(null);
  const asking = ask && `${ask.about} ${ask.id}`;

  // His question must be seen, also from the chat.
  useEffect(() => { if (questionId || asking) onOpen(); }, [questionId, asking, onOpen]);

  useEffect(() => {
    if (showing) onOpen();
    else setNotice("");
  }, [showing, onOpen]);

  useEffect(() => {
    let request: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let url = "";
    let seq = 0;
    let stopped = false;
    async function loop() {
      if (stopped || document.hidden) return;
      const mine = request = new AbortController();
      let pause = 1_500;
      try {
        const response = await fetch(`/api/own-browser/view?after=${seq}`, { cache: "no-store", headers: deviceAuthHeaders(), signal: mine.signal });
        const open = response.headers.get("X-Bakshi-Showing") === "1";
        const [about, id, site] = (response.headers.get("X-Bakshi-Ask") ?? "").split(" ");
        setAsk(current => !site ? null : current?.id === id && current.about === about ? current : { about, id, host: site });
        if (response.status === 200 && open) {
          const next = URL.createObjectURL(await response.blob());
          if (mine.signal.aborted) { URL.revokeObjectURL(next); return; }
          seq = Number(response.headers.get("X-Bakshi-Seq"));
          URL.revokeObjectURL(url);
          url = next;
          setPicture(next);
          setHost(response.headers.get("X-Bakshi-Host") ?? "");
        }
        if (!open) { seq = 0; setPicture(""); }
        setShowing(open);
        if (open) pause = response.status === 200 ? 60 : 300;
      } catch {
        if (!mine.signal.aborted) setShowing(false);
      }
      if (!mine.signal.aborted) timer = setTimeout(loop, pause);
    }
    // A hidden HUD must not count as watching: the browser would open where nobody sees it.
    function restart() {
      request?.abort();
      clearTimeout(timer);
      void loop();
    }
    restart();
    document.addEventListener("visibilitychange", restart);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", restart);
      request?.abort();
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    };
  }, []);

  // React's own wheel handler is passive, so it cannot stop the page behind from scrolling.
  useEffect(() => {
    const target = image.current;
    if (!target) return;
    let deltaY = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      deltaY += event.deltaY;
      const box = target.getBoundingClientRect();
      const at = { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
      timer ??= setTimeout(() => {
        void post("/api/own-browser/view", { action: "scroll", ...at, deltaY: Math.max(-5_000, Math.min(5_000, deltaY)) });
        deltaY = 0;
        timer = undefined;
      }, 80);
    };
    target.addEventListener("wheel", onWheel, { passive: false });
    return () => { target.removeEventListener("wheel", onWheel); clearTimeout(timer); };
  }, [showing, picture === ""]);

  async function answer(allowed: boolean, daily = false) {
    if (!ask) return;
    setBusy(true);
    const saved = await post("/api/own-browser", { action: ask.about, id: ask.id, allowed, ...(ask.about === "login" ? { daily } : {}) });
    setBusy(false);
    if (saved) setAsk(null);
    setNotice(saved ? "" : "Your answer was not saved. Please try again.");
  }

  if (!showing && ask?.about === "play") return (
    <section className={s.browserView} role="dialog" aria-label="May Bakshi play songs on YouTube Music?">
      <h2>May Bakshi play songs on YouTube Music?</h2>
      <p>When you ask for a song, he searches in his own browser and starts the first result. He won&apos;t ask again.</p>
      <div className={s.approvalActions}>
        <button type="button" disabled={busy} onClick={() => void answer(true)}>Yes, play it</button>
        <button type="button" disabled={busy} onClick={() => void answer(false)}>No</button>
      </div>
      <p className={s.panelHint}>You can change this any time in the Browser panel.</p>
      <p className={s.panelHint} role="status">{notice}</p>
    </section>
  );
  if (!showing && ask) return (
    <section className={s.browserView} role="dialog" aria-label={`May Bakshi use your login at ${ask.host}?`}>
      <h2>May Bakshi use your login at {ask.host}?</h2>
      <p>He could open your pages there and read things like attendance and tasks, to answer you or remind you. What he reads goes to his AI model. He never sees your password, can&apos;t pay there, and sends nothing without your click.</p>
      <div className={s.approvalActions}>
        <button type="button" disabled={busy} onClick={() => void answer(true, true)}>Yes, and check it every day</button>
        <button type="button" disabled={busy} onClick={() => void answer(true)}>Yes, only when I ask</button>
        <button type="button" disabled={busy} onClick={() => void answer(false)}>No</button>
      </div>
      <p className={s.panelHint}>You can change this any time in the Browser panel.</p>
      <p className={s.panelHint} role="status">{notice}</p>
    </section>
  );
  if (!showing) return job && (
    <section className={s.browserView} aria-label="Bakshi's browser job"><BrowserJobCard job={job} onChange={setJob} /></section>
  );

  async function click(event: MouseEvent<HTMLImageElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const sent = await post("/api/own-browser/view", { action: "click", x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height });
    setNotice(sent ? "" : "Bakshi is using the browser right now. Try again in a moment.");
  }

  async function act(action: "window" | "stop") {
    setBusy(true);
    const done = await post("/api/own-browser", { action });
    setBusy(false);
    setNotice(done ? "" : "That did not work. Please try again.");
  }

  return (
    <section className={s.browserView} aria-label="Bakshi's browser, live">
      <header>
        <strong>{host || "Opening…"}</strong>
        {!running && <button type="button" className={s.smallBtn} disabled={busy} title="Opens a normal window, so Bakshi never sees your password" onClick={() => void act("window")}>Sign in myself</button>}
        <button type="button" className={s.smallBtn} disabled={busy} onClick={() => void act("stop")}>{running ? "Stop" : "Close"}</button>
      </header>
      {picture
        // eslint-disable-next-line @next/next/no-img-element -- a live picture from memory, nothing to optimise
        ? <img ref={image} src={picture} alt={`Live picture of ${host || "the page"}`} draggable={false} onClick={click} />
        : <p className={s.panelHint}>Loading the page…</p>}
      {job && <BrowserJobCard job={job} onChange={setJob} />}
      <p className={s.panelHint} role="status">{notice}</p>
    </section>
  );
}
