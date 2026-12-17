import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "../../../core/hudSettingsHttp.ts";
import { loadConfig } from "../../../core/config.ts";
import { authorizeRuntimeRequest } from "../../../core/localHttp.ts";
import { getBakshiRuntime } from "../../../core/runtime.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A proposal can only be staged. A separate local HUD decision starts it. */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  if (auth.remote || !(await isTrustedHudMutation(request, auth.remote, loadConfig().dataDir))) {
    return hudSettingsResponse({ error: "PC plans require the local Bakshi HUD." }, 401);
  }
  const core = getBakshiRuntime();
  if (core.config.pcPlansEnabled !== true) return hudSettingsResponse({ error: "PC plans are off." }, 404);
  // Six 2,000-character inputs may each contain JSON-escaped control characters.
  const body = await readHudSettingsJson(request, 96_000) as Record<string, unknown> | null;
  const action = body?.action;
  const id = body?.id;
  try {
    if (action === "view") return hudSettingsResponse({ plan: core.pcPlans.view() });
    if (action === "propose") {
      await core.pcPlans.propose(body?.plan);
      return hudSettingsResponse({ plan: core.pcPlans.view() }, 201);
    }
    if (typeof id === "string") {
      if (action === "whole" || action === "step") core.pcPlans.approve(id, action);
      else if (action === "do-step" && typeof body?.index === "number") core.pcPlans.approveStep(id, body.index);
      else if (action === "cancel" || action === "stop") core.pcPlans.stop(id);
      else return hudSettingsResponse({ error: "Invalid PC plan decision." }, 400);
      return hudSettingsResponse({ ok: true });
    }
    return hudSettingsResponse({ error: "Invalid PC plan request." }, 400);
  } catch (error) {
    // The shared runtime may have been constructed by a different route bundle.
    if (error instanceof Error && error.name === "PcPlanApprovalError" && "status" in error && typeof error.status === "number") {
      return hudSettingsResponse({ error: error.message }, error.status);
    }
    return hudSettingsResponse({ error: "Unable to update the PC plan." }, 500);
  }
}
