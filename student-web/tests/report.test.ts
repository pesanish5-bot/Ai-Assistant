import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { POST } from "../app/api/report/route.ts";
import { MAX_REPLY_LENGTH } from "../lib/chat.ts";
import { mockPreviewFetch } from "./preview-store.ts";

const storeUrl = "https://example.invalid/";
const accessUrl = storeUrl + "pipeline";
const storeToken = "sample-store-credential";
const studentCode = "SampleCode123456";
const report = { kind: "report", choice: "Upsetting reply", reply: "Sample tutor reply" };
const feedback = { kind: "feedback", choice: "Helpful", comment: "Sample feedback comment" };
const sendError = { error: "Sorry, that didn't send. Please try again later." };
const takingBreak = { error: "Bakshi is taking a break. Please try again later." };

function allowedAccess() {
  return Response.json([{ result: [null, null, "2026-12-15"] }]);
}

beforeEach(() => {
  process.env.KV_REST_API_URL = storeUrl;
  process.env.KV_REST_API_TOKEN = storeToken;
  process.env.STUDENT_PREVIEW_PASSWORD = "sample-preview-password";
  process.env.STUDENT_CODES = `s1:${studentCode},s2:AnotherCode123456`;
  delete process.env.STUDENT_DAILY_LIMIT;
});

function post(body: unknown, id = "s1", code = studentCode, headers?: Record<string, string>, signal?: AbortSignal) {
  return POST(new Request("http://localhost/api/report", {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${id}:${code}`).toString("base64")}`,
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
    signal,
  }));
}

function mockStore(t: TestContext) {
  const counters = new Map<string, number>();
  const records = new Map<string, unknown>();
  const access = new Map([
    ["student:consent:s1", "2026-12-15"],
    ["student:consent:s2", "2026-12-15"],
  ]);
  const { fetch } = mockPreviewFetch(t, async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(init?.method, "POST");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("authorization"), `Bearer ${storeToken}`);
    const body = JSON.parse(String(init?.body));
    if (input === accessUrl) {
      const [[command, globalKey, studentKey, consentKey, ...extra], ...otherCommands] = body;
      assert.equal(command, "MGET");
      assert.equal(globalKey, "student:off");
      assert.match(studentKey, /^student:off:s[12]$/);
      assert.equal(consentKey, studentKey.replace("student:off:", "student:consent:"));
      assert.deepEqual(extra, []);
      assert.deepEqual(otherCommands, []);
      return Response.json([{ result: [globalKey, studentKey, consentKey].map((key) => access.get(key) ?? null) }]);
    }
    assert.equal(input, storeUrl);
    const [command, script, keyCount, countKey, reportKey, json, ...extra] = body;
    assert.equal(command, "EVAL");
    assert.equal(keyCount, "2");
    assert.match(script, /count >= 20 then return "limit"/);
    assert.match(script, /redis\.call\("SET", KEYS\[2\], ARGV\[1\], "EX", 2592000\)/);
    assert.match(reportKey, /^report:[\da-f-]{36}$/);
    assert.deepEqual(extra, []);
    const count = counters.get(countKey) ?? 0;
    if (count >= 20) return Response.json({ result: "limit" });
    counters.set(countKey, count + 1);
    records.set(reportKey, JSON.parse(json));
    return Response.json({ result: "OK" });
  });
  return { access, counters, records, fetch };
}

test("the report route challenges unauthenticated requests and blocks cross-origin requests", async (t) => {
  const { fetch } = mockPreviewFetch(t, async () => new Response());
  for (const headers of [new Headers(), new Headers({ authorization: "Basic czE6d3Jvbmc=" })]) {
    const response = await POST(new Request("http://localhost/api/report", { method: "POST", headers }));
    assert.equal(response.status, 401);
    assert.match(response.headers.get("www-authenticate") ?? "", /^Basic /);
  }
  assert.equal((await post(report, "s1", studentCode, { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal(fetch.mock.callCount(), 0);
});

test("reports and feedback store only the allowed fields for 30 days", async (t) => {
  const now = new Date("2026-12-15T18:29:59.999Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const { records, counters, fetch } = mockStore(t);
  // The report allowance is independent of the daily chat allowance.
  process.env.STUDENT_DAILY_LIMIT = "invalid";
  for (const submission of [report, feedback, { kind: "feedback", choice: "Not helpful" }]) {
    const response = await post(submission);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { ok: true });
  }
  const common = { studentId: "s1", date: now.toISOString() };
  assert.deepEqual([...records.values()], [
    { ...common, ...report, comment: null },
    { ...common, ...feedback, reply: null },
    { ...common, kind: "feedback", choice: "Not helpful", reply: null, comment: null },
  ]);
  assert.deepEqual([...counters], [["student:report-count:2026-12-15:s1", 3]]);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [input] }) => input),
    [accessUrl, storeUrl, accessUrl, storeUrl, accessUrl, storeUrl]);
});

test("reports and feedback recheck consent and both switches before writing", async (t) => {
  const { access, counters, records, fetch } = mockStore(t);
  // First let a student submit successfully, then change the access markers.
  assert.equal((await post(report)).status, 200);
  assert.equal((await post(feedback)).status, 200);
  const originalCounters = [...counters];

  async function assertRefused(status: number, error: { error: string }) {
    const previousCalls = fetch.mock.callCount();
    for (const submission of [report, feedback]) {
      const response = await post(submission);
      assert.equal(response.status, status);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), error);
    }
    assert.deepEqual(fetch.mock.calls.slice(previousCalls).map(({ arguments: [input] }) => input),
      [accessUrl, accessUrl]);
    assert.equal(records.size, 2);
    assert.deepEqual([...counters], originalCounters);
  }

  const needsConsent = { error: "Your parent or guardian needs to sign the consent note first." };
  access.delete("student:consent:s1");
  await assertRefused(403, needsConsent);
  access.set("student:consent:s1", " ");
  await assertRefused(403, needsConsent);
  access.set("student:consent:s1", "2026-12-15");
  access.set("student:off:s1", "");
  await assertRefused(403, { error: "This code is switched off. Ask the person who gave it to you." });
  access.delete("student:off:s1");
  access.set("student:off", "0");
  await assertRefused(503, takingBreak);
  access.set("student:off:s1", "1");
  await assertRefused(503, takingBreak);
});

