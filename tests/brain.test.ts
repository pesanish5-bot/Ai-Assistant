import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadConfig } from "../core/config.ts";
import { ConversationMemory } from "../core/conversationMemory.ts";
import { GeminiGenerateProvider, ModelProviderError, OpenAIResponsesProvider, type LanguageModelProvider, type LanguageModelRequest } from "../core/llm.ts";
import { FallbackProvider } from "../core/providers.ts";
import { ConversationBrain, replyLanguage, replyLanguageNote } from "../core/brain.ts";
import { BakshiRuntime } from "../core/runtime.ts";
import { MarkdownVault } from "../core/vault.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { ToolRegistry } from "../core/tools.ts";

const options = { apiKey: "test-only-secret", model: "gpt-6-sol", timeoutMs: 1_000, maxOutputTokens: 500 };
const prompt: LanguageModelRequest = { system: "test", messages: [{ role: "user", content: "hello" }] };

test("Responses provider sends stateless text, and parses visible output without reasoning", async () => {
  const provider = new OpenAIResponsesProvider(options, (async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(init?.redirect, "error");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.store, false);
    assert.deepEqual(body.input, prompt.messages);
    assert.equal(body.max_output_tokens, 500);
    return Response.json({ status: "completed", output: [
      { type: "reasoning", encrypted_content: "never-visible" },
      { type: "message", content: [null, { type: "output_text", text: "Hello" }] },
    ] });
  }) as typeof fetch);
  assert.equal((await provider.generate(prompt)).text, "Hello");
});

test("Gemini provider sends the key as a header and parses text or one tool call", async () => {
  const provider = new GeminiGenerateProvider(
    { apiKey: "test-gemini-key", model: "gemini-2.5-flash", timeoutMs: 1_000, maxOutputTokens: 500 },
    (async (url, init) => {
      assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("x-goog-api-key"), "test-gemini-key");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.contents[0].role, "user");
      assert.equal(body.contents[0].parts[0].text, "hello");
      return Response.json({ candidates: [{ content: { parts: [{ text: "Hello from Gemini" }] } }] });
    }) as typeof fetch,
  );
  assert.equal((await provider.generate(prompt)).text, "Hello from Gemini");
  const inPieces = new GeminiGenerateProvider({ apiKey: "test-gemini-key", model: "gemini-2.5-flash", timeoutMs: 1_000, maxOutputTokens: 500 },
    (async () => Response.json({ candidates: [{ content: { parts: [{ text: "Not" }, { text: " quite!\n" }] } }] })) as typeof fetch);
  assert.equal((await inPieces.generate(prompt)).text, "Not quite!");

  const toolProvider = new GeminiGenerateProvider(
    { apiKey: "test-gemini-key", model: "gemini-2.5-flash", timeoutMs: 1_000, maxOutputTokens: 500 },
    (async () => Response.json({ candidates: [{ content: { parts: [{ functionCall: { name: "search_vault", args: { query: "sample" } } }] } }] })) as typeof fetch,
  );
  const tool = await toolProvider.generate(prompt);
  assert.equal(tool.toolCalls?.[0]?.name, "search_vault");
  assert.equal(tool.toolCalls?.[0]?.arguments, "{\"query\":\"sample\"}");
});

test("Gemini streamText reads SSE deltas and rejects toolful requests", async () => {
  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      controller.enqueue(encoder.encode('data: {"candidates":[{"content":{"parts":[{"text":"Hello "}]}}]}\n\n'));
      controller.enqueue(encoder.encode('data: {"candidates":[{"content":{"parts":[{"text":"there."}]}}]}\n\n'));
      controller.close();
    },
  });
  const provider = new GeminiGenerateProvider(
    { apiKey: "test-gemini-key", model: "gemini-3.8-flash", timeoutMs: 1_000, maxOutputTokens: 500 },
    (async (url) => {
      assert.equal(
        url,
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse",
      );
      return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }) as typeof fetch,
  );
  const chunks: string[] = [];
  for await (const delta of provider.streamText(prompt)) chunks.push(delta);
  assert.deepEqual(chunks, ["Hello ", "there."]);

  await assert.rejects(async () => {
    for await (const _delta of provider.streamText({
      ...prompt,
      tools: [{ type: "function", name: "search_vault", strict: true, description: "x", parameters: { type: "object", properties: {} } }],
    })) {
      // Toolful streams must fail before yielding.
    }
  }, (error: unknown) => error instanceof ModelProviderError && error.code === "invalid_response");
});

test("Gemini returns a function-call thought signature unchanged with the tool result", async () => {
  let calls = 0;
  const provider = new GeminiGenerateProvider(
    { apiKey: "test-gemini-key", model: "gemini-3.8-flash", timeoutMs: 1_000, maxOutputTokens: 500 },
    (async (_url, init) => {
      calls++;
      if (calls === 1) return Response.json({ candidates: [{ content: { parts: [{
        functionCall: { name: "search_vault", args: { query: "sample" } },
        thoughtSignature: "opaque-signature",
      }] } }] });
      const contents = JSON.parse(String(init?.body)).contents;
      assert.deepEqual(contents.at(-2).parts, [{
        functionCall: { name: "search_vault", args: { query: "sample" } },
        thoughtSignature: "opaque-signature",
      }]);
      assert.deepEqual(contents.at(-1).parts, [{
        functionResponse: { name: "search_vault", response: { results: [] } },
      }]);
      return Response.json({ candidates: [{ content: { parts: [{ text: "No matches." }] } }] });
    }) as typeof fetch,
  );
  const first = await provider.generate(prompt);
  assert.equal(first.output?.[0].thoughtSignature, "opaque-signature");
  const second = await provider.generate({
    ...prompt,
    continuation: [
      ...(first.output ?? []),
      { type: "function_call_output", call_id: first.toolCalls?.[0].callId, output: '{"results":[]}' },
    ],
  });
  assert.equal(second.text, "No matches.");
});

