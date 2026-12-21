import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { loadConfig } from "../../../../core/config.ts";
import {
  addSpokenSeconds, liveVoiceLimits, premiumVoiceFiles, readPremiumVoiceSwitch, readUsage, secondsLeftToday, writeJsonFile,
} from "../../../../core/liveVoice.ts";
import { fetchPremiumSpeech, parsePremiumVoice, PREMIUM_SAMPLE_RATE, PREMIUM_SPEECH_MAX_CHARS } from "../../../../core/premiumSpeech.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * The local voice host asks for one sentence in Bakshi's paid voice (Grok or Fish) and
 * gets raw 24 kHz 16-bit mono PCM back. Any refusal makes the host speak that sentence
 * with the free local voice instead.
 */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  // Only the voice host on this PC: never a paired phone, never a web page (browsers send Origin on POST).
  if (auth.remote || request.headers.get("origin") !== null) return fail("Only Bakshi's voice host can use this.", 403);
  let body: unknown;
  try { body = await request.json(); } catch { return fail("Expected JSON.", 400); }
  const { text, voice: voiceId } = (body ?? {}) as { text?: unknown; voice?: unknown };
  const voice = parsePremiumVoice(voiceId);
  if (!voice || typeof text !== "string" || !text.trim() || text.length > PREMIUM_SPEECH_MAX_CHARS) {
    return fail("Expected a paid voice id and up to 2000 characters of text.", 400);
  }
  const files = premiumVoiceFiles(loadConfig().dataDir);
  if (!readPremiumVoiceSwitch(files.switchFile)) return fail("Premium voice is switched off.", 403);
  if (secondsLeftToday(readUsage(files.usageFile), Date.now(), liveVoiceLimits()) === 0) return fail("Today's paid voice minutes are used up.", 429);

  let upstream: Response;
  try { upstream = await fetchPremiumSpeech(voice, text); } catch (error) {
    return fail(error instanceof Error ? error.message : "The paid voice could not speak.", 502);
  }
  let bytes = 0;
  let counted = false;
  const record = () => {
    if (counted) return;
    counted = true;
    const seconds = bytes / (PREMIUM_SAMPLE_RATE * 2);
    writeJsonFile(files.usageFile, addSpokenSeconds(readUsage(files.usageFile), Date.now(), seconds));
  };
  const reader = upstream.body!.getReader();
  const audio = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) { record(); controller.close(); return; }
        bytes += value.byteLength;
        controller.enqueue(value);
      } catch (error) { record(); controller.error(error); }
    },
    // Bakshi was interrupted: count what was already sent and stop the paid audio.
    cancel(reason) { record(); return reader.cancel(reason); },
  });
  return new Response(audio, { headers: { "Content-Type": "audio/pcm", "Cache-Control": "no-store", "X-Sample-Rate": String(PREMIUM_SAMPLE_RATE) } });
}
