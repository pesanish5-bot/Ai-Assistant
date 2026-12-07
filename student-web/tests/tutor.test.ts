import assert from "node:assert/strict";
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

function request(messages: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { authorization, "content-type": "application/json", ...headers },
    body: JSON.stringify({ messages }),
  });
}

test("the preview challenges unauthorized requests without calling Gemini", async (t) => {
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
});

test("TEACH Probability sends the tutor instructions, Maths pack and chat history", async (t) => {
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
});

test("the route bounds the body even without a content-length header", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response());
  const oversized = request([{ ...lesson, text: "x".repeat(4 * 1024 * 1024) }]);
  assert.equal(oversized.headers.get("content-length"), null);
  assert.equal((await POST(oversized)).status, 413);
  assert.equal(fetch.mock.callCount(), 0);
});

test("missing Gemini configuration and upstream errors return safe messages", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(fixtureKey, { status: 403 }));
  delete process.env.GEMINI_API_KEY;
  assert.equal((await POST(request([lesson]))).status, 503);
  assert.equal(fetch.mock.callCount(), 0);
  process.env.GEMINI_API_KEY = fixtureKey;
  const response = await POST(request([lesson]));
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), new RegExp(fixtureKey));
  assert.equal(fetch.mock.callCount(), 1);
});