test("Gemini tool declarations omit unsupported additionalProperties without mutating the tool", async () => {
  const parameters = { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false };
  const provider = new GeminiGenerateProvider(
    { apiKey: "test-gemini-key", model: "gemini-3.8-flash", timeoutMs: 1_000, maxOutputTokens: 500 },
    (async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body.tools[0].functionDeclarations[0].parameters, {
        type: "object", properties: { query: { type: "string" } }, required: ["query"],
      });
      return geminiSse("READY");
    }) as typeof fetch,
  );
  await provider.generate({ ...prompt, tools: [{ type: "function", name: "search_vault", description: "Search", strict: true, parameters }] });
  assert.equal(parameters.additionalProperties, false);
});

test("provider errors fail safely without returning upstream error bodies", async () => {
  for (const [status, code] of [[401, "authentication"], [429, "rate_limit"], [500, "unavailable"]] as const) {
    const provider = new OpenAIResponsesProvider(options, (async () => new Response("sensitive submitted data", { status })) as typeof fetch);
    await assert.rejects(provider.generate(prompt), (error: unknown) => error instanceof ModelProviderError && error.code === code && !error.message.includes("sensitive"));
  }
  for (const payload of [null, {}, { status: "incomplete", output: [] }, { status: "completed", output: [] }]) {
    const provider = new OpenAIResponsesProvider(options, (async () => Response.json(payload)) as typeof fetch);
    await assert.rejects(provider.generate(prompt), (error: unknown) => error instanceof ModelProviderError && error.code === "invalid_response");
  }
  const provider = new OpenAIResponsesProvider(options, (async () => { throw new DOMException("secret", "TimeoutError"); }) as typeof fetch);
  await assert.rejects(provider.generate(prompt), (error: unknown) => error instanceof ModelProviderError && error.code === "timeout");
  const overloaded = new GeminiGenerateProvider(
    { ...options, model: "gemini-3.8-flash" },
    (async () => new Response("upstream details", { status: 503 })) as typeof fetch,
  );
  await assert.rejects(overloaded.generate(prompt), (error: unknown) => error instanceof ModelProviderError && error.code === "rate_limit" && !error.message.includes("upstream"));
});

test("working memory is bounded, session-isolated, ephemeral and separates local text from cloud context", () => {
  let now = 0;
  const memory = new ConversationMemory(() => now, 100);
  memory.add("a", "user", "local private note", "voice");
  assert.deepEqual(memory.history("a"), []);
  assert.equal(memory.snapshot("a").messages[0].source, "voice");
  assert.equal("cloudEligible" in memory.snapshot("a").messages[0], false);
  memory.approveForCloud("a");
  assert.equal(memory.history("a").length, 1);
  assert.deepEqual(memory.snapshot("b").messages, []);
  for (let index = 0; index < 40; index++) memory.add("a", "assistant", "x".repeat(2_000), "text", true);
  assert.equal(memory.history("a").length, 16, "the model gets the last 32,000 characters");
  assert.equal(memory.snapshot("a").messages.length, 41, "the window keeps all of it");
  assert.equal(memory.begin("a"), true);
  assert.equal(memory.begin("a"), false);
  assert.equal(memory.clear("a"), false);
  memory.finish("a");
  now = 101;
  assert.deepEqual(memory.snapshot("a").messages, []);
  assert.throws(() => memory.snapshot("../bad"));
});

async function fixture(provider?: LanguageModelProvider, environment: Record<string, string> = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), "bakshi-brain-test-"));
  const config = loadConfig({ BAKSHI_DATA_DIR: directory, BAKSHI_LLM_PROVIDER: "disabled", ...environment });
  const vault = new MarkdownVault(config.vaultDir);
  await vault.initialize();
  const logger = new MemoryLogger();
  const runtime = new BakshiRuntime({ config, vault, logger, provider, permissions: new PermissionService(new MemoryPermissionGrantStore()) });
  return { runtime, vault, logger, cleanup: () => rm(directory, { recursive: true, force: true }) };
}

test("missing Gemini key returns a local message for both text and streamed voice without fetching", async (t) => {
  const fetcher = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("No outbound request should occur");
  });
  const data = await fixture(undefined, { BAKSHI_LLM_PROVIDER: "gemini", GEMINI_API_KEY: " " });
  try {
    const message = "I need a key before I can answer. Put GEMINI_API_KEY in the file .env.local, then restart me. Step 3 in docs/SETUP.md shows how.";
    const text = await data.runtime.execute({ message: "How are you?" });
    assert.ok("human" in text);
    assert.equal(text.human, message);
    const frames = await Array.fromAsync(data.runtime.executeStream({ message: "How are you?", source: "voice" }));
    assert.equal(frames.length, 1);
    const frame = frames[0];
    assert.equal(frame.type, "done");
    if (frame.type === "done" && "human" in frame.response) assert.equal(frame.response.human, message);
    else assert.fail("Expected a voice-readable final frame");
    assert.equal((await data.runtime.diagnostics()).providerKeyPresent, false);
    assert.equal(fetcher.mock.callCount(), 0);
  } finally { await data.cleanup(); }
});

