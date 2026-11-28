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
  stt: { model: string | null; device: string | null; language: string | null };
  bargeIn: { mode: string; enabled: boolean; disabledReason: string | null; falseTriggers: number } | null;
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
  return {
    running: true,
    state,
    reason: text(source.reason) ?? "",
    since: typeof source.since === "number" && Number.isFinite(source.since) ? source.since : null,
    modelsReady: source.modelsReady === true,
    ...(source.modelsReady === true && typeof readyMs === "number" && Number.isSafeInteger(readyMs)
      && readyMs >= 0 && readyMs <= MAX_STARTUP_MS ? { startupReadyMs: readyMs } : {}),
    ...(typeof source.pushToTalkRegistered === "boolean" ? { pushToTalkRegistered: source.pushToTalkRegistered } : {}),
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
