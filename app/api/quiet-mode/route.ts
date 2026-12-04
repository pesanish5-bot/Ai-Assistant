import { readQuietMode, writeQuietMode } from "@/core/quietMode";
import { getInteractionStateProjector, isAuthorizedInteractionToken } from "@/core/interactionState";
import { authorizeRuntimeRequest } from "@/core/localHttp";
import { getDeviceTokenStore } from "@/core/deviceAuth";
import { loadConfig } from "@/core/config";
import { join } from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function isTrustedQuietMutation(request: Request, remote: boolean): Promise<boolean> {
  const authorization = request.headers.get("authorization");
  const provided = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  if (isAuthorizedInteractionToken(provided, process.env.BAKSHI_LOCAL_EVENT_TOKEN)) {
    return true;
  }
  if (remote) {
    const deviceToken = provided ?? request.headers.get("x-bakshi-device-token");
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

function quietPath(): string {
  return join(loadConfig().dataDir, "state", "quiet-mode.json");
}

function publishQuietChanged(enabled: boolean): void {
  try {
    getInteractionStateProjector().apply({
      name: "quiet.changed",
      timestamp: Date.now(),
      payload: { enabled },
    });
  } catch {
    // HUD notification is best-effort.
  }
}

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  const state = readQuietMode(quietPath());
  return Response.json(state, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  if (!(await isTrustedQuietMutation(request, auth.remote))) {
    return Response.json({ error: "Quiet mode changes require the local event token, a device token, or the Bakshi HUD." }, { status: 401 });
  }
  try {
    const body: unknown = await request.json();
    if (
      typeof body !== "object" ||
      body === null ||
      Object.keys(body).length !== 1 ||
      !("enabled" in body) ||
      typeof body.enabled !== "boolean"
    ) {
      return Response.json({ error: "Expected an on/off setting." }, { status: 400 });
    }
    const state = writeQuietMode(body.enabled, "manual", quietPath());
    publishQuietChanged(state.enabled);
    return Response.json(state, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Unable to update quiet mode." }, { status: 400 });
  }
}