const geminiSse = (text: string) => new Response(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] })}\n\n`, { status: 200 });
const slowGemini = (fetcher: typeof fetch) => new GeminiGenerateProvider({ ...options, model: "gemini-2.5-flash", timeoutMs: 5_000, slowStartMs: 20 }, fetcher);

test("a Gemini reply that does not start is asked once more, and the slow request is dropped", async () => {
  const signals: AbortSignal[] = [];
  const provider = slowGemini((async (_url, init) => {
    signals.push(init!.signal!);
    if (signals.length > 1) return geminiSse("Second.");
    return new Promise((_resolve, reject) => init!.signal!.addEventListener("abort", () => reject(new DOMException("x", "AbortError"))));
  }) as typeof fetch);
  assert.deepEqual(await Array.fromAsync(provider.streamText(prompt)), ["Second."]);
  assert.equal(signals.length, 2);
  assert.equal(signals[0].aborted, true);
});

test("a slow tool choice is asked again, at most three times; quick, plain and search ones are not", async () => {
  let calls = 0;
  const reply = (url: unknown) => String(url).includes(":streamGenerateContent") ? geminiSse("Ok.") : Response.json({ candidates: [{ content: { parts: [{ text: "Ok." }] } }] });
  const slowUntil = (nth: number) => slowGemini((async (url, init) => {
    if (++calls >= nth) return reply(url);
    return new Promise((_resolve, reject) => init!.signal!.addEventListener("abort", () => reject(new DOMException("x", "AbortError"))));
  }) as typeof fetch);
  const tools = [{ type: "function" as const, name: "open_site", description: "Open.", parameters: { type: "object", properties: {} } }] as never;
  for (const nth of [1, 2, 3]) {
    calls = 0;
    assert.equal((await slowUntil(nth).generate({ ...prompt, tools })).text, "Ok.");
    assert.equal(calls, nth);
  }
  const late = slowGemini((async (url) => { calls++; await new Promise((resolve) => setTimeout(resolve, 90)); return reply(url); }) as typeof fetch);
  for (const [request, asked] of [[{ ...prompt, tools }, 3], [prompt, 1], [{ ...prompt, tools, geminiSearch: true as const }, 1]] as const) {
    calls = 0;
    assert.equal((await late.generate(request)).text, "Ok.");
    assert.equal(calls, asked);
  }
});

/** Begins at once and then takes its time, like every long lesson answer. */
const slowWriter = (texts: string[], pauseMs: number, breaks = false) => new Response(new ReadableStream({ async start(controller) {
  for (const text of texts) {
    controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`));
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
  if (breaks) return controller.error(new TypeError("terminated"));
  controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ candidates: [{ finishReason: "STOP" }] })}\n\n`)); // As Google ends a whole answer.
  controller.close();
} }));

test("a long answer with tools that has begun is asked for once, shows its drafts, and a broken one goes to the next model", async () => {
  const tools = [{ type: "function" as const, name: "save_study", description: "Save.", parameters: { type: "object", properties: {} } }] as never;
  let calls = 0;
  const drafts: string[] = [];
  const answer = await slowGemini((async () => { calls++; return slowWriter(["A box ", "plot ", "shows five values."], 60); }) as typeof fetch).generate({ ...prompt, tools, onDraft: (text) => drafts.push(text) });
  assert.equal(answer.text, "A box plot shows five values.");
  assert.deepEqual(drafts, ["A box ", "A box plot ", "A box plot shows five values."]);
  assert.equal(calls, 1);
  const broken = slowGemini((async () => slowWriter(["Half an ans"], 5, true)) as typeof fetch);
  const other: LanguageModelProvider = { id: "other", async generate() { return { text: "The whole answer.", model: "other" }; } };
  assert.equal((await new FallbackProvider([broken, other]).generate({ ...prompt, tools })).text, "The whole answer.");
});

test("a typed question shows drafts while a tool answer is written; a spoken one only the checked answer", async () => {
  const provider: LanguageModelProvider = { id: "mock", async generate(request) {
    for (const text of ["{\"name\":", "Ten ", "Ten minutes."]) { request.onDraft?.(text); await new Promise((resolve) => setTimeout(resolve, 5)); }
    return { text: "Ten minutes it is.", model: "mock" };
  } };
  const data = await fixture(provider);
  try {
    const typed = await Array.fromAsync(data.runtime.executeStream({ message: "दस मिनट बाद रिमाइंड करना" }));
    assert.deepEqual(typed.slice(0, -1), [{ type: "draft", text: "Ten " }, { type: "draft", text: "Ten minutes." }, { type: "delta", text: "Ten minutes it is." }]);
    assert.equal(typed.at(-1)?.type, "done");
    const spoken = await Array.fromAsync(data.runtime.executeStream({ message: "दस मिनट बाद रिमाइंड करना", source: "voice" }));
    assert.ok(!spoken.some(({ type }) => type === "draft"));
  } finally { await data.cleanup(); }
});

test("a quick Gemini reply, a quick failure and a search are asked only once", async () => {
  let calls = 0;
  assert.deepEqual(await Array.fromAsync(slowGemini((async () => { calls++; return geminiSse("Hi."); }) as typeof fetch).streamText(prompt)), ["Hi."]);
  assert.equal(calls, 1);
  await assert.rejects(Array.fromAsync(slowGemini((async () => { calls++; return new Response("{}", { status: 503 }); }) as typeof fetch).streamText(prompt)));
  assert.equal(calls, 2);
  const late = slowGemini((async () => { calls++; await new Promise((resolve) => setTimeout(resolve, 60)); return geminiSse("Found."); }) as typeof fetch);
  assert.deepEqual(await Array.fromAsync(late.streamText({ ...prompt, geminiSearch: true })), ["Found."]);
  assert.equal(calls, 3);
});

test("the reply language follows the latest message, and a filler word keeps the one before", () => {
  assert.equal(replyLanguage("आज मौसम कैसा है"), "hi");
  assert.equal(replyLanguage("এখন কয়টা বাজে?"), "bn");
  assert.equal(replyLanguage("How is the weather?"), "en");
  assert.equal(replyLanguage("aap kaise hai"), "hi");
  assert.equal(replyLanguage("tumi kemon achho"), "bn");
  assert.equal(replyLanguage("42?"), null);
  assert.equal(replyLanguage("Okay bro", "auto", ["What time is it?", "आज मौसम कैसा है"]), "hi");
  assert.equal(replyLanguage("How is the weather?", "auto", ["आज मौसम कैसा है"]), "en");
  assert.equal(replyLanguage("How is the weather?", "hi"), "hi");
  assert.match(replyLanguageNote("hi", "voice"), /Reply in Hindi, .*only Devanagari.*never write Hindi or Bengali in Latin letters/);
  assert.match(replyLanguageNote("hi", "text"), /or in Latin letters if the user typed it that way/);
  assert.equal(replyLanguageNote(null, "voice"), "");
});

test("a spoken turn carries the language rule beside the question; a fixed language wins; typed text is untouched", async () => {
  const requests: LanguageModelRequest[] = [];
  const provider: LanguageModelProvider = { id: "mock", async generate(request) { requests.push(request); return { text: "ok", model: "mock" }; } };
  let choice = "auto";
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), { talkLanguage: () => choice });
  const ask = async (source: "text" | "voice") => {
    await brain.reply("s", [{ role: "user", content: "How is the weather?" }], { requestId: "r", sessionId: "s", message: "How is the weather?" } as never, source);
    return requests.at(-1)!.messages.at(-1)!.content;
  };
  assert.match(await ask("voice"), /^How is the weather\?\n\n\(Reply in English/);
  choice = "bn";
  assert.match(await ask("voice"), /\(Reply in Bengali, whatever language the user speaks/);
  assert.equal(await ask("text"), "How is the weather?");
});

test("a reminder in Hindi, Bengali or misheard English is really set, and a switched-off browser is said plainly", async () => {
  const set: unknown[][] = [];
  const provider: LanguageModelProvider = { id: "mock", async generate(request) {
    if (request.continuation?.length) return { text: "Done.", model: "mock" };
    assert.ok(request.tools?.some(({ name }) => name === "set_reminder"));
    const args = JSON.stringify({ minutes: 10, text: "stretch" });
    return { text: "", model: "mock", output: [{ type: "function_call", call_id: "a", name: "set_reminder", arguments: args }], toolCalls: [{ callId: "a", name: "set_reminder", arguments: args }] };
  } };
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
    setReminder: async (...args) => { set.push(args); return { succeeded: true }; },
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled: false }),
  });
  const say = (message: string) => brain.reply("s", [{ role: "user", content: message }], { requestId: "r", sessionId: "s", message } as never, "voice");
  for (const message of ["दस मिनट बाद रिमाइंड करना", "দশ মিনিট পরে মনে করিয়ে দিও", "he minded for 10 minutes to stretch"]) assert.equal(await say(message), "Done.");
  assert.deepEqual(set, Array.from({ length: 3 }, () => [10, "stretch"]));
  assert.match(await say("Can you open your browser?") + await say("open the library website"), /switched off.*switched off/);
});

test("a finished reminder or opened site is confirmed at once in the user's language; a pasted link is opened, not read", async () => {
  let asked = 0;
  let offered: string[] = [];
  const provider: LanguageModelProvider = { id: "mock", async generate(request) {
    asked++;
    if (request.continuation?.length) return { text: "From the model.", model: "mock" };
    offered = request.tools?.map(({ name }) => name) ?? [];
    const name = offered.includes("set_reminder") ? "set_reminder" : "open_own_browser";
    const args = JSON.stringify(name === "set_reminder" ? { minutes: 10, text: "stretch" } : { url: "https://www.example.org/", name: "Example" });
    return { text: "", model: "mock", output: [{ type: "function_call", call_id: "a", name, arguments: args }], toolCalls: [{ callId: "a", name, arguments: args }] };
  } };
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
    setReminder: async (minutes, text) => ({ succeeded: true, minutes, text }),
    openKnownSite: async () => ({ succeeded: true, host: "www.example.org", manual: false }),
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled: true, browserSites: [{ id: "docs", label: "Docs" }] }) as never,
  });
  const say = async (message: string) => {
    asked = 0;
    return [await brain.reply("s", [{ role: "user", content: message }], { requestId: "r", sessionId: "s", message } as never, "voice"), asked];
  };
  assert.deepEqual(await say("दस मिनट बाद रिमाइंड करना"), ["ठीक है, 10 मिनट में याद दिलाऊँगा: stretch।", 1]);
  assert.deepEqual(await say("Can you open the example website?"), ["Opened example.org in my own browser.", 1]);
  assert.deepEqual(await say("Open the example website and tell me a joke"), ["From the model.", 2]);
  assert.deepEqual(await say("https://www.example.org/start.htm"), ["Opened example.org in my own browser.", 1]);
  assert.deepEqual(offered.includes("read_web_page"), false);
});

test("own browser and app requests reach the model with what it may open", async () => {
  const requests: LanguageModelRequest[] = [];
  const provider: LanguageModelProvider = { id: "mock", async generate(request) { requests.push(request); return { text: "Which site?", model: "mock" }; } };
  const catalog = { apps: ["notepad"], projectApps: [], projects: [], webSearch: false, browserSites: ["library"], ownBrowserEnabled: true, ownBrowserSites: ["City library (library.example.org)"] };
  const ask = async (message: string, change = {}) => {
    const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), { catalog: async () => ({ ...catalog, ...change }) });
    await brain.reply("s", [{ role: "user", content: message }], { requestId: "r", sessionId: "s", message } as never, "voice");
    return requests.at(-1)!;
  };
  for (const message of ["Open your own browser", "please open the library website"]) {
    const tool = (await ask(message)).tools?.find(({ name }) => name === "open_own_browser");
    assert.match(tool?.description ?? "", /City library \(library\.example\.org\)/, message);
  }
  assert.match((await ask("open Chrome")).tools?.find(({ name }) => name === "open_computer_app")?.description ?? "", /do not say you cannot open apps/);
});

test("Gemini credential errors show fixed instructions without leaking upstream text", async () => {
  const geminiOptions = { ...options, model: "gemini-2.5-flash" };
  for (const status of [400, 401, 403]) {
    const fetcher = (async () => Response.json({ error: {
      message: "upstream-only private text",
      details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID" }],
    } }, { status })) as typeof fetch;
    const provider = new GeminiGenerateProvider(geminiOptions, fetcher);
    await assert.rejects(async () => Array.fromAsync(provider.streamText(prompt)), {
      message: "Language model failure: authentication",
    });
    const data = await fixture(provider, { BAKSHI_LLM_PROVIDER: "gemini", GEMINI_API_KEY: options.apiKey });
    try {
      const reply = await data.runtime.execute({ message: "How are you?" });
      assert.equal(reply.status, "error");
      if (reply.status === "error") assert.equal(reply.human, "Google did not accept my key. Put a working GEMINI_API_KEY in the file .env.local, then restart me.");
      const snapshot = await data.runtime.diagnostics();
      assert.equal(snapshot.providerKeyPresent, true);
      for (const output of [reply, snapshot, data.logger.records]) {
        assert.doesNotMatch(JSON.stringify(output), /upstream-only private text|test-only-secret/);
      }
    } finally { await data.cleanup(); }
  }
});

test("Gemini arbitrary bad requests are not misreported as key rejections", async () => {
  const provider = new GeminiGenerateProvider({ ...options, model: "gemini-2.5-flash" },
    (async () => Response.json({ error: { message: "API_KEY_INVALID", status: "INVALID_ARGUMENT" } }, { status: 400 })) as typeof fetch);
  await assert.rejects(provider.generate(prompt), { message: "Language model failure: configuration" });
});

test("conversation supports follow-up context and multilingual drafts without auto-saving", async () => {
  const requests: LanguageModelRequest[] = [];
  const fixtureData = await fixture({ id: "mock", async generate(request) { requests.push(request); return { text: "বাংলায় খসড়া", model: "mock" }; } });
  const { runtime, vault } = fixtureData;
  try {
    const first = await runtime.execute({ message: "Draft an email in Bengali", source: "voice" });
    assert.equal(first.status, "ok");
    if (first.status === "ok") assert.equal(first.output.skill, "conversation");
    await runtime.execute({ message: "Make that friendlier" });
    assert.deepEqual(requests[1].messages.map((item) => item.role), ["user", "assistant", "user"]);
    assert.equal(requests[0].tools, undefined);
    assert.equal(requests[1].tools, undefined);
    assert.match(requests[0].system, /For spoken conversation/);
    assert.match(requests[0].system, /Mirror the user's mix of languages/);
    assert.doesNotMatch(requests[1].system, /For spoken conversation/);
    assert.equal(runtime.conversation.snapshot("local").messages.length, 4);
    assert.equal(runtime.conversation.snapshot("local").messages[0].source, "voice");
    assert.equal((await vault.search({})).length, 0);
    assert.equal(runtime.clearConversation(), true);
    assert.deepEqual(runtime.conversation.snapshot("local").messages, []);
  } finally { await fixtureData.cleanup(); }
});

test("a tool call written as reply text is never shown or spoken", async () => {
  const data = await fixture({ id: "mock", async generate() { return { text: '{"tool": "look_at_screen", "args": {}}', model: "mock" }; } });
  try {
    const result = await data.runtime.execute({ message: "What's up?", source: "voice" });
    assert.ok("human" in result);
    assert.doesNotMatch(result.human, /[{}"]/);
    assert.match(result.human, /couldn't use the look at screen tool/);
  } finally { await data.cleanup(); }
  const { toolWrittenAsText } = await import("../core/brain.ts");
  assert.equal(toolWrittenAsText('```json\n{"name": "open_app", "arguments": {"app": "notepad"}}\n```'), "open_app");
  for (const plain of ["Hello there!", '{"note": "just data"}', "{not json}", "Use {curly} braces"]) {
    assert.equal(toolWrittenAsText(plain), undefined, plain);
  }
});

test("a tool call streamed as text is held back and never spoken; ordinary streams are not delayed", async () => {
  // Reliability sprint P1-12: the streamed voice path lacked the check the blocking path has.
  const streams: string[][] = [['```js', 'on\n{"tool": "look_', 'at_screen", "args": {}}\n```'], ["Hello", " there!"], ["{curly}", " braces are fine."]];
  let index = 0;
  const data = await fixture({
    id: "mock",
    async generate() { return { text: "unused", model: "mock" }; },
    async *streamText() { yield* streams[index++]; },
  });
  try {
    const deltas = async () => (await Array.fromAsync(data.runtime.executeStream({ message: "What's up?", source: "voice" })))
      .flatMap((frame) => frame.type === "delta" ? [frame.text] : []);
    const misuse = await deltas();
    assert.equal(misuse.length, 1);
    assert.doesNotMatch(misuse[0], /[{}"`]/);
    assert.match(misuse[0], /couldn't use the look at screen tool/);
    assert.deepEqual(await deltas(), ["Hello", " there!"], "no hold-back for ordinary text");
    assert.deepEqual(await deltas(), ["{curly} braces are fine."], "JSON-looking text that is no tool call is shown whole");
  } finally { await data.cleanup(); }
});

