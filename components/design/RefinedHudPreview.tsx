"use client";

import { useEffect, useRef, useState } from "react";
import type { FaceState } from "@/lib/faceState";
import { createOrbScene, type OrbSceneApi } from "@/lib/orbScene";
import s from "./RefinedHud.module.css";

/**
 * Design preview of the refined HUD. Everything here is sample data so the
 * layout can be judged without touching the live runtime. Once approved, the
 * same markup gets wired to the real hooks in AssistantConsole / HudStatusPanels.
 */

type PreviewState = "idle" | "listening" | "thinking" | "speaking" | "approval" | "error";

const STATES: Array<{ id: PreviewState; label: string; face: FaceState }> = [
  { id: "idle", label: "Ready", face: "idle" },
  { id: "listening", label: "Listening", face: "listening" },
  { id: "thinking", label: "Thinking", face: "thinking" },
  { id: "speaking", label: "Speaking", face: "speaking" },
  { id: "approval", label: "Approval", face: "authenticating" },
  { id: "error", label: "Mic error", face: "error" },
];

type Look = "ember" | "iron" | "midnight";

const LOOKS: Array<{ id: Look; label: string; hint: string }> = [
  { id: "ember", label: "A Ember", hint: "The refined current HUD: amber on warm black" },
  { id: "iron", label: "B Iron", hint: "Bakshi's own colours: gunmetal, chrome and a red core" },
  { id: "midnight", label: "C Midnight", hint: "Night-blue sky, orb takes the stage, conversation floats below" },
];

interface Message {
  id: number;
  role: "user" | "bakshi";
  text: string;
  voice?: boolean;
  time: string;
}

const MESSAGES: Message[] = [
  { id: 1, role: "user", voice: true, time: "22:31", text: "What's on my plate this evening?" },
  {
    id: 2,
    role: "bakshi",
    time: "22:31",
    text: "Two things. The physics worksheet is due tomorrow morning, and you asked me to remind you to call Riya at 9. Want a focus timer for the worksheet?",
  },
  { id: 3, role: "user", voice: true, time: "22:32", text: "Yeah, 25 minutes." },
  {
    id: 4,
    role: "bakshi",
    time: "22:32",
    text: "Focus timer started for 25 minutes. I'll stay quiet until it ends unless you call me.",
  },
  { id: 5, role: "user", time: "22:38", text: "Draft a short message to Riya saying I'll call at 9:30 instead." },
  {
    id: 6,
    role: "bakshi",
    time: "22:38",
    text: "\"Hey Riya, running a bit behind tonight. I'll call you at 9:30 instead of 9. Talk soon!\"\n\nCopy it, or tell me to change the tone.",
  },
];

const FOCUS_TOTAL = 25 * 60;
const FOCUS_START_LEFT = 18 * 60 + 42;

function two(n: number) {
  return n.toString().padStart(2, "0");
}

function useClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function Key({ children }: { children: React.ReactNode }) {
  return <kbd className={s.key}>{children}</kbd>;
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" | "bad" | "live" }) {
  return (
    <div className={s.row}>
      <dt>{label}</dt>
      <dd data-tone={tone}>{value}</dd>
    </div>
  );
}

function LevelMeter({ active }: { active: boolean }) {
  return (
    <span className={s.meter} data-active={active} aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} style={{ animationDelay: `${(i * 97) % 420}ms` }} />
      ))}
    </span>
  );
}

function StageLine({ state, thinkingMs }: { state: PreviewState; thinkingMs: number }) {
  switch (state) {
    case "idle":
      return (
        <>
          <p className={s.stateWord}>Ready</p>
          <p className={s.stateDetail}>
            Say &ldquo;Hey Bakshi&rdquo;, clap twice, or press <Key>Alt</Key>+<Key>Space</Key>
          </p>
        </>
      );
    case "listening":
      return (
        <>
          <p className={s.stateWord}>
            Listening <LevelMeter active />
          </p>
          <p className={s.transcript}>
            what&rsquo;s on my plate this eve<span className={s.caret} />
          </p>
        </>
      );
    case "thinking":
      return (
        <>
          <p className={s.stateWord}>Thinking</p>
          <p className={s.stateDetail}>
            Checking your reminders <span className={s.elapsed}>{(thinkingMs / 1000).toFixed(1)} s</span>
          </p>
        </>
      );
    case "speaking":
      return (
        <>
          <p className={s.stateWord}>Speaking</p>
          <p className={s.caption}>&ldquo;Two things. The physics worksheet is due tomorrow morning&hellip;&rdquo;</p>
          <p className={s.stateDetail}>
            <Key>Esc</Key> to stop
          </p>
        </>
      );
    case "approval":
      return (
        <>
          <p className={s.stateWord}>Waiting for you</p>
          <p className={s.stateDetail}>Bakshi wants to read your calendar. Choose in the console.</p>
        </>
      );
    case "error":
      return (
        <>
          <p className={s.stateWord}>Can&rsquo;t hear you</p>
          <p className={s.stateDetail}>
            No microphone found. Plug one in or pick it in Windows sound settings, then try again.
          </p>
          <button type="button" className={s.inlineAction}>
            Try the microphone again
          </button>
        </>
      );
  }
}

