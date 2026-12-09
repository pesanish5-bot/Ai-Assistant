import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../core/config.ts";
import { GeminiGenerateProvider, type LanguageModelRequest, type ModelFunctionTool } from "../core/llm.ts";
import { MemoryLogger } from "../core/observability.ts";
import { BakshiRuntime } from "../core/runtime.ts";

const apiKey = "test-gemini-key";
const options = { apiKey, model: "gemini-3.5-flash-lite", timeoutMs: 1_000, maxOutputTokens: 500 };
const message = "What's the latest score?";
const prompt: LanguageModelRequest = { system: "test", messages: [{ role: "user", content: message }] };
const payload = { candidates: [{ content: { parts: [{ text: "The score is 2–1." }] } }] };
const functionTool: ModelFunctionTool = {
  type: "function", strict: true, name: "search_web", description: "Search with approval",
  parameters: { type: "object", properties: { query: { type: "string" } } },
};

test("Google Search defaults to off and requires an explicit on setting", () => {
  for (const value of [undefined, "off", "true", "invalid"]) {
    assert.equal(loadConfig({ BAKSHI_GEMINI_SEARCH: value }).web?.geminiSearchEnabled, false);
  }
  assert.equal(loadConfig({ BAKSHI_GEMINI_SEARCH: "on" }).web?.geminiSearchEnabled, true);
});

test("Gemini sends the original request bytes with search off", async () => {
  const bodies: string[] = [];
  const provider = new GeminiGenerateProvider(options, async (_url, init) => {
    bodies.push(String(init?.body));
    return Response.json(payload);
  });
  const originalBody = {
    systemInstruction: { parts: [{ text: "test" }] },
    contents: [{ role: "user", parts: [{ text: message }] }],
    generationConfig: { maxOutputTokens: 500 },
  };
  const originalBodyWithTool = JSON.stringify({
    ...originalBody,
    tools: [{ functionDeclarations: [{
      name: functionTool.name, description: functionTool.description, parameters: functionTool.parameters,
    }] }],
  });

  await provider.generate(prompt);
  await provider.generate({ ...prompt, tools: [functionTool] });
  await provider.generate({ ...prompt, tools: [functionTool], geminiSearch: true });
  assert.deepEqual(bodies, [JSON.stringify(originalBody), originalBodyWithTool, originalBodyWithTool]);
});

test("Gemini does not add search to tool continuations or requests marked private", async () => {
  const tools: unknown[] = [];
  const provider = new GeminiGenerateProvider(options, async (_url, init) => {
    tools.push(JSON.parse(String(init?.body)).tools);
    return Response.json(payload);
  });
  await provider.generate({ ...prompt, geminiSearch: true, continuation: [
    { type: "function_call", call_id: "call_1", name: "search_vault", arguments: "{}" },
    { type: "function_call_output", call_id: "call_1", output: "sample local result" },
  ] });
  await provider.generate({ ...prompt, geminiSearch: true, noProviderFallback: true });
  assert.deepEqual(tools, [undefined, undefined]);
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
  assert.equal(off.tools, undefined);
  assert.match(off.systemInstruction.parts[0].text, /public web search is unavailable/);
  for (const body of [text, stream]) {
    assert.deepEqual(body.tools, [{ googleSearch: {} }]);
    assert.match(body.systemInstruction.parts[0].text, /built-in Google Search/);
    assert.doesNotMatch(body.systemInstruction.parts[0].text, /BRAVE_SEARCH_API_KEY|web search is unavailable/);
  }
  assert.match(requests[1].url, /:generateContent$/);
  assert.match(requests[2].url, /:streamGenerateContent\?alt=sse$/);
  for (const request of requests) {
    assert.equal(request.key, apiKey);
    assert.ok(!request.url.includes(apiKey) && !request.body.includes(apiKey));
  }
});
