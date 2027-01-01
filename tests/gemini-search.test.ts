import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../core/config.ts";
import { GeminiGenerateProvider, searchRefusal, type LanguageModelRequest, type ModelFunctionTool } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { BakshiRuntime } from "../core/runtime.ts";

const apiKey = "test-gemini-key";
const options = { apiKey, model: "gemini-3.5-flash-lite", timeoutMs: 1_000, maxOutputTokens: 500 };
const message = "What's the latest score?";
const prompt: LanguageModelRequest = { system: "test", messages: [{ role: "user", content: message }] };
const payload = { candidates: [{ content: { parts: [{ text: "The score is 2–1." }] }, finishReason: "STOP" }] };
const functionTool: ModelFunctionTool = {
  type: "function", strict: true, name: "search_web", description: "Search with approval",
  parameters: { type: "object", properties: { query: { type: "string" } } },
};
const declaration = { functionDeclarations: [{
  name: functionTool.name, description: functionTool.description, parameters: functionTool.parameters,
}] };

test("Google Search defaults to off and requires an explicit on setting", () => {
  for (const value of [undefined, "off", "true", "invalid"]) {
    assert.equal(loadConfig({ BAKSHI_GEMINI_SEARCH: value }).web?.geminiSearchEnabled, false);
  }
  assert.equal(loadConfig({ BAKSHI_GEMINI_SEARCH: "on" }).web?.geminiSearchEnabled, true);
});

test("Gemini sends the original request bytes with search off", async () => {
  const bodies: string[] = [];
  const provider = new GeminiGenerateProvider(options, async (url, init) => {
    bodies.push(String(init?.body));
    return String(url).includes(":streamGenerateContent") ? new Response(`data: ${JSON.stringify(payload)}\n\n`) : Response.json(payload);
  });
  const originalBody = {
    systemInstruction: { parts: [{ text: "test" }] },
    contents: [{ role: "user", parts: [{ text: message }] }],
    generationConfig: { maxOutputTokens: 500 },
  };
  const originalBodyWithTool = JSON.stringify({
    ...originalBody,
    tools: [declaration],
  });

  await provider.generate(prompt);
  await provider.generate({ ...prompt, tools: [functionTool] });
  assert.deepEqual(bodies, [JSON.stringify(originalBody), originalBodyWithTool]);
});

test("Gemini combines opted-in Google Search with functions and preserves mixed tool history", async () => {
  const bodies: Record<string, unknown>[] = [];
  const parts = [
    { toolCall: { toolType: "GOOGLE_SEARCH_WEB", id: "search-1", args: { queries: [message] } }, thoughtSignature: "search-signature" },
    { toolResponse: { toolType: "GOOGLE_SEARCH_WEB", id: "search-1", response: { search_suggestions: "sample" } }, thoughtSignature: "result-signature" },
    { functionCall: { name: functionTool.name, id: "function-1", args: { query: message } }, thoughtSignature: "function-signature" },
  ];
  const provider = new GeminiGenerateProvider(options, async (_url, init) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json(bodies.length === 1 ? { candidates: [{ content: { parts } }] } : payload);
  });
  const request: LanguageModelRequest = { ...prompt, tools: [functionTool], geminiSearch: true, continuation: [] };
  const first = await provider.generate(request);
  const toolConfig = { includeServerSideToolInvocations: true };
  assert.deepEqual(bodies[0].tools, [declaration, { googleSearch: {} }]);
  assert.deepEqual(bodies[0].toolConfig, toolConfig);
  assert.equal(first.toolCalls?.length, 1);
  const [call] = first.toolCalls ?? [];
  assert.ok(call);
  assert.equal(call.name, functionTool.name);
  assert.doesNotMatch(JSON.stringify(first.output), /GOOGLE_SEARCH_WEB/);

  const second = await provider.generate({ ...request, noProviderFallback: true, continuation: [
    ...(first.output ?? []),
    { type: "function_call_output", call_id: call.callId, output: '{"score":"2–1"}' },
  ] });
  assert.deepEqual(bodies[1].tools, [declaration]);
  assert.deepEqual(bodies[1].toolConfig, toolConfig);
  assert.deepEqual(bodies[1].contents, [
    { role: "user", parts: [{ text: message }] },
    { role: "model", parts },
    { role: "user", parts: [{ functionResponse: { name: functionTool.name, id: "function-1", response: { score: "2–1" } } }] },
  ]);
  assert.equal(second.text, "The score is 2–1.");
});

