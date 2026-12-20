import { join } from "node:path";
import {
  createLiveVoiceSession, endLiveVoiceSession, liveVoiceAvailable, liveVoiceLimits, readPremiumVoiceSwitch,
  readUsage, secondsLeftToday, startLiveVoiceSession, writeJsonFile,
} from "@/core/liveVoice";
import { authorizeRuntimeRequest } from "@/core/localHttp";
import { loadConfig } from "@/core/config";
import { acquireRequestBudget } from "@/core/requestLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const switchFile = () => join(loadConfig().dataDir, "state", "premium-voice.json");
const usageFile = () => join(loadConfig().dataDir, "state", "live-voice-usage.json");

/** Paid voice: only the HUD on this PC itself (same origin, not a paired phone) may switch or start it. */
function isOwnHud(request: Request, remote: boolean): boolean {
  if (remote) return false;
  const origin = request.headers.get("origin");
  if (!origin || request.headers.get("sec-fetch-site") !== "same-origin") return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}

function state() {
  const limits = liveVoiceLimits();
  return {
    available: liveVoiceAvailable(),
    enabled: readPremiumVoiceSwitch(switchFile()),
    limits,
    secondsLeftToday: secondsLeftToday(readUsage(usageFile()), Date.now(), limits),
  };
}

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  return Response.json(state(), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  if (!isOwnHud(request, auth.remote)) {
    return Response.json({ error: "Premium voice works only from the Bakshi HUD on this PC." }, { status: 401 });
  }
  const limit = acquireRequestBudget(false);
  if (!limit.ok) return Response.json({ error: "Too many requests. Wait a moment." }, { status: 429 });
  let body: { action?: unknown; enabled?: unknown; seconds?: unknown };
  try { body = await request.json() as typeof body; } catch { return Response.json({ error: "Expected JSON." }, { status: 400 }); }

  if (body.action === "switch") {
    if (typeof body.enabled !== "boolean") return Response.json({ error: "Expected on or off." }, { status: 400 });
    writeJsonFile(switchFile(), { enabled: body.enabled, updatedAt: new Date().toISOString() });
    return Response.json(state());
  }
  if (body.action === "end") {
    const seconds = typeof body.seconds === "number" && Number.isFinite(body.seconds) ? body.seconds : undefined;
    writeJsonFile(usageFile(), endLiveVoiceSession(readUsage(usageFile()), Date.now(), seconds));
    return Response.json(state());
  }
  if (body.action !== "start") return Response.json({ error: "Unknown action." }, { status: 400 });

  if (!readPremiumVoiceSwitch(switchFile())) {
    return Response.json({ error: "Premium voice is switched off. Turn it on in the panel first." }, { status: 403 });
  }
  const allowance = startLiveVoiceSession(readUsage(usageFile()), Date.now(), liveVoiceLimits());
  if (allowance.maxSeconds < 30) {
    return Response.json({ error: "Today's live voice minutes are used up. The normal voice still works." }, { status: 429 });
  }
  try {
    const session = await createLiveVoiceSession(process.env, fetch, allowance.maxSeconds / 60);
    writeJsonFile(usageFile(), allowance.usage); // count it only once a session really starts
    return Response.json(session, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Live voice could not start." }, { status: 502 });
  }
}
