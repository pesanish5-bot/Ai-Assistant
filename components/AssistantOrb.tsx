"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  interactionEventBus,
  type CameraState,
} from "@/interaction/events";
import { shouldHandleHudShortcut } from "@/interaction/gesture/keyboardControls";
import { bindFaceRenderer } from "@/interaction/face/bindFaceRenderer";
import { faceController } from "@/interaction/face/faceController";
import type { FaceState } from "@/lib/faceState";
import { createOrbScene, type OrbSceneApi } from "@/lib/orbScene";
import { HandTracker, type TrackerStatus } from "@/lib/handTracker";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import { APPROVAL_EVENT, ORB_TAP_EVENT, sendGesture, VOICE_LOAD_EVENT } from "@/lib/hudEvents";
import s from "./hud/Hud.module.css";

const MODE_LABEL: Record<TrackerStatus["mode"], string> = {
  idle: "standing by",
  spin: "spinning",
  zoom: "zooming",
};

function Key({ children }: { children: React.ReactNode }) {
  return <kbd className={s.key}>{children}</kbd>;
}

function LevelMeter() {
  return (
    <span className={s.meter} data-active="true" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} style={{ animationDelay: `${(i * 97) % 420}ms` }} />
      ))}
    </span>
  );
}

/** How long the voice took to load here last time (key in localStorage). */
const LOAD_MS_KEY = "bakshi.voiceLoadMs";

type StageState = "idle" | "asleep" | "waking" | "listening" | "transcribing" | "thinking" | "speaking" | "approval" | "error" | "micError";

const STAGE_ANNOUNCEMENT: Record<StageState, string> = {
  idle: "Bakshi is ready",
  asleep: "Voice is off",
  waking: "Bakshi's voice is loading",
  listening: "Bakshi is listening",
  transcribing: "Bakshi is thinking",
  thinking: "Bakshi is thinking. Press Escape to stop.",
  speaking: "Bakshi is speaking. Press Escape to stop.",
  approval: "Bakshi needs your approval in the console",
  error: "Something went wrong",
  micError: "Bakshi can't hear you. No working microphone.",
};