export default function RefinedHudPreview() {
  const orbRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<OrbSceneApi | null>(null);
  const [state, setState] = useState<PreviewState>("idle");
  const [variant, setVariant] = useState<Look>("ember");
  const [voiceOn, setVoiceOn] = useState(true);
  const [quiet, setQuiet] = useState(false);
  const [gestures, setGestures] = useState(false);
  const [thinkingMs, setThinkingMs] = useState(0);
  const [draft, setDraft] = useState("");
  const [focusLeft, setFocusLeft] = useState(FOCUS_START_LEFT);
  const now = useClock();

  useEffect(() => {
    const el = orbRef.current;
    if (!el) return;
    try {
      const scene = createOrbScene(el, { transparentBackground: true });
      sceneRef.current = scene;
      return () => {
        scene.dispose();
        sceneRef.current = null;
      };
    } catch {
      return;
    }
  }, []);

  // A look can resize the orb's stage; let the renderer re-fit its canvas.
  useEffect(() => {
    const id = window.requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    return () => window.cancelAnimationFrame(id);
  }, [variant]);

  useEffect(() => {
    const face = STATES.find((item) => item.id === state)?.face ?? "idle";
    sceneRef.current?.setState(face);
    if (state !== "listening") {
      sceneRef.current?.setAudioLevel(0);
      return;
    }
    let frame = 0;
    const tick = (t: number) => {
      const level = 0.35 + 0.3 * Math.sin(t / 170) + 0.2 * Math.sin(t / 53);
      sceneRef.current?.setAudioLevel(Math.max(0, Math.min(1, level)));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [state]);

  useEffect(() => {
    if (state !== "thinking") return;
    const start = performance.now();
    const id = window.setInterval(() => setThinkingMs(performance.now() - start), 100);
    return () => window.clearInterval(id);
  }, [state]);

  useEffect(() => {
    const id = window.setInterval(() => setFocusLeft((left) => (left > 0 ? left - 1 : FOCUS_TOTAL)), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
      const index = Number(event.key) - 1;
      if (index >= 0 && index < STATES.length) setState(STATES[index].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const busy = state === "thinking" || state === "speaking";
  const statusWord =
    state === "error" ? "Mic offline" : state === "approval" ? "Needs approval" : busy ? "Working" : state === "listening" ? "Listening" : "Ready";
  const statusTone = state === "error" ? "bad" : state === "approval" ? "warn" : "ok";
  const micValue =
    state === "error" ? "Not found" : !voiceOn ? "Paused" : state === "listening" ? "Hearing you" : quiet ? "Quiet mode" : "Wake word ready";
  const micTone = state === "error" ? "bad" : state === "listening" ? "live" : !voiceOn || quiet ? "warn" : undefined;

  return (
    <div className={s.shell} data-state={state} data-variant={variant}>
      <div className={s.atmosphere} aria-hidden="true" />
      <div ref={orbRef} className={s.orb} aria-hidden="true" />
      <div className={s.vignette} aria-hidden="true" />
      <div className={s.scanlines} aria-hidden="true" />

      {/* ——— Console ——— */}
      <aside className={s.console} aria-label="Conversation">
        <header className={s.consoleHead}>
          <h1 className={s.wordmark}>Bakshi</h1>
          <span className={s.status} data-tone={statusTone}>
            <span className={s.dot} />
            {statusWord}
          </span>
          <nav className={s.consoleTools} aria-label="Console tools">
            <button type="button">Vault</button>
            <button type="button">Access</button>
            <button type="button" disabled={busy}>
              Clear
            </button>
          </nav>
        </header>

        <ol className={s.messages}>
          {MESSAGES.map((message) => (
            <li key={message.id} className={s.message} data-role={message.role}>
              <p className={s.meta}>
                <span>{message.role === "user" ? "You" : "Bakshi"}</span>
                {message.voice && (
                  <svg className={s.micIcon} viewBox="0 0 16 16" aria-label="by voice" role="img">
                    <rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5" />
                    <path d="M3 8a5 5 0 0 0 10 0M8 13v2" />
                  </svg>
                )}
                <time>{message.time}</time>
              </p>
              <p className={s.body}>{message.text}</p>
              {message.role === "bakshi" && (
                <button type="button" className={s.copy}>
                  Copy
                </button>
              )}
            </li>
          ))}
          {state === "thinking" && (
            <li className={s.message} data-role="bakshi">
              <p className={s.meta}>
                <span>Bakshi</span>
              </p>
              <p className={s.body}>
                <span className={s.typing} aria-label="Bakshi is thinking">
                  <i />
                  <i />
                  <i />
                </span>
              </p>
            </li>
          )}
        </ol>

        {state === "approval" && (
          <section className={s.approval} aria-label="Approval needed">
            <h2>Read your calendar?</h2>
            <p>Bakshi wants to read today&rsquo;s events to plan your evening. It can&rsquo;t change anything.</p>
            <div className={s.approvalActions}>
              <button type="button" className={s.primary}>
                Allow once
              </button>
              <button type="button">Always allow</button>
              <button type="button">Deny</button>
            </div>
            <p className={s.fine}>&ldquo;Always allow&rdquo; can be undone under Access.</p>
          </section>
        )}

        <form className={s.composer} onSubmit={(event) => event.preventDefault()}>
          <label htmlFor="preview-command" className={s.srOnly}>
            Message Bakshi
          </label>
          <textarea
            id="preview-command"
            rows={2}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask, draft or dictate"
          />
          <button type="submit" className={s.send} disabled={!draft.trim()} aria-label="Send">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2 8h11M9 4l4 4-4 4" />
            </svg>
          </button>
          <p className={s.composerHint}>
            <Key>Enter</Key> send <Key>Shift</Key>+<Key>Enter</Key> new line
          </p>
        </form>
      </aside>

      {/* ——— Stage: what Bakshi is doing right now ——— */}
      <section className={s.stage} aria-live="polite">
        <div className={s.stateBlock} data-state={state}>
          <StageLine state={state} thinkingMs={thinkingMs} />
        </div>

        <div className={s.dock} role="toolbar" aria-label="Bakshi controls">
          <button
            type="button"
            className={s.voiceToggle}
            aria-pressed={voiceOn}
            onClick={() => setVoiceOn((on) => !on)}
          >
            <span className={s.toggleTrack}>
              <span />
            </span>
            <span className={s.toggleText}>
              <strong>Voice {voiceOn ? "on" : "off"}</strong>
              <small>{voiceOn ? "Wake word and 2 claps" : "Mic paused, typing works"}</small>
            </span>
          </button>
          <button type="button" className={s.chip} aria-pressed={quiet} onClick={() => setQuiet((on) => !on)}>
            Quiet
          </button>
          <button type="button" className={s.chip} aria-pressed={gestures} onClick={() => setGestures((on) => !on)}>
            Gestures
          </button>
          <span className={s.dockGap} />
          <button type="button" className={s.iconBtn} aria-label="Zoom out" onClick={() => sceneRef.current?.zoomOut()}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 8h8" />
            </svg>
          </button>
          <button type="button" className={s.iconBtn} aria-label="Zoom in" onClick={() => sceneRef.current?.zoomIn()}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M4 8h8M8 4v8" />
            </svg>
          </button>
          <button type="button" className={s.iconBtn} aria-label="Reset view" onClick={() => sceneRef.current?.resetView()}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3M3.5 2.5v2.5H6" />
            </svg>
          </button>
        </div>
      </section>

      {/* ——— Instruments ——— */}
      <aside className={s.instruments} aria-label="Status">
        <section className={s.panel}>
          <h2>Today</h2>
          <p className={s.clock}>
            {now ? `${two(now.getHours())}:${two(now.getMinutes())}` : "--:--"}
            <span>{now ? two(now.getSeconds()) : "--"}</span>
          </p>
          <p className={s.date}>
            {now
              ? new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" }).format(now)
              : ""}
          </p>
          <div className={s.focus}>
            <p>
              <span>Focus</span>
              <strong>{`${two(Math.floor(focusLeft / 60))}:${two(focusLeft % 60)}`}</strong>
            </p>
            <div className={s.bar}>
              <span style={{ width: `${(1 - focusLeft / FOCUS_TOTAL) * 100}%` }} />
            </div>
            <p className={s.focusTask}>Physics worksheet</p>
          </div>
          <dl>
            <Row label="Next" value="Call Riya, 21:30" />
          </dl>
        </section>

        <section className={s.panel}>
          <h2>Voice</h2>
          <dl>
            <Row label="Mic" value={micValue} tone={micTone} />
            <Row label="Hearing" value="Whisper, GPU" />
            <Row label="Speaking" value="Michael, local" />
            <Row label="Interrupt" value="Say stop, or Esc" />
          </dl>
        </section>

        <section className={s.panel}>
          <h2>Brain</h2>
          <dl>
            <Row label="Model" value="Gemini 3.5 Flash Lite" />
            <Row label="First word" value="0.9 s" tone="ok" />
            <Row label="Last tools" value="Clock, Reminders" />
            <Row label="Connection" value="Online" tone="ok" />
          </dl>
        </section>
      </aside>

      {/* ——— Preview-only state switcher (not part of the design) ——— */}
      <nav className={s.previewBar} aria-label="Preview state">
        <span>Preview</span>
        {STATES.map((item, index) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={state === item.id}
            onClick={() => setState(item.id)}
            title={`Press ${index + 1}`}
          >
            {item.label}
          </button>
        ))}
        <span className={s.previewSep} />
        <span>Look</span>
        {LOOKS.map((look) => (
          <button
            key={look.id}
            type="button"
            aria-pressed={variant === look.id}
            onClick={() => setVariant(look.id)}
            title={look.hint}
          >
            {look.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
