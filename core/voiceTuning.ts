import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { resolveBakshiDataDir } from "./dataDir.ts";

/**
 * Live voice tuning chosen in the HUD and read by the voice host every turn
 * (voice/tuning.py). Keep the ranges in sync with that file.
 */
export const END_SILENCE_MS = { min: 500, max: 2000, step: 50, default: 800 } as const;
export const TTS_SPEED = { min: 0.7, max: 1.4, step: 0.05, default: 1.0 } as const;
/**
 * Bakshi's built-in voices; ids match KOKORO_V1_VOICES in voice/tuning.py. The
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
  { id: "heart", label: "Heart (female, most natural)" },
  { id: "bella", label: "Bella (female)" },
  { id: "emma", label: "Emma (female, British)" },
  // Paid voices (core/premiumSpeech.ts): only the sound changes; Bakshi still hears and thinks.
  // Without the owner switch, a key or minutes left, the local voice speaks instead.
  { id: "grok-eve", label: "Grok Eve (paid)" },
  { id: "grok-ara", label: "Grok Ara (paid)" },
  { id: "grok-rex", label: "Grok Rex (paid)" },
  { id: "grok-sal", label: "Grok Sal (paid)" },
  { id: "grok-leo", label: "Grok Leo (paid)" },
  { id: "fish", label: "Fish Audio (paid)" },
] as const;
export type TtsVoiceId = (typeof TTS_VOICES)[number]["id"];
export const DEFAULT_TTS_VOICE: TtsVoiceId = "michael";
export const TTS_HINDI_VOICES = [
  { id: "omega", label: "Omega" }, { id: "psi", label: "Psi" },
  { id: "alpha", label: "Alpha" }, { id: "beta", label: "Beta" },
] as const;
export type TtsHindiVoiceId = (typeof TTS_HINDI_VOICES)[number]["id"];
export const DEFAULT_TTS_HINDI_VOICE: TtsHindiVoiceId = "omega";
/**
 * Bengali replies use the separate Mimic 3 Bengali pack (16 speakers, ids
 * bn1-bn16 = speaker 0-15; see BENGALI_VOICE_COUNT in voice/tuning.py).
 */
export const TTS_BENGALI_VOICES = Array.from({ length: 16 }, (_, index) => ({
  id: `bn${index + 1}`,
  label: `Voice ${index + 1}`,
})) as ReadonlyArray<{ id: string; label: string }>;
export type TtsBengaliVoiceId = string;
export const DEFAULT_TTS_BENGALI_VOICE: TtsBengaliVoiceId = "bn1";

/** What Bakshi listens for and answers in. "auto" follows the language just spoken. */
export const TALK_LANGUAGES = [
  { id: "auto", label: "Auto" }, { id: "hi", label: "Hindi" },
  { id: "bn", label: "Bengali" }, { id: "en", label: "English" },
] as const;
export type TalkLanguage = (typeof TALK_LANGUAGES)[number]["id"];

export interface VoiceTuning {
  /** null = use the configured default. */
  endSilenceMs: number | null;
  ttsSpeed: number | null;
  ttsVoice: TtsVoiceId | null;
  ttsHindiVoice: TtsHindiVoiceId | null;
  ttsBengaliVoice: TtsBengaliVoiceId | null;
  talkLanguage: TalkLanguage | null;
  updatedAt: string;
}

export function voiceTuningPath(
  environment: Record<string, string | undefined> = process.env,
  workingDirectory = process.cwd(),
): string {
  return join(resolveBakshiDataDir(environment, workingDirectory), "state", "voice-tuning.json");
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

export function isTtsBengaliVoice(value: unknown): value is TtsBengaliVoiceId {
  return typeof value === "string" && TTS_BENGALI_VOICES.some((voice) => voice.id === value);
}

export function isTalkLanguage(value: unknown): value is TalkLanguage {
  return typeof value === "string" && TALK_LANGUAGES.some((language) => language.id === value);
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
      ttsBengaliVoice: isTtsBengaliVoice(record.ttsBengaliVoice) ? record.ttsBengaliVoice : null,
      talkLanguage: isTalkLanguage(record.talkLanguage) ? record.talkLanguage : null,
      updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : new Date(0).toISOString(),
    };
  } catch {
    return { endSilenceMs: null, ttsSpeed: null, ttsVoice: null, ttsHindiVoice: null, ttsBengaliVoice: null, talkLanguage: null, updatedAt: new Date(0).toISOString() };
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
  if (patch.ttsBengaliVoice !== undefined && patch.ttsBengaliVoice !== null && !isTtsBengaliVoice(patch.ttsBengaliVoice)) {
    throw new RangeError("ttsBengaliVoice must be one of: bn1 to bn16.");
  }
  if (patch.talkLanguage !== undefined && patch.talkLanguage !== null && !isTalkLanguage(patch.talkLanguage)) {
    throw new RangeError("talkLanguage must be auto, hi, bn or en.");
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
    ttsBengaliVoice: patch.ttsBengaliVoice === undefined ? current.ttsBengaliVoice : patch.ttsBengaliVoice,
    talkLanguage: patch.talkLanguage === undefined ? current.talkLanguage : patch.talkLanguage,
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
    if (next.ttsBengaliVoice !== null) stored.ttsBengaliVoice = next.ttsBengaliVoice;
    if (next.talkLanguage !== null) stored.talkLanguage = next.talkLanguage;
    writeFileSync(temporary, `${JSON.stringify(stored, null, 2)}\n`, "utf8");
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  return next;
}