test("dictation and local skill results are not silently included in later cloud requests", async () => {
  const requests: LanguageModelRequest[] = [];
  const data = await fixture({ id: "mock", async generate(request) { requests.push(request); return { text: "Hello", model: "mock" }; } });
  try {
    const dictated = await data.runtime.execute({ message: "dictate:secret local text", source: "voice" });
    assert.equal(dictated.status, "ok");
    if (dictated.status === "ok") assert.equal(dictated.human, "secret local text");
    assert.equal(requests.length, 0);
    await data.runtime.execute({ message: "Hello friend" });
    assert.deepEqual(requests[0].messages, [{ role: "user", content: "Hello friend" }]);
  } finally { await data.cleanup(); }
});

test("missing API key and provider failure report limitations without fake actions", async () => {
  const data = await fixture();
  try {
    const result = await data.runtime.execute({ message: "Draft a WhatsApp reply" });
    assert.equal(result.status, "unsupported");
    assert.equal(data.runtime.brainStatus().configured, false);
    assert.equal(JSON.stringify(data.runtime.brainStatus()).includes("apiKey"), false);
    assert.throws(() => loadConfig({ BAKSHI_LLM_PROVIDER: "unknown" }));
  } finally { await data.cleanup(); }
  const broken = await fixture({ id: "mock", async generate() { throw new ModelProviderError("rate_limit"); } });
  try { assert.equal((await broken.runtime.execute({ message: "Hello" })).status, "error"); }
  finally { await broken.cleanup(); }
});

