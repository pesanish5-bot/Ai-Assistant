import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { isAuthorizedInteractionToken } from "../../../../core/interactionState.ts";
import { createFileReminderStore } from "../../../../core/reminders.ts";
import { loadConfig } from "../../../../core/config.ts";
import { getBakshiRuntime } from "../../../../core/runtime.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Private native-host channel. Browsers/device tokens cannot claim alerts. */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  if (auth.remote) return Response.json({ error: "Local voice host only." }, { status: 403 });
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!request.headers.get("authorization")?.startsWith("Bearer ") ||
      !isAuthorizedInteractionToken(token ?? null, process.env.BAKSHI_LOCAL_EVENT_TOKEN)) {
    return Response.json({ error: "Voice host authentication required." }, { status: 401 });
  }
  const raw = await request.text();
  if (raw.length > 512) return Response.json({ error: "Invalid delivery request." }, { status: 400 });
  let input;
  try { input = JSON.parse(raw); } catch {
    return Response.json({ error: "Invalid delivery request." }, { status: 400 });
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return Response.json({ error: "Invalid delivery request." }, { status: 400 });
  }
  const claim = input.action === "claim" && Object.keys(input).length === 1;
  const uuid = /^[a-f0-9-]{36}$/i;
  const finish = input.action === "finish" && Object.keys(input).length === 4
    && typeof input.id === "string" && uuid.test(input.id)
    && typeof input.deliveryId === "string" && uuid.test(input.deliveryId)
    && typeof input.spoken === "boolean";
  if (!claim && !finish) return Response.json({ error: "Invalid delivery request." }, { status: 400 });
  // Never awaited: a slow website must not hold up a due reminder.
  if (claim) void getBakshiRuntime().siteWatch?.tick().catch(() => getBakshiRuntime().logger.log("error", "site_watch.failed"));
  if (claim) void getBakshiRuntime().together.lookForNews().catch(() => getBakshiRuntime().logger.log("error", "openings.failed"));
  try {
    const store = createFileReminderStore(loadConfig().dataDir);
    const reminder = claim ? await store.claimDue()
      : await store.finishDelivery(input.id, input.deliveryId, input.spoken);
    return Response.json({ reminder }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Reminder storage unavailable." }, { status: 503 });
  }
}
