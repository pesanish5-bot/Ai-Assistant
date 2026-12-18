import { loadConfig } from "../../../core/config.ts";
import { listOpenRouterModels, type BrainModelOption } from "../../../core/brainChoice.ts";
import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "../../../core/hudSettingsHttp.ts";
import { authorizeRuntimeRequest } from "../../../core/localHttp.ts";
import { getBakshiRuntime } from "../../../core/runtime.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** D-105: the HUD brain menu. Never returns a key or URL. */
async function brainState(includeModels: boolean) {
  const config = loadConfig();
  const bakshi = getBakshiRuntime();
  const status = bakshi.brainStatus();
  const openRouter = Boolean(config.openRouterApiKey);
  let models: BrainModelOption[] = [];
  let modelsError = false;
  if (openRouter && includeModels) {
    try { models = await listOpenRouterModels(); } catch { modelsError = true; }
  }
  return {
    default: { provider: config.brain?.provider ?? "disabled", model: config.brain?.model ?? null },
    chosen: bakshi.brainChoice(),
    active: { provider: status.provider, model: status.model },
    openRouter,
    models,
    modelsError,
  };
}

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  return hudSettingsResponse(await brainState(new URL(request.url).searchParams.get("models") === "1"));
}

/** Body: { "model": "<OpenRouter model id>" } or { "model": null } for the default brain. */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  const config = loadConfig();
  if (!(await isTrustedHudMutation(request, auth.remote, config.dataDir))) {
    return hudSettingsResponse({ error: "Change the brain from the Bakshi HUD or an authorized device." }, 401);
  }
  const body = await readHudSettingsJson(request, 512);
  if (typeof body !== "object" || body === null || Object.keys(body).length !== 1 || !("model" in body)
    || (body.model !== null && typeof body.model !== "string")) {
    return hudSettingsResponse({ error: "Expected a model id, or null for the default brain." }, 400);
  }
  const model = body.model as string | null;
  if (model !== null) {
    if (!config.openRouterApiKey) return hudSettingsResponse({ error: "Add OPENROUTER_API_KEY to the settings first." }, 409);
    let known: BrainModelOption[];
    try { known = await listOpenRouterModels(); } catch {
      return hudSettingsResponse({ error: "Could not reach OpenRouter to check that model." }, 503);
    }
    if (!known.some(option => option.id === model)) return hudSettingsResponse({ error: "That model is not on OpenRouter's list." }, 400);
  }
  try {
    getBakshiRuntime().setBrainChoice(model);
  } catch {
    return hudSettingsResponse({ error: "That brain could not be switched on." }, 409);
  }
  return hudSettingsResponse(await brainState(false));
}
