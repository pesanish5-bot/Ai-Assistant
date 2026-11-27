import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { loadConfig } from "../../../../core/config.ts";
import { readVoiceLatency } from "../../../../core/voiceLatency.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Read-only numeric diagnostics, under the same access checks as voice tuning GET. */
export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  const summary = await readVoiceLatency(loadConfig().dataDir);
  return Response.json(summary, { headers: { "Cache-Control": "no-store" } });
}