test("Gemini does not add search to tool continuations or requests marked private", async () => {
  const bodies: Record<string, unknown>[] = [];
  const provider = new GeminiGenerateProvider(options, async (_url, init) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json(payload);
  });
  const continuation = [
    { type: "function_call", call_id: "call_1", name: "search_vault", arguments: "{}" },
    { type: "function_call_output", call_id: "call_1", output: "sample local result" },
  ];
  await provider.generate({ ...prompt, geminiSearch: true, continuation });
  await provider.generate({ ...prompt, geminiSearch: true, noProviderFallback: true });
  await provider.generate({ ...prompt, tools: [functionTool], geminiSearch: true, continuation });
  await provider.generate({ ...prompt, tools: [functionTool], geminiSearch: true, noProviderFallback: true });
  assert.deepEqual(bodies.map(({ tools }) => tools), [undefined, undefined, [declaration], [declaration]]);
  assert.ok(bodies.every(({ toolConfig }) => toolConfig === undefined));
});

test("Older Gemini models keep search and function tools on separate requests", async () => {
  const bodies: Record<string, unknown>[] = [];
  const provider = new GeminiGenerateProvider({ ...options, model: "gemini-2.5-flash" }, async (_url, init) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json(payload);
  });
  await provider.generate({ ...prompt, geminiSearch: true });
  await provider.generate({ ...prompt, tools: [functionTool], geminiSearch: true });
  assert.deepEqual(bodies.map(({ tools }) => tools), [[{ googleSearch: {} }], [declaration]]);
  assert.ok(bodies.every(({ toolConfig }) => toolConfig === undefined));
});

