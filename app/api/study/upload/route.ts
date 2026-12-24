import { loadConfig } from "../../../../core/config.ts";
import { hudSettingsResponse, isTrustedHudMutation } from "../../../../core/hudSettingsHttp.ts";
import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { getBakshiRuntime } from "../../../../core/runtime.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One file as the raw body, its name in a header (names can be private, so never in the address). */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  if (!(await isTrustedHudMutation(request, auth.remote, loadConfig().dataDir))) {
    return hudSettingsResponse({ error: "Add files from the Bakshi HUD or an authorized device." }, 401);
  }
  const { studyFiles: files, studyPapers, studyPlan } = getBakshiRuntime();
  try {
    const name = decodeURIComponent(request.headers.get("x-bakshi-file-name") ?? "");
    if (!name || name.length > 300 || !request.body) return hudSettingsResponse({ error: "Expected a file." }, 400);
    const result = await files.addFile(name, request.body);
    return hudSettingsResponse({ ...result, ...files.view(), made: studyPapers.view(), plan: studyPlan.started ? studyPlan.view() : null });
  } catch (error) {
    return hudSettingsResponse({ error: error instanceof Error && !("code" in error) ? error.message : "The file could not be saved." }, 400);
  }
}
