import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { loadConfig, validateBrainBaseUrl } from "../core/config.ts";
import { ModelProviderError, type LanguageModelProvider, type LanguageModelRequest, type ModelFunctionTool } from "../core/llm.ts";
import { selectModelTier } from "../core/modelRouter.ts";
import { MemoryLogger } from "../core/observability.ts";
import {
  AnthropicMessagesProvider,
  FallbackProvider,
  OpenAICompatibleChatProvider,
  RoutedProvider,
  createBrainProviderStack,
} from "../core/providers.ts";

const prompt: LanguageModelRequest = { system: "be brief", messages: [{ role: "user", content: "hello" }] };
const searchTool: ModelFunctionTool = {
  type: "function", name: "search_vault", strict: true, description: "Search",
  parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
};

function sse(frames: string[]): Response {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(`data: ${frame}\n\n`));
      controller.close();
    },
  }), { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

async function collect(stream: AsyncIterable<string>): Promise<string[]> {
  const chunks: string[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

function stub(id: string, behavior: Partial<LanguageModelProvider> & { reply?: string; fail?: ModelProviderError["code"] }) {
  const calls = { generate: 0, stream: 0 };
  const provider: LanguageModelProvider = {
    id,
    model: `${id}-model`,
    async generate() {
      calls.generate++;
      if (behavior.fail) throw new ModelProviderError(behavior.fail);
      return { text: behavior.reply ?? `from ${id}`, model: `${id}-model` };
    },
    ...behavior,
  };
  return { provider, calls };
}

test("OpenAI-compatible provider speaks chat completions, including tool calls and their results", async () => {
  const bodies: Array<Record<string, any>> = [];
  const provider = new OpenAICompatibleChatProvider(
    { id: "openrouter", baseUrl: "https://openrouter.ai/api/v1/", apiKey: "test-key", model: "vendor/model", timeoutMs: 1_000, maxOutputTokens: 300 },
    (async (url, init) => {
      assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
      assert.equal(init?.redirect, "error");
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-key");
      const body = JSON.parse(String(init?.body));
      bodies.push(body);
      if (bodies.length === 1) {
        return Response.json({
          model: "vendor/model",
          choices: [{ message: { content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "search_vault", arguments: '{"query":"x"}' } }] } }],
          usage: { prompt_tokens: 12, completion_tokens: 3 },
        });
      }
      return Response.json({ choices: [{ message: { content: "Found it." } }] });
    }) as typeof fetch,
  );

  const first = await provider.generate({ ...prompt, tools: [searchTool] });
  assert.equal(bodies[0].messages[0].role, "system");
  assert.equal(bodies[0].tools[0].function.name, "search_vault");
  assert.equal(bodies[0].max_tokens, 300);
  assert.deepEqual(first.toolCalls, [{ callId: "call_1", name: "search_vault", arguments: '{"query":"x"}' }]);
  assert.deepEqual(first.usage, { inputTokens: 12, outputTokens: 3 });
  assert.equal(first.provider, "openrouter");

  const second = await provider.generate({
    ...prompt,
    tools: [searchTool],
    continuation: [...(first.output ?? []), { type: "function_call_output", call_id: "call_1", output: '{"results":[]}' }],
  });
  assert.equal(second.text, "Found it.");
  const sent = bodies[1].messages;
  assert.equal(sent.at(-2).role, "assistant");
  assert.equal(sent.at(-2).tool_calls[0].id, "call_1");
  assert.deepEqual(sent.at(-1), { role: "tool", tool_call_id: "call_1", content: '{"results":[]}' });
});

test("a local OpenAI-compatible server needs no key and streams text deltas", async () => {
  const provider = new OpenAICompatibleChatProvider(
    { id: "local", baseUrl: "http://127.0.0.1:11434/v1", model: "qwen", timeoutMs: 1_000, maxOutputTokens: 300 },
    (async (url, init) => {
      assert.equal(url, "http://127.0.0.1:11434/v1/chat/completions");
      assert.equal(new Headers(init?.headers).has("authorization"), false);
      assert.equal(JSON.parse(String(init?.body)).stream, true);
      return sse(['{"choices":[{"delta":{"content":"Hel"}}]}', "not json", '{"choices":[{"delta":{"content":"lo"}}]}', "[DONE]"]);
    }) as typeof fetch,
  );
  assert.deepEqual(await collect(provider.streamText(prompt)), ["Hel", "lo"]);
});

