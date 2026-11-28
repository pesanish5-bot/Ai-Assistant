import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { resolveUltronDataDir } from "./dataDir.ts";

/**
 * Live voice tuning chosen in the HUD and read by the voice host every turn
 * (voice/tuning.py). Keep the ranges in sync with that file.
 */
export const END_SILENCE_MS = { min: 500, max: 2000, step: 50, default: 800 } as const;
export const TTS_SPEED = { min: 0.7, max: 1.4, step: 0.05, default: 1.0 } as const;
/**
 * Ultron's built-in voices; ids match KOKORO_V1_VOICES in voice/tuning.py. The
 * first four also exist in the older v0.19 model; others fall back to Michael
 * there. Devanagari replies use the separate v1.0 Hindi catalog.
 */
export const TTS_VOICES = [
  { id: "michael", label: "Michael" },
  { id: "adam", label: "Adam" },
  { id: "george", label: "George (British)" },
  { id: "lewis", label: "Lewis (British)" },
  { id: "onyx", label: "Onyx" },
  { id: "fenrir", label: "Fenrir" },
  { id: "echo", label: "Echo" },
  { id: "eric", label: "Eric" },
  { id: "liam", label: "Liam" },
  { id: "puck", label: "Puck" },
  { id: "fable", label: "Fable (British)" },
  { id: "daniel", label: "Daniel (British)" },
] as const;
export type TtsVoiceId = (typeof TTS_VOICES)[number]["id"];
export const DEFAULT_TTS_VOICE: TtsVoiceId = "michael";
export const TTS_HINDI_VOICES = [
  { id: "omega", label: "Omega" }, { id: "psi", label: "Psi" },
  { id: "alpha", label: "Alpha" }, { id: "beta", label: "Beta" },
] as const;
export type TtsHindiVoiceId = (typeof TTS_HINDI_VOICES)[number]["id"];
export const DEFAULT_TTS_HINDI_VOICE: TtsHindiVoiceId = "omega";

export interface VoiceTuning {
  /** null = use the configured default. */
  endSilenceMs: number | null;
  ttsSpeed: number | null;
  ttsVoice: TtsVoiceId | null;
  ttsHindiVoice: TtsHindiVoiceId | null;
  updatedAt: string;
}

export function voiceTuningPath(
  environment: Record<string, string | undefined> = process.env,
  workingDirectory = process.cwd(),
): string {
  return join(resolveUltronDataDir(environment, workingDirectory), "state", "voice-tuning.json");
}

function validEndSilence(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= END_SILENCE_MS.min && (value as number) <= END_SILENCE_MS.max;
}

function validSpeed(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= TTS_SPEED.min && value <= TTS_SPEED.max;
}

export function isTtsVoice(value: unknown): value is TtsVoiceId {
  return typeof value === "string" && TTS_VOICES.some((voice) => voice.id === value);
}

export function isTtsHindiVoice(value: unknown): value is TtsHindiVoiceId {
  return typeof value === "string" && TTS_HINDI_VOICES.some((voice) => voice.id === value);
}

/** Missing or damaged file = defaults (tuning is a preference, never a safety switch). */
export function readVoiceTuning(path = voiceTuningPath()): VoiceTuning {
  try {
    const value: unknown = JSON.parse(readFileSync(/* turbopackIgnore: true */ path, "utf8"));
    if (typeof value !== "object" || value === null) throw new Error("invalid");
    const record = value as Record<string, unknown>;
    return {
      endSilenceMs: validEndSilence(record.endSilenceMs) ? record.endSilenceMs : null,
      ttsSpeed: validSpeed(record.ttsSpeed) ? record.ttsSpeed : null,
      ttsVoice: isTtsVoice(record.ttsVoice) ? record.ttsVoice : null,
      ttsHindiVoice: isTtsHindiVoice(record.ttsHindiVoice) ? record.ttsHindiVoice : null,
      updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : new Date(0).toISOString(),
    };
  } catch {
    return { endSilenceMs: null, ttsSpeed: null, ttsVoice: null, ttsHindiVoice: null, updatedAt: new Date(0).toISOString() };
  }
}

/** Validates and atomically writes; throws on out-of-range input. `null` resets to default. */
export function writeVoiceTuning(
  patch: Partial<Omit<VoiceTuning, "updatedAt">>,
  path = voiceTuningPath(),
  now = new Date(),
): VoiceTuning {
  if (patch.ttsVoice !== undefined && patch.ttsVoice !== null && !isTtsVoice(patch.ttsVoice)) {
    throw new RangeError(`ttsVoice must be one of: ${TTS_VOICES.map((voice) => voice.id).join(", ")}.`);
  }
  if (patch.ttsHindiVoice !== undefined && patch.ttsHindiVoice !== null && !isTtsHindiVoice(patch.ttsHindiVoice)) {
    throw new RangeError("ttsHindiVoice must be one of: " + TTS_HINDI_VOICES.map((voice) => voice.id).join(", ") + ".");
  }
  if (patch.endSilenceMs !== undefined && patch.endSilenceMs !== null && !validEndSilence(patch.endSilenceMs)) {
    throw new RangeError(`endSilenceMs must be an integer from ${END_SILENCE_MS.min} to ${END_SILENCE_MS.max}.`);
  }
  if (patch.ttsSpeed !== undefined && patch.ttsSpeed !== null && !validSpeed(patch.ttsSpeed)) {
    throw new RangeError(`ttsSpeed must be from ${TTS_SPEED.min} to ${TTS_SPEED.max}.`);
  }
  const current = readVoiceTuning(path);
  const next: VoiceTuning = {
    endSilenceMs: patch.endSilenceMs === undefined ? current.endSilenceMs : patch.endSilenceMs,
    ttsSpeed: patch.ttsSpeed === undefined ? current.ttsSpeed
      : patch.ttsSpeed === null ? null : Math.round(patch.ttsSpeed * 100) / 100,
    ttsVoice: patch.ttsVoice === undefined ? current.ttsVoice : patch.ttsVoice,
    ttsHindiVoice: patch.ttsHindiVoice === undefined ? current.ttsHindiVoice : patch.ttsHindiVoice,
    updatedAt: now.toISOString(),
  };
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    // Python reads only numbers it validates; omit nulls so it falls back to defaults.
    const stored: Record<string, unknown> = { updatedAt: next.updatedAt };
    if (next.endSilenceMs !== null) stored.endSilenceMs = next.endSilenceMs;
    if (next.ttsSpeed !== null) stored.ttsSpeed = next.ttsSpeed;
    if (next.ttsVoice !== null) stored.ttsVoice = next.ttsVoice;
    if (next.ttsHindiVoice !== null) stored.ttsHindiVoice = next.ttsHindiVoice;
    writeFileSync(temporary, `${JSON.stringify(stored, null, 2)}\n`, "utf8");
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  return next;
}
