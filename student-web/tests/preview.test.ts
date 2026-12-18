import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import { POST as chat } from "../app/api/chat/route.ts";
import { POST as report } from "../app/api/report/route.ts";
import { previewRejection } from "../lib/preview.ts";
import { mockPreviewFetch } from "./preview-store.ts";

const password = "preview-test-password";
const wrong = `Basic ${Buffer.from("owner:wrong").toString("base64")}`;
const correct = `Basic ${Buffer.from(`owner:${password}`).toString("base64")}`;
const student = `Basic ${Buffer.from("s1:SampleCode123").toString("base64")}`;
const windowMs = 15 * 60 * 1000;

// Exercise the real page proxy with the minimal NextResponse surface it needs.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") {
      return { url: "data:text/javascript,export const NextResponse = {next: () => new Response()}", shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { proxy } = await import("../proxy.ts");
hooks.deregister();

beforeEach((t) => {
  assert.ok("mock" in t, "beforeEach must receive a test context");
  process.env.STUDENT_PREVIEW_PASSWORD = password;
  process.env.STUDENT_CODES = "s1:SampleCode123";
  process.env.KV_REST_API_URL = "https://fake-store.example";
  process.env.KV_REST_API_TOKEN = "preview-test-store-token";
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
});

function headers(authorization?: string, address?: string) {
  const result = new Headers();
  if (authorization !== undefined) result.set("authorization", authorization);
  if (address !== undefined) result.set("x-vercel-forwarded-for", address);
  return result;
}

async function rejectWrongAttempts(address?: string, count = 10) {
  for (let i = 0; i < count; i++) {
    assert.equal((await previewRejection(headers(wrong, address)))?.status, 401);
  }
}

test("the page and both routes share ten failures and a fixed 15-minute lockout", async (t) => {
  mockPreviewFetch(t);
  const address = "192.0.2.1";
  const page = (auth: string) => proxy(new Request("http://localhost/", { headers: headers(auth, address) }));
  const post = (route: typeof chat, path: string, auth: string) => route(new Request(`http://localhost/api/${path}`, {
    method: "POST", headers: headers(auth, address),
  }));
  for (let i = 0; i < 4; i++) assert.equal((await page(wrong)).status, 401);
  for (let i = 0; i < 3; i++) assert.equal((await post(chat, "chat", wrong)).status, 401);
  for (let i = 0; i < 3; i++) assert.equal((await post(report, "report", wrong)).status, 401);
  for (const response of [await page(wrong), await post(chat, "chat", correct), await post(report, "report", student)]) {
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "900");
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  t.mock.timers.tick(windowMs - 1);
  assert.equal((await page(correct)).headers.get("retry-after"), "1");
  t.mock.timers.tick(1);
  assert.equal((await page(correct)).status, 200);
  assert.equal((await post(chat, "chat", correct)).status, 415);
  assert.equal((await post(report, "report", wrong)).status, 401);
});

test("visits without credentials still receive a challenge and never count", async (t) => {
  const { previews } = mockPreviewFetch(t);
  for (let i = 0; i < 12; i++) {
    const response = await previewRejection(headers());
    assert.equal(response?.status, 401);
    assert.match(response?.headers.get("www-authenticate") ?? "", /^Basic /);
  }
  assert.equal(previews.mock.callCount(), 0);
  await rejectWrongAttempts();
  const spoofed = headers(correct);
  spoofed.set("x-forwarded-for", "192.0.2.2");
  assert.equal((await previewRejection(spoofed))?.status, 429);
  assert.equal((await previewRejection(headers()))?.status, 401);
  assert.equal(await previewRejection(headers(correct, "192.0.2.2")), undefined);
});

test("visitors use only hashed Vercel addresses, and a new module sees the lockout", async (t) => {
  const { attempts, previews } = mockPreviewFetch(t);
  await rejectWrongAttempts("192.0.2.1, 198.51.100.1");
  const fresh = await import(new URL("../lib/preview.ts?second-instance", import.meta.url).href) as typeof import("../lib/preview.ts");
  assert.equal((await fresh.previewRejection(headers(correct, "192.0.2.1, 198.51.100.2")))?.status, 429);
  assert.equal(await fresh.previewRejection(headers(correct, "192.0.2.2, 198.51.100.1")), undefined);
  assert.deepEqual([...attempts.keys()], [`student:preview-failures:${createHash("sha256").update("192.0.2.1").digest("hex")}`]);
  for (const { arguments: [, init] } of previews.mock.calls) {
    assert.doesNotMatch(String(init?.body), /192\.0\.2\.|198\.51\.100\./);
  }
});

test("a successful check leaves earlier failures in the current window", async (t) => {
  mockPreviewFetch(t);
  const address = "192.0.2.1";
  await rejectWrongAttempts(address, 9);
  assert.equal(await previewRejection(headers(correct, address)), undefined);
  await rejectWrongAttempts(address, 1);
  assert.equal((await previewRejection(headers(correct, address)))?.status, 429);
});

test("many addresses leave existing lockouts intact and each has a fixed expiry", async (t) => {
  const { attempts } = mockPreviewFetch(t);
  const firstAddress = "192.0.2.1";
  await rejectWrongAttempts(firstAddress);
  t.mock.timers.tick(1000);
  for (let i = 1; i <= 1024; i++) await rejectWrongAttempts(`2001:db8::${i.toString(16)}`, 1);
  assert.equal((await previewRejection(headers(correct, firstAddress)))?.status, 429);
  assert.equal(await previewRejection(headers(correct, "2001:db8::1")), undefined);
  assert.equal(await previewRejection(headers(correct)), undefined);
  assert.equal(attempts.size, 1025);
  assert.equal(attempts.values().next().value?.expiresAt, windowMs);
  t.mock.timers.tick(windowMs - 1000);
  assert.equal(await previewRejection(headers(correct, firstAddress)), undefined);
});

test("concurrent failures cannot exceed the ten-attempt window", async (t) => {
  const { attempts } = mockPreviewFetch(t);
  const responses = await Promise.all(Array.from({ length: 20 }, () => previewRejection(headers(wrong))));
  assert.equal(responses.filter((response) => response?.status === 401).length, 10);
  assert.equal(responses.filter((response) => response?.status === 429).length, 10);
  assert.deepEqual([...attempts.values()], [{ failures: 10, expiresAt: windowMs }]);
});

test("missing, failed or malformed store replies refuse students but admit the owner", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const { previews } = mockPreviewFetch(t);
  const failures = [
    () => { throw new Error("private store error"); },
    () => new Response("private store error", { status: 500 }),
    () => new Response("private store error"),
    () => Response.json([{ error: "private store error" }]),
    () => Response.json([{ result: -1 }]),
    () => Response.json([{ result: "0" }]),
  ];
  async function checkOutage() {
    const studentResponse = await previewRejection(headers(student));
    const wrongResponse = await previewRejection(headers(wrong));
    assert.equal(studentResponse?.status, 503);
    assert.equal(wrongResponse?.status, 503);
    assert.equal(await studentResponse?.text(), await wrongResponse?.text());
    assert.equal(await previewRejection(headers(correct)), undefined);
  }
  for (const failure of failures) {
    previews.mock.mockImplementation(async () => failure());
    await checkOutage();
  }
  delete process.env.KV_REST_API_URL;
  await checkOutage();
  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args),
    Array.from({ length: (failures.length + 1) * 3 }, () => ['{"reason":"preview_store_unavailable"}']));
});

test("the preview store deadline covers reading the body and refuses student sign-in", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const deadline = new AbortController();
  const timeout = t.mock.method(AbortSignal, "timeout", () => deadline.signal);
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const response = Response.json([{ result: 0 }]);
    t.mock.method(response, "json", async () => {
      deadline.abort();
      assert.equal(init?.signal?.aborted, true);
      return [{ result: 0 }];
    });
    return response;
  });
  assert.equal((await previewRejection(headers(student)))?.status, 503);
  assert.deepEqual(timeout.mock.calls.map(({ arguments: args }) => args), [[5000]]);
  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args), [['{"reason":"preview_store_unavailable"}']]);
});
