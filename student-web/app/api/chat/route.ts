import {
  acceptsPhotoType,
  MAX_MESSAGE_LENGTH,
  MAX_PHOTO_BYTES,
  MAX_REPLY_LENGTH,
  MAX_TURNS,
  type Message,
} from "../../../lib/chat.ts";
import { pilotRejection } from "../../../lib/pilot.ts";
import { previewIdentity, previewRejection } from "../../../lib/preview.ts";
import { askTutor, TutorFailure, type TutorFailureReason } from "../../../lib/tutor.ts";

export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_REQUEST_BYTES = 4 * 1024 * 1024;

function json(data: { reply: string } | { error: string }, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function logTutorFailure(signal: AbortSignal, reason: TutorFailureReason | "not_configured", providerStatus?: number) {
  if (!signal.aborted) console.error(JSON.stringify({ route: "/api/chat", reason, providerStatus }));
}

async function readJson(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > MAX_REQUEST_BYTES) throw new RangeError();
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError();

  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_REQUEST_BYTES) {
        void reader.cancel().catch(() => {});
        throw new RangeError();
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
}

function parsePhoto(value: unknown): Message["photo"] {
  if (!value || typeof value !== "object" || !("mimeType" in value) || !("data" in value)) return;
  const { mimeType, data } = value;
  if (typeof mimeType !== "string" || !acceptsPhotoType(mimeType) || typeof data !== "string") return;
  if (data.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return;
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > MAX_PHOTO_BYTES || bytes.toString("base64") !== data) return;

  const hex = bytes.subarray(0, 12).toString("hex");
  const matchesType = {
    "image/jpeg": hex.startsWith("ffd8ff"),
    "image/png": hex.startsWith("89504e470d0a1a0a"),
    "image/webp": hex.startsWith("52494646") && hex.slice(16) === "57454250",
  };
  if (matchesType[mimeType]) return { mimeType, data };
}

function parseMessages(value: unknown): Message[] | undefined {
  if (!value || typeof value !== "object" || !("messages" in value)) return;
  const input = value.messages;
  if (!Array.isArray(input) || input.length % 2 !== 1 || input.length > MAX_TURNS) return;

  const messages: Message[] = [];
  let hasPhoto = false;
  for (const [index, turn] of input.entries()) {
    const role = index % 2 === 0 ? "user" : "assistant";
    const limit = role === "user" ? MAX_MESSAGE_LENGTH : MAX_REPLY_LENGTH;
    if (turn?.role !== role || typeof turn.text !== "string" || turn.text.length > limit) return;
    const text = turn.text.trim();
    if (!text) return;
    if (turn.photo === undefined) {
      messages.push({ role, text });
      continue;
    }

    if (role !== "user" || hasPhoto || !/^CHECK ANSWER\b/i.test(text)) return;
    const photo = parsePhoto(turn.photo);
    if (!photo) return;
    messages.push({ role, text, photo });
    hasPhoto = true;
  }
  return messages;
}

export async function POST(request: Request) {
  const rejection = previewRejection(request.headers);
  if (rejection) return rejection;
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return json({ error: "Open the Student Mode page to use this preview." }, 403);
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return json({ error: "Send the chat as JSON." }, 415);
  }

  let payload: unknown;
  try {
    payload = await readJson(request);
  } catch (error) {
    return error instanceof RangeError
      ? json({ error: "The chat request is too large." }, 413)
      : json({ error: "The chat request could not be read." }, 400);
  }
  const messages = parseMessages(payload);
  if (!messages) return json({ error: "Check the message or attach a JPEG, PNG or WebP up to 2 MB." }, 400);

  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  const model = process.env.STUDENT_MODEL ?? "claude-haiku-5-5";
  if (!apiKey || (model !== "claude-haiku-5-5" && model !== "claude-sonnet-5-5")) {
    logTutorFailure(request.signal, "not_configured");
    return json({ error: "The tutor is unavailable until the owner configures Anthropic." }, 503);
  }

  const id = previewIdentity(request.headers);
  if (id !== "owner") {
    const pilot = await pilotRejection(id, request.signal);
    if (pilot) return json({ error: pilot.error }, pilot.status);
  }

  try {
    const reply = await askTutor(messages, apiKey, model, request.signal);
    return json({ reply });
  } catch (error) {
    const failure = error instanceof TutorFailure ? error : undefined;
    logTutorFailure(request.signal, failure?.reason ?? "bad_reply", failure?.providerStatus);
    if (failure?.reason === "refusal") {
      return json({ reply: "I can't help with that one. Is there another maths question you'd like to try?" });
    }
    if (failure?.reason === "empty_reply") {
      return json({ error: "The tutor did not return a reply. Try rephrasing your message." }, 502);
    }
    return json({ error: "The tutor could not reply. Try sending your message again." }, 502);
  }
}
