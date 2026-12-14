import assert from "node:assert/strict";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { POST } from "../app/api/chat/route.ts";

const previewPassword = "sample-preview-password";
const fixtureKey = "sample-gemini-credential";
const authorization = `Basic ${Buffer.from(`owner:${previewPassword}`).toString("base64")}`;
const lesson = { role: "user", text: "TEACH Probability" };
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP9sAAAAASUVORK5CYII=";

beforeEach(() => {
  process.env.STUDENT_PREVIEW_PASSWORD = previewPassword;
  process.env.GEMINI_API_KEY = fixtureKey;
  delete process.env.GEMINI_MODEL;
});

function request(messages: unknown, headers: Record<string, string> = {}, signal?: AbortSignal) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { authorization, "content-type": "application/json", ...headers },
    body: JSON.stringify({ messages }),
    signal,
  });
}

test("the preview challenges unauthorized requests without calling Gemini", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response());
  for (const auth of ["", "Basic bm90LXRoZS1vd25lcg==", "Bearer foo"]) {
    const response = await POST(request([lesson], { authorization: auth }));
    assert.equal(response.status, 401);
    assert.match(response.headers.get("www-authenticate") ?? "", /^Basic /);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  delete process.env.STUDENT_PREVIEW_PASSWORD;
  assert.equal((await POST(request([lesson]))).status, 503);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(log.mock.callCount(), 0);
});

test("TEACH Probability sends the tutor instructions, Maths pack and chat history", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const reply = "Use $P(E)=\\frac{1}{2}$.";
  const fetch = t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(input, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent");
    assert.equal(new Headers(init?.headers).get("x-goog-api-key"), fixtureKey);
    const body = JSON.parse(String(init?.body));
    assert.match(body.systemInstruction.parts[0].text, /Bakshi Student Mode — tutor instructions/);
    assert.match(body.systemInstruction.parts[1].text, /Ready lesson: Probability/);
    assert.match(body.systemInstruction.parts[2].text, /Start requested lessons directly/);
    assert.deepEqual(body.contents, [
      { role: "user", parts: [{ text: lesson.text }] },
      { role: "model", parts: [{ text: "Let's flip a coin." }] },
      { role: "user", parts: [{ text: "What is the chance of heads?" }] },
    ]);
    return Response.json({ candidates: [{ content: { parts: [{ thought: true, text: "Internal" }, { text: reply }] } }] });
  });
  const response = await POST(request([
    lesson,
    { role: "assistant", text: "Let's flip a coin." },
    { role: "user", text: "What is the chance of heads?" },
  ]));
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-goog-api-key"), null);
  assert.deepEqual(await response.json(), { reply });
  assert.equal(log.mock.callCount(), 0);
});

test("CHECK ANSWER forwards a valid photo in the user's turn", async (t) => {
  const photo = { mimeType: "image/png", data: png };
  const fetch = t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    assert.deepEqual(JSON.parse(String(init?.body)).contents, [
      { role: "user", parts: [{ text: "CHECK ANSWER" }, { inlineData: photo }] },
    ]);
    return Response.json({ candidates: [{ content: { parts: [{ text: "Here is your feedback." }] } }] });
  });
  const response = await POST(request([{ role: "user", text: "CHECK ANSWER", photo }]));
  assert.equal(response.status, 200);
  assert.equal(fetch.mock.callCount(), 1);
});

test("invalid turns, photo types, request types and cross-origin requests stop before Gemini", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response());
  const photo = { mimeType: "image/png", data: png };
  for (const messages of [
    [],
    [lesson, lesson],
    [{ ...lesson, role: "system" }],
    [{ ...lesson, photo }],
    [{ ...lesson, text: "CHECK ANSWER", photo: { ...photo, mimeType: "image/jpeg" } }],
    [{ ...lesson, text: "CHECK ANSWER", photo: { ...photo, data: "not base64" } }],
  ]) {
    assert.equal((await POST(request(messages))).status, 400);
  }
  assert.equal((await POST(request([lesson], { "content-type": "text/plain" }))).status, 415);
  assert.equal((await POST(request([lesson], { "sec-fetch-site": "cross-site" }))).status, 403);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(log.mock.callCount(), 0);
});

