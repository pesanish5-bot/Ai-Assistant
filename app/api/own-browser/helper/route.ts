import { loadConfig } from "../../../../core/config.ts";
import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "../../../../core/hudSettingsHttp.ts";
import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { getBakshiRuntime } from "../../../../core/runtime.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Which of the owner's own browsers are connected, and the sites they allowed there. Never the pairing code. */
export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  return hudSettingsResponse(getBakshiRuntime().browserHelper.view());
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
  const input = await readHudSettingsJson(request, 1_024) as Record<string, unknown> | null;
  const { browserHelper: helper, ownerTab } = getBakshiRuntime();
  const { action, id, host } = input ?? {};
  if (action === "connect") {
    if (auth.remote) return hudSettingsResponse({ error: "Connect a browser on the PC itself." }, 403);
    return hudSettingsResponse({ ...helper.view(), pairing: helper.startPairing() });
  }
  if (action === "stop") ownerTab.stop();
  else if (action === "disconnect" && typeof id === "string") {
    ownerTab.stop();
    if (!helper.disconnect(id)) return hudSettingsResponse({ error: "That browser is not connected." }, 404);
  } else if (action === "remove" && typeof id === "string" && typeof host === "string") {
    if (!helper.removeSite(id, host)) return hudSettingsResponse({ error: "That site is not listed." }, 404);
  } else if (action === "stop-reading" && typeof id === "string" && typeof host === "string") {
    if (!helper.setRead(id, host, false)) return hudSettingsResponse({ error: "That site is not listed." }, 404);
  } else {
    return hudSettingsResponse({ error: "Expected a valid action." }, 400);
  }
  return hudSettingsResponse(helper.view());
}
