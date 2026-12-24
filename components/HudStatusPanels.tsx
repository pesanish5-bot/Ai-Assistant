"use client";

import { useEffect, useRef, useState } from "react";
import { interactionEventBus } from "@/interaction/events";
import { deviceAuthHeaders } from "@/lib/deviceToken";
import { STUDY_START_EVENT, WRITE_RESOLVED_EVENT, VOICE_LOAD_EVENT } from "@/lib/hudEvents";
import { countdown, when } from "@/lib/reminderFormat";
import type { VoiceLatencySummary } from "../core/voiceLatency";
import type { RecentApproval } from "../core/recentApprovals";
import s from "./hud/Hud.module.css";
import FeaturesPanel from "./hud/FeaturesPanel";
import HeartPanel from "./hud/HeartPanel";
import BrainPanel from "./hud/BrainPanel";
import PaidVoiceSwitch from "./hud/PaidVoiceSwitch";
import OwnBrowserPanel from "./hud/OwnBrowserPanel";
import TestChecklistPanel from "./hud/TestChecklistPanel";

type CoreState = "checking" | "online" | "offline";
type VoiceState = "standby" | "listening" | "transcribing" | "thinking" | "speaking" | "cancelled" | "error";
type Tone = "ok" | "warn" | "bad" | "live" | undefined;

interface DiagnosticsSnapshot {
  version?: string | null;
  providerKeyPresent?: boolean;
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
    reason?: string;
    modelsReady: boolean;
    startupReadyMs?: number;
    stt: { model: string | null; device: string | null };
    bargeIn: { mode: string; enabled: boolean; disabledReason: string | null } | null;
  };
  studyMode: { minutes: number; subject?: string; onBreak: boolean } | null;
  warnings: string[];
}

