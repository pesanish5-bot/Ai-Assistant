import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { MAX_STARTUP_MS } from "./voiceLatency.ts";

/** What the HUD and diagnostics may know about the local voice host. No transcripts, no audio. */
export interface VoiceStatus {
  /** True when the status file names a process that is still alive. */
  running: boolean;
  state: VoiceHostState;
  reason: string;
  /** Epoch milliseconds of the last state change. */
  since: number | null;
  modelsReady: boolean;
  /** Time from worker entry to models ready; omitted for old/non-ready hosts. */
  startupReadyMs?: number;
  pushToTalkRegistered?: boolean;
  premiumFallback?: PremiumFallback;
  stt: { model: string | null; device: string | null; language: string | null };
  bargeIn: { mode: string; enabled: boolean; disabledReason: string | null; falseTriggers: number } | null;
}

export interface PremiumFallback {
  voice: string;
  reason: string;
  at: number;
  kind: "speak" | "hear";
  message: string;
}

export const VOICE_HOST_STATES = [
  "idle", "listening_for_wake_word", "listening", "processing", "speaking", "interrupted", "error",
] as const;
export type VoiceHostState = (typeof VOICE_HOST_STATES)[number] | "stopped";

const STOPPED: VoiceStatus = {
  running: false,
  state: "stopped",
  reason: "",
  since: null,
  modelsReady: false,
  stt: { model: null, device: null, language: null },
  bargeIn: null,
};

function text(value: unknown, limit = 64): string | null {
  // The file is written by another process: accept short printable strings only.
  return typeof value === "string" && value.length <= limit && /^[\w .:\-]*$/.test(value) ? value : null;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

// Match only the fixed reasons emitted by premium_speech.py. Even a printable
// arbitrary error could contain credentials, so never forward unknown messages.
function premiumFallbackReason(reason: string): string | undefined {
  if (reason === "TimeoutError") return "request timed out";
  if (reason === "Voice server unavailable.") return "voice server unavailable";
  if (reason === "Voice request failed.") return "request failed";
  if (reason === "No paid audio received.") return "no audio received";
  if (reason === "No paid transcript received.") return "no transcript received";

  const match = /^([1-5][0-9]{2})(?: (.+))?$/.exec(reason);
  if (!match) return undefined;
  const [, code, message] = match;
  if (!message) return "request failed (" + code + ")";
  if (message === "Premium voice is switched off.") return "switched off";
  if (message === "Today's paid voice minutes are used up.") return "minutes used up";
  if (message === "API key is not set.") return "API key is not set (" + code + ")";
  const refused = /^(?:Fish refused the voice|Grok refused the (?:voice|hearing)) request \(([1-5][0-9]{2}|0)\)\.$/.exec(message);
  if (refused) {
    const status = refused[1];
    return (status === "401" || status === "403" ? "key refused" : "request refused") + " (" + status + ")";
  }
  if ([
    "Only Bakshi's voice host can use this.", "Expected JSON.",
    "Expected a paid voice id and up to 2000 characters of text.",
    "Expected one WAV recording of a question.", "The paid voice could not speak.",
    "Grok could not hear that.", "Grok sent no transcript.",
  ].includes(message)) return message.slice(0, -1) + " (" + code + ")";
  return undefined;
}

function parsePremiumFallback(value: unknown): PremiumFallback | undefined {
  const { voice, reason, at, kind = "speak" } = record(value);
  if (typeof voice !== "string" || !["fish", "grok", "grok-eve", "grok-ara", "grok-rex", "grok-sal", "grok-leo"].includes(voice)) return undefined;
  if (kind !== "speak" && kind !== "hear") return undefined;
  if (typeof reason !== "string" || reason.length > 160 || /[^\x20-\x7e]/.test(reason)) return undefined;
  if (typeof at !== "number" || !Number.isSafeInteger(at) || at < 0 || at > 8_640_000_000_000_000) return undefined;
  const explanation = premiumFallbackReason(reason);
  if (!explanation) return undefined;
  const provider = voice === "fish" ? "Fish" : "Grok";
  const message = kind === "hear"
    ? provider + " isn't hearing: " + explanation + ". Using local hearing."
    : provider + " isn't speaking: " + explanation + ". Using the local voice.";
  return { voice, reason, at, kind, message };
}

function processIsAlive(pid: unknown): boolean {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function voiceStatusPath(dataDir: string): string {
  return join(dataDir, "runtime", "voice-status.json");
}

/** Parse the voice host's status document. Unknown or malformed fields are dropped, never passed through. */
export function parseVoiceStatus(document: unknown, isAlive: (pid: unknown) => boolean = processIsAlive): VoiceStatus {
  const source = record(document);
  if (source.state === "stopped" && source.reason === "supervisor_limit") {
    return { ...STOPPED, reason: "supervisor_limit", since: typeof source.since === "number" && Number.isFinite(source.since) ? source.since : null };
  }
  if (!isAlive(source.pid)) return STOPPED;
  const state = VOICE_HOST_STATES.find((candidate) => candidate === source.state);
  if (!state) return STOPPED;
  const settings = record(source.settings);
  const bargeIn = record(source.bargeIn);
  const mode = text(bargeIn.mode, 8);
  const readyMs = source.startupReadyMs;
  const premiumFallback = parsePremiumFallback(source.premiumFallback);
  return {
    running: true,
    state,
    reason: text(source.reason) ?? "",
    since: typeof source.since === "number" && Number.isFinite(source.since) ? source.since : null,
    modelsReady: source.modelsReady === true,
    ...(source.modelsReady === true && typeof readyMs === "number" && Number.isSafeInteger(readyMs)
      && readyMs >= 0 && readyMs <= MAX_STARTUP_MS ? { startupReadyMs: readyMs } : {}),
    ...(typeof source.pushToTalkRegistered === "boolean" ? { pushToTalkRegistered: source.pushToTalkRegistered } : {}),
    ...(premiumFallback ? { premiumFallback } : {}),
    stt: {
      model: text(source.sttActiveModel) ?? text(settings.sttModel),
      device: text(source.sttActiveDevice) ?? text(settings.sttDevice),
      language: text(settings.sttLanguage, 8),
    },
    bargeIn: mode === null ? null : {
      mode,
      enabled: bargeIn.enabled === true,
      disabledReason: text(bargeIn.disabledReason),
      falseTriggers: typeof bargeIn.falseTriggers === "number" && Number.isFinite(bargeIn.falseTriggers) ? bargeIn.falseTriggers : 0,
    },
  };
}

export async function readVoiceStatus(dataDir: string): Promise<VoiceStatus> {
  try {
    const raw = await readFile(voiceStatusPath(dataDir), "utf8");
    if (raw.length > 16_384) return STOPPED;
    return parseVoiceStatus(JSON.parse(raw));
  } catch {
    return STOPPED;
  }
}
