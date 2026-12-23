import { loadConfig } from "@/core/config";
import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "@/core/hudSettingsHttp";
import { authorizeRuntimeRequest } from "@/core/localHttp";
import { getBakshiRuntime } from "@/core/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function view() {
  const { heart, studyPlan } = getBakshiRuntime();
  return heart
    ? hudSettingsResponse({ ...heart.view(), solved: studyPlan.independence() })
    : hudSettingsResponse({ error: "Bakshi needs his brain for this. Check the Brain panel." }, 409);
}

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  return view();
}

export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  if (!(await isTrustedHudMutation(request, auth.remote, loadConfig().dataDir))) {
    return hudSettingsResponse({ error: "Change this from the Bakshi HUD or an authorized device." }, 401);
  }
  const { heart } = getBakshiRuntime();
  if (!heart) return view();
  const input = await readHudSettingsJson(request, 512) as Record<string, unknown> | null;
  try {
    if (input?.action === "switch" && typeof input.on === "boolean") await heart.set(input.on);
    else if (input?.action === "forget" && typeof input.id === "string") {
      if (!await heart.forget(input.id)) return hudSettingsResponse({ error: "That is already gone." }, 404);
    } else return hudSettingsResponse({ error: "Expected a heart action." }, 400);
  } catch {
    return hudSettingsResponse({ error: "That could not be saved. Please try again." }, 503);
  }
  return view();
}