function Row({ label, value, tone, hint, wrap }: { label: string; value: string; tone?: Tone; hint?: string; wrap?: boolean }) {
  return (
    <div className={s.row}>
      <dt title={hint}>{label}</dt>
      <dd data-tone={tone} title={value} style={wrap ? { whiteSpace: "normal" } : undefined}>{value}</dd>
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

interface Tuning {
  effective: { endSilenceMs: number; ttsSpeed: number; ttsVoice?: string; ttsHindiVoice?: string; ttsBengaliVoice?: string; talkLanguage?: string };
  limits: {
    endSilenceMs: { min: number; max: number };
    ttsSpeed: { min: number; max: number };
    ttsVoice?: ReadonlyArray<{ id: string; label: string }>;
    ttsHindiVoice?: ReadonlyArray<{ id: string; label: string }>;
    ttsBengaliVoice?: ReadonlyArray<{ id: string; label: string }>;
    talkLanguage?: ReadonlyArray<{ id: string; label: string }>;
  };
}

/** Reload for a new Bakshi version, but never over a waiting approval or a typed message. */
function reloadWhenIdle() {
  if (document.querySelector('[aria-label="Approval needed"]')) return;
  const composer = document.querySelector<HTMLTextAreaElement>("#bakshi-command");
  if (composer && composer.value.trim()) return;
  window.location.reload();
}

/** A label with − / + (or ‹ / ›) buttons; the voice host picks the value up on the next turn. */
function Stepper({ label, short, value, hint, onDown, onUp, canDown, canUp, busy, glyphs = ["−", "+"], directions = ["less", "more"] }: {
  label: string; short: string; value: string; hint: string;
  onDown: () => void; onUp: () => void; canDown: boolean; canUp: boolean; busy: boolean;
  glyphs?: readonly [string, string]; directions?: readonly [string, string];
}) {
  return (
    <div className={s.row}>
      <dt title={hint} aria-label={label}>{short}</dt>
      <dd>
        <span className={s.stepper}>
          <button type="button" aria-label={`${label}: ${directions[0]}`} onClick={onDown} disabled={busy || !canDown}>{glyphs[0]}</button>
          <output aria-live="polite">{value}</output>
          <button type="button" aria-label={`${label}: ${directions[1]}`} onClick={onUp} disabled={busy || !canUp}>{glyphs[1]}</button>
        </span>
      </dd>
    </div>
  );
}

interface Upcoming {
  id: string;
  kind: "timer" | "reminder" | "alarm";
  text: string;
  fireAt: string;
}


export default function HudStatusPanels() {
  const [now, setNow] = useState<Date | null>(null);
  const [core, setCore] = useState<CoreState>("checking");
  const [voice, setVoice] = useState<VoiceState>("standby");
  const [lastWake, setLastWake] = useState<string>("—");
  const [diagnostics, setDiagnostics] = useState<DiagnosticsSnapshot | null>(null);
  const [voiceSwitch, setVoiceSwitch] = useState<boolean | null>(null);
  const [upcoming, setUpcoming] = useState<Upcoming[] | null>(null);
  const [tuning, setTuning] = useState<Tuning | null>(null);
  const [tuningBusy, setTuningBusy] = useState(false);
  const [replyTiming, setReplyTiming] = useState<VoiceLatencySummary | "unavailable" | null>(null);
  const [recentApprovals, setRecentApprovals] = useState<RecentApproval[] | "unavailable" | null>(null);
  const firstVersion = useRef<string | null>(null);

  const changeTuning = (patch: { endSilenceMs?: number; ttsSpeed?: number; ttsVoice?: string; ttsHindiVoice?: string; ttsBengaliVoice?: string; talkLanguage?: string }) => {
    setTuningBusy(true);
    void fetch("/api/voice/tuning", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...deviceAuthHeaders() },
      body: JSON.stringify(patch),
    })
      .then(async (response) => { if (response.ok) setTuning((await response.json()) as Tuning); })
      .catch(() => undefined)
      .finally(() => setTuningBusy(false));
  };

  useEffect(() => {
    let active: AbortController | null = null;
    const loadApprovals = () => {
      active?.abort();
      const controller = new AbortController();
      active = controller;
      void fetch("/api/permissions/recent", { cache: "no-store", headers: deviceAuthHeaders(), signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error("Approval history unavailable");
          const body = await response.json() as { recent: RecentApproval[] };
          if (!controller.signal.aborted) setRecentApprovals(body.recent);
        })
        .catch(() => { if (!controller.signal.aborted) setRecentApprovals("unavailable"); });
    };
    loadApprovals();
    window.addEventListener(WRITE_RESOLVED_EVENT, loadApprovals);
    const timer = window.setInterval(loadApprovals, 30_000);
    return () => {
      active?.abort();
      window.removeEventListener(WRITE_RESOLVED_EVENT, loadApprovals);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    setNow(new Date());
    const clock = window.setInterval(() => setNow(new Date()), 1_000);

    let latencyController: AbortController | null = null;
    let latencyRefresh: number | undefined;
    const loadVoiceLatency = () => {
      latencyController?.abort();
      const controller = new AbortController();
      latencyController = controller;
      void fetch("/api/voice/latency", { cache: "no-store", headers: deviceAuthHeaders(), signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error("Reply time unavailable");
          const summary = await response.json() as VoiceLatencySummary;
          if (!controller.signal.aborted) setReplyTiming(summary);
        })
        .catch(() => { if (!controller.signal.aborted) setReplyTiming("unavailable"); });
    };
    loadVoiceLatency();
    const latencyTimer = window.setInterval(loadVoiceLatency, 30_000);

    const loadDiagnostics = () => {
      void fetch("/api/diagnostics", { cache: "no-store", headers: deviceAuthHeaders() })
        .then(async (response) => {
          setCore(response.ok ? "online" : "offline");
          if (!response.ok) return;
          const body = (await response.json()) as DiagnosticsSnapshot;
          setDiagnostics(body);
          const { running, modelsReady, reason } = body.voice;
          const waiting = running && !modelsReady;
          const failed = waiting && reason?.endsWith("_warmup_failed") === true;
          window.dispatchEvent(new CustomEvent(VOICE_LOAD_EVENT, { detail: { loading: waiting && !failed, failed, ready: running && modelsReady } }));
          // `bakshi:update` replaced the server: load the new page once nothing is in progress.
          if (typeof body.version === "string") {
            if (firstVersion.current !== null && body.version !== firstVersion.current) reloadWhenIdle();
            else firstVersion.current ??= body.version;
          }
        })
        .catch(() => setCore("offline"));
    };
    loadDiagnostics();
    const diagnosticsTimer = window.setInterval(loadDiagnostics, 2_500);

    const loadReminders = () => {
      void fetch("/api/reminders", { cache: "no-store", headers: deviceAuthHeaders() })
        .then(async (response) => {
          if (response.ok) setUpcoming(((await response.json()) as { upcoming: Upcoming[] }).upcoming);
        })
        .catch(() => undefined);
    };
    loadReminders();
    const remindersTimer = window.setInterval(loadReminders, 5_000);

    void fetch("/api/voice/tuning", { cache: "no-store", headers: deviceAuthHeaders() })
      .then(async (response) => { if (response.ok) setTuning((await response.json()) as Tuning); })
      .catch(() => undefined);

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
      interactionEventBus.on("voice.speaking", ({ payload }) => {
        setVoice(payload.active ? "speaking" : "standby");
        if (!payload.active) {
          // Python logs completion just after publishing speaking=false.
          // Debounce the read; the 30 s fallback also recovers a delayed/missed event.
          window.clearTimeout(latencyRefresh);
          latencyRefresh = window.setTimeout(loadVoiceLatency, 250);
        }
      }),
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
      window.clearInterval(remindersTimer);
      window.clearInterval(latencyTimer);
      window.clearTimeout(latencyRefresh);
      latencyController?.abort();
      for (const unsubscribe of off) unsubscribe();
    };
  }, []);

  const brain = diagnostics?.brain;
  // Only when it begins: whoever goes back to the big orb during a lesson stays there.
  const studying = Boolean(diagnostics?.studyMode);
  useEffect(() => { if (studying) window.dispatchEvent(new Event(STUDY_START_EVENT)); }, [studying]);
  const latest = diagnostics?.latestTurn ?? null;
  const host = diagnostics?.voice ?? null;
  const barge = host?.bargeIn;
  const model = latest?.model ?? brain?.model ?? null;
  const provider = latest?.provider ?? brain?.provider ?? null;
  // First word only: a turn without a first-token time shows "—", never its total time.
  const latency = latest ? latest.firstTokenMs : diagnostics?.metrics.medianFirstTokenMs;
  const tools = toolTrace(latest);
  const warnings = diagnostics?.warnings?.length ?? 0;
  const replyTime = replyTiming === null ? "Checking"
    : replyTiming === "unavailable" ? "Reply time unavailable"
      : replyTiming.last
        ? `${formatSeconds(replyTiming.last.replyMs)} · median ${formatSeconds(replyTiming.medianReplyMs)} (${replyTiming.count})`
        : "No voice turns yet";
  const replyTone: Tone = typeof replyTiming === "object" && replyTiming?.medianReplyMs != null
    ? (replyTiming.medianReplyMs <= 3_000 ? "ok" : "warn") : undefined;

  const timer = upcoming?.find((item) => item.kind === "timer") ?? null;
  const next = upcoming?.find((item) => item.kind !== "timer") ?? null;
  const timerLeft = timer && now ? Date.parse(timer.fireAt) - now.getTime() : null;

  let mic: { text: string; tone: Tone };
  if (host?.reason === "supervisor_limit" && voiceSwitch !== false) mic = { text: "Voice stopped — run bakshi:start", tone: "bad" };
  else if (voice === "error") mic = { text: "Not available", tone: "bad" };
  else if (voice === "listening") mic = { text: "Hearing you", tone: "live" };
  else if (voice === "transcribing" || voice === "thinking") mic = { text: "Thinking", tone: "live" };
  else if (voice === "speaking") mic = { text: "Bakshi speaking", tone: "live" };
  else if (!diagnostics) mic = { text: "Checking", tone: undefined };
  else if (voiceSwitch === false) mic = { text: "Paused, voice is off", tone: undefined };
  else if (!host?.running) mic = { text: "Voice host stopped", tone: "bad" };
  // A failed load retries by itself; low memory is the usual cause (2026-12-21: 1 GB free, Whisper failed).
  else if (!host.modelsReady && host.reason?.endsWith("_warmup_failed")) mic = { text: "Voice failed to load (PC low on memory?), retrying", tone: "bad" };
  else if (!host.modelsReady) mic = { text: "Loading voice", tone: "warn" };
  else mic = { text: sentence(host.state) || "Ready", tone: undefined };

  return (
    <>
    {/* What you may need at a glance; everything else waits in the menu. */}
    <p className={s.glance}>
      <time>{now ? `${two(now.getHours())}:${two(now.getMinutes())}` : "--:--"}</time>
      {core === "offline" ? <span data-tone="bad">Bakshi is offline</span>
        : mic.tone === "bad" ? <span data-tone="bad">{mic.text}</span>
          : timer && timerLeft !== null ? <span data-tone="live">{timerLeft > 0 ? `Timer ${countdown(timerLeft)}` : "Timer done"}</span>
            : diagnostics?.studyMode ? <span data-tone="live">{diagnostics.studyMode.onBreak ? "Study break" : `Study mode, ${diagnostics.studyMode.subject ? `${diagnostics.studyMode.subject}, ` : ""}${diagnostics.studyMode.minutes} min`}</span>
            : next && now ? <span>{when(new Date(next.fireAt), now)}, {next.text}</span> : null}
    </p>
    <aside className={s.instruments} id="bakshi-sheet" aria-label="Status">
      <section className={s.panel} data-cell="today">
        <h2>Today</h2>
        <p className={s.clock}>
          {now ? `${two(now.getHours())}:${two(now.getMinutes())}` : "--:--"}
          <span>{now ? two(now.getSeconds()) : "--"}</span>
        </p>
        <p className={s.date}>
          {now ? new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" }).format(now) : ""}
        </p>
        <dl>
          {timer && timerLeft !== null && (
            <Row
              label="Timer"
              value={timerLeft > 0 ? `${countdown(timerLeft)} left` : "Done"}
              tone={timerLeft > 0 ? "live" : "warn"}
            />
          )}
          <Row
            label="Next"
            value={
              upcoming === null ? "—"
                : next && now ? `${when(new Date(next.fireAt), now)}, ${next.text}`
                : "Nothing set"
            }
          />
          <Row label="Last wake" value={lastWake} />
        </dl>
      </section>

      <div data-cell="today"><HeartPanel /></div>
      <section className={s.panel} data-cell="voice">
        <h2>Voice</h2>
        <dl>
          <Row label="Mic" value={mic.text} tone={mic.tone} />
          {host?.running && host.modelsReady && typeof host.startupReadyMs === "number" && (
            <Row label="Start-up" value={"Voice ready in " + (host.startupReadyMs / 1000).toFixed(1) + " s"}
              hint="Time since the voice worker started, including any wait with Voice Off." />
          )}
          <Row
            label="Hearing"
            value={host?.stt.model ? `${sentence(host.stt.model)}, ${(host.stt.device ?? "local").toUpperCase()}` : "Local"}
          />
          {!tuning && <Row label="Speaking" value="Michael, local" />}
          {tuning && (() => {
            const wait = tuning.effective.endSilenceMs;
            const speed = tuning.effective.ttsSpeed;
            const waitLimits = tuning.limits.endSilenceMs;
            const speedLimits = tuning.limits.ttsSpeed;
            const voices = tuning.limits.ttsVoice?.length ? tuning.limits.ttsVoice : [{ id: "michael", label: "Michael" }];
            const voiceIndex = Math.max(0, voices.findIndex((voice) => voice.id === tuning.effective.ttsVoice));
            const voiceAt = (step: number) => voices[(voiceIndex + step + voices.length) % voices.length].id;
            const hindi = tuning.limits.ttsHindiVoice?.length ? tuning.limits.ttsHindiVoice : [{ id: "omega", label: "Omega" }];
            const hindiIndex = Math.max(0, hindi.findIndex((voice) => voice.id === tuning.effective.ttsHindiVoice));
            const hindiAt = (step: number) => hindi[(hindiIndex + step + hindi.length) % hindi.length].id;
            const bengali = tuning.limits.ttsBengaliVoice ?? [];
            const bengaliIndex = Math.max(0, bengali.findIndex((voice) => voice.id === tuning.effective.ttsBengaliVoice));
            const bengaliAt = (step: number) => bengali[(bengaliIndex + step + bengali.length) % bengali.length].id;
            const languages = tuning.limits.talkLanguage ?? [];
            const languageIndex = Math.max(0, languages.findIndex((language) => language.id === tuning.effective.talkLanguage));
            const languageAt = (step: number) => languages[(languageIndex + step + languages.length) % languages.length].id;
            return (
              <>
                {languages.length > 0 && (
                  <Stepper
                    label="Talk in"
                    short="Language"
                    hint="Auto follows the language you just spoke. Hindi, Bengali or English: Bakshi listens for that one and always answers in it."
                    value={languages[languageIndex].label}
                    canDown
                    canUp
                    onDown={() => changeTuning({ talkLanguage: languageAt(-1) })}
                    onUp={() => changeTuning({ talkLanguage: languageAt(1) })}
                    busy={tuningBusy}
                    glyphs={["‹", "›"]}
                    directions={["previous", "next"]}
                  />
                )}
                <Stepper
                  label="Bakshi's voice"
                  short="Voice"
                  hint="Bakshi's speaking voice, all local. Applies from the next sentence."
                  value={voices[voiceIndex].label}
                  canDown={voices.length > 1}
                  canUp={voices.length > 1}
                  onDown={() => changeTuning({ ttsVoice: voiceAt(-1) })}
                  onUp={() => changeTuning({ ttsVoice: voiceAt(1) })}
                  busy={tuningBusy}
                  glyphs={["‹", "›"]}
                  directions={["previous", "next"]}
                />
                <Stepper
                  label="Hindi voice"
                  short="Hindi voice"
                  hint="Voice for Devanagari replies. Requires the multilingual Kokoro v1.0 model."
                  value={hindi[hindiIndex].label}
                  canDown={hindi.length > 1}
                  canUp={hindi.length > 1}
                  onDown={() => changeTuning({ ttsHindiVoice: hindiAt(-1) })}
                  onUp={() => changeTuning({ ttsHindiVoice: hindiAt(1) })}
                  busy={tuningBusy}
                  glyphs={["‹", "›"]}
                  directions={["previous", "next"]}
                />
                {bengali.length > 0 && (
                  <Stepper
                    label="Bengali voice"
                    short="Bengali voice"
                    hint="Voice for Bengali replies (16 local voices). Requires the Bengali voice pack."
                    value={bengali[bengaliIndex].label}
                    canDown={bengali.length > 1}
                    canUp={bengali.length > 1}
                    onDown={() => changeTuning({ ttsBengaliVoice: bengaliAt(-1) })}
                    onUp={() => changeTuning({ ttsBengaliVoice: bengaliAt(1) })}
                    busy={tuningBusy}
                    glyphs={["‹", "›"]}
                    directions={["previous", "next"]}
                  />
                )}
                <PaidVoiceSwitch />
                <Stepper
                  label="Wait after you stop"
                  short="Wait"
                  hint="How long Bakshi waits in silence before answering. Raise it if it cuts you off mid-sentence."
                  value={`${(wait / 1000).toFixed(1)} s`}
                  canDown={wait - 100 >= waitLimits.min}
                  canUp={wait + 100 <= waitLimits.max}
                  onDown={() => changeTuning({ endSilenceMs: wait - 100 })}
                  onUp={() => changeTuning({ endSilenceMs: wait + 100 })}
                  busy={tuningBusy}
                />
                <Stepper
                  label="Voice speed"
                  short="Speed"
                  hint="How fast Bakshi speaks. Applies from the next sentence."
                  value={`${speed.toFixed(2)}×`}
                  canDown={speed - 0.05 >= speedLimits.min - 1e-9}
                  canUp={speed + 0.05 <= speedLimits.max + 1e-9}
                  onDown={() => changeTuning({ ttsSpeed: Math.round((speed - 0.05) * 100) / 100 })}
                  onUp={() => changeTuning({ ttsSpeed: Math.round((speed + 0.05) * 100) / 100 })}
                  busy={tuningBusy}
                />
              </>
            );
          })()}
          <Row
            label="Reply time"
            value={replyTime}
            tone={replyTone}
            hint="From the end of your speech to Bakshi's first sound, last 10 voice turns"
          />
          <Row
            label="Interrupt"
            value={!barge ? "—" : barge.enabled ? `On, ${barge.mode.replaceAll("_", " ")}` : "Off"}
            tone={barge && !barge.enabled ? "warn" : undefined}
          />
        </dl>
        {!host?.running && host?.reason === "supervisor_limit" && voiceSwitch !== false && (
          <p className={s.panelHint}>Automatic recovery stopped. Run npm run bakshi:stop, then npm run bakshi:start.</p>
        )}
      </section>


      <section className={s.panel} data-cell="brain">
        <h2>Brain</h2>
        <dl>
          <Row
            label="Model"
            value={brain?.configured === false ? "Not set up" : model ?? (provider ? sentence(provider) : "—")}
            tone={brain?.configured === false ? "warn" : undefined}
          />
          {core === "online" && brain && brain.provider !== "local" && brain.provider !== "disabled" &&
            typeof diagnostics?.providerKeyPresent === "boolean" && (
            <Row label="AI key" value={diagnostics.providerKeyPresent ? "Set" : "Missing"}
              tone={diagnostics.providerKeyPresent ? undefined : "warn"} hint="Presence only; does not verify the key." />
          )}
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
      <div data-cell="brain"><BrainPanel /></div>
      <div data-cell="browser"><OwnBrowserPanel /></div>
      <div data-cell="features"><FeaturesPanel /></div>
      <section className={s.panel} data-cell="checks">
        <h2>Checks</h2>
        <details>
          <summary>Recent approvals</summary>
          <dl>
            {Array.isArray(recentApprovals) && recentApprovals.length
              ? recentApprovals.map((entry, index) => (
                  <Row key={entry.timestamp + "-" + index} label={entry.tool} wrap
                    value={[entry.decision, entry.outcome,
                      ...(entry.steps?.map(step => `Step ${step.step} ${step.outcome.toLowerCase()}`) ?? []),
                      new Date(entry.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                    ].filter(Boolean).join(" · ")}
                    hint={new Date(entry.timestamp).toLocaleString()} />
                ))
              : <Row label="Decisions" value={recentApprovals === null ? "Checking" : recentApprovals === "unavailable" ? "Unavailable" : "None recorded"} />}
          </dl>
        </details>
      </section>
      <div data-cell="checks"><TestChecklistPanel /></div>
    </aside>
    </>
  );
}
