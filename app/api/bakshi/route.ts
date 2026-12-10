import { getBakshiRuntime } from "@/core/runtime";
import { authorizeRuntimeRequest } from "@/core/localHttp";
import { validateSessionId } from "@/core/conversationMemory";
import { acquireRequestBudget } from "@/core/requestLimit";

export const runtime = "nodejs";

interface RequestBody {
  message?: unknown;
  confirmationId?: unknown;
  rememberPermission?: unknown;
  sessionId?: unknown;
  source?: unknown;
  stream?: unknown;
  interruptedReply?: unknown;
}

export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  const bakshi = getBakshiRuntime();
  return Response.json({
    skills: bakshi.skills.list().map(({ id, name, description }) => ({ id, name, description })),
    tools: bakshi.tools.list(),
    brain: bakshi.brainStatus(),
  });
}

export async function POST(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) return auth.response;
  let body: RequestBody;
  try {
    body = (await request.json()) as RequestBody;
    if (body === null || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid body");
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (typeof body.message !== "string" || body.message.trim().length === 0) {
    return Response.json({ error: "message is required." }, { status: 400 });
  }
  if (body.message.length > 4_000) {
    return Response.json({ error: "message must be 4,000 characters or fewer." }, { status: 400 });
  }
  if (body.confirmationId !== undefined && typeof body.confirmationId !== "string") {
    return Response.json({ error: "confirmationId must be a string." }, { status: 400 });
  }
  if (body.sessionId !== undefined) {
    try {
      if (typeof body.sessionId !== "string") throw new Error("Invalid session");
      validateSessionId(body.sessionId);
    } catch { return Response.json({ error: "Invalid conversation session id." }, { status: 400 }); }
  }
  if (body.source !== undefined && body.source !== "voice" && body.source !== "text") {
    return Response.json({ error: "source must be text or voice." }, { status: 400 });
  }
  if (body.stream !== undefined && typeof body.stream !== "boolean") {
    return Response.json({ error: "stream must be a boolean." }, { status: 400 });
  }
  if (body.interruptedReply !== undefined && (typeof body.interruptedReply !== "string" || body.interruptedReply.length > 12_000)) {
    return Response.json({ error: "interruptedReply must be a string of 12,000 characters or fewer." }, { status: 400 });
  }

  const limit = acquireRequestBudget(auth.remote);
  if (!limit.ok) {
    return Response.json(
      { error: auth.remote ? "Too many remote requests. Wait a moment before trying again." : "Too many local requests. Wait a moment before trying again." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
    );
  }

  const runtimeRequest = {
    message: body.message,
    ...(typeof body.confirmationId === "string" ? { confirmationId: body.confirmationId } : {}),
    rememberPermission: body.rememberPermission === true,
    ...(typeof body.sessionId === "string" ? { sessionId: body.sessionId } : {}),
    source: body.source === "voice" ? "voice" as const : "text" as const,
    ...(typeof body.interruptedReply === "string" ? { interruptedReply: body.interruptedReply } : {}),
  };

  if (body.stream === true) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          for await (const frame of getBakshiRuntime().executeStream(runtimeRequest)) {
            controller.enqueue(encoder.encode(`${JSON.stringify(frame)}\n`));
          }
        } catch {
          controller.enqueue(encoder.encode(`${JSON.stringify({
            type: "error",
            response: { status: "error", requestId: "stream", human: "Bakshi could not stream that reply." },
          })}\n`));
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  const response = await getBakshiRuntime().execute(runtimeRequest);
  return Response.json(response, { status: response.status === "error" ? 500 : 200 });
}
