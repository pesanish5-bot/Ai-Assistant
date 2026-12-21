import { LIVE_VOICE_HOSTS } from "./liveVoice.ts";

/**
 * Bakshi's own voice, spoken by Grok or Fish (owner, 2026-12-21: "only the voice should
 * change"). The voice host still hears, thinks and shows everything itself; it sends each
 * finished sentence here and plays the 24 kHz, 16-bit mono PCM that comes back.
 */
export const PREMIUM_SAMPLE_RATE = 24_000;
export const GROK_SPEECH_VOICES = ["eve", "ara", "rex", "sal", "leo"] as const;
export const PREMIUM_SPEECH_MAX_CHARS = 2_000;

export type PremiumSpeechVoice = { provider: "grok"; voice: (typeof GROK_SPEECH_VOICES)[number] } | { provider: "fish" };
type Environment = Readonly<Record<string, string | undefined>>;
type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** "grok-eve" … "grok-leo" or "fish"; anything else is not a paid voice. */
export function parsePremiumVoice(id: unknown): PremiumSpeechVoice | null {
  if (id === "fish") return { provider: "fish" };
  if (typeof id !== "string" || !id.startsWith("grok-")) return null;
  const voice = GROK_SPEECH_VOICES.find(name => name === id.slice(5));
  return voice ? { provider: "grok", voice } : null;
}

/** Ask the provider for the sentence's audio. Keys stay here; errors carry status codes only. */
export async function fetchPremiumSpeech(voice: PremiumSpeechVoice, text: string, env: Environment = process.env, fetchFn: Fetch = fetch): Promise<Response> {
  if (voice.provider === "fish") {
    const key = env.FISH_API_KEY;
    if (!key) throw new Error("FISH_API_KEY is not set.");
    const response = await fetchFn("https://api.fish.audio/v1/tts", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", model: env.FISH_TTS_MODEL || "s3-pro" },
      body: JSON.stringify({
        text, format: "pcm", sample_rate: PREMIUM_SAMPLE_RATE, latency: "low", normalize: true,
        ...(env.FISH_VOICE_ID ? { reference_id: env.FISH_VOICE_ID } : {}),
      }),
    });
    if (!response.ok || !response.body) throw new Error(`Fish refused the voice request (${response.status}).`);
    return response;
  }
  const key = env.XAI_API_KEY;
  if (!key) throw new Error("XAI_API_KEY is not set.");
  let status = 0;
  for (const host of LIVE_VOICE_HOSTS) {
    const response = await fetchFn(`https://${host}/v1/tts`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice_id: voice.voice, language: "auto", output_format: { codec: "pcm", sample_rate: PREMIUM_SAMPLE_RATE } }),
    });
    if (response.ok && response.body) return response;
    status = response.status;
    if (status !== 404) break; // only a moved endpoint is worth the second host
  }
  throw new Error(`Grok refused the voice request (${status}).`);
}
