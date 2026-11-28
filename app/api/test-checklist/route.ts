import { resolveUltronDataDir } from "../../../core/dataDir.ts";
import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "../../../core/hudSettingsHttp.ts";
import { authorizeRuntimeRequest } from "../../../core/localHttp.ts";
import { parseChecklistPatch, readTestChecklist, writeTestChecklist } from "../../../core/testChecklistStore.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  return hudSettingsResponse({ checks: readTestChecklist(resolveUltronDataDir()) });
}

/** Save one mark, or reset it and remove the note. */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  const dataDir = resolveUltronDataDir();
  if (!(await isTrustedHudMutation(request, auth.remote, dataDir))) {
    return hudSettingsResponse({ error: "Checklist changes require the Ultron HUD or an authorized device." }, 401);
  }
  const patch = parseChecklistPatch(await readHudSettingsJson(request, 1536));
  if (!patch) return hudSettingsResponse({ error: "Invalid checklist mark or note." }, 400);
  try { return hudSettingsResponse({ checks: writeTestChecklist(dataDir, patch) }); }
  catch { return hudSettingsResponse({ error: "The checklist could not be saved." }, 503); }
}
