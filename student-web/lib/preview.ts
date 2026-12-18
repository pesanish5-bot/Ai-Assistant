import { createHash, timingSafeEqual } from "node:crypto";

const MAX_FAILURES = 10;
const WINDOW_SECONDS = 15 * 60;

// Check the lockout and record a failure in one atomic operation. Only the
// first failure starts the window, and attempts during lockout never extend it.
const CHECK_ATTEMPTS = `
local stored = redis.call("GET", KEYS[1])
local count = 0
if stored then
  count = tonumber(stored)
  local remaining = redis.call("PTTL", KEYS[1])
  if not count or count < 1 or count ~= math.floor(count) or remaining < 0 then return -1 end
  if count >= tonumber(ARGV[1]) then
    return math.max(1, math.ceil(remaining / 1000))
  end
end
if ARGV[3] == "1" then
  if count == 0 then
    redis.call("SET", KEYS[1], "1", "EX", tonumber(ARGV[2]))
  else
    redis.call("INCR", KEYS[1])
  end
end
return 0`;

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

function readBasicCredentials(authorization: string | null) {
  const basic = authorization?.match(/^Basic ([A-Za-z0-9+/]+={0,2})$/i);
  return basic && Buffer.from(basic[1], "base64").toString("utf8");
}

function studentCodeDigests(config: string | undefined) {
  const codes = new Map<string, Buffer>();
  if (config) {
    for (const entry of config.split(",")) {
      const match = /^(s[0-9]{1,2}):[A-Za-z0-9]{12,}$/.exec(entry);
      if (!match || codes.has(match[1])) return [];
      codes.set(match[1], digest(entry));
    }
  }
  return codes.values();
}

/** Read the identity from the same headers after previewRejection allows them. */
export function previewIdentity(headers: Headers): string {
  const credentials = readBasicCredentials(headers.get("authorization"));
  if (!credentials) throw new Error("Preview credentials missing after authentication.");
  return credentials.split(":", 1)[0];
}

async function retryAfter(headers: Headers, failed: boolean, requestSignal?: AbortSignal): Promise<number> {
  const baseUrl = process.env.KV_REST_API_URL?.trim();
  const token = process.env.KV_REST_API_TOKEN?.trim();
  if (!baseUrl || !token) throw new Error("Store unavailable");

  const endpoint = new URL(`${baseUrl.replace(/\/+$/, "")}/pipeline`);
  if (endpoint.protocol !== "https:" || endpoint.search || endpoint.hash) throw new Error("Store unavailable");
  const address = headers.get("x-vercel-forwarded-for")?.split(",", 1)[0]?.trim();
  const visitor = address ? digest(address).toString("hex") : "shared";
  const timeout = AbortSignal.timeout(5_000);
  const signal = requestSignal ? AbortSignal.any([requestSignal, timeout]) : timeout;
  const response = await fetch(endpoint.href, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify([["EVAL", CHECK_ATTEMPTS, "1", `student:preview-failures:${visitor}`,
      String(MAX_FAILURES), String(WINDOW_SECONDS), failed ? "1" : "0"]]),
    cache: "no-store",
    redirect: "error",
    signal,
  });
  if (!response.ok) throw new Error("Store unavailable");
  const reply: unknown = await response.json();
  signal.throwIfAborted();
  if (!Array.isArray(reply) || reply.length !== 1) throw new Error("Store unavailable");
  const entry = reply[0];
  if (!entry || typeof entry !== "object" || "error" in entry ||
      typeof entry.result !== "number" || !Number.isSafeInteger(entry.result) ||
      entry.result < 0 || entry.result > WINDOW_SECONDS) throw new Error("Store unavailable");
  return entry.result;
}

export async function previewRejection(headers: Headers, requestSignal?: AbortSignal): Promise<Response | undefined> {
  const password = process.env.STUDENT_PREVIEW_PASSWORD;
  const authorization = headers.get("authorization");
  if (!password || !authorization) return previewDenied(Boolean(password));

  const credentials = readBasicCredentials(authorization);
  let owner = false;
  let allowed = false;
  if (credentials) {
    const supplied = digest(credentials);
    owner = timingSafeEqual(supplied, digest(`owner:${password}`));
    allowed = owner;
    for (const expected of studentCodeDigests(process.env.STUDENT_CODES)) {
      const matches = timingSafeEqual(supplied, expected);
      allowed = allowed || matches;
    }
  }

  let remaining: number;
  try {
    remaining = await retryAfter(headers, !allowed, requestSignal);
  } catch {
    console.error(JSON.stringify({ reason: "preview_store_unavailable" }));
    if (owner) return;
    // Every non-owner credential gets the same denial while the store is down.
    // Otherwise an outage would let visitors discover valid student codes.
    return Response.json({ error: "Bakshi is taking a break. Please try again later." }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
  if (remaining > 0) {
    return new Response("Too many password attempts. Try again later.", {
      status: 429,
      headers: { "Cache-Control": "no-store", "Retry-After": String(remaining) },
    });
  }
  if (!allowed) return previewDenied(true);
}

function previewDenied(configured: boolean) {
  return new Response(configured ? "Enter your preview username and password or pilot code." : "Preview unavailable.", {
    status: configured ? 401 : 503,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      ...(configured && { "WWW-Authenticate": 'Basic realm="Bakshi Student Preview", charset="UTF-8"' }),
    },
  });
}
