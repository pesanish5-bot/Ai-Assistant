import { NextResponse } from "next/server";
import { previewAllowed, previewDenied } from "./lib/preview.ts";

export function proxy(request: Request) {
  if (!previewAllowed(request.headers)) return previewDenied();

  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = { matcher: ["/"] };
