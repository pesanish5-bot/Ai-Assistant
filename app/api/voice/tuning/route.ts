import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { isAuthorizedInteractionToken } from "../../../../core/interactionState.ts";
import { getDeviceTokenStore } from "../../../../core/deviceAuth.ts";
import { loadConfig } from "../../../../core/config.ts";
import {
  DEFAULT_TTS_VOICE,
  DEFAULT_TTS_HINDI_VOICE,
  END_SILENCE_MS,
  TTS_SPEED,
  TTS_VOICES,
  TTS_HINDI_VOICES,
  isTtsHindiVoice,
  readVoiceTuning,
  voiceTuningPath,
  writeVoiceTuning,
  type TtsVoiceId,
} from "../../../../core/voiceTuning.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Same trust rule as Quiet Mode: local event token, a device token, or the HUD itself. */
async function isTrustedMutation(request: Request, remote: boolean): Promise<boolean> {
  const authorization = request.headers.get("authorization");
  const provided = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  if (isAuthorizedInteractionToken(provided, process.env.ULTRON_LOCAL_EVENT_TOKEN)) return true;
  if (remote) {
    const deviceToken = provided ?? request.headers.get("x-ultron-device-token");
    return getDeviceTokenStore(loadConfig().dataDir).verify(deviceToken);
  }
  const origin = request.headers.get("origin");
  if (!origin || request.headers.get("sec-fetch-site") !== "same-origin") return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function body(tuning: ReturnType<typeof readVoiceTuning>) {
  return {
    ...tuning,
    effective: {
      endSilenceMs: tuning.endSilenceMs ?? END_SILENCE_MS.default,
      ttsSpeed: tuning.ttsSpeed ?? TTS_SPEED.default,
      ttsVoice: tuning.ttsVoice ?? DEFAULT_TTS_VOICE,
      ttsHindiVoice: tuning.ttsHindiVoice ?? DEFAULT_TTS_HINDI_VOICE,
    },
    limits: { endSilenceMs: END_SILENCE_MS, ttsSpeed: TTS_SPEED, ttsVoice: TTS_VOICES, ttsHindiVoice: TTS_HINDI_VOICES },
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
  if (!(await isTrustedMutation(request, auth.remote))) {
    return Response.json({ error: "Voice tuning changes require the Ultron HUD, the local event token, or a device token." }, { status: 401 });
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
  if (!keys.length || keys.some((key) => key !== "endSilenceMs" && key !== "ttsSpeed" && key !== "ttsVoice" && key !== "ttsHindiVoice")) {
    return Response.json({ error: "Only endSilenceMs, ttsSpeed, ttsVoice and ttsHindiVoice can be changed." }, { status: 400 });
  }
  const patch: Parameters<typeof writeVoiceTuning>[0] = {};
  for (const key of keys as Array<keyof typeof patch>) {
    const value = record[key];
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