test("Anthropic provider maps tools, tool results, and streaming to the Messages API", async () => {
  const bodies: Array<Record<string, any>> = [];
  const provider = new AnthropicMessagesProvider(
    { apiKey: "test-anthropic", model: "claude-test", timeoutMs: 1_000, maxOutputTokens: 400 },
    (async (url, init) => {
      assert.equal(url, "https://api.anthropic.com/v1/messages");
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("x-api-key"), "test-anthropic");
      assert.ok(headers.get("anthropic-version"));
      const body = JSON.parse(String(init?.body));
      bodies.push(body);
      if (body.stream) return sse(['{"type":"message_start"}', '{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi"}}']);
      if (bodies.length === 1) {
        return Response.json({ model: "claude-test", content: [{ type: "tool_use", id: "toolu_1", name: "search_vault", input: { query: "x" } }], usage: { input_tokens: 9, output_tokens: 4 } });
      }
      return Response.json({ content: [{ type: "text", text: "Done." }] });
    }) as typeof fetch,
  );

  const first = await provider.generate({ ...prompt, tools: [searchTool] });
  assert.equal(bodies[0].system, "be brief");
  assert.equal(bodies[0].tools[0].input_schema.type, "object");
  assert.deepEqual(first.toolCalls, [{ callId: "toolu_1", name: "search_vault", arguments: '{"query":"x"}' }]);

  const second = await provider.generate({
    ...prompt,
    tools: [searchTool],
    continuation: [...(first.output ?? []), { type: "function_call_output", call_id: "toolu_1", output: "{}" }],
  });
  assert.equal(second.text, "Done.");
  const sent = bodies[1].messages;
  assert.deepEqual(sent.map((message: { role: string }) => message.role), ["user", "assistant", "user"]);
  assert.equal(sent[1].content[0].type, "tool_use");
  assert.deepEqual(sent[2].content[0], { type: "tool_result", tool_use_id: "toolu_1", content: "{}" });

  assert.deepEqual(await collect(provider.streamText(prompt)), ["Hi"]);
});

test("new providers map HTTP failures to safe codes and never surface the upstream body", async () => {
  for (const [status, code] of [[401, "authentication"], [429, "rate_limit"], [404, "configuration"], [500, "unavailable"]] as const) {
    const fetcher = (async () => new Response("echoed private prompt", { status })) as typeof fetch;
    for (const provider of [
      new OpenAICompatibleChatProvider({ id: "openrouter", baseUrl: "https://example.test/v1", apiKey: "k", model: "m", timeoutMs: 1_000, maxOutputTokens: 100 }, fetcher),
      new AnthropicMessagesProvider({ apiKey: "k", model: "m", timeoutMs: 1_000, maxOutputTokens: 100 }, fetcher),
    ]) {
      await assert.rejects(provider.generate(prompt), (error: unknown) =>
        error instanceof ModelProviderError && error.code === code && !error.message.includes("private"));
    }
  }
  const offline = new OpenAICompatibleChatProvider(
    { id: "local", baseUrl: "http://127.0.0.1:11434/v1", model: "m", timeoutMs: 1_000, maxOutputTokens: 100 },
    (async () => { throw new TypeError("fetch failed"); }) as typeof fetch,
  );
  await assert.rejects(offline.generate(prompt), (error: unknown) => error instanceof ModelProviderError && error.code === "unavailable");
});

