import { NextResponse } from "next/server";
import { previewRejection } from "./lib/preview.ts";

export function proxy(request: Request) {
  const rejection = previewRejection(request.headers);
  if (rejection) return rejection;

  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = { matcher: ["/"] };
