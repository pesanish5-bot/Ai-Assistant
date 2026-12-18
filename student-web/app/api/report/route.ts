import { pilotRejection } from "../../../lib/pilot.ts";
import { previewIdentity, previewRejection } from "../../../lib/preview.ts";
import { parseSubmission, REPORT_SEND_ERROR, storeSubmission } from "../../../lib/report.ts";

export const runtime = "nodejs";

// Allow JSON escaping of the full reply while bounding requests without Content-Length.
const MAX_REQUEST_BYTES = 100 * 1024;

function json(body: { ok: true } | { error: string }, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function readJson(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let text = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return JSON.parse(text + decoder.decode());
      length += chunk.value.byteLength;
      if (length > MAX_REQUEST_BYTES) {
        void reader.cancel().catch(() => {});
        throw new RangeError();
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  const rejection = await previewRejection(request.headers, request.signal);
  if (rejection) return rejection;

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return json({ error: REPORT_SEND_ERROR }, 403);
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return json({ error: REPORT_SEND_ERROR }, 415);
  }
  if (Number(request.headers.get("content-length")) > MAX_REQUEST_BYTES) {
    return json({ error: REPORT_SEND_ERROR }, 413);
  }

  let payload: unknown;
  try {
    payload = await readJson(request);
  } catch (error) {
    return json({ error: REPORT_SEND_ERROR }, error instanceof RangeError ? 413 : 400);
  }
  const submission = parseSubmission(payload);
  if (!submission) return json({ error: REPORT_SEND_ERROR }, 400);

  const id = previewIdentity(request.headers);
  if (id !== "owner") {
    const pilot = await pilotRejection(id, request.signal, "report");
    if (pilot) return json({ error: pilot.error }, pilot.status);
  }

  const result = await storeSubmission(submission, id, request.signal);
  if (result === "stored") return json({ ok: true });
  if (result === "daily_limit") return json({ error: REPORT_SEND_ERROR }, 429);

  console.error(JSON.stringify({ route: "/api/report", reason: result }));
  return json({ error: REPORT_SEND_ERROR }, 503);
}
