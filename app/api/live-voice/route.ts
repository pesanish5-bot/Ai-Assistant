import { createLiveVoiceSession, liveVoiceAvailable } from "@/core/liveVoice";
import { authorizeRuntimeRequest } from "@/core/localHttp";
import { getDeviceTokenStore } from "@/core/deviceAuth";
import { loadConfig } from "@/core/config";
import { acquireRequestBudget } from "@/core/requestLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A token costs money once used: only the HUD itself (same origin) or a paired device may ask. */
async function isTrustedCaller(request: Request, remote: boolean): Promise<boolean> {
  if (remote) {
    const authorization = request.headers.get("authorization");
    const provided = authorization?.startsWith("Bearer ") ? authorization.slice(7) : request.headers.get("x-bakshi-device-token");
    return getDeviceTokenStore(loadConfig().dataDir).verify(provided);
  }
  const origin = request.headers.get("origin");
  if (!origin || request.headers.get("sec-fetch-site") !== "same-origin") return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  return Response.json({ available: liveVoiceAvailable() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  if (!(await isTrustedCaller(request, auth.remote))) {
    return Response.json({ error: "Live voice can only be started from the Bakshi HUD." }, { status: 401 });
  }
  const limit = acquireRequestBudget(auth.remote);
  if (!limit.ok) return Response.json({ error: "Too many requests. Wait a moment." }, { status: 429 });
  try {
    return Response.json(await createLiveVoiceSession(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Live voice could not start." }, { status: 502 });
  }
}