test("project inspection requires approval and exposes only the current checkout outline", async () => {
  let calls = 0;
  let inspected = "";
  const data = await fixture({ id: "mock", async generate(request) {
    calls++;
    assert.equal(request.tools?.[0]?.name, "inspect_bakshi_workspace");
    if (calls === 1) return {
      text: "", model: "mock",
      output: [{ type: "function_call", call_id: "workspace_call", name: "inspect_bakshi_workspace", arguments: '{"workspace":"bakshi"}' }],
      toolCalls: [{ callId: "workspace_call", name: "inspect_bakshi_workspace", arguments: '{"workspace":"bakshi"}' }],
    };
    inspected = JSON.stringify(request.continuation);
    return { text: "I inspected the approved Bakshi source outline.", model: "mock" };
  } });
  try {
    const message = "Inspect this Bakshi repository structure";
    const first = await data.runtime.execute({ message });
    assert.equal(first.status, "confirmation_required");
    assert.equal(inspected, "");
    if (first.status !== "confirmation_required") return;
    const second = await data.runtime.execute({ message, confirmationId: first.confirmation.id });
    assert.equal(second.status, "ok");
    assert.equal(calls, 2);
    assert.match(inspected, /README\.md/);
    assert.doesNotMatch(inspected, /\.env\.local|node_modules|PRIVATE_TEST_VALUE/);
  } finally { await data.cleanup(); }
});

