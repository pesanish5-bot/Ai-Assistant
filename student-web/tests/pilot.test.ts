import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { POST } from "../app/api/chat/route.ts";
import { previewIdentity, previewRejection } from "../lib/preview.ts";
import { mockPreviewFetch } from "./preview-store.ts";

const ownerPassword = "pilot-test-owner-password";
const studentCode = "SampleCode123";
const otherCode = "SampleCode456";
const storeToken = "pilot-test-store-token";
const storeUrl = "https://fake-store.example/pipeline";
const tutorUrl = "https://api.anthropic.com/v1/messages";
const studentText = "A private test maths question";
const takingBreak = "Bakshi is taking a break. Please try again later.";
const storeErrorLog = JSON.stringify({ route: "/api/chat", reason: "pilot_store_unavailable" });

beforeEach(() => {
  process.env.STUDENT_PREVIEW_PASSWORD = ownerPassword;
  process.env.STUDENT_CODES = `s1:${studentCode},s12:${otherCode}`;
  process.env.KV_REST_API_URL = "https://fake-store.example/";
  process.env.KV_REST_API_TOKEN = storeToken;
  process.env.ANTHROPIC_API_KEY = "pilot-test-tutor-key";
  delete process.env.STUDENT_DAILY_LIMIT;
  delete process.env.STUDENT_MODEL;
});

function headers(id: string, code: string, address = "192.0.2.1") {
  return new Headers({
    authorization: `Basic ${Buffer.from(`${id}:${code}`).toString("base64")}`,
    "content-type": "application/json",
    "x-vercel-forwarded-for": address,
  });
}

function post(id = "s1", code = studentCode, messages: unknown = [{ role: "user", text: studentText }]) {
  return POST(new Request("http://localhost/api/chat", {
    method: "POST",
    headers: headers(id, code),
    body: JSON.stringify({ messages }),
  }));
}

function tutorReply() {
  return Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: "Sample tutor reply" }] });
}

function mockPilot(t: TestContext) {
  const access = new Map([
    ["student:consent:s1", "2026-12-28"],
    ["student:consent:s12", "2026-12-28"],
  ]);
  const counts = new Map<string, number>();
  const tutor = t.mock.fn(tutorReply);
  t.mock.method(console, "info", () => {});
  const { fetch } = mockPreviewFetch(t, async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input === tutorUrl) return tutor();
    assert.equal(input, storeUrl);
    const [[, ...accessKeys], [, countKey]] = JSON.parse(String(init?.body)) as string[][];
    const count = (counts.get(countKey) ?? 0) + 1;
    counts.set(countKey, count);
    return Response.json([
      { result: accessKeys.map((key) => access.get(key) ?? null) },
      { result: count },
      { result: 1 },
    ]);
  });
  return { access, counts, fetch, tutor };
}

async function assertError(response: Response, status: number, error: string) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { error });
}

test("student codes share the preview challenge and lockout, and both identities can be read after approval", async (t) => {
  mockPreviewFetch(t);
  const wrong = headers("s1", otherCode, "192.0.2.50");
  const student = headers("s1", studentCode, "192.0.2.50");
  const owner = headers("owner", ownerPassword);
  for (const [requestHeaders, id] of [[student, "s1"], [owner, "owner"]] as const) {
    assert.equal(await previewRejection(requestHeaders), undefined);
    assert.equal(previewIdentity(requestHeaders), id);
  }
  for (let attempt = 0; attempt < 10; attempt++) {
    const response = await previewRejection(wrong);
    assert.equal(response?.status, 401);
    assert.match(response?.headers.get("www-authenticate") ?? "", /^Basic /);
  }
  assert.equal((await previewRejection(student))?.status, 429);
  assert.equal((await previewRejection(headers("owner", ownerPassword, "192.0.2.50")))?.status, 429);
});

test("one malformed or repeated entry disables all student codes while the owner still works", async (t) => {
  mockPreviewFetch(t);
  for (const entry of [`sam:${otherCode}`, `s123:${otherCode}`, "s2:short", `s2:${otherCode}!`,
    `s2:${otherCode}\n`, `s1:${otherCode}`, ""]) {
    process.env.STUDENT_CODES = `s1:${studentCode},${entry}`;
    assert.equal((await previewRejection(headers("s1", studentCode, "192.0.2.51")))?.status, 401);
    assert.equal(await previewRejection(headers("owner", ownerPassword, "192.0.2.51")), undefined);
  }
});

