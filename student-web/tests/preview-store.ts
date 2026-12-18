import assert from "node:assert/strict";
import type { TestContext } from "node:test";

export function mockPreviewFetch(t: TestContext,
  downstream: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> = async () => {
    throw new Error("Unexpected downstream request");
  }) {
  const attempts = new Map<string, { failures: number; expiresAt: number }>();
  const fetch = t.mock.fn(downstream);
  const previews = t.mock.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(input, `${process.env.KV_REST_API_URL?.replace(/\/+$/, "")}/pipeline`);
    assert.equal(init?.method, "POST");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("authorization"), `Bearer ${process.env.KV_REST_API_TOKEN}`);
    const [[command, script, keys, key, max, seconds, failed]] = JSON.parse(String(init?.body)) as string[][];
    assert.equal(command, "EVAL");
    assert.equal(keys, "1");
    assert.match(key, /^student:preview-failures:(?:[a-f0-9]{64}|shared)$/);
    assert.equal(max, "10");
    assert.equal(seconds, "900");
    assert.match(script, /redis.call\("INCR", KEYS\[1\]\)/);
    assert.match(script, /redis.call\("SET", KEYS\[1\], "1", "EX", tonumber\(ARGV\[2\]\)\)/);
    assert.ok(failed === "0" || failed === "1");
    const now = Date.now();
    let attempt = attempts.get(key);
    if (attempt && attempt.expiresAt <= now) {
      attempts.delete(key);
      attempt = undefined;
    }
    if (attempt && attempt.failures >= Number(max)) {
      return Response.json([{ result: Math.ceil((attempt.expiresAt - now) / 1000) }]);
    }
    if (failed === "1") {
      if (attempt) attempt.failures++;
      else attempts.set(key, { failures: 1, expiresAt: now + Number(seconds) * 1000 });
    }
    return Response.json([{ result: 0 }]);
  });
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "null"));
    if (Array.isArray(body) && Array.isArray(body[0]) && body[0][0] === "EVAL") return previews(input, init);
    return fetch(input, init);
  });
  return { attempts, fetch, previews };
}
