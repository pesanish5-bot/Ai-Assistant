import { loadConfig } from "../../../core/config.ts";
import { featureAvailability, FEATURE_KEYS, parseFeaturePatch, readFeatures, writeFeatures } from "../../../core/features.ts";
import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "../../../core/hudSettingsHttp.ts";
import { authorizeRuntimeRequest } from "../../../core/localHttp.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  return hudSettingsResponse({ features: readFeatures(loadConfig()) });
}

/** Idempotent on/off patch over the four supported feature names. */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  const patch = parseFeaturePatch(await readHudSettingsJson(request, 512));
  if (!patch || Object.keys(patch).length === 0) return hudSettingsResponse({ error: "Invalid feature settings." }, 400);
  const config = loadConfig();
  if (FEATURE_KEYS.some(key => patch[key] === true)) {
    if (!(await isTrustedHudMutation(request, auth.remote, config.dataDir))) {
      return hudSettingsResponse({ error: "Turn features on from the Ultron HUD or an authorized device." }, 401);
    }
    const available = featureAvailability(config);
    if (FEATURE_KEYS.some(key => patch[key] === true && !available[key])) {
      return hudSettingsResponse({ error: "That feature is disabled or unavailable in the launch configuration." }, 409);
    }
  }
  try {
    writeFeatures(config.dataDir, patch);
    return hudSettingsResponse({ features: readFeatures(config) });
  } catch {
    return hudSettingsResponse({ error: "Feature settings could not be saved." }, 503);
  }
}
