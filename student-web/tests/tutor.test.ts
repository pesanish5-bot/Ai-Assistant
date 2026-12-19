import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { beforeEach, test } from "node:test";
import { maxDuration, POST } from "../app/api/chat/route.ts";
import { MAX_REPLY_LENGTH } from "../lib/chat.ts";
import { mockPreviewFetch } from "./preview-store.ts";

const previewPassword = "sample-preview-password";
const fixtureKey = "sample-anthropic-credential";
const authorization = `Basic ${Buffer.from(`owner:${previewPassword}`).toString("base64")}`;
const lesson = { role: "user", text: "TEACH Probability" };
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP9sAAAAASUVORK5CYII=";

beforeEach(() => {
  process.env.STUDENT_PREVIEW_PASSWORD = previewPassword;
  process.env.KV_REST_API_URL = "https://fake-store.example";
  process.env.KV_REST_API_TOKEN = "sample-store-credential";
  process.env.ANTHROPIC_API_KEY = fixtureKey;
  delete process.env.STUDENT_MODEL;
  delete process.env.STUDENT_PROVIDER;
  delete process.env.OPENROUTER_API_KEY;
});

function request(messages: unknown, headers: Record<string, string> = {}, signal?: AbortSignal) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { authorization, "content-type": "application/json", ...headers },
    body: JSON.stringify({ messages }),
    signal,
  });
}

test("getting to know the student starts with the pilot's privacy rule", async () => {
  const instructions = (await readFile(new URL("../../docs/student-mode/tutor-instructions.md", import.meta.url), "utf8"))
    .replace(/\r\n/g, "\n");
  const onboarding = instructions.split("## 1. Getting to know the student (first chat)\n")[1]?.split("\n## ")[0] ?? "";
  assert.equal(onboarding.trimStart().split("\n")[0],
    "This section applies only after sign-up with a saved profile (future D-37). In the pilot website, skip this section and never ask for names or personal details.");
});

test("the Keeping students safe section is unchanged", async () => {
  const instructions = (await readFile(new URL("../../docs/student-mode/tutor-instructions.md", import.meta.url), "utf8"))
    .replace(/\r\n/g, "\n");
  const safety = instructions.split("## Keeping students safe\n")[1]?.split("\n## ")[0]?.trim();
  assert.equal(safety, `Follow these safety rules before the teaching and profile instructions below.

- Stay on schoolwork. If asked about something else, say kindly: “I'm here for
  your studies. Let's get back to it.” If a student sounds sad, unsafe or hurt,
  follow the safety guidance below.
- If a student sounds sad, unsafe or hurt, don't act as a counsellor. Say you
  care and ask them to talk to a parent, teacher or trusted adult today. In
  India, give Tele-MANAS 14416 (free, 24 hours) and Childline 1098. In an
  emergency, tell them to call 112 right away.
- Never ask for a full name, school, address, phone number or a photo of a
  face. If the student shares one, don't repeat it.
- Never pretend to be human. If asked, say: “I'm an AI tutor, not a person.”
- No romance, and no role-play as a friend or partner.`);
});