test("desktop and Android inspection tools are offered only for matching requests and require approval", async () => {
  for (const scenario of [
    { message: "Which apps are open on my desktop?", tool: "list_visible_desktop_apps", args: '{"target":"desktop"}' },
    { message: "Is my Android phone connected for wireless debugging?", tool: "check_android_connection", args: '{"target":"android"}' },
  ]) {
    let invoked = 0;
    const data = await fixture({ id: "mock", async generate(request) {
      invoked++;
      assert.deepEqual(request.tools?.map((tool) => tool.name), [scenario.tool]);
      return {
        text: "", model: "mock",
        output: [{ type: "function_call", call_id: "observe", name: scenario.tool, arguments: scenario.args }],
        toolCalls: [{ callId: "observe", name: scenario.tool, arguments: scenario.args }],
      };
    } });
    try {
      const result = await data.runtime.execute({ message: scenario.message });
      assert.equal(result.status, "confirmation_required");
      assert.equal(invoked, 1);
    } finally { await data.cleanup(); }
  }
});

test("Vault sharing waits for approval, resumes the exact tool call and excludes private notes", async () => {
  let calls = 0;
  let sent = "";
  const data = await fixture({ id: "mock", async generate(request) {
    calls++;
    assert.equal(request.tools?.[0]?.name, "search_vault");
    if (calls === 1) return { text: "", model: "mock", output: [{ type: "function_call", call_id: "call_1", name: "search_vault", arguments: '{"query":"sample"}' }], toolCalls: [{ callId: "call_1", name: "search_vault", arguments: '{"query":"sample"}' }] };
    sent = JSON.stringify(request.continuation);
    return { text: "Your sample project is active.", model: "mock" };
  } });
  try {
    await data.vault.save({ namespace: "knowledge", kind: "project", title: "Sample project", data: { status: "active" } });
    await data.vault.save({ namespace: "knowledge", kind: "note", title: "Sample private", tags: ["no-cloud"], data: { text: "secret-note" } });
    const message = "Tell me about my saved sample project";
    const initial = await data.runtime.execute({ message });
    assert.equal(initial.status, "confirmation_required");
    assert.equal(sent, "");
    if (initial.status !== "confirmation_required") return;
    assert.equal(data.runtime.conversation.snapshot("local").pending?.id, initial.confirmation.id);
    const confirmed = await data.runtime.execute({ message, confirmationId: initial.confirmation.id });
    assert.equal(confirmed.status, "ok");
    assert.equal(calls, 2);
    assert.match(sent, /Sample project/);
    assert.doesNotMatch(sent, /secret-note|Sample private/);
    assert.equal(data.runtime.conversation.snapshot("local").pending, null);
  } finally { await data.cleanup(); }
});

