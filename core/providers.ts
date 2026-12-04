import type { BrainEndpointConfig, BakshiConfig } from "./config.ts";
import {
  GeminiGenerateProvider,
  ModelProviderError,
  OpenAIResponsesProvider,
  probeEndpoint,
  statusToErrorCode,
  transportErrorCode,
  type LanguageModelProvider,
  type LanguageModelRequest,
  type LanguageModelResponse,
  type ModelTier,
  type ModelToolCall,
  type ProviderHealth,
} from "./llm.ts";
import type { Logger } from "./observability.ts";

const MAX_TOOL_ARGUMENT_CHARACTERS = 4_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** Read `data:` payloads from a server-sent-event body. Malformed frames are skipped. */
async function* sseJson(body: ReadableStream<Uint8Array>): AsyncIterable<Record<string, unknown>> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        try {
          const parsed = asRecord(JSON.parse(data));
          if (parsed) yield parsed;
        } catch {
          // A partial or non-JSON frame carries no text we can use.
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export interface OpenAICompatibleOptions {
  /** Reported provider id, e.g. `openrouter`, `local`, `openai-compatible`. */
  id: string;
  baseUrl: string;
  apiKey?: string;
  model: string;
  timeoutMs: number;
  maxOutputTokens: number;
  extraHeaders?: Record<string, string>;
}

/**
 * Chat Completions client for any OpenAI-compatible endpoint: OpenRouter, Groq,
 * Together, DeepSeek, and local servers such as Ollama or LM Studio.
 */
export class OpenAICompatibleChatProvider implements LanguageModelProvider {
  readonly id: string;
  private readonly options: OpenAICompatibleOptions;
  private readonly fetcher: typeof fetch;

  constructor(options: OpenAICompatibleOptions, fetcher: typeof fetch = fetch) {
    this.options = { ...options, baseUrl: options.baseUrl.replace(/\/+$/, "") };
    this.id = options.id;
    this.fetcher = fetcher;
  }

  get model(): string { return this.options.model; }

  private headers(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      ...(this.options.apiKey ? { Authorization: `Bearer ${this.options.apiKey}` } : {}),
      ...(this.options.extraHeaders ?? {}),
    };
  }

  healthCheck(): Promise<ProviderHealth> {
    const { "Content-Type": _contentType, ...headers } = this.headers();
    return probeEndpoint(this.fetcher, {
      url: `${this.options.baseUrl}/models`,
      headers,
      provider: this.id,
      model: this.options.model,
    });
  }

  private messages(request: LanguageModelRequest): Record<string, unknown>[] {
    const messages: Record<string, unknown>[] = [{ role: "system", content: request.system }];
    for (const message of request.messages) {
      if (message.content.trim()) messages.push({ role: message.role, content: message.content });
    }
    for (const item of request.continuation ?? []) {
      if (item.type === "function_call" && typeof item.call_id === "string" && typeof item.name === "string" && typeof item.arguments === "string") {
        const call = { id: item.call_id, type: "function", function: { name: item.name, arguments: item.arguments } };
        const last = messages.at(-1);
        // Calls from one model turn belong to a single assistant message.
        if (last?.role === "assistant" && Array.isArray(last.tool_calls)) last.tool_calls.push(call);
        else messages.push({ role: "assistant", content: null, tool_calls: [call] });
      } else if (item.type === "function_call_output" && typeof item.call_id === "string") {
        messages.push({
          role: "tool",
          tool_call_id: item.call_id,
          content: typeof item.output === "string" ? item.output : JSON.stringify(item.output ?? null),
        });
      }
    }
    return messages;
  }

  private body(request: LanguageModelRequest, stream: boolean): Record<string, unknown> {
    return {
      model: this.options.model,
      messages: this.messages(request),
      max_tokens: this.options.maxOutputTokens,
      ...(stream ? { stream: true } : {}),
      ...(request.tools?.length ? {
        tools: request.tools.map((tool) => ({
          type: "function",
          function: { name: tool.name, description: tool.description, parameters: tool.parameters },
        })),
        parallel_tool_calls: false,
      } : {}),
      ...(request.responseFormat === "json" ? { response_format: { type: "json_object" } } : {}),
    };
  }

  private async post(request: LanguageModelRequest, stream: boolean): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(`${this.options.baseUrl}/chat/completions`, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(this.options.timeoutMs),
        headers: this.headers(),
        body: JSON.stringify(this.body(request, stream)),
      });
    } catch (error) {
      throw new ModelProviderError(transportErrorCode(error));
    }
    if (!response.ok) {
      // Error bodies can echo submitted text or credentials; never read them.
      await response.body?.cancel();
      throw new ModelProviderError(statusToErrorCode(response.status));
    }
    return response;
  }

  async generate(request: LanguageModelRequest): Promise<LanguageModelResponse> {
    const response = await this.post(request, false);
    let payload: Record<string, unknown> | null;
    try { payload = asRecord(await response.json()); } catch { throw new ModelProviderError("invalid_response"); }
    const choice = asRecord(Array.isArray(payload?.choices) ? payload.choices[0] : null);
    const message = asRecord(choice?.message);
    if (!message) throw new ModelProviderError("invalid_response");

    const text = typeof message.content === "string" ? message.content.trim() : "";
    const toolCalls: ModelToolCall[] = [];
    const output: Record<string, unknown>[] = [];
    for (const value of Array.isArray(message.tool_calls) ? message.tool_calls : []) {
      const call = asRecord(value);
      const fn = asRecord(call?.function);
      if (!call || !fn || typeof fn.name !== "string") throw new ModelProviderError("invalid_response");
      const args = typeof fn.arguments === "string" ? fn.arguments : JSON.stringify(fn.arguments ?? {});
      if (args.length > MAX_TOOL_ARGUMENT_CHARACTERS) throw new ModelProviderError("invalid_response");
      const callId = typeof call.id === "string" && call.id ? call.id : `call-${toolCalls.length}-${fn.name}`;
      toolCalls.push({ callId, name: fn.name, arguments: args || "{}" });
      output.push({ type: "function_call", call_id: callId, name: fn.name, arguments: args || "{}" });
    }
    if ((!text && !toolCalls.length) || toolCalls.length > 1) throw new ModelProviderError("invalid_response");
    const usage = asRecord(payload?.usage);
    return {
      text,
      model: typeof payload?.model === "string" ? payload.model : this.options.model,
      provider: this.id,
      output,
      toolCalls,
      ...(usage ? {
        usage: {
          ...(typeof usage.prompt_tokens === "number" ? { inputTokens: usage.prompt_tokens } : {}),
          ...(typeof usage.completion_tokens === "number" ? { outputTokens: usage.completion_tokens } : {}),
        },
      } : {}),
    };
  }

  async *streamText(request: LanguageModelRequest): AsyncIterable<string> {
    if (request.tools?.length) throw new ModelProviderError("invalid_response");
    const response = await this.post(request, true);
    if (!response.body) throw new ModelProviderError("invalid_response");
    let yielded = false;
    for await (const frame of sseJson(response.body)) {
      const choice = asRecord(Array.isArray(frame.choices) ? frame.choices[0] : null);
      const delta = asRecord(choice?.delta);
      if (delta && typeof delta.content === "string" && delta.content) {
        yielded = true;
        yield delta.content;
      }
    }
    if (!yielded) throw new ModelProviderError("invalid_response");
  }
}

