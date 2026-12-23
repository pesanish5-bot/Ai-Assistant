import { loadConfig } from "../../../../core/config.ts";
import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "../../../../core/hudSettingsHttp.ts";
import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { getBakshiRuntime } from "../../../../core/runtime.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const view = () => hudSettingsResponse({ job: getBakshiRuntime().browserJob?.view() ?? null });

/** What Bakshi is doing in his browser, step by step. */
export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  return view();
}

/** The owner's own yes or no before a step that sends or changes something. */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  if (!(await isTrustedHudMutation(request, auth.remote, loadConfig().dataDir))) {
    return hudSettingsResponse({ error: "Answer this from the Bakshi HUD or an authorized device." }, 401);
  }
  const input = await readHudSettingsJson(request, 512) as Record<string, unknown> | null;
  const job = getBakshiRuntime().browserJob;
  if (input?.action === "answer" && typeof input.id === "string" && typeof input.allowed === "boolean") {
    if (!job?.answer(input.id, input.allowed)) return hudSettingsResponse({ error: "That question is no longer open." }, 409);
  } else if (input?.action === "dismiss" && typeof input.id === "string") {
    if (!job?.dismiss(input.id)) return hudSettingsResponse({ error: "That job is still running." }, 409);
  } else {
    return hudSettingsResponse({ error: "Expected an answer or a dismissal." }, 400);
  }
  return view();
}
