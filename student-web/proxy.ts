import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { previewRejection } from "./lib/preview.ts";

export async function proxy(request: Request) {
  const rejection = await previewRejection(request.headers, request.signal);
  if (rejection) return rejection;

  const nonce = randomBytes(16).toString("base64");
  // Match the site-wide policy, allowing Next's per-request inline scripts.
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  // Next reads the request policy during dynamic rendering to nonce its scripts.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("Content-Security-Policy", csp);
  requestHeaders.set("x-nonce", nonce);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = { matcher: ["/"] };
