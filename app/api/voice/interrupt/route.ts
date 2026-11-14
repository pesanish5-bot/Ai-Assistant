import { authorizeRuntimeRequest } from "@/core/localHttp";
import { isAuthorizedInteractionToken, getInteractionStateProjector } from "@/core/interactionState";
import { getDeviceTokenStore } from "@/core/deviceAuth";
import { loadConfig } from "@/core/config";
import { requestVoiceInterrupt } from "@/core/voiceInterrupt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function isTrustedInterrupt(request: Request, remote: boolean): Promise<boolean> {
  const authorization = request.headers.get("authorization");
  const provided = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  if (isAuthorizedInteractionToken(provided, process.env.ULTRON_LOCAL_EVENT_TOKEN)) {
    return true;
  }
  if (remote) {
    const deviceToken = provided ?? request.headers.get("x-ultron-device-token");
    return getDeviceTokenStore(loadConfig().dataDir).verify(deviceToken);
  }
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (!origin || site !== "same-origin") return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  if (!(await isTrustedInterrupt(request, auth.remote))) {
    return Response.json(
      { error: "Voice interrupt requires the local event token, a device token, or the Ultron HUD." },
      { status: 401 },
    );
  }
  try {
    const requestedAt = requestVoiceInterrupt();
    try {
      getInteractionStateProjector().apply({
        name: "voice.cancelled",
        timestamp: Date.now(),
        payload: { reason: "user_stop" },
      });
    } catch {
      // HUD notice is best-effort; the interrupt stamp is authoritative for the voice host.
    }
    return Response.json({ ok: true, requestedAt }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Unable to request a voice interrupt." }, { status: 500 });
  }
}