/** Anthropic Messages API client. Text and approved tool results only. */
export class AnthropicMessagesProvider implements LanguageModelProvider {
  readonly id = "anthropic";
  private readonly options: { apiKey: string; model: string; timeoutMs: number; maxOutputTokens: number };
  private readonly fetcher: typeof fetch;

  constructor(
    options: { apiKey: string; model: string; timeoutMs: number; maxOutputTokens: number },
    fetcher: typeof fetch = fetch,
  ) { this.options = options; this.fetcher = fetcher; }

  get model(): string { return this.options.model; }

  private headers(): Record<string, string> {
    return {
      "x-api-key": this.options.apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    };
  }

  healthCheck(): Promise<ProviderHealth> {
    const { "Content-Type": _contentType, ...headers } = this.headers();
    return probeEndpoint(this.fetcher, {
      url: `https://api.anthropic.com/v1/models/${encodeURIComponent(this.options.model)}`,
      headers,
      provider: this.id,
      model: this.options.model,
    });
  }

  private messages(request: LanguageModelRequest): Array<{ role: "user" | "assistant"; content: unknown[] }> {
    const messages: Array<{ role: "user" | "assistant"; content: unknown[] }> = [];
    // The API expects alternating roles, so adjacent same-role content is merged.
    const push = (role: "user" | "assistant", block: unknown) => {
      const last = messages.at(-1);
      if (last?.role === role) last.content.push(block);
      else messages.push({ role, content: [block] });
    };
    for (const message of request.messages) {
      if (message.content.trim()) push(message.role, { type: "text", text: message.content });
    }
    for (const item of request.continuation ?? []) {
      if (item.type === "function_call" && typeof item.call_id === "string" && typeof item.name === "string" && typeof item.arguments === "string") {
        let input: unknown = {};
        try { input = JSON.parse(item.arguments); } catch { input = {}; }
        push("assistant", { type: "tool_use", id: item.call_id, name: item.name, input: asRecord(input) ?? {} });
      } else if (item.type === "function_call_output" && typeof item.call_id === "string") {
        push("user", {
          type: "tool_result",
          tool_use_id: item.call_id,
          content: typeof item.output === "string" ? item.output : JSON.stringify(item.output ?? null),
        });
      }
    }
    return messages;
  }