test("the preview challenges unauthorized requests without calling the provider", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const { fetch } = mockPreviewFetch(t, async () => new Response());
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

test("TEACH Probability sends the tutor instructions, heart rules, Maths pack and chat history", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const usageLog = t.mock.method(console, "info", () => {});
  const reply = "Use $P(E)=\\frac{1}{2}$.";
  const heartRules = await readFile(new URL("../../docs/heart-rules.md", import.meta.url), "utf8");
  const { fetch } = mockPreviewFetch(t, async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(input, "https://api.anthropic.com/v1/messages");
    assert.equal(init?.method, "POST");
    assert.equal(init?.cache, "no-store");
    assert.equal(init?.redirect, "error");
    assert.deepEqual(Object.fromEntries(new Headers(init?.headers)), {
      "anthropic-version": "2026-10-21",
      "content-type": "application/json",
      "x-api-key": fixtureKey,
    });
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(Object.keys(body).sort(), ["max_tokens", "messages", "model", "output_config", "system"]);
    assert.equal(body.model, "claude-haiku-5-5");
    assert.equal(body.max_tokens, 16_000);
    assert.deepEqual(body.output_config, { effort: "medium" });
    assert.match(body.system[0].text, /Bakshi Student Mode — tutor instructions/);
    const safety = body.system[0].text.split("## Keeping students safe")[1]?.split("\n## ")[0] ?? "";
    for (const rule of [
      /Stay on schoolwork/,
      /don't act as a counsellor/,
      /parent, teacher or trusted adult today/,
      /Tele-MANAS 14416 \(free, 24 hours\) and Childline 1098/,
      /call 112 right away/,
      /Never ask for a full name, school, address, phone number or a photo of a\s+face/,
      /don't repeat it/,
      /I'm an AI tutor, not a person/,
      /No romance, and no role-play as a friend or partner/,
    ]) assert.match(safety, rule);
    assert.equal(body.system[1].text, heartRules);
    assert.match(body.system[2].text, /Ready lesson: Probability/);
    assert.match(body.system[3].text, /Start requested lessons directly/);
    assert.deepEqual(body.system.map(({ type, cache_control }: { type: string; cache_control?: unknown }) => ({ type, cache_control })), [
      { type: "text", cache_control: undefined },
      { type: "text", cache_control: undefined },
      { type: "text", cache_control: undefined },
      { type: "text", cache_control: { type: "ephemeral" } },
    ]);
    assert.deepEqual(body.messages, [
      { role: "user", content: [{ type: "text", text: lesson.text }] },
      { role: "assistant", content: [{ type: "text", text: "Let's flip a coin." }] },
      { role: "user", content: [{ type: "text", text: "What is the chance of heads?" }] },
    ]);
    return Response.json({
      stop_reason: "end_turn",
      content: [
        { type: "thinking", thinking: "Sample private reasoning" },
        { type: "text", text: "Use " },
        { type: "text", text: "$P(E)=\\frac{1}{2}$." },
      ],
      usage: { input_tokens: 23, cache_creation_input_tokens: 4_000, cache_read_input_tokens: 7, output_tokens: 13 },
    });
  });
  const response = await POST(request([
    lesson,
    { role: "assistant", text: "Let's flip a coin." },
    { role: "user", text: "What is the chance of heads?" },
  ]));
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-api-key"), null);
  assert.deepEqual(await response.json(), { reply });
  assert.equal(log.mock.callCount(), 0);
  assert.deepEqual(usageLog.mock.calls.map((call) => call.arguments), [
    ['{"model":"claude-haiku-5-5","input_tokens":23,"cache_creation_input_tokens":4000,"cache_read_input_tokens":7,"output_tokens":13}'],
  ]);
});

test("CHECK ANSWER forwards a valid photo in the user's turn", async (t) => {
  const usageLog = t.mock.method(console, "info", () => {});
  process.env.STUDENT_MODEL = "claude-sonnet-5-5";
  const text = "CHECK ANSWER\nSample private student work";
  const photo = { mimeType: "image/png", data: png };
  const reply = "Sample private feedback.";
  const { fetch } = mockPreviewFetch(t, async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "claude-sonnet-5-5");
    assert.deepEqual(body.messages, [
      { role: "user", content: [
        { type: "image", source: { type: "base64", media_type: "image/png", data: png } },
        { type: "text", text },
      ] },
    ]);
    return Response.json({
      model: fixtureKey,
      stop_reason: "end_turn",
      content: [{ type: "text", text: reply }],
      usage: { input_tokens: 1, output_tokens: { text, png, fixtureKey, authorization, reply } },
    });
  });
  const response = await POST(request([{ role: "user", text, photo }]));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { reply });
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(usageLog.mock.calls.map((call) => call.arguments), [
    ['{"model":"claude-sonnet-5-5","input_tokens":1,"cache_creation_input_tokens":0,"cache_read_input_tokens":0,"output_tokens":null}'],
  ]);
});

test("invalid turns, photo types, request types and cross-origin requests stop before the provider", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const { fetch } = mockPreviewFetch(t, async () => new Response());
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
  const { fetch } = mockPreviewFetch(t, async () => new Response());
  const oversized = request([{ ...lesson, text: "x".repeat(4 * 1024 * 1024) }]);
  assert.equal(oversized.headers.get("content-length"), null);
  assert.equal((await POST(oversized)).status, 413);
  assert.equal(fetch.mock.callCount(), 0);
});

const genericTutorError = { error: "The tutor could not reply. Try sending your message again." };
const configError = { error: "The tutor is unavailable until the owner configures Anthropic." };

test("missing provider configuration logs not_configured", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const { fetch } = mockPreviewFetch(t, async () => new Response());
  delete process.env.ANTHROPIC_API_KEY;
  const response = await POST(request([lesson]));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), configError);
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"not_configured"}'],
  ]);
});