test("the owner can submit reports and feedback while students are switched off", async (t) => {
  const { access, records, fetch } = mockStore(t);
  access.clear();
  access.set("student:off", "1");
  access.set("student:off:owner", "1");
  for (const submission of [report, feedback]) {
    const response = await post(submission, "owner", "sample-preview-password");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
  }
  assert.equal(records.size, 2);
  assert.deepEqual(fetch.mock.calls.map(({ arguments: [input] }) => input), [storeUrl, storeUrl]);
});

test("pilot access read failures refuse both forms before any write", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const failures = [
    () => { throw new Error("Sample store error"); },
    () => new Response(null, { status: 503 }),
    () => new Response("invalid JSON"),
    () => Response.json({ result: [null, null, "2026-12-15"] }),
    () => Response.json([{ error: "Sample store error" }]),
    () => Response.json([{ result: [null, null] }]),
    () => Response.json([{ result: [null, null, true] }]),
  ];
  for (const failure of failures) {
    const { fetch } = mockPreviewFetch(t, async (input) => {
      assert.equal(input, accessUrl);
      return failure();
    });
    for (const submission of [report, feedback]) {
      const response = await post(submission);
      assert.equal(response.status, 503);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), takingBreak);
    }
    assert.deepEqual(fetch.mock.calls.map(({ arguments: [input] }) => input), [accessUrl, accessUrl]);
  }
  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args),
    Array.from({ length: failures.length * 2 }, () => ['{"route":"/api/report","reason":"pilot_store_unavailable"}']));
});

test("student messages, photos, supplied identities and invalid choices never reach storage", async (t) => {
  const { fetch } = mockPreviewFetch(t, async () => new Response());
  for (const payload of [
    { ...report, message: "Sample private student message" },
    { ...report, photo: "Sample private photo" },
    { ...report, studentId: "s2" },
    { ...report, reply: "" },
    { ...report, reply: "a".repeat(MAX_REPLY_LENGTH + 1) },
    { ...feedback, reply: report.reply },
    { ...feedback, choice: "Wrong answer" },
    { ...feedback, comment: "a".repeat(301) },
  ]) {
    const response = await post(payload);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), sendError);
  }
  const oversized = await post({ ...report, reply: "a".repeat(104 * 1024) });
  assert.equal(oversized.status, 413);
  assert.deepEqual(await oversized.json(), sendError);
  assert.equal(fetch.mock.callCount(), 0);
});

test("reports and feedback share 20 submissions per ID until midnight in India", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-15T18:29:59.999Z") });
  const { records } = mockStore(t);
  const responses = await Promise.all(Array.from({ length: 21 }, (_, i) => post(i % 2 ? feedback : report)));
  assert.equal(responses.filter(({ status }) => status === 200).length, 20);
  const denied = responses.filter(({ status }) => status === 429);
  assert.equal(denied.length, 1);
  assert.deepEqual(await denied[0].json(), sendError);
  assert.equal(records.size, 20);
  assert.equal((await post(report, "s2", "AnotherCode123456")).status, 200);
  t.mock.timers.tick(1);
  assert.equal((await post(feedback)).status, 200);
  assert.equal(records.size, 22);
});

test("store failures fail closed and log only a fixed reason", async (t) => {
  const privateText = [studentCode, storeToken, report.reply, feedback.comment].join(" ");
  const log = t.mock.method(console, "error", () => {});
  const info = t.mock.method(console, "info", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  const otherLog = t.mock.method(console, "log", () => {});
  const failures = [
    () => { throw new Error(privateText); },
    () => new Response(privateText, { status: 503 }),
    () => new Response(privateText),
    () => Response.json({ result: "OK", error: privateText }),
    () => Response.json({ result: privateText }),
  ];
  const { fetch } = mockPreviewFetch(t, async (input) => input === accessUrl ? allowedAccess() : failures.shift()!());
  const count = failures.length;
  for (let i = 0; i < count; i++) {
    const response = await post(i % 2 ? feedback : report);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), sendError);
  }
  assert.equal(fetch.mock.callCount(), count * 2);
  delete process.env.KV_REST_API_URL;
  const response = await post(report);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "Bakshi is taking a break. Please try again later." });
  assert.equal(fetch.mock.callCount(), count * 2);
  assert.deepEqual(log.mock.calls.map(({ arguments: args }) => args), [
    ...Array.from({ length: count }, () => ['{"route":"/api/report","reason":"store_unavailable"}']),
    ['{"reason":"preview_store_unavailable"}'],
  ]);
  assert.equal(info.mock.callCount() + warn.mock.callCount() + otherLog.mock.callCount(), 0);
});

test("cancellation during the store reply fails closed", async (t) => {
  const controller = new AbortController();
  t.mock.method(console, "error", () => {});
  mockPreviewFetch(t, async (input: RequestInfo | URL, init?: RequestInit) => {
    if (input === accessUrl) return allowedAccess();
    const response = Response.json({ result: "OK" });
    t.mock.method(response, "json", async () => {
      controller.abort();
      assert.equal(init?.signal?.aborted, true);
      return { result: "OK" };
    });
    return response;
  });
  const response = await post(report, "s1", studentCode, {}, controller.signal);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), sendError);
});
