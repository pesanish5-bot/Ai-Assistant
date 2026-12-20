import { authorizeRuntimeRequest } from "@/core/localHttp";
import { acquireRequestBudget } from "@/core/requestLimit";
import { createFishDuplexToken, fishDuplexAvailable } from "@/core/fishDuplex";
import { liveVoiceLimits, premiumVoiceFiles, readPremiumVoiceSwitch, readUsage, startLiveVoiceSession, writeJsonFile } from "@/core/liveVoice";
import { loadConfig } from "@/core/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  return Response.json({ available: !auth.remote && fishDuplexAvailable() }, { headers });
}

export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  const origin = request.headers.get("origin");
  if (auth.remote || !origin || request.headers.get("sec-fetch-site") !== "same-origin"
    || origin !== new URL(request.url).origin) {
    return Response.json({ error: "Fish Live 3 requires the local Bakshi HUD." }, { status: 403, headers });
  }
  if (!fishDuplexAvailable()) return Response.json({ error: "Fish Live 3 is disabled." }, { status: 403, headers });
  if (!acquireRequestBudget(false).ok) return Response.json({ error: "Too many requests." }, { status: 429, headers });
  // Same owner switch and minute count as Grok (core/liveVoice.ts).
  const files = premiumVoiceFiles(loadConfig().dataDir);
  if (!readPremiumVoiceSwitch(files.switchFile)) {
    return Response.json({ error: "Premium voice is switched off. Turn it on first." }, { status: 403, headers });
  }
  const allowance = startLiveVoiceSession(readUsage(files.usageFile), Date.now(), liveVoiceLimits());
  if (allowance.maxSeconds < 30) {
    return Response.json({ error: "Today's live voice minutes are used up. The normal voice still works." }, { status: 429, headers });
  }
  try {
    const token = await createFishDuplexToken(origin, process.env, fetch, allowance.maxSeconds);
    writeJsonFile(files.usageFile, allowance.usage);
    return Response.json(token, { headers });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Fish Live 3 could not start." }, { status: 502, headers });
  }
}