test("when Google refuses the search, the answer still comes, without search and saying so", async () => {
  const bodies: Record<string, any>[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const provider = new GeminiGenerateProvider(options, async (url, init) => {
    bodies.push(JSON.parse(String(init?.body)));
    if (bodies.length % 2) return Response.json({ error: { status: "RESOURCE_EXHAUSTED" } }, { status: 429 });
    return String(url).includes("stream") ? new Response(`data: ${JSON.stringify(payload)}\n\n`) : Response.json(payload);
  });
  assert.equal((await provider.generate({ ...prompt, geminiSearch: true })).text, "The score is 2–1.");
  assert.deepEqual(await Array.fromAsync(provider.streamText({ ...prompt, geminiSearch: true })), ["The score is 2–1."]);
  assert.deepEqual(bodies.map(({ tools }) => Boolean(tools)), [true, false, true, false]);
  assert.match(bodies[1].systemInstruction.parts[0].text, /could not check it/);

  let asked = 0;
  const down = new GeminiGenerateProvider(options, async () => { asked += 1; return new Response("", { status: 500 }); });
  await assert.rejects(down.generate({ ...prompt, geminiSearch: true }));
  assert.equal(asked, 1, "other errors are not asked twice");
  assert.ok(searchRefusal.until > Date.now(), "for a while live facts go to his own browser, which is free");
  searchRefusal.until = 0;
});

test("Runtime enables Gemini Search and updates the live-facts prompt for text and voice", async (t) => {
  const dataDir = await mkdtemp(path.join(process.cwd(), ".gemini-search-test-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const requests: Array<{ url: string; body: string; key: string | null }> = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), body: String(init?.body), key: new Headers(init?.headers).get("x-goog-api-key") });
    return String(url).includes(":streamGenerateContent")
      ? new Response(`data: ${JSON.stringify(payload)}\n\n`, { headers: { "Content-Type": "text/event-stream" } })
      : Response.json(payload);
  });
  const environment = {
    BAKSHI_DATA_DIR: dataDir,
    BAKSHI_LLM_PROVIDER: "gemini",
    GEMINI_API_KEY: apiKey,
    BAKSHI_ENABLE_SCREEN_SHARE: "0",
    BAKSHI_ENABLE_WINDOW_READ: "0",
    BAKSHI_ENABLE_UI_ACTIONS: "0",
    BAKSHI_ENABLE_CLIPBOARD_READ: "0",
    BAKSHI_MEMORY_JOURNAL: "off",
  };
  const disabled = new BakshiRuntime({ config: loadConfig(environment), logger: new MemoryLogger() });
  const enabled = new BakshiRuntime({
    config: loadConfig({ ...environment, BAKSHI_GEMINI_SEARCH: "on" }), logger: new MemoryLogger(),
  });

  assert.equal((await disabled.execute({ message })).status, "ok");
  assert.equal((await enabled.execute({ message })).status, "ok");
  const voice = await Array.fromAsync(enabled.executeStream({ message, source: "voice" }));
  assert.equal(voice[0]?.type, "delta");
  assert.equal(voice.at(-1)?.type, "done");

  assert.equal(requests.length, 3);
  const [off, text, stream] = requests.map((request) => JSON.parse(request.body));
  assert.deepEqual(off.tools.flatMap((tool: { functionDeclarations?: { name: string }[] }) => tool.functionDeclarations?.map(({ name }) => name) ?? tool), ["look_up_live"], "no Google, only the free lookup");
  assert.match(off.systemInstruction.parts[0].text, /call look_up_live first/);
  assert.match(off.systemInstruction.parts[0].text, /live web search is switched off.*BAKSHI_GEMINI_SEARCH=on/s);
  for (const body of [text, stream]) {
    assert.deepEqual(body.tools, [{ googleSearch: {} }]);
    assert.match(body.systemInstruction.parts[0].text, /built-in Google Search/);
    assert.doesNotMatch(body.systemInstruction.parts[0].text, /BRAVE_SEARCH_API_KEY|web search is switched off/);
  }
  assert.match(requests[1].url, /:generateContent$/);
  assert.match(requests[2].url, /:streamGenerateContent\?alt=sse$/);
  for (const request of requests) {
    assert.equal(request.key, apiKey);
    assert.ok(!request.url.includes(apiKey) && !request.body.includes(apiKey));
  }
});

test("a long page gets more room, and an answer that broke off says why", async () => {
  let room = 0;
  const cut = { candidates: [{ content: { parts: [{ text: "Here is" }] }, finishReason: "MAX_TOKENS" }] };
  const provider = new GeminiGenerateProvider(options, async (_url, init) => { room = JSON.parse(String(init?.body)).generationConfig.maxOutputTokens; return new Response(`data: ${JSON.stringify(cut)}\n\n`); });
  assert.equal((await provider.generate({ ...prompt, tools: [functionTool], maxOutputTokens: 8_192 })).stopped, "MAX_TOKENS");
  assert.equal(room, 8_192);
});

test("Google too busy for a moment is asked once more, and then the failure is told", async () => {
  let calls = 0;
  const busy = (times: number) => new GeminiGenerateProvider({ ...options, slowStartMs: 20 }, async () => ++calls <= times ? new Response("{}", { status: 503 }) : new Response(`data: ${JSON.stringify(payload)}\n\n`));
  assert.equal((await busy(1).generate({ ...prompt, tools: [functionTool] })).text, "The score is 2–1.");
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(busy(9).generate({ ...prompt, tools: [functionTool] }), { code: "rate_limit" });
  assert.equal(calls, 2);
});

test("a stream that closes in the middle of a sentence is asked for once more, in one piece", async () => {
  const urls: string[] = [];
  const whole = { candidates: [{ content: { parts: [{ text: "Here is the whole page." }] }, finishReason: "STOP" }] };
  const half = { candidates: [{ content: { parts: [{ text: "Here is" }] } }] };
  const provider = (second: () => Response) => new GeminiGenerateProvider({ ...options, slowStartMs: 5 }, async url => { urls.push(String(url)); return String(url).includes(":stream") ? new Response(`data: ${JSON.stringify(half)}\n\ndata: ${JSON.stringify({ error: { status: "UNAVAILABLE" } })}\n\n`) : second(); });
  const answer = await provider(() => Response.json(whole)).generate({ ...prompt, tools: [functionTool] });
  assert.equal(answer.text, "Here is the whole page.");
  assert.equal(answer.stopped, undefined);
  assert.equal(urls.length, 2);
  const part = await provider(() => new Response("{}", { status: 503 })).generate({ ...prompt, tools: [functionTool] });
  assert.deepEqual([part.text, part.stopped, urls.length], ["Here is", "ERROR UNAVAILABLE", 6]);
  let busy = 2;
  assert.equal((await provider(() => busy-- > 0 ? new Response("{}", { status: 503 }) : Response.json(whole)).generate({ ...prompt, tools: [functionTool] })).text, "Here is the whole page.");
});
