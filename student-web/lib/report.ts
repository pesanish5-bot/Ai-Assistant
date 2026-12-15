import { randomUUID } from "node:crypto";
import { MAX_REPLY_LENGTH } from "./chat.ts";

const reportChoices = ["Wrong answer", "Upsetting reply", "Something else"] as const;
const feedbackChoices = ["Helpful", "Not helpful"] as const;

export const MAX_COMMENT_LENGTH = 300;
export const REPORT_SEND_ERROR = "Sorry, that didn't send. Please try again later.";

type Submission =
  | { kind: "report"; choice: typeof reportChoices[number]; reply: string }
  | { kind: "feedback"; choice: typeof feedbackChoices[number]; comment?: string };

export function parseSubmission(value: unknown): Submission | undefined {
  if (!value || typeof value !== "object" || !("kind" in value) || !("choice" in value)) return;
  const { kind, choice } = value;
  const keys = Object.keys(value);

  if (kind === "report" && keys.length === 3 && "reply" in value &&
      typeof value.reply === "string" && value.reply.length <= MAX_REPLY_LENGTH && value.reply.trim()) {
    const allowed = reportChoices.find((option) => option === choice);
    if (allowed) return { kind, choice: allowed, reply: value.reply };
  }

  if (kind === "feedback" && keys.every((key) => key === "kind" || key === "choice" || key === "comment")) {
    const allowed = feedbackChoices.find((option) => option === choice);
    const comment = "comment" in value ? value.comment : "";
    if (allowed && typeof comment === "string" && comment.length <= MAX_COMMENT_LENGTH) {
      return { kind, choice: allowed, comment: comment.trim() };
    }
  }
}

const indiaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// Check the allowance and write in one Redis operation, including across app instances.
const saveSubmission = `
local count = tonumber(redis.call("GET", KEYS[1]) or "0")
if count >= 20 then return "limit" end
redis.call("SET", KEYS[1], count + 1, "EX", 172800)
return redis.call("SET", KEYS[2], ARGV[1], "EX", 2592000)
`;

export async function storeSubmission(submission: Submission, id: string, requestSignal: AbortSignal) {
  const baseUrl = process.env.KV_REST_API_URL?.trim();
  const token = process.env.KV_REST_API_TOKEN?.trim();
  if (!baseUrl || !token) return "store_unavailable";

  try {
    const endpoint = new URL(baseUrl);
    if (endpoint.protocol !== "https:" || endpoint.search || endpoint.hash) return "store_unavailable";
    const now = new Date();
    const record = {
      kind: submission.kind,
      choice: submission.choice,
      reply: submission.kind === "report" ? submission.reply : null,
      comment: submission.kind === "feedback" ? submission.comment || null : null,
      date: now.toISOString(),
      studentId: id,
    };
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(5_000)]);
    signal.throwIfAborted();
    const response = await fetch(endpoint.href, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify([
        "EVAL", saveSubmission, "2",
        `student:report-count:${indiaDate.format(now)}:${id}`, `report:${randomUUID()}`,
        JSON.stringify(record),
      ]),
      cache: "no-store",
      redirect: "error",
      signal,
    });
    if (!response.ok) return "store_unavailable";
    const result: unknown = await response.json();
    signal.throwIfAborted();
    if (result && typeof result === "object" && "result" in result && !("error" in result)) {
      if (result.result === "OK") return "stored";
      if (result.result === "limit") return "daily_limit";
    }
  } catch {
    // Store errors can contain the submitted text. The route logs a fixed reason only.
  }
  return "store_unavailable";
}