  private body(request: LanguageModelRequest, stream: boolean): Record<string, unknown> {
    const messages = this.messages(request);
    if (messages.length === 0) throw new ModelProviderError("invalid_response");
    return {
      model: this.options.model,
      max_tokens: this.options.maxOutputTokens,
      system: request.responseFormat === "json"
        ? `${request.system}\nRespond with a single JSON object and nothing else.`
        : request.system,
      messages,
      ...(stream ? { stream: true } : {}),
      ...(request.tools?.length ? {
        tools: request.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          input_schema: tool.parameters,
        })),
        tool_choice: { type: "auto", disable_parallel_tool_use: true },
      } : {}),
    };
  }

  private async post(request: LanguageModelRequest, stream: boolean): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher("https://api.anthropic.com/v1/messages", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(this.options.timeoutMs),
        headers: this.headers(),
        body: JSON.stringify(this.body(request, stream)),
      });
    } catch (error) {
      if (error instanceof ModelProviderError) throw error;
      throw new ModelProviderError(transportErrorCode(error));
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new ModelProviderError(statusToErrorCode(response.status));
    }
    return response;
  }

  async generate(request: LanguageModelRequest): Promise<LanguageModelResponse> {
    const response = await this.post(request, false);
    let payload: Record<string, unknown> | null;
    try { payload = asRecord(await response.json()); } catch { throw new ModelProviderError("invalid_response"); }
    if (!payload || !Array.isArray(payload.content)) throw new ModelProviderError("invalid_response");

    const text: string[] = [];
    const toolCalls: ModelToolCall[] = [];
    const output: Record<string, unknown>[] = [];
    for (const value of payload.content) {
      const block = asRecord(value);
      if (!block) continue;
      if (block.type === "text" && typeof block.text === "string" && block.text.trim()) text.push(block.text.trim());
      if (block.type === "tool_use") {
        if (typeof block.id !== "string" || typeof block.name !== "string") throw new ModelProviderError("invalid_response");
        const args = JSON.stringify(asRecord(block.input) ?? {});
        if (args.length > MAX_TOOL_ARGUMENT_CHARACTERS) throw new ModelProviderError("invalid_response");
        toolCalls.push({ callId: block.id, name: block.name, arguments: args });
        output.push({ type: "function_call", call_id: block.id, name: block.name, arguments: args });
      }
    }
    if ((!text.length && !toolCalls.length) || toolCalls.length > 1) throw new ModelProviderError("invalid_response");
    const usage = asRecord(payload.usage);
    return {
      text: text.join("\n"),
      model: typeof payload.model === "string" ? payload.model : this.options.model,
      provider: this.id,
      output,
      toolCalls,
      ...(usage ? {
        usage: {
          ...(typeof usage.input_tokens === "number" ? { inputTokens: usage.input_tokens } : {}),
          ...(typeof usage.output_tokens === "number" ? { outputTokens: usage.output_tokens } : {}),
        },
      } : {}),
    };
  }

  async *streamText(request: LanguageModelRequest): AsyncIterable<string> {
    if (request.tools?.length) throw new ModelProviderError("invalid_response");
    const response = await this.post(request, true);
    if (!response.body) throw new ModelProviderError("invalid_response");
    let yielded = false;
    for await (const frame of sseJson(response.body)) {
      if (frame.type !== "content_block_delta") continue;
      const delta = asRecord(frame.delta);
      if (delta?.type === "text_delta" && typeof delta.text === "string" && delta.text) {
        yielded = true;
        yield delta.text;
      }
    }
    if (!yielded) throw new ModelProviderError("invalid_response");
  }
}