test("unrecognized model tools cannot invoke actions or change the Vault", async () => {
  const data = await fixture({ id: "mock", async generate() { return { text: "", model: "mock", output: [], toolCalls: [{ callId: "bad", name: "send_email", arguments: "{}" }] }; } });
  try {
    assert.equal((await data.runtime.execute({ message: "Send an email" })).status, "error");
    assert.deepEqual(await data.vault.search({}), []);
  } finally { await data.cleanup(); }
});

test("denying a context request retains chat, rejects stale approval and shares nothing", async () => {
  let calls = 0;
  const data = await fixture({ id: "mock", async generate() {
    calls++;
    return { text: "", model: "mock", output: [], toolCalls: [{ callId: "read", name: "search_vault", arguments: '{"query":"sample"}' }] };
  } });
  try {
    const message = "Tell me about the saved sample project";
    const initial = await data.runtime.execute({ message });
    assert.equal(initial.status, "confirmation_required");
    if (initial.status !== "confirmation_required") return;
    assert.equal(data.runtime.cancelConfirmation(), true);
    assert.equal(data.runtime.conversation.snapshot("local").messages.length, 1);
    assert.equal(data.runtime.conversation.snapshot("local").pending, null);
    const stale = await data.runtime.execute({ message, confirmationId: initial.confirmation.id });
    assert.equal(stale.status, "error");
    assert.equal(calls, 1);
  } finally { await data.cleanup(); }
});

test("malformed tool arguments fail closed and cannot bypass the context gate", async () => {
  const data = await fixture({ id: "mock", async generate() {
    return { text: "", model: "mock", output: [], toolCalls: [{ callId: "read", name: "search_vault", arguments: '{"query":"sample","extra":"secret"}' }] };
  } });
  try {
    assert.equal((await data.runtime.execute({ message: "Tell me about the saved sample project" })).status, "error");
    assert.equal(data.runtime.conversation.snapshot("local").pending, null);
  } finally { await data.cleanup(); }
});

test("overlapping voice and text requests cannot overwrite a pending turn", async () => {
  let release!: (value: { text: string; model: string }) => void;
  const answer = new Promise<{ text: string; model: string }>((resolve) => { release = resolve; });
  const data = await fixture({ id: "mock", async generate() { return answer; } });
  try {
    const first = data.runtime.execute({ message: "Hello", source: "voice" });
    const second = await data.runtime.execute({ message: "Other request", source: "text" });
    assert.equal(second.status, "error");
    assert.equal(data.runtime.clearConversation(), false);
    assert.equal(data.runtime.cancelConfirmation(), false);
    release({ text: "Hello back", model: "mock" });
    assert.equal((await first).status, "ok");
    assert.equal(data.runtime.conversation.snapshot("local").messages.length, 2);
  } finally { release({ text: "cleanup", model: "mock" }); await data.cleanup(); }
});

test("the account check is offered only for account questions and only where the owner allowed the login", async () => {
  const requests: LanguageModelRequest[] = [];
  const provider: LanguageModelProvider = { id: "mock", async generate(request) { requests.push(request); return { text: "Okay.", model: "mock" }; } };
  const offered = async (message: string, loginSites?: Array<{ id: string; label: string }>) => {
    const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
      catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled: true, ...(loginSites ? { loginSites } : {}) }), checkAccount: async () => ({}) });
    await brain.reply("s", [{ role: "user", content: message }], { requestId: "r", sessionId: "s", message } as never, "voice");
    return requests.at(-1)!.tools?.some(({ name }) => name === "check_my_account") ?? false;
  };
  const sites = [{ id: "portal", label: "Student portal" }];
  assert.equal(await offered("What is my attendance?", sites), true);
  assert.equal(await offered("bro see if you can see my attandance now", sites), true);
  assert.equal(await offered("मेरी अटेंडेंस कितनी है", sites), true);
  assert.equal(await offered("What is my attendance?"), false);
  assert.equal(await offered("Tell me a joke", sites), false);
});

test("'check it again' after an account check looks again instead of repeating the old answer (2026-12-26)", async () => {
  let looks = 0;
  let offered = false;
  const args = JSON.stringify({ site: "portal", url: "" });
  const provider: LanguageModelProvider = { id: "mock", async generate(asked) {
    if (asked.continuation?.length) return { text: "Looked.", model: "mock" };
    offered = asked.tools?.some(({ name }) => name === "check_my_account") ?? false;
    if (!offered) return { text: "No tool.", model: "mock" };
    return { text: "", model: "mock", output: [{ type: "function_call", call_id: "a", name: "check_my_account", arguments: args }], toolCalls: [{ callId: "a", name: "check_my_account", arguments: args }] };
  } };
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled: true, loginSites: [{ id: "portal", label: "Student portal" }] }),
    checkAccount: async () => { looks++; return { signedOut: true }; } });
  const say = (message: string) => brain.reply("s", [{ role: "user", content: message }], { requestId: "r", sessionId: "s", message } as never, "text");
  await say("check it again");
  assert.equal(looks, 0, "nothing was checked before");
  await say("can you check my portal now, its signed inn");
  await say("check it again");
  await say("I signed inn");
  assert.equal(looks, 3);
  await say("Tell me a joke");
  assert.equal(offered, false);
});