test("fallback chain serves from the next provider and rests a failed one for the cooldown", async () => {
  let now = 0;
  const primary = stub("primary", { fail: "rate_limit" });
  const secondary = stub("secondary", {});
  const logger = new MemoryLogger();
  const served: string[] = [];
  const chain = new FallbackProvider([primary.provider, secondary.provider], {
    logger, cooldownMs: 60_000, clock: () => now, onServed: (value) => served.push(value.provider),
  });

  const first = await chain.generate(prompt);
  assert.equal(first.text, "from secondary");
  assert.equal(first.provider, "secondary");
  assert.deepEqual(chain.lastServed, { provider: "secondary", model: "secondary-model" });
  assert.equal(logger.records.filter((record) => record.event === "brain.provider_failed").length, 1);

  // Within the cooldown the dead primary is not tried first, so it adds no delay.
  await chain.generate(prompt);
  assert.equal(primary.calls.generate, 1);
  assert.equal(secondary.calls.generate, 2);

  now = 60_001;
  await chain.generate(prompt);
  assert.equal(primary.calls.generate, 2);
  assert.deepEqual(served, ["secondary", "secondary", "secondary"]);
});

test("fallback reports the last provider error when every provider fails, and passes through non-provider errors", async () => {
  const chain = new FallbackProvider([stub("a", { fail: "timeout" }).provider, stub("b", { fail: "authentication" }).provider]);
  await assert.rejects(chain.generate(prompt), (error: unknown) => error instanceof ModelProviderError && error.code === "authentication");

  const second = stub("second", {});
  const bug = new FallbackProvider([
    { id: "buggy", async generate() { throw new TypeError("programming error"); } },
    second.provider,
  ]);
  await assert.rejects(bug.generate(prompt), TypeError);
  assert.equal(second.calls.generate, 0);
});

test("a stream falls back before its first delta but never after speech has started", async () => {
  const failsEarly: LanguageModelProvider = {
    id: "early", async generate() { return { text: "unused", model: "early" }; },
    async *streamText() { throw new ModelProviderError("unavailable"); },
  };
  const healthy: LanguageModelProvider = {
    id: "healthy", async generate() { return { text: "unused", model: "healthy" }; },
    async *streamText() { yield "Hello "; yield "there."; },
  };
  assert.deepEqual(await collect(new FallbackProvider([failsEarly, healthy]).streamText(prompt)), ["Hello ", "there."]);

  const failsLate: LanguageModelProvider = {
    id: "late", async generate() { return { text: "unused", model: "late" }; },
    async *streamText() { yield "The answer is "; throw new ModelProviderError("unavailable"); },
  };
  const heard: string[] = [];
  await assert.rejects(async () => {
    for await (const delta of new FallbackProvider([failsLate, healthy]).streamText(prompt)) heard.push(delta);
  }, ModelProviderError);
  assert.deepEqual(heard, ["The answer is "]);
});

test("routed provider dispatches on the request tier and defaults to the fast model", async () => {
  const fast = stub("fast", {});
  const reasoning = stub("reasoning", {});
  const router = new RoutedProvider({ fast: fast.provider, reasoning: reasoning.provider });
  assert.equal((await router.generate(prompt)).text, "from fast");
  assert.equal((await router.generate({ ...prompt, tier: "reasoning" })).text, "from reasoning");
  assert.equal((await router.generate({ ...prompt, tier: "coding" })).text, "from fast");
  assert.equal(router.has("coding"), false);
  assert.deepEqual(router.describe().map((entry) => entry.tier), ["fast", "reasoning"]);
});

