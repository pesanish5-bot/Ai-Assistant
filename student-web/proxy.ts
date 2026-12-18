import { NextResponse } from "next/server";
import { previewRejection } from "./lib/preview.ts";

export async function proxy(request: Request) {
  const rejection = await previewRejection(request.headers, request.signal);
  if (rejection) return rejection;

  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = { matcher: ["/"] };