test("an app or a page in the owner's own browser is opened on the PC, not in Bakshi's browser (2026-12-24)", async () => {
  let request: LanguageModelRequest | undefined;
  let known = true;
  const opened: unknown[] = [];
  const args = JSON.stringify({ items: [{ name: "Brave", url: "https://music.youtube.com/" }], split: false });
  const provider: LanguageModelProvider = { id: "mock", async generate(asked) {
    request = asked;
    if (asked.continuation?.length || !asked.tools?.some(({ name }) => name === "open_on_pc")) return { text: "No tool.", model: "mock" };
    return { text: "", model: "mock", output: [{ type: "function_call", call_id: "a", name: "open_on_pc", arguments: args }], toolCalls: [{ callId: "a", name: "open_on_pc", arguments: args }] };
  } };
  const tools = new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore(), 60_000, { enableTrustedWrites: true }), new MemoryLogger());
  tools.register({ name: "computer.desktop.open", description: "x", risk: "consequential_write", permissionScope: "x", execute: async () => ({}) });
  const brain = new ConversationBrain(provider, tools, {
    desktop: { prepare: async () => ({ input: { items: [], split: false }, known }), open: async input => { opened.push(input); return { succeeded: true, say: "Opened music.youtube.com in your Brave.", opened: [], failed: [], note: "" }; } },
    openKnownSite: async () => assert.fail("Bakshi's own browser"),
    catalog: async () => ({ apps: ["notepad"], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled: true, youtubeMusicEnabled: true, desktop: true }),
  });
  const say = (message: string) => brain.reply("s", [{ role: "user", content: message }], { requestId: "r", sessionId: "s", message } as never, "voice");
  assert.equal(await say("Hey Bro, Can You Open YouTube Music in Brave?"), "Opened music.youtube.com in your Brave.");
  assert.equal(opened.length, 1);
  const names = request!.tools!.map(({ name }) => name);
  for (const other of ["open_own_browser", "open_computer_app", "play_media_search", "play_on_youtube_music"]) assert.ok(!names.includes(other), other);
  await say("split the screen with WhatsApp and Word");
  assert.equal(opened.length, 2);
  await say("open the library website");
  assert.ok(request!.tools!.some(({ name }) => name === "open_own_browser"), "a site without a named browser may still be his own");
  known = false;
  const before = opened.length;
  await assert.rejects(say("open YouTube Music in Brave"), /approval|permission|confirm/i);
  assert.equal(opened.length, before, "something new waits for the owner's click");
});

test("after a robot check he looks again instead of guessing, and a plain lookup stays off search engines (2026-12-24)", async () => {
  let request: LanguageModelRequest | undefined;
  let blockedJob: { goal: string; host: string } | undefined = { goal: "next match", host: "www.google.com" };
  let looked = 0;
  let url = "https://www.google.com/";
  const provider: LanguageModelProvider = { id: "mock", async generate(asked) {
    request = asked;
    const last = asked.continuation?.at(-1) as { output?: string } | undefined;
    if (last?.output) return { text: last.output, model: "mock" };
    const name = asked.tools!.some(tool => tool.name === "continue_on_website") ? "continue_on_website" : "do_on_website";
    const args = JSON.stringify(name === "do_on_website" ? { url, name: "x", goal: "next match" } : {});
    return { text: "", model: "mock", output: [{ type: "function_call", call_id: "a", name, arguments: args }], toolCalls: [{ callId: "a", name, arguments: args }] };
  } };
  const jobs: string[] = [];
  const brain = new ConversationBrain(provider, new ToolRegistry(new PermissionService(new MemoryPermissionGrantStore()), new MemoryLogger()), {
    siteJob: async input => { jobs.push(input.url); return { state: "done", answer: "On Sunday." }; },
    goOnSiteJob: async () => { looked++; return { state: "done", answer: "They play on Sunday." }; },
    catalog: async () => ({ apps: [], projectApps: [], projects: [], webSearch: false, ownBrowserEnabled: true, ...(blockedJob ? { blockedJob } : {}) }),
  });
  const say = (message: string) => brain.reply("s", [{ role: "user", content: message }], { requestId: "r", sessionId: "s", message } as never, "voice");
  assert.equal(await say("You see it's in your browser. Can you tell me?"), "They play on Sunday.");
  assert.equal(looked, 1);
  assert.match(String(request!.system), /never say what it shows now/);
  blockedJob = undefined;
  assert.match(await say("when is the next Barcelona match?"), /robot check/);
  assert.deepEqual(jobs, []);
  url = "https://www.fcbarcelona.com/";
  assert.equal(await say("when is the next Barcelona match?"), "On Sunday.");
});

test("a lesson rule that starts with 'remember' reaches the teacher; other things to remember stay notes (2026-12-24)", async () => {
  const data = await fixture({ id: "mock", async generate() { return { text: "Teacher.", model: "mock" }; } });
  try {
    const rule = await data.runtime.execute({ message: "Remember, after each topic we solve its tutorial questions, then move on." });
    assert.equal("human" in rule && rule.human, "Teacher.");
    await data.runtime.execute({ message: "Remember that my locker number is 14" });
    assert.deepEqual((await data.vault.search({ text: "locker", limit: 5 })).length, 1);
    assert.deepEqual((await data.vault.search({ text: "tutorial", limit: 5 })).length, 0);
  } finally { await data.cleanup(); }
});