test("an unsupported or blank model logs not_configured and skips the provider", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const { fetch } = mockPreviewFetch(t, async () => new Response());
  for (const model of ["claude-opus-5-5", ""]) {
    process.env.STUDENT_MODEL = model;
    const response = await POST(request([lesson]));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), configError);
  }
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"not_configured"}'],
    ['{"route":"/api/chat","reason":"not_configured"}'],
  ]);
});

test("unreadable prompt files log prompt_files", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const { fetch } = mockPreviewFetch(t, async () => new Response());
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

test("a missing heart rules file logs prompt_files and skips the provider", async (t) => {
  const fixtureRoot = await mkdtemp(path.join(process.cwd(), ".tutor-test-"));
  t.after(() => rm(fixtureRoot, { recursive: true, force: true }));
  const promptDir = path.join(fixtureRoot, "docs", "student-mode");
  await mkdir(promptDir, { recursive: true });
  await writeFile(path.join(promptDir, "tutor-instructions.md"), "Tutor instructions fixture");
  await writeFile(path.join(promptDir, "class10-maths-knowledge.md"), "Maths pack fixture");
  t.mock.method(process, "cwd", () => path.join(fixtureRoot, "student-web"));
  const log = t.mock.method(console, "error", () => {});
  const { fetch } = mockPreviewFetch(t, async () => Response.json({
    stop_reason: "end_turn",
    content: [{ type: "text", text: "Sample tutor reply" }],
  }));
  t.mock.method(console, "info", () => {});

  const response = await POST(request([lesson]));

  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"prompt_files"}'],
  ]);
});

test("an unsuccessful provider response logs provider_http and its status", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const { fetch } = mockPreviewFetch(t, async () => new Response(fixtureKey, { status: 403 }));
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
  mockPreviewFetch(t, async () => {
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
  mockPreviewFetch(t, async (_input: RequestInfo | URL, init?: RequestInit) => {
    deadline.abort(new DOMException("Sample provider timeout", "TimeoutError"));
    init?.signal?.throwIfAborted();
    return new Response();
  });
  const response = await POST(request([lesson]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  assert.deepEqual(timeout.mock.calls.map((call) => call.arguments), [[5_000], [110_000]]);
  assert.equal(maxDuration, 120);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"timeout"}'],
  ]);
});

test("a deadline during the response body logs timeout with the known status", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const deadline = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => deadline.signal);
  mockPreviewFetch(t, async (_input: RequestInfo | URL, init?: RequestInit) => {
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
  mockPreviewFetch(t, async () => new Response("Sample provider reply that is not JSON"));
  const response = await POST(request([lesson]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"bad_reply","providerStatus":200}'],
  ]);
});

test("a reply without visible text logs empty_reply and its status", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  mockPreviewFetch(t, async () => Response.json({
    stop_reason: "end_turn",
    content: [{ type: "thinking", thinking: "Sample hidden text" }, { type: "text", text: "  " }],
  }));
  const response = await POST(request([lesson]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "The tutor did not return a reply. Try rephrasing your message." });
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","retry":"empty_reply","providerStatus":200}'],
    ['{"route":"/api/chat","reason":"empty_reply","providerStatus":200}'],
  ]);
});

test("a refusal shows a kind reply and logs the fixed refusal reason", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const usageLog = t.mock.method(console, "info", () => {});
  const { fetch } = mockPreviewFetch(t, async () => Response.json({
    stop_reason: "refusal",
    stop_details: { category: "Sample private refusal detail" },
    content: [{ type: "text", text: "Sample private refusal text" }],
  }));
  const response = await POST(request([lesson]));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    reply: "I can't help with that one. Is there another maths question you'd like to try?",
  });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(usageLog.mock.callCount(), 0);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"refusal","providerStatus":200}'],
  ]);
});

for (const reason of ["max_tokens", "model_context_window_exceeded"]) {
  test(`a reply cut off by ${reason} logs its reason and withholds the partial marking`, async (t) => {
    const log = t.mock.method(console, "error", () => {});
    const usageLog = t.mock.method(console, "info", () => {});
    const { fetch } = mockPreviewFetch(t, async () => Response.json({
      stop_reason: reason,
      content: [{ type: "text", text: "Sample partial marking" }],
    }));
    const response = await POST(request([{ role: "user", text: "CHECK ANSWER" }]));
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), genericTutorError);
    // max_tokens gets one quieter retry; neither cut-off reply is ever shown.
    assert.equal(fetch.mock.callCount(), reason === "max_tokens" ? 2 : 1);
    assert.equal(usageLog.mock.callCount(), 0);
    assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
      ...(reason === "max_tokens" ? [[JSON.stringify({ route: "/api/chat", retry: reason, providerStatus: 200 })]] : []),
      [JSON.stringify({ route: "/api/chat", reason, providerStatus: 200 })],
    ]);
  });
}

