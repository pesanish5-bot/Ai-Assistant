import { loadConfig } from "../../../../core/config.ts";
import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { readRecentApprovals } from "../../../../core/recentApprovals.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json({ recent: await readRecentApprovals(loadConfig().dataDir) }, { headers });
  } catch {
    return Response.json({ error: "Approval history is unavailable." }, { status: 503, headers });
  }
}
