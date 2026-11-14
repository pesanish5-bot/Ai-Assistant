"use client";

import { useEffect, useRef, useState } from "react";
import {
  interactionEventBus,
  type CameraState,
  type FaceState,
  type GestureName,
} from "@/interaction/events";
import { deviceAuthHeaders } from "@/lib/deviceToken";

type CoreState = "CHECKING" | "ONLINE" | "OFFLINE";
type VoiceState = "STANDBY" | "LISTENING" | "TRANSCRIBING" | "THINKING" | "SPEAKING" | "CANCELLED" | "ERROR";

interface DiagnosticsSnapshot {
  brain: {
    configured: boolean;
    provider: string;
    model: string | null;
    fallback: { provider: string; model: string } | null;
  };
  metrics: {
    turns: number;
    medianTotalMs: number | null;
    medianFirstTokenMs: number | null;
  };
  latestTurn: {
    source: string;
    status: string;
    totalMs: number;
    firstTokenMs?: number;
    provider?: string;
    model?: string;
    tools: Array<{ tool: string; ok: boolean; durationMs: number }>;
  } | null;
  voice: {
    running: boolean;
    state: string;
    modelsReady: boolean;
    stt: { model: string | null; device: string | null };
    bargeIn: { mode: string; enabled: boolean; disabledReason: string | null } | null;
  };
  warnings: string[];
}

function StatusLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="hud-panel-line">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function formatMs(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${Math.round(value)} ms`;
}

function voiceHostLabel(voice: DiagnosticsSnapshot["voice"] | null): string {
  if (!voice?.running) return "STOPPED";
  return voice.state.replaceAll("_", " ").toUpperCase();
}

function toolTrace(latest: DiagnosticsSnapshot["latestTurn"]): string {
  if (!latest?.tools.length) return "NONE";
  return latest.tools
    .slice(0, 3)
    .map((entry) => `${entry.tool.split(".").pop()}:${entry.ok ? "ok" : "fail"}`)
    .join(" · ");
}

export default function HudStatusPanels() {
  const [clock, setClock] = useState("--:--:--");
  const [core, setCore] = useState<CoreState>("CHECKING");
  const [face, setFace] = useState<FaceState>("idle");
  const [camera, setCamera] = useState<CameraState>("disabled");
  const [gesture, setGesture] = useState<GestureName | "standby">("standby");
  const [voice, setVoice] = useState<VoiceState>("STANDBY");
  const [activation, setActivation] = useState("MANUAL");
  const [quiet, setQuiet] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsSnapshot | null>(null);
  const gestureTimer = useRef<number | null>(null);
  const voiceRef = useRef<VoiceState>("STANDBY");

  const toggleQuiet = async () => {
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
      // Keep previous quiet state on failure.
    }
  };

  const requestStop = async () => {
    try {
      const response = await fetch("/api/voice/interrupt", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
        body: "{}",
      });
      if (!response.ok) throw new Error("interrupt failed");
      setVoice("CANCELLED");
      voiceRef.current = "CANCELLED";
    } catch {
      setVoice("ERROR");
      voiceRef.current = "ERROR";
    }
  };

  useEffect(() => {
    const updateClock = () =>
      setClock(
        new Intl.DateTimeFormat("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }).format(new Date()),
      );
    updateClock();
    const interval = window.setInterval(updateClock, 1_000);

    const loadDiagnostics = () => {
      void fetch("/api/diagnostics", { cache: "no-store", headers: deviceAuthHeaders() })
        .then(async (response) => {
          setCore(response.ok ? "ONLINE" : "OFFLINE");
          if (!response.ok) return;
          const body = (await response.json()) as DiagnosticsSnapshot;
          setDiagnostics(body);
        })
        .catch(() => setCore("OFFLINE"));
    };
    loadDiagnostics();
    const diagnosticsTimer = window.setInterval(loadDiagnostics, 2_500);

    void fetch("/api/quiet-mode", { cache: "no-store", headers: deviceAuthHeaders() })
      .then(async (response) => {
        if (!response.ok) return;
        const body: unknown = await response.json();
        if (typeof body === "object" && body !== null && "enabled" in body) {
          setQuiet((body as { enabled: boolean }).enabled === true);
        }
      })
      .catch(() => undefined);

    const setVoiceState = (next: VoiceState) => {
      voiceRef.current = next;
      setVoice(next);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.altKey || event.ctrlKey || event.metaKey) return;
      if (!["THINKING", "SPEAKING"].includes(voiceRef.current)) return;
      event.preventDefault();
      void requestStop();
    };
    window.addEventListener("keydown", onKeyDown);

    const off = [
      interactionEventBus.on("face.state_changed", ({ payload }) => setFace(payload.state)),
      interactionEventBus.on("camera.state_changed", ({ payload }) => setCamera(payload.state)),
      interactionEventBus.on("gesture.detected", ({ payload }) => {
        setGesture(payload.gesture);
        if (gestureTimer.current !== null) window.clearTimeout(gestureTimer.current);
        gestureTimer.current = window.setTimeout(() => {
          setGesture("standby");
          gestureTimer.current = null;
        }, 650);
      }),
      interactionEventBus.on("voice.listening", ({ payload }) =>
        setVoiceState(payload.active ? "LISTENING" : "STANDBY"),
      ),
      interactionEventBus.on("voice.transcribing", ({ payload }) =>
        setVoiceState(payload.active ? "TRANSCRIBING" : "STANDBY"),
      ),
      interactionEventBus.on("voice.thinking", ({ payload }) =>
        setVoiceState(payload.active ? "THINKING" : "STANDBY"),
      ),
      interactionEventBus.on("voice.speaking", ({ payload }) =>
        setVoiceState(payload.active ? "SPEAKING" : "STANDBY"),
      ),
      interactionEventBus.on("voice.cancelled", () => setVoiceState("CANCELLED")),
      interactionEventBus.on("clap.double_detected", () => setActivation("DOUBLE CLAP")),
      interactionEventBus.on("clap.activation_detected", ({ payload }) =>
        setActivation(payload.clapCount === 1 ? "CLAP" : "DOUBLE CLAP"),
      ),
      interactionEventBus.on("voice.wake_detected", () => setActivation("WAKE WORD")),
      interactionEventBus.on("activation.changed", ({ payload }) => {
        setActivation(payload.enabled ? "VOICE ON" : "VOICE OFF");
      }),
      interactionEventBus.on("quiet.changed", ({ payload }) => {
        setQuiet(payload.enabled);
      }),
      interactionEventBus.on("activation.rejected", ({ payload }) => {
        if (payload.reason === "microphone_unavailable" || payload.reason === "voice_pipeline_unavailable") {
          setVoiceState("ERROR");
        }
      }),
    ];

    return () => {
      window.clearInterval(interval);
      window.clearInterval(diagnosticsTimer);
      window.removeEventListener("keydown", onKeyDown);
      if (gestureTimer.current !== null) window.clearTimeout(gestureTimer.current);
      for (const unsubscribe of off) unsubscribe();
    };
  }, []);

  const brain = diagnostics?.brain;
  const latest = diagnostics?.latestTurn ?? null;
  const host = diagnostics?.voice ?? null;
  const barge = host?.bargeIn;
  const servedProvider = latest?.provider ?? brain?.provider ?? "—";
  const servedModel = latest?.model ?? brain?.model ?? "—";
  const latency = latest?.firstTokenMs ?? latest?.totalMs ?? diagnostics?.metrics.medianFirstTokenMs;

  return (
    <>
      <section className="hud-panel system-vitals" aria-label="System vitals">
        <header>SYSTEM VITALS</header>
        <StatusLine label="CORE" value={core} />
        <StatusLine label="BRAIN" value={brain?.configured ? String(servedProvider).toUpperCase() : "OFF"} />
        <StatusLine label="MODEL" value={String(servedModel)} />
        <StatusLine label="LATENCY" value={formatMs(latency)} />
        <StatusLine label="TOOLS" value={toolTrace(latest)} />
        <StatusLine label="FACE" value={face.toUpperCase()} />
      </section>

      <section className="hud-panel schedule-panel" aria-label="Schedule">
        <header>SCHEDULE // {clock}</header>
        <StatusLine label="OUTLOOK" value="NOT CONNECTED" />
        <StatusLine label="TEACHER" value="SAY START LESSON" />
        <StatusLine label="COACH" value="AGREEMENTS LOCAL" />
        <StatusLine
          label="WARN"
          value={diagnostics?.warnings?.length ? `${diagnostics.warnings.length} CONFIG` : "NONE"}
        />
      </section>

      <section className="hud-panel audio-panel" aria-label="Audio input and output">
        <header>AUDIO I/O</header>
        <StatusLine label="VOICE" value={voice} />
        <StatusLine label="HOST" value={voiceHostLabel(host)} />
        <StatusLine
          label="STT"
          value={
            host?.stt.model
              ? `${host.stt.model.toUpperCase()} // ${(host.stt.device ?? "—").toUpperCase()}`
              : "LOCAL"
          }
        />
        <StatusLine label="TTS" value="MICHAEL // LOCAL" />
        <StatusLine
          label="BARGE"
          value={
            !barge
              ? "—"
              : barge.enabled
                ? barge.mode.toUpperCase()
                : `OFF${barge.disabledReason ? " // SELF" : ""}`
          }
        />
        <StatusLine label="QUIET" value={quiet ? "ON" : "OFF"} />
        <div className="hud-panel-line">
          <span>CONTROL</span>
          <button
            type="button"
            className="hud-stop"
            onClick={() => void requestStop()}
            disabled={voice !== "THINKING" && voice !== "SPEAKING"}
            title="Stop the current reply (Esc)"
          >
            STOP
          </button>
        </div>
        <div className="hud-panel-line">
          <span>MODE</span>
          <button
            type="button"
            className="hud-stop"
            onClick={() => void toggleQuiet()}
            title="Mute wake and proactive study checks"
          >
            {quiet ? "QUIET OFF" : "QUIET ON"}
          </button>
        </div>
      </section>

      <section className="hud-panel context-panel" aria-label="Current context">
        <header>CURRENT CONTEXT</header>
        <StatusLine label="PROFILE" value="LOCAL VAULT" />
        <StatusLine label="LOCATION" value="PRIVATE // LOCAL" />
        <StatusLine label="INPUT" value={activation} />
        <StatusLine label="CAMERA" value={camera.toUpperCase()} />
        <StatusLine label="GESTURE" value={gesture.toUpperCase()} />
        <StatusLine label="MODELS" value={host?.modelsReady ? "READY" : host?.running ? "WARMING" : "IDLE"} />
      </section>
    </>
  );
}
