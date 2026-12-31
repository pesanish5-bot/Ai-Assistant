import { loadConfig } from "../../../../core/config.ts";
import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "../../../../core/hudSettingsHttp.ts";
import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { checkTypeScript, TYPESCRIPT_LIMIT } from "../../../../core/typescriptCheck.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Checks the types of the student's code and takes them away. The code itself runs only in the sealed frame of the editor. */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  if (!(await isTrustedHudMutation(request, auth.remote, loadConfig().dataDir))) return hudSettingsResponse({ error: "Check code from the Bakshi HUD or an authorized device." }, 401);
  let code: unknown;
  try { code = (await readHudSettingsJson(request, TYPESCRIPT_LIMIT * 3) as { code?: unknown }).code; } catch { /* Answered below. */ }
  if (typeof code !== "string" || code.length > TYPESCRIPT_LIMIT) return hudSettingsResponse({ error: "This is too long, or not code." }, 400);
  try { return hudSettingsResponse(await checkTypeScript(code)); } catch { return hudSettingsResponse({ error: "TypeScript could not be checked right now." }, 503); }
}
