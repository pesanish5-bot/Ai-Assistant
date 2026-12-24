import { foreign, json, problem, sessionCode, sessionCookie, site } from "../../../lib/site.ts";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (foreign(request)) return problem("Open Bakshi's own page to do this.", 403);
  const code = sessionCode(request.headers);
  if (code) site().db.signOut(code);
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
}
