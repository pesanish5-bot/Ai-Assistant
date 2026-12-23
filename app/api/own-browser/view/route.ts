import { loadConfig } from "../../../../core/config.ts";
import { hudSettingsResponse, isTrustedHudMutation, readHudSettingsJson } from "../../../../core/hudSettingsHttp.ts";
import { parseViewInput } from "../../../../core/integrations/browserView.ts";
import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { getBakshiRuntime } from "../../../../core/runtime.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The newest picture of Bakshi's browser. Waits for a change; 204 means no new picture. */
export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  const after = Number(new URL(request.url).searchParams.get("after") ?? 0);
  if (!Number.isSafeInteger(after) || after < 0) return hudSettingsResponse({ error: "Invalid picture number." }, 400);
  const { showing, frame } = await getBakshiRuntime().ownBrowser.viewFrame(after, request.signal);
  const headers = new Headers({ "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin", "X-Bakshi-Showing": showing ? "1" : "0" });
  const ask = showing ? null : await getBakshiRuntime().ownBrowser.question();
  if (ask) headers.set("X-Bakshi-Ask", `${ask.about} ${ask.id} ${ask.host}`);
  if (!frame) return new Response(null, { status: 204, headers });
  headers.set("Content-Type", "image/jpeg");
  headers.set("X-Bakshi-Seq", String(frame.seq));
  headers.set("X-Bakshi-Host", frame.host);
  return new Response(new Uint8Array(frame.jpeg), { headers });
}

/** The owner's own click or scroll on the picture. */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  if (!(await isTrustedHudMutation(request, auth.remote, loadConfig().dataDir))) {
    return hudSettingsResponse({ error: "Use the browser from the Bakshi HUD or an authorized device." }, 401);
  }
  const input = parseViewInput(await readHudSettingsJson(request, 512));
  if (!input) return hudSettingsResponse({ error: "Expected a click or a scroll." }, 400);
  return getBakshiRuntime().ownBrowser.viewInput(input)
    ? hudSettingsResponse({ ok: true })
    : hudSettingsResponse({ error: "Bakshi is using the browser right now." }, 409);
}