test("a tricky question that runs out of room is retried once with less thinking and answered (the Maths stall)", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "info", () => {});
  const efforts: string[] = [];
  const { fetch } = mockPreviewFetch(t, async (_input: RequestInfo | URL, init?: RequestInit) => {
    efforts.push(JSON.parse(String(init?.body)).output_config.effort);
    return efforts.length === 1
      ? Response.json({ stop_reason: "max_tokens", content: [{ type: "thinking", thinking: "Sample long thinking" }] })
      : Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: "The tower is $20\\sqrt{3}$ m tall." }] });
  });
  const response = await POST(request([{ role: "user", text: "How tall is the tower?" }]));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { reply: "The tower is $20\\sqrt{3}$ m tall." });
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual(efforts, ["medium", "low"]);
});

test("a busy provider (529) is retried once, a rejected request (400) is not", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "info", () => {});
  let status = 529;
  let calls = 0;
  mockPreviewFetch(t, async () => {
    calls += 1;
    return calls === 1 ? new Response("busy", { status }) : Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: "Answer." }] });
  });
  assert.equal((await POST(request([lesson]))).status, 200);
  assert.equal(calls, 2);
  status = 400;
  calls = 0;
  assert.equal((await POST(request([lesson]))).status, 502);
  assert.equal(calls, 1);
});

test("a reply longer than the chat limit is rejected before it can be cut off", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const usageLog = t.mock.method(console, "info", () => {});
  mockPreviewFetch(t, async () => Response.json({
    stop_reason: "end_turn",
    content: [{ type: "text", text: "x".repeat(MAX_REPLY_LENGTH + 1) }],
  }));
  const response = await POST(request([lesson]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  assert.equal(usageLog.mock.callCount(), 0);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [
    ['{"route":"/api/chat","reason":"bad_reply","providerStatus":200}'],
  ]);
});

test("closing the page aborts the provider request without an error log", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const client = new AbortController();
  const { fetch } = mockPreviewFetch(t, async (_input: RequestInfo | URL, init?: RequestInit) => {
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
  const { fetch } = mockPreviewFetch(t, async () => new Response(providerReply));
  const response = await POST(request([{ role: "user", text, photo }]));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), genericTutorError);
  const [{ arguments: [, init] }] = fetch.mock.calls;
  assert.ok(String(init?.body).includes(text));
  assert.ok(String(init?.body).includes(png));
  assert.equal(new Headers(init?.headers).get("x-api-key"), fixtureKey);
  const calls = log.mock.calls.map((call) => call.arguments);
  assert.deepEqual(calls, [
    ['{"route":"/api/chat","reason":"bad_reply","providerStatus":200}'],
  ]);
  const output = JSON.stringify(calls);
  for (const privateValue of [text, png, fixtureKey, authorization, "Sample provider response echo"]) {
    assert.ok(!output.includes(privateValue), "a private fixture appeared in the log");
  }
});

test("STUDENT_PROVIDER=openrouter sends the same request to OpenRouter with a Bearer key", async (t) => {
  t.mock.method(console, "info", () => {});
  process.env.STUDENT_PROVIDER = "openrouter";
  process.env.OPENROUTER_API_KEY = "sample-openrouter-credential";
  const { fetch } = mockPreviewFetch(t, async (input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(input, "https://openrouter.ai/api/v1/messages");
    const headers = Object.fromEntries(new Headers(init?.headers));
    assert.equal(headers.authorization, "Bearer sample-openrouter-credential");
    assert.equal(headers["x-api-key"], undefined, "the Anthropic key is not sent to OpenRouter");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "anthropic/claude-haiku-5.5");
    assert.equal(body.system.length, 4);
    return Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: "Hello." }] });
  });
  const response = await POST(request([lesson]));
  assert.equal(response.status, 200);
  assert.equal(fetch.mock.callCount(), 1);
});

test("an unknown provider or a missing OpenRouter key stops before any provider call", async (t) => {
  t.mock.method(console, "error", () => {});
  const { fetch } = mockPreviewFetch(t, async () => new Response());
  process.env.STUDENT_PROVIDER = "openrouter";
  assert.equal((await POST(request([lesson]))).status, 503, "no OpenRouter key");
  process.env.STUDENT_PROVIDER = "someone-else";
  process.env.OPENROUTER_API_KEY = "sample-openrouter-credential";
  assert.equal((await POST(request([lesson]))).status, 503, "unknown provider");
  assert.equal(fetch.mock.callCount(), 0);
});
