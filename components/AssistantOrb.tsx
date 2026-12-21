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
import { APPROVAL_EVENT } from "@/lib/hudEvents";
import { VOICE_ENGINE_EVENT, VOICE_RUNNING_EVENT, VOICE_TOGGLE_EVENT, type VoiceMode } from "@/lib/voiceMode";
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

type StageState = "idle" | "listening" | "transcribing" | "thinking" | "speaking" | "approval" | "error" | "micError";

const STAGE_ANNOUNCEMENT: Record<StageState, string> = {
  idle: "Bakshi is ready",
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
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<OrbSceneApi | null>(null);
  const trackerRef = useRef<HandTracker | null>(null);

  const [camera, setCamera] = useState<CameraState>("disabled");
  const [status, setStatus] = useState<TrackerStatus>({ hands: 0, mode: "idle" });
  const [error, setError] = useState<string | null>(null);
  const [rendererError, setRendererError] = useState<string | null>(null);
  const [autoWake, setAutoWake] = useState<boolean | null>(null);
  // Grok or Fish chosen in "Which voice": the Voice button starts and stops that talk instead.
  const [engine, setEngine] = useState<VoiceMode>("local");
  const [paidRunning, setPaidRunning] = useState(false);
  useEffect(() => {
    const onEngine = (event: Event) => setEngine((event as CustomEvent<{ mode: VoiceMode }>).detail.mode);
    const onRunning = (event: Event) => setPaidRunning((event as CustomEvent<{ running: boolean }>).detail.running);
    window.addEventListener(VOICE_ENGINE_EVENT, onEngine);
    window.addEventListener(VOICE_RUNNING_EVENT, onRunning);
    return () => { window.removeEventListener(VOICE_ENGINE_EVENT, onEngine); window.removeEventListener(VOICE_RUNNING_EVENT, onRunning); };
  }, []);
  const paidName = engine === "grok" ? "Grok" : engine === "fish" ? "Fish" : null;
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [quiet, setQuiet] = useState(false);
  const [faceMode, setFaceMode] = useState<FaceState>("idle");
  const [approvalWaiting, setApprovalWaiting] = useState(false);
  const [micError, setMicError] = useState(false);
  const [stopError, setStopError] = useState(false);
  const [thinkingSince, setThinkingSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const faceRef = useRef<FaceState>("idle");

  useEffect(() => interactionEventBus.on("face.state_changed", ({ payload }) => {
    faceRef.current = payload.state;
    setFaceMode(payload.state);
    if (payload.state === "listening") setMicError(false);
    if (payload.state === "thinking" || payload.state === "working" || payload.state === "transcribing") {
      setThinkingSince((since) => since ?? Date.now());
    } else {
      setThinkingSince(null);
    }
  }), []);

  useEffect(() => {
    const offs = [
      interactionEventBus.on("activation.rejected", ({ payload }) => {
        if (payload.reason === "microphone_unavailable" || payload.reason === "voice_pipeline_unavailable") {
          setMicError(true);
        }
      }),
      interactionEventBus.on("activation.changed", ({ payload }) => setAutoWake(payload.enabled)),
      interactionEventBus.on("quiet.changed", ({ payload }) => setQuiet(payload.enabled)),
    ];
    const onApproval = (event: Event) => {
      setApprovalWaiting(Boolean((event as CustomEvent<{ pending: boolean }>).detail?.pending));
    };
    window.addEventListener(APPROVAL_EVENT, onApproval);
    return () => {
      offs.forEach((off) => off());
      window.removeEventListener(APPROVAL_EVENT, onApproval);
    };
  }, []);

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
    if (!container) return;
    let scene: OrbSceneApi;
    let unbindFace: () => void = () => {};
    try {
      // See-through render so the warm haze behind the orb shows.
      scene = createOrbScene(container, { transparentBackground: true });
      sceneRef.current = scene;
      unbindFace = bindFaceRenderer(scene);
      setRendererError(null);
    } catch {
      setRendererError("The orb can't be drawn on this device. Voice and typing still work.");
      faceController.setState("error");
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
      onRotate: (dt, dp) => sceneRef.current?.rotateBy(dt, dp),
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
  }, [publishCameraState]);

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
                : "idle";
  const elapsed = thinkingSince === null ? 0 : Math.max(0, now - thinkingSince) / 1000;

  const idleDetail =
    autoWake === null ? (
      <>Checking the microphone…</>
    ) : !autoWake ? (
      <>
        Voice is off. Press <Key>Alt</Key>+<Key>Space</Key> to talk, or type in the console
      </>
    ) : quiet ? (
      <>
        Quiet mode: the wake word is paused. Press <Key>Alt</Key>+<Key>Space</Key> to talk
      </>
    ) : (
      <>
        Say &ldquo;Hey Bakshi&rdquo;, clap twice, or press <Key>Alt</Key>+<Key>Space</Key>
      </>
    );

  return (
    <>
      <div className={s.atmosphere} aria-hidden="true" />
      <div ref={containerRef} className={s.orb} aria-hidden="true" />
      <div className={s.vignette} aria-hidden="true" />
      <div className={s.scanlines} aria-hidden="true" />

      {/* ——— Stage: what Bakshi is doing right now ——— */}
      <section className={s.stage} aria-label="Bakshi status">
        {/* Screen readers hear only state changes, not the ticking timer or hints. */}
        <p className={s.srOnly} aria-live="polite">{STAGE_ANNOUNCEMENT[stage]}</p>
        <div className={s.stateBlock} data-state={stage === "micError" ? "error" : stage === "transcribing" ? "thinking" : stage}>
          {stage === "idle" && (
            <>
              <p className={s.stateWord}>Ready</p>
              <p className={s.stateDetail}>{rendererError ?? idleDetail}</p>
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
              <p className={s.stateDetail}>Bakshi needs your approval. Choose in the console.</p>
            </>
          )}
          {stage === "error" && (
            <>
              <p className={s.stateWord}>Something went wrong</p>
              <p className={s.stateDetail}>{rendererError ?? "That didn't work. Try again, or check the console."}</p>
            </>
          )}
          {stage === "micError" && (
            <>
              <p className={s.stateWord}>Can&rsquo;t hear you</p>
              <p className={s.stateDetail}>
                No working microphone. Plug one in or pick it in Windows sound settings, then try again.
              </p>
              <button type="button" className={s.inlineAction} onClick={() => setMicError(false)}>
                Dismiss
              </button>
            </>
          )}
          {stopError && <p className={s.dockError}>Couldn&rsquo;t stop the reply. Press Esc again.</p>}
        </div>

        <div className={s.dock} role="toolbar" aria-label="Bakshi controls">
          <button
            type="button"
            className={s.voiceToggle}
            aria-pressed={paidName ? paidRunning : autoWake === true}
            aria-label={paidName ? `${paidName} voice ${paidRunning ? "on. Press to stop" : "off. Press to talk"}.` : `Bakshi background voice ${autoWake ? "on" : "off"}. Toggle wake word and clap detection.`}
            onClick={() => paidName ? window.dispatchEvent(new Event(VOICE_TOGGLE_EVENT)) : void toggleAutoWake()}
            disabled={!paidName && (autoWake === null || switchBusy)}
          >
            <span className={s.toggleTrack}>
              <span />
            </span>
            <span className={s.toggleText}>
              {paidName ? <>
                <strong>{paidRunning ? "Voice on" : "Voice off"}</strong>
                <small>{paidRunning ? `${paidName} is listening` : `${paidName}: press to talk`}</small>
              </> : <>
                <strong>{autoWake === null ? "Voice…" : autoWake ? "Voice on" : "Voice off"}</strong>
                <small>{autoWake ? "Wake word and 2 claps" : "Mic paused, typing works"}</small>
              </>}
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
            title="Control the orb with your hands (G)"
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

        {(switchError ?? error) && <p className={s.dockError} role="status">{switchError ?? error}</p>}

        <p className={s.hint}>
          {cameraOn ? (
            <>
              <span><Key>Pinch</Key> and move to spin</span>
              <span><Key>Both hands</Key> spread to zoom</span>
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
      </section>

      <div className={s.cameraPanel} data-visible={cameraOn} aria-hidden={!cameraOn}>
        {/* Mirrored preview so it behaves like a mirror */}
        <video ref={videoRef} muted playsInline className={s.cameraVideo} />
        <canvas ref={overlayRef} width={208} height={156} className={s.cameraOverlay} />
        <div className={s.cameraStatus}>
          {status.hands > 0
            ? `${status.hands} hand${status.hands > 1 ? "s" : ""}, ${MODE_LABEL[status.mode]}`
            : "Show your hands to the camera"}
        </div>
      </div>
    </>
  );
}
