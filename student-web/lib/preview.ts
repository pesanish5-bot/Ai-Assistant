import { createHash, timingSafeEqual } from "node:crypto";

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

export function previewAllowed(headers: Headers) {
  const password = process.env.STUDENT_PREVIEW_PASSWORD;
  const authorization = headers.get("authorization")?.match(/^Basic ([A-Za-z0-9+/]+={0,2})$/i);
  if (!password || !authorization) return false;

  const credentials = Buffer.from(authorization[1], "base64").toString("utf8");
  return timingSafeEqual(digest(credentials), digest(`owner:${password}`));
}

export function previewDenied() {
  const configured = Boolean(process.env.STUDENT_PREVIEW_PASSWORD);
  return new Response(configured ? "Enter the owner preview password." : "Preview unavailable.", {
    status: configured ? 401 : 503,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      ...(configured && { "WWW-Authenticate": 'Basic realm="Bakshi Student Preview", charset="UTF-8"' }),
    },
  });
}
