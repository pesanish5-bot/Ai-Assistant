import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { isTrustedHudMutation } from "../../../../core/hudSettingsHttp.ts";
import { loadConfig } from "../../../../core/config.ts";
import {
  DEFAULT_TTS_VOICE,
  DEFAULT_TTS_HINDI_VOICE,
  DEFAULT_TTS_BENGALI_VOICE,
  END_SILENCE_MS,
  TTS_SPEED,
  TTS_VOICES,
  TTS_HINDI_VOICES,
  TTS_BENGALI_VOICES,
  TALK_LANGUAGES,
  isTalkLanguage,
  isTtsHindiVoice,
  isTtsBengaliVoice,
  readVoiceTuning,
  voiceTuningPath,
  writeVoiceTuning,
  type TtsVoiceId,
} from "../../../../core/voiceTuning.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function body(tuning: ReturnType<typeof readVoiceTuning>) {
  return {
    ...tuning,
    effective: {
      endSilenceMs: tuning.endSilenceMs ?? END_SILENCE_MS.default,
      ttsSpeed: tuning.ttsSpeed ?? TTS_SPEED.default,
      ttsVoice: tuning.ttsVoice ?? DEFAULT_TTS_VOICE,
      ttsHindiVoice: tuning.ttsHindiVoice ?? DEFAULT_TTS_HINDI_VOICE,
      ttsBengaliVoice: tuning.ttsBengaliVoice ?? DEFAULT_TTS_BENGALI_VOICE,
      talkLanguage: tuning.talkLanguage ?? "auto",
    },
    limits: {
      endSilenceMs: END_SILENCE_MS, ttsSpeed: TTS_SPEED, ttsVoice: TTS_VOICES,
      ttsHindiVoice: TTS_HINDI_VOICES, ttsBengaliVoice: TTS_BENGALI_VOICES, talkLanguage: TALK_LANGUAGES,
    },
  };
}

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  return Response.json(body(readVoiceTuning(voiceTuningPath())), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  if (!(await isTrustedHudMutation(request, auth.remote, loadConfig().dataDir))) {
    return Response.json({ error: "Voice tuning changes require the Bakshi HUD, the local event token, or a device token." }, { status: 401 });
  }
  const raw = await request.text();
  if (raw.length > 256) return Response.json({ error: "Invalid voice tuning." }, { status: 400 });
  let input: unknown;
  try { input = JSON.parse(raw); } catch { return Response.json({ error: "Invalid voice tuning." }, { status: 400 }); }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return Response.json({ error: "Invalid voice tuning." }, { status: 400 });
  }
  const record = input as Record<string, unknown>;
  const keys = Object.keys(record);
  const allowed = ["endSilenceMs", "ttsSpeed", "ttsVoice", "ttsHindiVoice", "ttsBengaliVoice", "talkLanguage"];
  if (!keys.length || keys.some((key) => !allowed.includes(key))) {
    return Response.json({ error: "Only endSilenceMs, ttsSpeed, ttsVoice, ttsHindiVoice, ttsBengaliVoice and talkLanguage can be changed." }, { status: 400 });
  }
  const patch: Parameters<typeof writeVoiceTuning>[0] = {};
  for (const key of keys as Array<keyof typeof patch>) {
    const value = record[key];
    if (key === "talkLanguage") {
      if (value !== null && !isTalkLanguage(value)) return Response.json({ error: "talkLanguage must be auto, hi, bn, en or null." }, { status: 400 });
      patch.talkLanguage = value;
      continue;
    }
    if (key === "ttsBengaliVoice") {
      if (value !== null && !isTtsBengaliVoice(value)) return Response.json({ error: "ttsBengaliVoice must be bn1 to bn16 or null." }, { status: 400 });
      patch.ttsBengaliVoice = value;
      continue;
    }
    if (key === "ttsHindiVoice") {
      if (value !== null && !isTtsHindiVoice(value)) return Response.json({ error: "ttsHindiVoice must be a Hindi voice id or null." }, { status: 400 });
      patch.ttsHindiVoice = value;
      continue;
    }
    if (key === "ttsVoice") {
      if (value !== null && typeof value !== "string") {
        return Response.json({ error: "ttsVoice must be a voice id or null." }, { status: 400 });
      }
      patch.ttsVoice = value as TtsVoiceId | null;
      continue;
    }
    if (value !== null && typeof value !== "number") {
      return Response.json({ error: `${key} must be a number or null.` }, { status: 400 });
    }
    patch[key] = value as number | null;
  }
  try {
    return Response.json(body(writeVoiceTuning(patch, voiceTuningPath())), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RangeError) return Response.json({ error: error.message }, { status: 400 });
    return Response.json({ error: "Voice tuning could not be saved." }, { status: 503 });
  }
}