test("model tier selection is deterministic and keeps voice on the fast model", () => {
  const all = { reasoning: true, coding: true };
  assert.deepEqual(selectModelTier("What's the capital of France?", "text", all), { tier: "fast", reason: "default" });
  assert.deepEqual(selectModelTier("Why does this TypeScript function throw?", "text", all), { tier: "coding", reason: "code_content" });
  assert.deepEqual(selectModelTier("Compare the trade-offs of these two plans", "text", all), { tier: "reasoning", reason: "analysis_request" });
  assert.deepEqual(selectModelTier("Compare the trade-offs of these two plans", "voice", all), { tier: "fast", reason: "voice_latency" });
  assert.deepEqual(selectModelTier("Think hard about this one", "voice", all), { tier: "reasoning", reason: "explicit_depth_request" });
  for (const hard of ["Prove that the square root of 2 is irrational", "इस समीकरण को हल करो", "এই সমীকরণটা বুঝিয়ে দাও"]) {
    assert.deepEqual(selectModelTier(hard, "voice", all), { tier: "reasoning", reason: "hard_question" });
  }
  assert.equal(selectModelTier("सोच के बताओ क्या करूँ", "voice", all).reason, "explicit_depth_request");
  assert.equal(selectModelTier("ভেবে বলো কোনটা ভালো", "voice", all).reason, "explicit_depth_request");
  assert.equal(selectModelTier("play some music", "voice", all).tier, "fast");
  assert.equal(selectModelTier("x".repeat(701), "text", all).tier, "reasoning");
  // A code question uses the reasoning model when no coding model exists, and the fast model when neither does.
  assert.equal(selectModelTier("Debug this Python traceback", "text", { reasoning: true, coding: false }).tier, "reasoning");
  assert.deepEqual(selectModelTier("Debug this Python traceback", "text", { reasoning: false, coding: false }), { tier: "fast", reason: "tier_not_configured" });
});

test("configuration selects providers by environment and fails safe on optional endpoints", () => {
  const gemini = loadConfig({ GEMINI_API_KEY: "g" });
  assert.equal(gemini.brain?.provider, "gemini");
  assert.equal(gemini.brainFallback, undefined);
  assert.deepEqual(gemini.agent, { maxToolSteps: 4, toolTimeoutMs: 30_000 });
  assert.deepEqual(gemini.memory, { journalEnabled: true, journalContent: false, journalRetentionDays: 30 });

  const withFallback = loadConfig({
    GEMINI_API_KEY: "g", BAKSHI_LLM_PROVIDER: "gemini",
    BAKSHI_LLM_FALLBACK_PROVIDER: "local", BAKSHI_LLM_FALLBACK_MODEL: "qwen3:4b",
    BAKSHI_LLM_REASONING_PROVIDER: "anthropic", BAKSHI_LLM_REASONING_MODEL: "claude-test", ANTHROPIC_API_KEY: "a",
  });
  assert.equal(withFallback.brainFallback?.provider, "local");
  assert.equal(withFallback.brainFallback?.baseUrl, "http://127.0.0.1:11434/v1");
  assert.equal(withFallback.brainTiers?.reasoning?.model, "claude-test");
  assert.ok((withFallback.brainTiers?.reasoning?.timeoutMs ?? 0) >= 60_000);

  // A fallback without its key is skipped with a warning instead of breaking the primary brain.
  const skipped = loadConfig({ GEMINI_API_KEY: "g", BAKSHI_LLM_FALLBACK_PROVIDER: "openrouter", BAKSHI_LLM_FALLBACK_MODEL: "vendor/model" });
  assert.equal(skipped.brainFallback, undefined);
  assert.match(skipped.warnings?.join(" ") ?? "", /OPENROUTER_API_KEY/);

  assert.throws(() => loadConfig({ BAKSHI_LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "a" }), /BAKSHI_LLM_MODEL is required/);
  assert.throws(() => loadConfig({ GEMINI_API_KEY: "g", BAKSHI_LLM_FALLBACK_PROVIDER: "nonsense" }), /must be one of/);
  assert.throws(() => loadConfig({ GEMINI_API_KEY: "g", BAKSHI_MAX_AGENT_STEPS: "50" }), /BAKSHI_MAX_AGENT_STEPS/);
  assert.equal(loadConfig({ GEMINI_API_KEY: "g", BAKSHI_MEMORY_JOURNAL: "off" }).memory?.journalEnabled, false);
});

test("model endpoints must be https unless they are on this computer", () => {
  assert.equal(validateBrainBaseUrl("http://localhost:1234/v1/", "X"), "http://localhost:1234/v1");
  assert.equal(validateBrainBaseUrl("https://models.example.com/v1", "X"), "https://models.example.com/v1");
  assert.throws(() => validateBrainBaseUrl("http://192.168.1.20:11434/v1", "X"), /https/);
  assert.throws(() => validateBrainBaseUrl("https://user:pass@example.com/v1", "X"), /credentials/);
  assert.throws(() => validateBrainBaseUrl("not a url", "X"), /valid URL/);
});

