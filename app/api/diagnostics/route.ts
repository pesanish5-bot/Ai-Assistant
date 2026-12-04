import { getBakshiRuntime } from "@/core/runtime";
import { authorizeRuntimeRequest } from "@/core/localHttp";
import { acquireDiagnosticsBudget } from "@/core/requestLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Read-only operational snapshot. No prompts, transcripts, or keys. */
export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;

  const limit = acquireDiagnosticsBudget(auth.remote);
  if (!limit.ok) {
    return Response.json(
      { error: "Too many diagnostics requests. Wait a moment before trying again." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
    );
  }

  const body = await getBakshiRuntime().diagnostics();
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