export default function AssistantOrb() {
  const containerRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<OrbSceneApi | null>(null);
  const trackerRef = useRef<HandTracker | null>(null);

  const [camera, setCamera] = useState<CameraState>("disabled");
  const [status, setStatus] = useState<TrackerStatus>({ hands: 0, mode: "idle" });
  const [seen, setSeen] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [flatOrb, setFlatOrb] = useState(false);
  const [autoWake, setAutoWake] = useState<boolean | null>(null);
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [quiet, setQuiet] = useState(false);
  const [faceMode, setFaceMode] = useState<FaceState>("idle");
  const [approvalWaiting, setApprovalWaiting] = useState(false);
  const [micError, setMicError] = useState(false);
  const [stopError, setStopError] = useState(false);
  const [thinkingSince, setThinkingSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [voiceFailed, setVoiceFailed] = useState(false);
  const loadStartRef = useRef(0);
  const voiceReadyRef = useRef(false);
  /** 0 to 1, by the clock: the voice program does not report how far it is. */
  const [loaded, setLoaded] = useState({ progress: 0, secondsLeft: 0 });
  const faceRef = useRef<FaceState>("idle");
  // Native events can arrive together before React renders the updated state.
  const micErrorRef = useRef(false);

  const clearMicError = useCallback(() => {
    if (!micErrorRef.current) return;
    micErrorRef.current = false;
    setMicError(false);
    if (faceRef.current === "error") faceController.setState("idle");
  }, []);

  useEffect(() => interactionEventBus.on("face.state_changed", ({ payload }) => {
    faceRef.current = payload.state;
    setFaceMode(payload.state);
    if (payload.state === "listening" || payload.state === "transcribing") clearMicError();
    if (payload.state === "thinking" || payload.state === "working" || payload.state === "transcribing") {
      setThinkingSince((since) => since ?? Date.now());
    } else {
      setThinkingSince(null);
    }
  }), [clearMicError]);

  useEffect(() => {
    const offs = [
      interactionEventBus.on("activation.rejected", ({ payload }) => {
        // A failed answer is not a deaf microphone: that one shows "Something went wrong".
        if (payload.reason === "microphone_unavailable") {
          micErrorRef.current = true;
          setMicError(true);
        }
      }),
      interactionEventBus.on("activation.changed", ({ payload }) => {
        setAutoWake(payload.enabled);
        if (payload.enabled) clearMicError();
      }),
      interactionEventBus.on("voice.listening", ({ payload }) => {
        if (payload.active) clearMicError();
      }),
      interactionEventBus.on("voice.transcribing", ({ payload }) => {
        if (payload.active) clearMicError();
      }),
      interactionEventBus.on("quiet.changed", ({ payload }) => setQuiet(payload.enabled)),
      interactionEventBus.on("face.renderer_status", ({ payload }) => setFlatOrb(payload.status === "lost" || payload.status === "error")),
    ];
    const onApproval = (event: Event) => {
      setApprovalWaiting(Boolean((event as CustomEvent<{ pending: boolean }>).detail?.pending));
    };
    const onVoiceLoad = (event: Event) => {
      const { loading, failed, ready } = (event as CustomEvent<{ loading: boolean; failed: boolean; ready: boolean }>).detail;
      setVoiceLoading(loading);
      setVoiceFailed(failed);
      voiceReadyRef.current = ready;
    };
    window.addEventListener(APPROVAL_EVENT, onApproval);
    window.addEventListener(VOICE_LOAD_EVENT, onVoiceLoad);
    return () => {
      offs.forEach((off) => off());
      window.removeEventListener(APPROVAL_EVENT, onApproval);
      window.removeEventListener(VOICE_LOAD_EVENT, onVoiceLoad);
    };
  }, [clearMicError]);

  // The orb turns amber while it waits for your approval.
  useEffect(() => {
    sceneRef.current?.setState(approvalWaiting ? "authenticating" : faceController.getState());
  }, [approvalWaiting]);

  const rest = autoWake === false ? "asleep" : autoWake && voiceLoading ? "waking" : null;
  useEffect(() => {
    if (rest !== "waking") {
      sceneRef.current?.setRest(rest);
      const took = Date.now() - loadStartRef.current;
      // Not when it failed, stopped or was switched off half way.
      if (rest === null && voiceReadyRef.current && took > 2_000 && took < 180_000) localStorage.setItem(LOAD_MS_KEY, String(took));
      loadStartRef.current = 0;
      return;
    }
    const started = loadStartRef.current = Date.now();
    const usual = Number(localStorage.getItem(LOAD_MS_KEY)) || 15_000;
    const tick = () => {
      const passed = Date.now() - started;
      const progress = passed < usual ? 0.92 * passed / usual : 1 - 0.08 * Math.exp(1 - passed / usual);
      setLoaded({ progress, secondsLeft: Math.ceil((usual - passed) / 1_000) });
      sceneRef.current?.setRest("waking", progress);
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [rest]);

  // Elapsed time while Bakshi is thinking.
  useEffect(() => {
    if (thinkingSince === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [thinkingSince]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/activation", {
          cache: "no-store",
          headers: deviceAuthHeaders(),
        });
        if (!response.ok) throw new Error("Activation control unavailable");
        const body = (await response.json()) as { enabled: boolean };
        if (active) setAutoWake(body.enabled);
      } catch {
        if (active) setSwitchError("The voice switch is unavailable. Restart Bakshi if this stays.");
      }
    };
    void refresh();
    void fetch("/api/quiet-mode", { cache: "no-store", headers: deviceAuthHeaders() })
      .then(async (response) => {
        if (!response.ok) return;
        const body: unknown = await response.json();
        if (active && typeof body === "object" && body !== null && "enabled" in body) {
          setQuiet((body as { enabled: boolean }).enabled === true);
        }
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  const toggleAutoWake = useCallback(async () => {
    if (autoWake === null || switchBusy) return;
    setSwitchBusy(true);
    setSwitchError(null);
    try {
      const response = await fetch("/api/activation", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
        body: JSON.stringify({ enabled: !autoWake }),
      });
      if (!response.ok) throw new Error("Activation control unavailable");
      const body = (await response.json()) as { enabled: boolean };
      setAutoWake(body.enabled);
    } catch {
      setSwitchError("Couldn't switch voice. Try again.");
    } finally {
      setSwitchBusy(false);
    }
  }, [autoWake, switchBusy]);

  const toggleQuiet = useCallback(async () => {
    try {
      const response = await fetch("/api/quiet-mode", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
        body: JSON.stringify({ enabled: !quiet }),
      });
      if (!response.ok) throw new Error("quiet mode failed");
      const body: unknown = await response.json();
      if (typeof body === "object" && body !== null && "enabled" in body) {
        setQuiet((body as { enabled: boolean }).enabled === true);
      }
    } catch {
      setSwitchError("Couldn't change quiet mode. Try again.");
    }
  }, [quiet]);

  const requestStop = useCallback(async () => {
    setStopError(false);
    try {
      const response = await fetch("/api/voice/interrupt", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
        body: "{}",
      });
      if (!response.ok) throw new Error("interrupt failed");
    } catch {
      setStopError(true);
    }
  }, []);

  const publishCameraState = useCallback(
    (state: CameraState, reason?: string) => {
      setCamera(state);
      interactionEventBus.emit({
        type: "camera.state_changed",
        timestamp: Date.now(),
        payload: { state, ...(reason ? { reason } : {}) },
      });
    },
    [],
  );

  useEffect(() => {
    interactionEventBus.emit({
      type: "camera.state_changed",
      timestamp: Date.now(),
      payload: { state: "disabled" },
    });
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const anchor = anchorRef.current;
    if (!container || !anchor) return;
    let scene: OrbSceneApi;
    let unbindFace: () => void = () => {};
    try {
      // The orb fills the window with water and swims to wherever the layout puts its anchor.
      scene = createOrbScene(container, {
        anchor,
        onTap: () => window.dispatchEvent(new Event(ORB_TAP_EVENT)),
      });
      sceneRef.current = scene;
      unbindFace = bindFaceRenderer(scene);
      setFlatOrb(false);
    } catch {
      setFlatOrb(true); // No WebGL: the CSS orb takes over and everything else works as usual.
      return;
    }
    return () => {
      trackerRef.current?.stop();
      trackerRef.current = null;
      unbindFace();
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!seen) return;
    const timer = setTimeout(() => setSeen(""), 3500);
    return () => clearTimeout(timer);
  }, [seen]);

  const stopGestures = useCallback(() => {
    trackerRef.current?.stop();
    trackerRef.current = null;
    setError(null);
    publishCameraState("disabled");
    setStatus({ hands: 0, mode: "idle" });
  }, [publishCameraState]);

  const startGestures = useCallback(async () => {
    const video = videoRef.current;
    const overlay = overlayRef.current;
    if (!video || !overlay || trackerRef.current) return;

    publishCameraState("starting");
    setError(null);

    let tracker: HandTracker;
    tracker = new HandTracker(video, overlay, {
      onRotate: (dt, dp) => { if (!sendGesture({ kind: "turn", across: dt })) sceneRef.current?.rotateBy(dt, dp); },
      onGesture: (gesture) => {
        // Always say what was seen: a gesture with nothing to act on looked broken.
        if (gesture.kind === "stop") {
          const busy = ["thinking", "working", "speaking"].includes(faceRef.current);
          if (busy) void requestStop();
          setSeen(busy ? "Open hand: stopping him" : "Open hand seen. It stops him while he speaks");
        } else {
          const taken = sendGesture(gesture);
          if (gesture.kind === "swipe") {
            const way = gesture.to === "next" ? "next" : "back";
            // Nothing to turn: the orb turns, so the hand is answered.
            const by = gesture.to === "next" ? -0.08 : 0.08;
            for (let i = 0; !taken && i < 20; i++) setTimeout(() => sceneRef.current?.rotateBy(by, 0), i * 16);
            setSeen(taken ? `Swipe: ${way}` : `Swipe seen (${way}). It turns pages in the calendar or a long answer`);
          } else {
            const ask = gesture.to === "more" ? "more help" : "do it alone";
            setSeen(taken ? `Pinch: ${ask}` : `Pinch seen (${ask}). It works under an answer in the chat`);
          }
        }
      },
      onZoom: (factor) => sceneRef.current?.zoomBy(factor),
      onStatus: setStatus,
      onError: () => {
        if (trackerRef.current !== tracker) return;
        trackerRef.current = null;
        const message = "Hand tracking stopped. Turn gestures on to try again.";
        setError(message);
        setStatus({ hands: 0, mode: "idle" });
        publishCameraState("error", message);
      },
    });
    trackerRef.current = tracker;

    try {
      await tracker.start();
      if (trackerRef.current !== tracker) return;
      publishCameraState("active");
    } catch (err) {
      if (trackerRef.current !== tracker) return;
      trackerRef.current = null;
      tracker.stop();
      const message =
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "Camera access was blocked. Allow the camera for this page, then try again."
          : "Hand tracking couldn't start. Try again.";
      setError(message);
      publishCameraState("error", message);
    }
  }, [publishCameraState, requestStop]);

  const toggleGestures = useCallback(() => {
    if (trackerRef.current) stopGestures();
    else void startGestures();
  }, [startGestures, stopGestures]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (["thinking", "working", "speaking"].includes(faceRef.current)) {
          e.preventDefault();
          void requestStop();
        }
        return;
      }
      if (!shouldHandleHudShortcut(e)) return;
      switch (e.key) {
        case "+":
        case "=":
          sceneRef.current?.zoomIn();
          break;
        case "-":
        case "_":
          sceneRef.current?.zoomOut();
          break;
        case "r":
        case "R":
          sceneRef.current?.resetView();
          break;
        case "g":
        case "G":
          toggleGestures();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleGestures, requestStop]);

  const cameraOn = camera === "active";
  const stage: StageState = micError
    ? "micError"
    : approvalWaiting
      ? "approval"
      : faceMode === "listening"
        ? "listening"
        : faceMode === "transcribing"
          ? "transcribing"
          : faceMode === "thinking" || faceMode === "working"
            ? "thinking"
            : faceMode === "speaking"
              ? "speaking"
              : faceMode === "error" || faceMode === "offline"
                ? "error"
                : rest ?? "idle";
  const elapsed = thinkingSince === null ? 0 : Math.max(0, now - thinkingSince) / 1000;

  const idleDetail =
    autoWake === null ? (
      <>Checking the microphone…</>
    ) : voiceFailed ? (
      <>His voice did not load. He is trying again; typing works.</>
    ) : quiet ? (
      <>
        Quiet mode: the wake word is paused
        <span className={s.keys}>press <Key>Alt</Key>+<Key>Space</Key> to talk</span>
      </>
    ) : (
      <>
        Say &ldquo;Hey Bakshi&rdquo; or clap twice
        <span className={s.keys}>or press <Key>Alt</Key>+<Key>Space</Key></span>
      </>
    );

  return (
    <>
      <div ref={containerRef} className={s.water} aria-hidden="true" />
      <div className={s.orbSpace} aria-hidden="true">
        <div ref={anchorRef} className={s.orbAnchor}>
          {flatOrb && <div className={s.flatOrb} onClick={() => window.dispatchEvent(new Event(ORB_TAP_EVENT))} />}
        </div>
      </div>

      {/* ——— Stage: what Bakshi is doing right now ——— */}
      <section className={s.stage} aria-label="Bakshi status">
        {/* Screen readers hear only state changes, not the ticking timer or hints. */}
        <p className={s.srOnly} aria-live="polite">{STAGE_ANNOUNCEMENT[stage]}</p>
        <div className={s.stateBlock} data-state={stage === "micError" ? "error" : stage === "transcribing" ? "thinking" : stage}>
          {stage === "idle" && (
            <>
              <p className={s.stateWord}>Ready</p>
              <p className={s.stateDetail}>{idleDetail}</p>
            </>
          )}
          {stage === "asleep" && (
            <>
              <p className={s.stateWord}>Asleep</p>
              <button type="button" className={s.wakeBtn} onClick={() => void toggleAutoWake()} disabled={switchBusy}>
                Turn on voice
              </button>
              <p className={s.stateDetail}>He can&rsquo;t hear you now. Typing works.</p>
            </>
          )}
          {stage === "waking" && (
            <>
              <p className={s.stateWord}>Waking up</p>
              <span className={s.wakeBar} aria-hidden="true"><i style={{ transform: `scaleX(${loaded.progress})` }} /></span>
              <p className={s.stateDetail}>
                Loading his voice
                <span className={s.elapsed}>{loaded.secondsLeft > 0 ? `about ${loaded.secondsLeft} s` : "almost ready"}</span>
              </p>
            </>
          )}
          {stage === "listening" && (
            <>
              <p className={s.stateWord}>
                Listening <LevelMeter />
              </p>
              <p className={s.stateDetail}>Go ahead, I&rsquo;m listening</p>
            </>
          )}
          {stage === "transcribing" && (
            <>
              <p className={s.stateWord}>Thinking</p>
              <p className={s.stateDetail}>
                Writing down what you said <span className={s.elapsed}>{elapsed.toFixed(1)} s</span>
              </p>
            </>
          )}
          {stage === "thinking" && (
            <>
              <p className={s.stateWord}>Thinking</p>
              <p className={s.stateDetail}>
                Working on it <span className={s.elapsed}>{elapsed.toFixed(1)} s</span> <Key>Esc</Key> to stop
              </p>
            </>
          )}
          {stage === "speaking" && (
            <>
              <p className={s.stateWord}>Speaking</p>
              <p className={s.stateDetail}>
                <Key>Esc</Key> or
                <button type="button" className={s.stopBtn} onClick={() => void requestStop()}>
                  Stop
                </button>
              </p>
            </>
          )}
          {stage === "approval" && (
            <>
              <p className={s.stateWord}>Waiting for you</p>
              <p className={s.stateDetail}>Bakshi needs your approval.</p>
            </>
          )}
          {stage === "error" && (
            <>
              <p className={s.stateWord}>Something went wrong</p>
              <p className={s.stateDetail}>That didn&rsquo;t work. Try again.</p>
            </>
          )}
          {stage === "micError" && (
            <>
              <p className={s.stateWord}>Can&rsquo;t hear you</p>
              <p className={s.stateDetail}>
                No working microphone. Plug one in or pick it in Windows sound settings, then try again.
              </p>
              <p className={s.stateDetail}>Another app may be using the microphone (a Grok or Fish talk, a call).</p>
              <button type="button" className={s.inlineAction} onClick={clearMicError}>
                Dismiss
              </button>
            </>
          )}
          {stopError && <p className={s.dockError}>Couldn&rsquo;t stop the reply. Press Esc again.</p>}
          {(switchError ?? error) && <p className={s.dockError} role="status">{switchError ?? error}</p>}
        </div>
      </section>

      <div className={s.dock} role="toolbar" aria-label="Bakshi controls">
        <button
          type="button"
          className={s.voiceToggle}
          aria-pressed={autoWake === true}
          aria-label={`Bakshi background voice ${autoWake ? "on" : "off"}. Toggle wake word and clap detection.`}
          onClick={() => void toggleAutoWake()}
          disabled={autoWake === null || switchBusy}
        >
          <span className={s.toggleTrack}>
            <span />
          </span>
          <span className={s.toggleText}>
            <strong>{autoWake === null ? "Voice…" : autoWake ? "Voice on" : "Voice off"}</strong>
            <small>{rest === "waking" ? "Loading, typing works" : autoWake ? "Wake word and 2 claps" : "Mic paused, typing works"}</small>
          </span>
        </button>
        <button
          type="button"
          className={s.chip}
          aria-pressed={quiet}
          onClick={() => void toggleQuiet()}
          title="Mute the wake word and proactive study checks"
        >
          Quiet
        </button>
        <button
          type="button"
          className={s.chip}
          aria-pressed={cameraOn}
          onClick={toggleGestures}
          disabled={camera === "starting"}
          title="Use your hands: an open hand stops him, a swipe turns the page (G)"
        >
          {camera === "starting" ? "Starting…" : camera === "error" ? "Retry gestures" : "Gestures"}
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

      <p className={s.hint}>
        {cameraOn ? (
          <>
            <span><Key>Open hand</Key> stops him</span>
            <span><Key>Swipe</Key> next page</span>
            <span><Key>Pinch</Key> turn; in the chat down for help, up for alone</span>
          </>
        ) : (
          <>
            <span><Key>Drag</Key> spin</span>
            <span><Key>Scroll</Key> zoom</span>
            <span><Key>G</Key> gestures</span>
            <span><Key>R</Key> reset</span>
          </>
        )}
      </p>

      <div className={s.cameraPanel} data-visible={cameraOn || camera === "starting"} aria-hidden={!cameraOn && camera !== "starting"}>
        {/* Mirrored preview so it behaves like a mirror */}
        <video ref={videoRef} muted playsInline className={s.cameraVideo} />
        <canvas ref={overlayRef} width={208} height={156} className={s.cameraOverlay} />
        <div className={s.cameraStatus}>
          {camera === "starting" ? "Starting, a few seconds…" : seen || (status.hands > 0
            ? `${status.hands} hand${status.hands > 1 ? "s" : ""}, ${status.open ? "open" : MODE_LABEL[status.mode]}`
            : "Show your hands to the camera")}
        </div>
      </div>
    </>
  );
}
