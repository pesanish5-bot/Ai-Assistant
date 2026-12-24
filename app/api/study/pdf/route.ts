import { hudSettingsResponse } from "../../../../core/hudSettingsHttp.ts";
import { authorizeRuntimeRequest } from "../../../../core/localHttp.ts";
import { getBakshiRuntime } from "../../../../core/runtime.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One PDF that Bakshi made; the id says nothing about what is in it. */
export async function GET(request: Request) {
  const auth = await authorizeRuntimeRequest(request);
  if (!auth.ok) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  const { searchParams } = new URL(request.url);
  const version = searchParams.get("v");
  const found = version && !/^[1-9]\d{0,3}$/.test(version) ? undefined
    : getBakshiRuntime().studyPapers.file(searchParams.get("id") ?? "", version ? Number(version) : undefined);
  if (!found) return hudSettingsResponse({ error: "This PDF is not here any more." }, 404);
  return new Response(new Uint8Array(found.pdf), { headers: {
    "Content-Type": "application/pdf", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(found.name)}`,
  } });
}
