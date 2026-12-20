import { authorizeRuntimeRequest } from "@/core/localHttp";
import { acquireRequestBudget } from "@/core/requestLimit";
import { createFishDuplexToken, fishDuplexAvailable } from "@/core/fishDuplex";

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
  try {
    return Response.json(await createFishDuplexToken(origin), { headers });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Fish Live 3 could not start." }, { status: 502, headers });
  }
}
