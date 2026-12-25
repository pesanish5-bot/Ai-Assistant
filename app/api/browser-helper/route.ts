import { HelperRefused, helperOrigin, refusedHost } from "../../../core/browserHelper.ts";
import { hudSettingsResponse, readHudSettingsJson } from "../../../core/hudSettingsHttp.ts";
import { getBakshiRuntime } from "../../../core/runtime.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** What the extension in the owner's own browser calls. The HUD uses /api/own-browser/helper. */
export async function POST(request: Request) {
  const origin = helperOrigin(request);
  if (!origin) return hudSettingsResponse({ error: "Only Bakshi's browser helper on this PC may call this." }, 403);
  const body = await readHudSettingsJson(request, 1_000_000) as Record<string, unknown> | null;
  const helper = getBakshiRuntime().browserHelper;
  try {
    if (body?.type === "pair") return hudSettingsResponse(helper.pair(origin, body.code, body.browser));
    const authorization = request.headers.get("authorization");
    const id = helper.verify(origin, authorization?.startsWith("Bearer ") ? authorization.slice(7) : null);
    // The extension forgets its secret on this word, not on any 401 of some other program on the port.
    if (!id) return hudSettingsResponse({ error: "This browser is not connected to Bakshi.", unpaired: true }, 401);
    if (body?.type === "poll") return hudSettingsResponse(await helper.poll(id, body.granted, request.signal));
    if (body?.type === "result") return hudSettingsResponse({ ok: helper.result(id, body.id, body.result) });
    if (body?.type === "allow") { await helper.allow(id, body.host); return hudSettingsResponse({ ok: true }); }
    if (body?.type === "disallow" && typeof body.host === "string") return hudSettingsResponse({ ok: helper.removeSite(id, body.host) });
    if (body?.type === "check" && typeof body.host === "string") return hudSettingsResponse({ allowed: helper.isAllowed(id, body.host), refused: refusedHost(body.host) });
    if (body?.type === "stop") { helper.onStop(); return hudSettingsResponse({ ok: true }); }
    if (body?.type === "leave") return hudSettingsResponse({ ok: helper.disconnect(id) });
    return hudSettingsResponse({ error: "Unknown request." }, 400);
  } catch (error) {
    return error instanceof HelperRefused ? hudSettingsResponse({ error: error.message }, 403) : hudSettingsResponse({ error: "That did not work." }, 500);
  }
}