test("student codes cannot be used while the owner password is unset", async () => {
  delete process.env.STUDENT_PREVIEW_PASSWORD;
  const response = await previewRejection(headers("s1", studentCode));
  assert.equal(response?.status, 503);
  assert.equal(response?.headers.get("www-authenticate"), null);
});

test("the route uses one timed allowance pipeline per accepted message and changes date at India midnight", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-27T18:29:59.999Z") });
  const timeout = t.mock.method(AbortSignal, "timeout");
  const { fetch } = mockPilot(t);
  assert.equal((await post()).status, 200);
  t.mock.timers.tick(1);
  assert.equal((await post()).status, 200);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [input] }) => input), [storeUrl, tutorUrl, storeUrl, tutorUrl]);
  assert.equal(timeout.mock.calls.filter(({ arguments: [ms] }) => ms === 5_000).length, 4);
  for (const [index, date] of [[0, "2026-12-27"], [2, "2026-12-28"]] as const) {
    const [, init] = fetch.mock.calls[index].arguments;
    const key = `student:count:${date}:s1`;
    assert.equal(init?.method, "POST");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    assert.deepEqual(Object.fromEntries(new Headers(init?.headers)), {
      authorization: `Bearer ${storeToken}`,
      "content-type": "application/json",
    });
    assert.deepEqual(JSON.parse(String(init?.body)), [
      ["MGET", "student:off", "student:off:s1", "student:consent:s1"],
      ["INCR", key], ["EXPIRE", key, "172800"],
    ]);
  }
});

test("student chat requires consent for its own ID on each request", async (t) => {
  const { access, fetch, tutor } = mockPilot(t);
  const key = "student:consent:s1";
  const needsConsent = "Your parent or guardian needs to sign the consent note first.";
  access.delete(key);
  await assertError(await post(), 403, needsConsent);
  access.set(key, " ");
  await assertError(await post(), 403, needsConsent);
  assert.equal(tutor.mock.callCount(), 0);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [input] }) => input), [storeUrl, storeUrl]);

  access.set(key, "2026-12-28");
  assert.equal((await post()).status, 200);
  access.delete(key);
  await assertError(await post(), 403, needsConsent);
  assert.equal(tutor.mock.callCount(), 1);
});

test("one code can be switched off, and the global switch takes precedence for all students", async (t) => {
  const { access, tutor } = mockPilot(t);
  access.delete("student:consent:s1");
  access.set("student:off:s1", "");
  await assertError(await post(), 403, "This code is switched off. Ask the person who gave it to you.");
  assert.equal((await post("s12", otherCode)).status, 200);
  access.set("student:off", "0");
  await assertError(await post(), 503, takingBreak);
  await assertError(await post("s12", otherCode), 503, takingBreak);
  assert.equal(tutor.mock.callCount(), 1);
});

test("the default allowance admits message 30 and blocks message 31, counting tutor failures", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-27T18:30:00Z") });
  t.mock.method(console, "error", () => {});
  const { counts, tutor } = mockPilot(t);
  tutor.mock.mockImplementationOnce(() => new Response(null, { status: 500 }));
  assert.equal((await post()).status, 502);
  for (let message = 2; message <= 30; message++) assert.equal((await post()).status, 200);
  await assertError(await post(), 429, "You've used today's messages. Come back tomorrow!");
  assert.equal(tutor.mock.callCount(), 30);
  assert.deepEqual([...counts.values()], [31]);
});

test("the configurable allowance supports both ends of the range", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-27T18:30:00Z") });
  const { counts, tutor } = mockPilot(t);
  const countKey = "student:count:2026-12-28:s1";
  for (const limit of [1, 200]) {
    process.env.STUDENT_DAILY_LIMIT = String(limit);
    counts.set(countKey, limit - 1);
    assert.equal((await post()).status, 200);
    await assertError(await post(), 429, "You've used today's messages. Come back tomorrow!");
  }
  assert.equal(tutor.mock.callCount(), 2);
});

