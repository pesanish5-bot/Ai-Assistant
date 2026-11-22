"use client";

import { useEffect, useState } from "react";
import { interactionEventBus } from "@/interaction/events";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import s from "./hud/Hud.module.css";

type CoreState = "checking" | "online" | "offline";
type VoiceState = "standby" | "listening" | "transcribing" | "thinking" | "speaking" | "cancelled" | "error";
type Tone = "ok" | "warn" | "bad" | "live" | undefined;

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

function Row({ label, value, tone }: { label: string; value: string; tone?: Tone }) {
  return (
    <div className={s.row}>
      <dt>{label}</dt>
      <dd data-tone={tone} title={value}>{value}</dd>
    </div>
  );
}

function sentence(value: string): string {
  const text = value.replaceAll("_", " ").trim().toLowerCase();
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function formatSeconds(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function toolTrace(latest: DiagnosticsSnapshot["latestTurn"]): { text: string; tone: Tone } {
  if (!latest?.tools.length) return { text: "None yet", tone: undefined };
  const failed = latest.tools.some((entry) => !entry.ok);
  const text = latest.tools
    .slice(0, 3)
    .map((entry) => sentence(entry.tool.split(".").pop() ?? entry.tool))
    .join(", ");
  return { text: failed ? `${text} (failed)` : text, tone: failed ? "bad" : undefined };
}

function two(n: number) {
  return n.toString().padStart(2, "0");
}

export default function HudStatusPanels() {
  const [now, setNow] = useState<Date | null>(null);
  const [core, setCore] = useState<CoreState>("checking");
  const [voice, setVoice] = useState<VoiceState>("standby");
  const [lastWake, setLastWake] = useState<string>("—");
  const [diagnostics, setDiagnostics] = useState<DiagnosticsSnapshot | null>(null);
  const [voiceSwitch, setVoiceSwitch] = useState<boolean | null>(null);

  useEffect(() => {
    setNow(new Date());
    const clock = window.setInterval(() => setNow(new Date()), 1_000);

    const loadDiagnostics = () => {
      void fetch("/api/diagnostics", { cache: "no-store", headers: deviceAuthHeaders() })
        .then(async (response) => {
          setCore(response.ok ? "online" : "offline");
          if (!response.ok) return;
          setDiagnostics((await response.json()) as DiagnosticsSnapshot);
        })
        .catch(() => setCore("offline"));
    };
    loadDiagnostics();
    const diagnosticsTimer = window.setInterval(loadDiagnostics, 2_500);

    void fetch("/api/activation", { cache: "no-store", headers: deviceAuthHeaders() })
      .then(async (response) => {
        if (response.ok) setVoiceSwitch(((await response.json()) as { enabled: boolean }).enabled === true);
      })
      .catch(() => undefined);

    const off = [
      interactionEventBus.on("activation.changed", ({ payload }) => setVoiceSwitch(payload.enabled)),
      interactionEventBus.on("voice.listening", ({ payload }) => setVoice(payload.active ? "listening" : "standby")),
      interactionEventBus.on("voice.transcribing", ({ payload }) => setVoice(payload.active ? "transcribing" : "standby")),
      interactionEventBus.on("voice.thinking", ({ payload }) => setVoice(payload.active ? "thinking" : "standby")),
      interactionEventBus.on("voice.speaking", ({ payload }) => setVoice(payload.active ? "speaking" : "standby")),
      interactionEventBus.on("voice.cancelled", () => setVoice("cancelled")),
      interactionEventBus.on("voice.wake_detected", () => setLastWake("Wake word")),
      interactionEventBus.on("clap.double_detected", () => setLastWake("Two claps")),
      interactionEventBus.on("clap.activation_detected", ({ payload }) =>
        setLastWake(payload.clapCount === 1 ? "One clap" : "Two claps"),
      ),
      interactionEventBus.on("activation.rejected", ({ payload }) => {
        if (payload.reason === "microphone_unavailable" || payload.reason === "voice_pipeline_unavailable") {
          setVoice("error");
        }
      }),
    ];

    return () => {
      window.clearInterval(clock);
      window.clearInterval(diagnosticsTimer);
      for (const unsubscribe of off) unsubscribe();
    };
  }, []);

  const brain = diagnostics?.brain;
  const latest = diagnostics?.latestTurn ?? null;
  const host = diagnostics?.voice ?? null;
  const barge = host?.bargeIn;
  const model = latest?.model ?? brain?.model ?? null;
  const provider = latest?.provider ?? brain?.provider ?? null;
  const latency = latest?.firstTokenMs ?? latest?.totalMs ?? diagnostics?.metrics.medianFirstTokenMs;
  const tools = toolTrace(latest);
  const warnings = diagnostics?.warnings?.length ?? 0;

  let mic: { text: string; tone: Tone };
  if (voice === "error") mic = { text: "Not available", tone: "bad" };
  else if (voice === "listening") mic = { text: "Hearing you", tone: "live" };
  else if (voice === "transcribing" || voice === "thinking") mic = { text: "Thinking", tone: "live" };
  else if (voice === "speaking") mic = { text: "Ultron speaking", tone: "live" };
  else if (!diagnostics) mic = { text: "Checking", tone: undefined };
  else if (voiceSwitch === false) mic = { text: "Paused, voice is off", tone: undefined };
  else if (!host?.running) mic = { text: "Voice host stopped", tone: "bad" };
  else if (!host.modelsReady) mic = { text: "Loading voice", tone: "warn" };
  else mic = { text: sentence(host.state) || "Ready", tone: undefined };

  return (
    <aside className={s.instruments} aria-label="Status">
      <section className={s.panel}>
        <h2>Today</h2>
        <p className={s.clock}>
          {now ? `${two(now.getHours())}:${two(now.getMinutes())}` : "--:--"}
          <span>{now ? two(now.getSeconds()) : "--"}</span>
        </p>
        <p className={s.date}>
          {now ? new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" }).format(now) : ""}
        </p>
        <dl>
          <Row label="Last wake" value={lastWake} />
        </dl>
      </section>

      <section className={s.panel}>
        <h2>Voice</h2>
        <dl>
          <Row label="Mic" value={mic.text} tone={mic.tone} />
          <Row
            label="Hearing"
            value={host?.stt.model ? `${sentence(host.stt.model)}, ${(host.stt.device ?? "local").toUpperCase()}` : "Local"}
          />
          <Row label="Speaking" value="Michael, local" />
          <Row
            label="Interrupt"
            value={!barge ? "—" : barge.enabled ? `On, ${barge.mode.replaceAll("_", " ")}` : "Off"}
            tone={barge && !barge.enabled ? "warn" : undefined}
          />
        </dl>
      </section>

      <section className={s.panel}>
        <h2>Brain</h2>
        <dl>
          <Row
            label="Model"
            value={brain?.configured === false ? "Not set up" : model ?? (provider ? sentence(provider) : "—")}
            tone={brain?.configured === false ? "warn" : undefined}
          />
          <Row label="First word" value={formatSeconds(latency)} tone={latency ? (latency < 2500 ? "ok" : "warn") : undefined} />
          <Row label="Last tools" value={tools.text} tone={tools.tone} />
          <Row
            label="Connection"
            value={core === "online" ? "Online" : core === "offline" ? "Offline" : "Checking"}
            tone={core === "online" ? "ok" : core === "offline" ? "bad" : undefined}
          />
          {warnings > 0 && (
            <Row label="Setup" value={`${warnings} warning${warnings > 1 ? "s" : ""}`} tone="warn" />
          )}
        </dl>
      </section>
    </aside>
  );
}