export interface FallbackOptions {
  logger?: Logger;
  /** How long a failed provider is skipped before it is tried first again. */
  cooldownMs?: number;
  clock?: () => number;
  /** Called with the provider that produced each successful reply. */
  onServed?: (served: { provider: string; model: string }) => void;
}

/**
 * Try providers in order. A provider that fails is skipped for a cooldown so a
 * dead primary does not add its timeout to every later turn.
 *
 * A stream only falls back before its first delta: once the user has heard part
 * of a reply, switching models would repeat or contradict it.
 */
export class FallbackProvider implements LanguageModelProvider {
  private readonly chain: LanguageModelProvider[];
  private readonly logger?: Logger;
  private readonly cooldownMs: number;
  private readonly clock: () => number;
  private readonly skipUntil = new Map<LanguageModelProvider, number>();
  private readonly onServed?: FallbackOptions["onServed"];
  private served: { provider: string; model: string } | null = null;

  constructor(chain: LanguageModelProvider[], options: FallbackOptions = {}) {
    if (chain.length === 0) throw new Error("FallbackProvider requires at least one provider.");
    this.chain = chain;
    this.logger = options.logger;
    this.cooldownMs = options.cooldownMs ?? 60_000;
    this.clock = options.clock ?? Date.now;
    this.onServed = options.onServed;
  }

  get id(): string { return this.chain[0].id; }
  get model(): string | undefined { return this.chain[0].model; }

  /** Provider that produced the most recent successful reply. */
  get lastServed(): { provider: string; model: string } | null { return this.served; }

  describe(): Array<{ provider: string; model: string }> {
    return this.chain.map((provider) => ({ provider: provider.id, model: provider.model ?? "unknown" }));
  }

  /** Healthy providers first, in configured order; cooling-down ones are still tried last. */
  private order(): LanguageModelProvider[] {
    const now = this.clock();
    const ready = this.chain.filter((provider) => (this.skipUntil.get(provider) ?? 0) <= now);
    const cooling = this.chain.filter((provider) => (this.skipUntil.get(provider) ?? 0) > now);
    return [...ready, ...cooling];
  }

  private failed(provider: LanguageModelProvider, error: ModelProviderError, next: LanguageModelProvider | undefined): void {
    this.skipUntil.set(provider, this.clock() + this.cooldownMs);
    this.logger?.log("warn", "brain.provider_failed", {
      provider: provider.id,
      model: provider.model ?? "unknown",
      code: error.code,
      fallback: next ? next.id : null,
    });
  }

  private succeeded(provider: LanguageModelProvider): void {
    this.skipUntil.delete(provider);
    this.served = { provider: provider.id, model: provider.model ?? "unknown" };
    this.onServed?.(this.served);
  }

  async generate(request: LanguageModelRequest): Promise<LanguageModelResponse> {
    const order = request.noProviderFallback ? this.chain.slice(0, 1) : this.order();
    let lastError: ModelProviderError | undefined;
    for (const [index, provider] of order.entries()) {
      try {
        const response = await provider.generate(request);
        this.succeeded(provider);
        return { ...response, provider: response.provider ?? provider.id };
      } catch (error) {
        if (!(error instanceof ModelProviderError)) throw error;
        lastError = error;
        this.failed(provider, error, order[index + 1]);
      }
    }
    throw lastError ?? new ModelProviderError("unavailable");
  }

