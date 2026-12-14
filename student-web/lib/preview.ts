import { createHash, timingSafeEqual } from "node:crypto";

const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_TRACKED_VISITORS = 1024;
const SHARED_VISITOR = Symbol();
const OVERFLOW_VISITOR = Symbol();

// shortcut: Counts live in one server process. The page and API count separately if
// hosted in separate processes, as do hosted copies. Use a shared store before paid use.
const attempts = new Map<string | symbol, { failures: number; expiresAt: number }>();

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

export function previewRejection(headers: Headers): Response | undefined {
  const password = process.env.STUDENT_PREVIEW_PASSWORD;
  const authorization = headers.get("authorization");
  if (!password || !authorization) return previewDenied(Boolean(password));

  const now = performance.now();
  // Windows all have the same length and are inserted in expiry order.
  for (const [visitor, attempt] of attempts) {
    if (attempt.expiresAt > now) break;
    attempts.delete(visitor);
  }

  const address = headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim();
  let visitor: string | symbol = SHARED_VISITOR;
  if (address) {
    // Group excess addresses until the overflow window ends, preserving existing lockouts.
    const hasOverflow = attempts.has(OVERFLOW_VISITOR);
    const hasRoom = attempts.size < MAX_TRACKED_VISITORS + Number(attempts.has(SHARED_VISITOR));
    const useOverflow = !attempts.has(address) && (hasOverflow || !hasRoom);
    visitor = useOverflow ? OVERFLOW_VISITOR : address;
  }
  const attempt = attempts.get(visitor);
  if (attempt && attempt.failures >= MAX_FAILURES) {
    return new Response("Too many password attempts. Try again later.", {
      status: 429,
      headers: {
        "Cache-Control": "no-store",
        "Retry-After": String(Math.ceil((attempt.expiresAt - now) / 1000)),
      },
    });
  }

  const basic = authorization.match(/^Basic ([A-Za-z0-9+/]+={0,2})$/i);
  if (basic) {
    const credentials = Buffer.from(basic[1], "base64").toString("utf8");
    if (timingSafeEqual(digest(credentials), digest(`owner:${password}`))) return;
  }

  if (attempt) attempt.failures++;
  else attempts.set(visitor, { failures: 1, expiresAt: now + WINDOW_MS });
  return previewDenied(true);
}

function previewDenied(configured: boolean) {
  return new Response(configured ? "Enter the owner preview password." : "Preview unavailable.", {
    status: configured ? 401 : 503,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      ...(configured && { "WWW-Authenticate": 'Basic realm="Bakshi Student Preview", charset="UTF-8"' }),
    },
  });
}