test("wrong codes, invalid messages and missing tutor configuration reach neither pilot storage nor the tutor", async (t) => {
  const { fetch } = mockPilot(t);
  t.mock.method(console, "error", () => {});
  assert.equal((await post("s1", otherCode)).status, 401);
  assert.equal((await post("s1", studentCode, [])).status, 400);
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal((await post()).status, 503);
  assert.equal(fetch.mock.callCount(), 0);
});

test("the owner skips the pilot allowance when consent is absent, students are switched off, or settings are missing", async (t) => {
  const { access, fetch } = mockPilot(t);
  access.clear();
  access.set("student:off", "1");
  assert.equal((await post("owner", ownerPassword)).status, 200);
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  process.env.STUDENT_DAILY_LIMIT = "invalid";
  assert.equal((await post("owner", ownerPassword)).status, 200);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [input] }) => input), [tutorUrl, tutorUrl]);
});

test("missing store settings and invalid limits fail closed before pilot storage or tutor fetch", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const { fetch } = mockPilot(t);
  const storeSettings = ["KV_REST_API_URL", "KV_REST_API_TOKEN"] as const;
  for (const setting of storeSettings) {
    const configured = process.env[setting];
    assert.ok(configured);
    delete process.env[setting];
    await assertError(await post(), 503, takingBreak);
    process.env[setting] = configured;
  }
  const invalidLimits = ["0", "201", "", "2.5", "1e2", "words"];
  for (const limit of invalidLimits) {
    process.env.STUDENT_DAILY_LIMIT = limit;
    await assertError(await post(), 503, takingBreak);
  }
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args), [
    ...Array.from({ length: storeSettings.length }, () => ['{"reason":"preview_store_unavailable"}']),
    ...Array.from({ length: invalidLimits.length }, () => [storeErrorLog]),
  ]);
});

const privateStoreError = `Store echoed s1 ${studentCode} ${storeToken} ${studentText}`;
const access = { result: [null, null, "2026-12-28"] };
const increment = { result: 1 };
const expire = { result: 1 };
const redisError = { error: privateStoreError };

const storeFailures: Record<string, () => Response> = {
  "network error": () => { throw new Error(privateStoreError); },
  "non-success HTTP response": () => new Response(privateStoreError, { status: 401 }),
  "invalid JSON": () => new Response(privateStoreError),
  "non-array reply": () => Response.json({ result: privateStoreError }),
  "incomplete reply": () => Response.json([access, increment]),
  "access read command error": () => Response.json([redisError, increment, expire]),
  "increment command error": () => Response.json([access, redisError, expire]),
  "expiry command error": () => Response.json([access, increment, redisError]),
  "invalid switch result": () => Response.json([{ result: [null, 0, "2026-12-28"] }, increment, expire]),
  "incomplete access result": () => Response.json([{ result: [null, null] }, increment, expire]),
  "invalid consent result": () => Response.json([{ result: [null, null, true] }, increment, expire]),
  "invalid increment result": () => Response.json([access, { result: "1" }, expire]),
  "invalid expiry result": () => Response.json([access, increment, { result: 0 }]),
};

for (const [failure, storeReply] of Object.entries(storeFailures)) {
  test(`${failure} fails closed and logs only the fixed reason`, async (t) => {
    const log = t.mock.method(console, "error", () => {});
    const { fetch } = mockPreviewFetch(t, async () => storeReply());
    await assertError(await post(), 503, takingBreak);
    assert.deepEqual(fetch.mock.calls.map(({ arguments: [input] }) => input), [storeUrl]);
    assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args), [[storeErrorLog]]);
  });
}

test("the five second timeout covers the response body and fails closed", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const deadline = new AbortController();
  const timeout = t.mock.method(AbortSignal, "timeout", () => deadline.signal);
  const { fetch } = mockPreviewFetch(t, async (_input: RequestInfo | URL, init?: RequestInit) => {
    const response = new Response();
    t.mock.method(response, "json", async () => {
      deadline.abort(new DOMException(privateStoreError, "TimeoutError"));
      init?.signal?.throwIfAborted();
      return [access, increment, expire];
    });
    return response;
  });
  await assertError(await post(), 503, takingBreak);
  assert.deepEqual(timeout.mock.calls.map(({ arguments: args }) => args), [[5_000], [5_000]]);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [input] }) => input), [storeUrl]);
  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args), [[storeErrorLog]]);
});