  async *streamText(request: LanguageModelRequest): AsyncIterable<string> {
    const order = request.noProviderFallback ? this.chain.slice(0, 1) : this.order();
    let lastError: ModelProviderError | undefined;
    for (const [index, provider] of order.entries()) {
      let yielded = false;
      try {
        if (provider.streamText) {
          for await (const delta of provider.streamText(request)) {
            yielded = true;
            yield delta;
          }
        } else {
          const response = await provider.generate(request);
          if (!response.text.trim()) throw new ModelProviderError("invalid_response");
          yielded = true;
          yield response.text;
        }
        this.succeeded(provider);
        return;
      } catch (error) {
        if (!(error instanceof ModelProviderError) || yielded) throw error;
        lastError = error;
        this.failed(provider, error, order[index + 1]);
      }
    }
    throw lastError ?? new ModelProviderError("unavailable");
  }

  async healthCheck(): Promise<ProviderHealth> {
    const primary = this.chain[0];
    if (!primary.healthCheck) {
      return { ok: true, provider: primary.id, model: primary.model ?? "unknown", latencyMs: 0 };
    }
    return primary.healthCheck();
  }

  /** Health of every provider in the chain, for diagnostics. */
  async healthCheckAll(): Promise<ProviderHealth[]> {
    return Promise.all(this.chain.map(async (provider) => provider.healthCheck
      ? provider.healthCheck()
      : { ok: true, provider: provider.id, model: provider.model ?? "unknown", latencyMs: 0 }));
  }
}

/** Dispatch on the request's tier. Unconfigured tiers use the `fast` provider. */
export class RoutedProvider implements LanguageModelProvider {
  private readonly tiers: Partial<Record<ModelTier, LanguageModelProvider>> & { fast: LanguageModelProvider };

  constructor(tiers: Partial<Record<ModelTier, LanguageModelProvider>> & { fast: LanguageModelProvider }) {
    this.tiers = tiers;
  }

  get id(): string { return this.tiers.fast.id; }
  get model(): string | undefined { return this.tiers.fast.model; }

  has(tier: ModelTier): boolean { return Boolean(this.tiers[tier]); }

  private pick(request: LanguageModelRequest): LanguageModelProvider {
    return this.tiers[request.tier ?? "fast"] ?? this.tiers.fast;
  }

  describe(): Array<{ tier: ModelTier; provider: string; model: string }> {
    return (["fast", "reasoning", "coding"] as const).flatMap((tier) => {
      const provider = this.tiers[tier];
      return provider ? [{ tier, provider: provider.id, model: provider.model ?? "unknown" }] : [];
    });
  }

  generate(request: LanguageModelRequest): Promise<LanguageModelResponse> {
    return this.pick(request).generate(request);
  }

  async *streamText(request: LanguageModelRequest): AsyncIterable<string> {
    const provider = this.pick(request);
    if (provider.streamText) {
      yield* provider.streamText(request);
      return;
    }
    const response = await provider.generate(request);
    if (!response.text.trim()) throw new ModelProviderError("invalid_response");
    yield response.text;
  }

  async healthCheck(): Promise<ProviderHealth> {
    const fast = this.tiers.fast;
    if (!fast.healthCheck) return { ok: true, provider: fast.id, model: fast.model ?? "unknown", latencyMs: 0 };
    return fast.healthCheck();
  }
}

/** Build the concrete client for one configured endpoint. */
export function createEndpointProvider(
  endpoint: BrainEndpointConfig,
  fetcher: typeof fetch = fetch,
): LanguageModelProvider {
  const limits = { model: endpoint.model, timeoutMs: endpoint.timeoutMs, maxOutputTokens: endpoint.maxOutputTokens };
  switch (endpoint.provider) {
    case "gemini":
      return new GeminiGenerateProvider({ ...limits, apiKey: endpoint.apiKey ?? "" }, fetcher);
    case "openai":
      return new OpenAIResponsesProvider({ ...limits, apiKey: endpoint.apiKey ?? "" }, fetcher);
    case "anthropic":
      return new AnthropicMessagesProvider({ ...limits, apiKey: endpoint.apiKey ?? "" }, fetcher);
    case "openrouter":
      return new OpenAICompatibleChatProvider({
        ...limits,
        id: "openrouter",
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: endpoint.apiKey,
        extraHeaders: { "X-Title": "Bakshi" },
      }, fetcher);
    case "openai-compatible":
    case "local":
      if (!endpoint.baseUrl) throw new Error(`Provider "${endpoint.provider}" requires a base URL.`);
      return new OpenAICompatibleChatProvider({
        ...limits,
        id: endpoint.provider,
        baseUrl: endpoint.baseUrl,
        apiKey: endpoint.apiKey,
      }, fetcher);
  }
}

