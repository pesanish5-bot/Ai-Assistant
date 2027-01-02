import { loadConfig } from "../../../core/config.ts";
import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "../../../core/hudSettingsHttp.ts";
import { authorizeRuntimeRequest } from "../../../core/localHttp.ts";
import { getBakshiRuntime } from "../../../core/runtime.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** What a job asked for in the chat is doing, and its Stop button. Starting one needs the owner's approval in the chat. */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  if (auth.remote || !(await isTrustedHudMutation(request, auth.remote, loadConfig().dataDir))) {
    return hudSettingsResponse({ error: "Jobs on this PC are shown in the local Bakshi HUD." }, 401);
  }
  const body = await readHudSettingsJson(request, 512) as Record<string, unknown> | null;
  const job = getBakshiRuntime().pcJob;
  if (body?.action === "view") return hudSettingsResponse({ plan: job?.view() ?? null });
  if (body?.action === "stop" && typeof body.id === "string") {
    return job?.stop(body.id) ? hudSettingsResponse({ ok: true }) : hudSettingsResponse({ error: "This job is not running any more." }, 409);
  }
  return hudSettingsResponse({ error: "Expected a look or a stop." }, 400);
}