test("the route bounds the body even without a content-length header", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response());
  const oversized = request([{ ...lesson, text: "x".repeat(4 * 1024 * 1024) }]);
  assert.equal(oversized.headers.get("content-length"), null);
  assert.equal((await POST(oversized)).status, 413);
  assert.equal(fetch.mock.callCount(), 0);
});

const genericTutorError = { error: "The tutor could not reply. Try sending your message again." };

test("missing provider configuration logs not_configured", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response());
  delete process.env.GEMINI_API_KEY;
  const response = await POST(request([lesson]));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "The tutor is unavailable until the owner configures Gemini." });
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"not_configured"}'],
  ]);
});

test("unreadable prompt files log prompt_files", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response());
  const invalidCwd = path.join(process.cwd(), "tests", "tutor.test.ts", "fixtures");
  t.mock.method(process, "cwd", () => invalidCwd);
  const response = await POST(request([lesson]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"prompt_files"}'],
  ]);
});

test("an unsuccessful provider response logs provider_http and its status", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(fixtureKey, { status: 403 }));
  const response = await POST(request([lesson]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"provider_http","providerStatus":403}'],
  ]);
});

test("a provider connection failure logs provider_http without a status", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async () => {
    throw new TypeError("Sample private transport error");
  });
  const response = await POST(request([lesson]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"provider_http"}'],
  ]);
});

test("an expired provider deadline logs timeout", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const deadline = new AbortController();
  const timeout = t.mock.method(AbortSignal, "timeout", () => deadline.signal);
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    deadline.abort(new DOMException("Sample provider timeout", "TimeoutError"));
    init?.signal?.throwIfAborted();
    return new Response();
  });
  const response = await POST(request([lesson]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  assert.deepEqual(timeout.mock.calls.map((call) => call.arguments), [[45_000]]);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"timeout"}'],
  ]);
});

test("a deadline during the response body logs timeout with the known status", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const deadline = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => deadline.signal);
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const response = new Response();
    t.mock.method(response, "json", async () => {
      deadline.abort(new DOMException("Sample provider timeout", "TimeoutError"));
      init?.signal?.throwIfAborted();
    });
    return response;
  });
  const response = await POST(request([lesson]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"timeout","providerStatus":200}'],
  ]);
});

test("invalid provider JSON logs bad_reply and its status", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async () => new Response("Sample provider reply that is not JSON"));
  const response = await POST(request([lesson]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"bad_reply","providerStatus":200}'],
  ]);
});

test("a reply without visible text logs empty_reply and its status", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async () => Response.json({
    candidates: [{ content: { parts: [{ thought: true, text: "Sample hidden text" }, { text: "  " }] } }],
  }));
  const response = await POST(request([lesson]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "The tutor did not return a reply. Try rephrasing your message." });
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"empty_reply","providerStatus":200}'],
  ]);
});

test("closing the page aborts the provider request without an error log", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const client = new AbortController();
  const fetch = t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    client.abort();
    init?.signal?.throwIfAborted();
    return new Response();
  });
  const response = await POST(request([lesson], {}, client.signal));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(log.mock.callCount(), 0);
});

test("the log omits student text, photo, key, headers and the provider reply", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const text = "CHECK ANSWER sample private student work";
  const photo = { mimeType: "image/png", data: png };
  const providerReply = `Sample provider response echo: ${text} ${png} ${fixtureKey} ${authorization}`;
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(providerReply));
  const response = await POST(request([{ role: "user", text, photo }]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  const [{ arguments: [, init] }] = fetch.mock.calls;
  assert.ok(String(init?.body).includes(text));
  assert.ok(String(init?.body).includes(png));
  assert.equal(new Headers(init?.headers).get("x-goog-api-key"), fixtureKey);
  const calls = log.mock.calls.map((call) => call.arguments);
  assert.deepEqual(calls, [
    ['{"route":"/api/chat","reason":"bad_reply","providerStatus":200}'],
  ]);
  const output = JSON.stringify(calls);
  for (const privateValue of [text, png, fixtureKey, authorization, "Sample provider response echo"]) {
    assert.ok(!output.includes(privateValue), "a private fixture appeared in the log");
  }
});