export interface BrainProviderStack {
  provider: LanguageModelProvider;
  /** True when a reasoning or coding tier is configured. */
  routed: boolean;
  /** Provider and model behind the most recent successful reply. */
  lastServed(): { provider: string; model: string } | null;
  describe(): {
    primary: { provider: string; model: string };
    fallback: { provider: string; model: string } | null;
    tiers: Array<{ tier: ModelTier; provider: string; model: string }>;
  };
  healthCheckAll(): Promise<ProviderHealth[]>;
}

/**
 * Assemble the configured brain: primary, optional fallback, optional tiers.
 * Every tier ends in the primary chain, so a failing specialist model degrades
 * to the everyday model instead of failing the turn.
 */
export function createBrainProviderStack(
  config: BakshiConfig,
  options: { logger?: Logger; fetcher?: typeof fetch } = {},
): BrainProviderStack | undefined {
  const brain = config.brain;
  if (!brain || brain.provider === "disabled") return undefined;
  if (brain.provider !== "local" && !brain.apiKey) return undefined;

  const fetcher = options.fetcher ?? fetch;
  const primary = createEndpointProvider({
    provider: brain.provider,
    model: brain.model,
    ...(brain.apiKey ? { apiKey: brain.apiKey } : {}),
    ...(brain.baseUrl ? { baseUrl: brain.baseUrl } : {}),
    timeoutMs: brain.timeoutMs,
    maxOutputTokens: brain.maxOutputTokens,
  }, fetcher);
  const fallback = config.brainFallback ? createEndpointProvider(config.brainFallback, fetcher) : undefined;
  const baseChain = fallback ? [primary, fallback] : [primary];
  let served: { provider: string; model: string } | null = null;
  const chainOptions: FallbackOptions = {
    logger: options.logger,
    onServed: (value) => { served = value; },
  };
  const everyday = new FallbackProvider(baseChain, chainOptions);

  const tierProvider = (endpoint: BrainEndpointConfig | undefined): FallbackProvider | undefined =>
    endpoint
      ? new FallbackProvider([createEndpointProvider(endpoint, fetcher), ...baseChain], chainOptions)
      : undefined;
  const reasoning = tierProvider(config.brainTiers?.reasoning);
  const coding = tierProvider(config.brainTiers?.coding);
  const routed = Boolean(reasoning || coding);
  const router = new RoutedProvider({
    fast: everyday,
    ...(reasoning ? { reasoning } : {}),
    ...(coding ? { coding } : {}),
  });

  return {
    provider: routed ? router : everyday,
    routed,
    lastServed: () => served,
    describe() {
      return {
        primary: { provider: primary.id, model: primary.model ?? brain.model },
        fallback: fallback ? { provider: fallback.id, model: fallback.model ?? "unknown" } : null,
        tiers: routed ? router.describe().filter((entry) => entry.tier !== "fast") : [],
      };
    },
    async healthCheckAll() {
      const seen = new Set<string>();
      const providers = [primary, ...(fallback ? [fallback] : []),
        ...(config.brainTiers?.reasoning ? [createEndpointProvider(config.brainTiers.reasoning, fetcher)] : []),
        ...(config.brainTiers?.coding ? [createEndpointProvider(config.brainTiers.coding, fetcher)] : []),
      ].filter((provider) => {
        const key = `${provider.id}:${provider.model}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return Promise.all(providers.map(async (provider) => provider.healthCheck
        ? provider.healthCheck()
        : { ok: true, provider: provider.id, model: provider.model ?? "unknown", latencyMs: 0 }));
    },
  };
}
