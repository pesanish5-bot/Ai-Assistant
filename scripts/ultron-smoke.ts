import { pathToFileURL } from "node:url";

const DIAGNOSTICS = "/api/diagnostics";
const CHECKS = [
  ["Voice tuning", "/api/voice/tuning"],
  ["Voice latency", "/api/voice/latency"],
  ["Features", "/api/features"],
  ["Test checklist", "/api/test-checklist"],
  ["Recent approvals", "/api/permissions/recent"],
  ["Conversation", "/api/conversation?sessionId=local"],
] as const;

function isJson(response: Response): boolean {
  return /^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "");
}

function discard(response: Response): void {
  void response.body?.cancel().catch(() => undefined);
}

async function safeRunningVersion(response: Response | undefined): Promise<string | null> {
  if (!response) return null;
  if (!response.ok || !isJson(response)) { discard(response); return null; }
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 64 * 1024) return null;
      body += decoder.decode(value, { stream: true });
    }
    const parsed = JSON.parse(body + decoder.decode()) as { version?: unknown } | null;
    const version = parsed?.version;
    // Match the running application's version format. Never print server-supplied prose.
    return typeof version === "string" && /^\d{1,4}\.\d{1,4}\.\d{1,6}$/.test(version) && version === version.trim()
      ? version : null;
  } catch {
    return null;
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** Fixed, credential-free loopback GETs. Prints only the version and check outcomes. */
export async function runUltronSmoke({
  fetcher = fetch, port = 3000, print = console.log,
}: { fetcher?: typeof fetch; port?: number; print?: (line: string) => void } = {}): Promise<0 | 1> {
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    print("FAIL Invalid port; use --port followed by a number from 1 to 65535.");
    return 1;
  }
  let origin = "http://127.0.0.1:" + port;
  const probe = async (path: string) => {
    try {
      return await fetcher(new URL(path, origin), {
        method: "GET", redirect: "error", credentials: "omit", cache: "no-store",
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      return undefined;
    }
  };

  let diagnostics = await probe(DIAGNOSTICS);
  if (!diagnostics) {
    origin = "http://[::1]:" + port;
    diagnostics = await probe(DIAGNOSTICS);
  }
  const version = await safeRunningVersion(diagnostics);
  print("Running version: " + (version ?? "unavailable"));
  print((version ? "OK " : "FAIL ") + "Diagnostics");
  const statuses = await Promise.all(CHECKS.map(async ([label, path]) => {
    const response = await probe(path);
    if (!response) return false;
    // Conversation is deliberately status-only. Never read its body.
    const ok = response.ok && (label === "Conversation" || isJson(response));
    discard(response);
    return ok;
  }));
  CHECKS.forEach(([label], index) => print((statuses[index] ? "OK " : "FAIL ") + label));
  return version && statuses.every(Boolean) ? 0 : 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2);
  const port = args.length === 0 ? 3000
    : args.length === 2 && args[0] === "--port" && /^\d{1,5}$/.test(args[1]) ? Number(args[1]) : 0;
  process.exitCode = await runUltronSmoke({ port });
}
