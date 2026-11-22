import { authorizeRuntimeRequest } from "../../../core/localHttp.ts";
import { createFileReminderStore } from "../../../core/reminders.ts";
import { loadConfig } from "../../../core/config.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMIT = 5;

/**
 * Read-only view of upcoming reminders and timers for the HUD's Today panel.
 * Returns only what the panel shows; delivery leases stay private to the voice host.
 */
export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  try {
    const pending = await createFileReminderStore(loadConfig().dataDir).list();
    const upcoming = pending
      .sort((a, b) => Date.parse(a.fireAt) - Date.parse(b.fireAt))
      .slice(0, LIMIT)
      .map(({ id, kind, text, fireAt }) => ({ id, kind, text, fireAt }));
    return Response.json(
      { upcoming, total: pending.length },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json({ error: "Reminder storage unavailable." }, { status: 503 });
  }
}
