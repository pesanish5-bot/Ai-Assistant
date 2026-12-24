import { getBakshiRuntime } from "@/core/runtime";
import { validateSessionId } from "@/core/conversationMemory";
import { readHudSettingsJson } from "@/core/hudSettingsHttp";
import { authorizeRuntimeRequest } from "@/core/localHttp";

export const runtime = "nodejs";

function sessionId(request: Request): string {
  const id = new URL(request.url).searchParams.get("sessionId") ?? "local";
  validateSessionId(id);
  return id;
}

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  let id: string;
  try { id = sessionId(request); } catch { return Response.json({ error: "Invalid conversation session id." }, { status: 400 }); }
  const core = getBakshiRuntime();
  const { searchParams } = new URL(request.url);
  const before = searchParams.get("before");
  if (before !== null) return Response.json(core.conversation.before(id, before), { headers: { "Cache-Control": "no-store" } });
  return Response.json({ ...core.conversation.snapshot(id), brain: core.brainStatus() }, { headers: { "Cache-Control": "no-store" } });
}

/** The words to look for are private, so they come in the body and never in the address. */
export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  let id: string;
  try { id = sessionId(request); } catch { return Response.json({ error: "Invalid conversation session id." }, { status: 400 }); }
  const body = await readHudSettingsJson(request, 1_024) as { find?: unknown } | null;
  if (typeof body?.find !== "string" || body.find.length > 200) return Response.json({ error: "Expected words to look for." }, { status: 400 });
  return Response.json({ messages: getBakshiRuntime().conversation.find(id, body.find) }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  let id: string;
  try { id = sessionId(request); } catch { return Response.json({ error: "Invalid conversation session id." }, { status: 400 }); }
  const cleared = getBakshiRuntime().clearConversation(id);
  return Response.json({ cleared }, { status: cleared ? 200 : 409 });
}

export async function PATCH(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  let id: string;
  try { id = sessionId(request); } catch { return Response.json({ error: "Invalid conversation session id." }, { status: 400 }); }
  const cancelled = getBakshiRuntime().cancelConfirmation(id);
  return Response.json({ cancelled }, { status: cancelled ? 200 : 409 });
}
