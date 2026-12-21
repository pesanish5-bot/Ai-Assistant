import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { loadConfig } from "../../../../core/config.ts";
import {
  addSpokenSeconds, liveVoiceLimits, premiumVoiceFiles, readPremiumVoiceSwitch, readUsage, secondsLeftToday, writeJsonFile,
} from "../../../../core/liveVoice.ts";
import { fetchPremiumTranscript, PREMIUM_HEARING_MAX_BYTES } from "../../../../core/premiumSpeech.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error: string, status: number) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * The local voice host sends the question it recorded after "Hey Bakshi" (a WAV file) and
 * gets Grok's transcript back. Any refusal makes the host use its own local recogniser.
 */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  // Only the voice host on this PC: never a paired phone, never a web page (browsers send Origin on POST).
  if (auth.remote || request.headers.get("origin") !== null) return fail("Only Bakshi's voice host can use this.", 403);
  const wav = new Uint8Array(await request.arrayBuffer());
  if (wav.byteLength < 44 || wav.byteLength > PREMIUM_HEARING_MAX_BYTES || new TextDecoder().decode(wav.subarray(0, 4)) !== "RIFF") {
    return fail("Expected one WAV recording of a question.", 400);
  }
  const files = premiumVoiceFiles(loadConfig().dataDir);
  if (!readPremiumVoiceSwitch(files.switchFile)) return fail("Premium voice is switched off.", 403);
  if (secondsLeftToday(readUsage(files.usageFile), Date.now(), liveVoiceLimits()) === 0) return fail("Today's paid voice minutes are used up.", 429);
  try {
    const heard = await fetchPremiumTranscript(wav);
    writeJsonFile(files.usageFile, addSpokenSeconds(readUsage(files.usageFile), Date.now(), heard.seconds));
    return Response.json({ text: heard.text, language: heard.language }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Grok could not hear that.", 502);
  }
}