test("the configured stack falls back from Gemini to a local model and reports who answered", async () => {
  const config = loadConfig({
    GEMINI_API_KEY: "g", BAKSHI_LLM_PROVIDER: "gemini", BAKSHI_LLM_MODEL: "gemini-test",
    BAKSHI_LLM_FALLBACK_PROVIDER: "local", BAKSHI_LLM_FALLBACK_MODEL: "qwen3:4b",
  });
  const urls: string[] = [];
  const stack = createBrainProviderStack(config, {
    fetcher: (async (url) => {
      urls.push(String(url));
      if (String(url).includes("generativelanguage")) return new Response("", { status: 503 });
      return Response.json({ choices: [{ message: { content: "Local answer." } }] });
    }) as typeof fetch,
  });
  assert.ok(stack);
  assert.equal(stack.routed, false);
  assert.deepEqual(stack.describe(), {
    primary: { provider: "gemini", model: "gemini-test" },
    fallback: { provider: "local", model: "qwen3:4b" },
    tiers: [],
  });
  assert.equal(stack.lastServed(), null);
  assert.equal((await stack.provider.generate(prompt)).text, "Local answer.");
  assert.deepEqual(stack.lastServed(), { provider: "local", model: "qwen3:4b" });
  assert.equal(urls.length, 2);

  assert.equal(createBrainProviderStack(loadConfig({ BAKSHI_LLM_PROVIDER: "disabled" })), undefined);
  assert.equal(createBrainProviderStack(loadConfig({ BAKSHI_LLM_PROVIDER: "gemini" })), undefined);
});

test("HTTP transport fails over after a real 503 without forwarding the primary credential", async () => {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    req.resume();
    seen.push(req.url ?? "");
    if (req.url?.startsWith("/primary/")) {
      res.writeHead(503).end(); return;
    }
    if (req.headers.authorization?.includes("dummy-primary")) {
      res.writeHead(403).end(); return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: "fixture reply" } }] }));
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  try {
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    const stack = createBrainProviderStack(loadConfig({
      BAKSHI_LLM_PROVIDER: "openai-compatible", BAKSHI_LLM_MODEL: "primary",
      BAKSHI_LLM_BASE_URL: base + "/primary", BAKSHI_LLM_COMPAT_API_KEY: "dummy-primary",
      BAKSHI_LLM_FALLBACK_PROVIDER: "local", BAKSHI_LLM_FALLBACK_MODEL: "test-local",
      BAKSHI_LLM_FALLBACK_BASE_URL: base + "/fallback",
    }));
    assert.ok(stack);
    assert.equal((await stack.provider.generate(prompt)).text, "fixture reply");
    assert.deepEqual(stack.lastServed(), { provider: "local", model: "test-local" });
    assert.ok(seen[0].startsWith("/primary/") && seen.at(-1)?.startsWith("/fallback/"));
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("health checks probe without sending user text and report missing credentials", async () => {
  const seen: Array<{ url: string; method: string; body: unknown }> = [];
  const config = loadConfig({ GEMINI_API_KEY: "g", BAKSHI_LLM_MODEL: "gemini-test", BAKSHI_LLM_FALLBACK_PROVIDER: "local", BAKSHI_LLM_FALLBACK_MODEL: "qwen" });
  const stack = createBrainProviderStack(config, {
    fetcher: (async (url, init) => {
      seen.push({ url: String(url), method: init?.method ?? "GET", body: init?.body });
      return String(url).includes("127.0.0.1") ? new Response("", { status: 401 }) : Response.json({});
    }) as typeof fetch,
  });
  const health = await stack!.healthCheckAll();
  assert.equal(health.length, 2);
  assert.equal(health[0].ok, true);
  assert.equal(health[1].ok, false);
  assert.equal(health[1].code, "authentication");
  assert.ok(seen.every((call) => call.method === "GET" && call.body === undefined));
});
