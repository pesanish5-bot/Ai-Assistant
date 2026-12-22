/** Routing hint. Providers ignore it; `RoutedProvider` uses it to pick a model. */
export type ModelTier = "fast" | "reasoning" | "coding";

export interface LanguageModelRequest {
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  /** `json` requests structured output: the reply must be a single JSON object. */
  responseFormat?: "text" | "json";
  /**
   * Provider-neutral tool transcript for the current turn:
   * `{ type: "function_call", call_id, name, arguments }` and
   * `{ type: "function_call_output", call_id, output }`. Providers may attach
   * extra fields to their own items but must tolerate items from another provider.
   */
  continuation?: Record<string, unknown>[];
  tools?: ModelFunctionTool[];
  /** Opt in to Google Search on eligible initial Gemini requests. */
  geminiSearch?: true;
  tier?: ModelTier;
  /** Approved private content must not be retried at a different provider. */
  noProviderFallback?: true;
}

export interface LanguageModelResponse {
  text: string;
  model: string;
  /** Provider id that actually produced this response (after any fallback). */
  provider?: string;
  output?: Record<string, unknown>[];
  toolCalls?: ModelToolCall[];
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
}

export interface ProviderHealth {
  ok: boolean;
  provider: string;
  model: string;
  latencyMs: number;
  /** Present when `ok` is false. Never contains upstream error text. */
  code?: ModelProviderError["code"];
}

/**
 * The one seam between Bakshi and any language model.
 *
 * - `generate` covers plain replies, tool calling (`tools` → `toolCalls`), and
 *   structured output (`responseFormat: "json"`).
 * - `streamText` is incremental text for low-latency speech.
 * - `healthCheck` verifies credentials and reachability without sending user text.
 */
export interface LanguageModelProvider {
  readonly id: string;
  readonly model?: string;
  generate(request: LanguageModelRequest): Promise<LanguageModelResponse>;
  /** Optional incremental text; tool calls still use generate(). Never yields secrets. */
  streamText?(request: LanguageModelRequest): AsyncIterable<string>;
  healthCheck?(): Promise<ProviderHealth>;
}

export interface ModelFunctionTool {
  type: "function";
  name: string;
  description: string;
  strict: true;
  parameters: Record<string, unknown>;
}

export interface ModelToolCall {
  callId: string;
  name: string;
  arguments: string;
}

export class ModelProviderError extends Error {
  readonly code: "configuration" | "authentication" | "rate_limit" | "timeout" | "unavailable" | "invalid_response";
  constructor(code: ModelProviderError["code"]) {
    super(`Language model failure: ${code}`);
    this.name = "ModelProviderError";
    this.code = code;
  }
}

/** Map an HTTP status to a safe error code. Upstream bodies are never read into errors. */
export function statusToErrorCode(status: number): ModelProviderError["code"] {
  if (status === 401 || status === 403) return "authentication";
  if (status === 429 || status === 503 || status === 529) return "rate_limit";
  if (status === 400 || status === 404 || status === 422) return "configuration";
  return "unavailable";
}

/** Classify a thrown fetch error as a timeout or a transport failure. */
export function transportErrorCode(error: unknown): ModelProviderError["code"] {
  return error instanceof Error && /Timeout|Abort/.test(error.name) ? "timeout" : "unavailable";
}

/**
 * Credential/reachability probe that sends no user text and spends no tokens:
 * a GET against the provider's model-metadata endpoint.
 */
export async function probeEndpoint(
  fetcher: typeof fetch,
  target: { url: string; headers: Record<string, string>; provider: string; model: string; timeoutMs?: number },
): Promise<ProviderHealth> {
  const started = performance.now();
  const done = (ok: boolean, code?: ModelProviderError["code"]): ProviderHealth => ({
    ok,
    provider: target.provider,
    model: target.model,
    latencyMs: Math.round(performance.now() - started),
    ...(code ? { code } : {}),
  });
  try {
    const response = await fetcher(target.url, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(target.timeoutMs ?? 8_000),
      headers: target.headers,
    });
    await response.body?.cancel();
    return response.ok ? done(true) : done(false, statusToErrorCode(response.status));
  } catch (error) {
    return done(false, transportErrorCode(error));
  }
}

/** Text and explicitly approved context only; audio/authentication never enter this provider. */
export class OpenAIResponsesProvider implements LanguageModelProvider {
  readonly id = "openai";
  private readonly options: { apiKey: string; model: string; timeoutMs: number; maxOutputTokens: number };
  private readonly fetcher: typeof fetch;

  constructor(
    options: { apiKey: string; model: string; timeoutMs: number; maxOutputTokens: number },
    fetcher: typeof fetch = fetch,
  ) { this.options = options; this.fetcher = fetcher; }

  get model(): string { return this.options.model; }

  healthCheck(): Promise<ProviderHealth> {
    return probeEndpoint(this.fetcher, {
      url: `https://api.openai.com/v1/models/${encodeURIComponent(this.options.model)}`,
      headers: { Authorization: `Bearer ${this.options.apiKey}` },
      provider: this.id,
      model: this.options.model,
    });
  }

  async generate(request: LanguageModelRequest): Promise<LanguageModelResponse> {
    if (!this.options.apiKey) throw new ModelProviderError("configuration");
    let response: Response;
    try {
      response = await this.fetcher("https://api.openai.com/v1/responses", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(this.options.timeoutMs),
        headers: { Authorization: `Bearer ${this.options.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: this.options.model,
          instructions: request.system,
          input: [...request.messages, ...(request.continuation ?? [])],
          store: false,
          include: ["reasoning.encrypted_content"],
          max_output_tokens: this.options.maxOutputTokens,
          ...(request.tools?.length ? { tools: request.tools, parallel_tool_calls: false } : {}),
          ...(request.responseFormat === "json" ? { text: { format: { type: "json_object" } } } : {}),
        }),
      });
    } catch (error) {
      throw new ModelProviderError(error instanceof Error && /Timeout|Abort/.test(error.name) ? "timeout" : "unavailable");
    }
    if (!response.ok) {
      // Provider error bodies can echo submitted text or credentials; never log/return them.
      await response.body?.cancel();
      throw new ModelProviderError(response.status === 401 || response.status === 403 ? "authentication" : response.status === 429 ? "rate_limit" : "unavailable");
    }
    let payload: Record<string, unknown>;
    try { payload = await response.json(); } catch { throw new ModelProviderError("invalid_response"); }
    if (!payload || typeof payload !== "object" || payload.status !== "completed" || !Array.isArray(payload.output)) {
      throw new ModelProviderError("invalid_response");
    }
    const output = payload.output.filter((item): item is Record<string, unknown> => item !== null && typeof item === "object");
    const text = output.filter((item) => item.type === "message" && Array.isArray(item.content))
      .flatMap((item) => item.content as Array<Record<string, unknown>>)
      .filter((item) => item && typeof item === "object" && item.type === "output_text" && typeof item.text === "string")
      .map((item) => item.text as string).join("\n").trim();
    const toolCalls = output.filter((item) => item.type === "function_call").map((item) => {
      if (typeof item.call_id !== "string" || typeof item.name !== "string" || typeof item.arguments !== "string" || item.arguments.length > 4_000) {
        throw new ModelProviderError("invalid_response");
      }
      return { callId: item.call_id, name: item.name, arguments: item.arguments };
    });
    if ((!text && !toolCalls.length) || toolCalls.length > 1) throw new ModelProviderError("invalid_response");
    return { text, model: typeof payload.model === "string" ? payload.model : this.options.model, output, toolCalls };
  }
}

type GeminiPart = Record<string, unknown>;

type GeminiToolContext = WeakMap<Record<string, unknown>, { parts: GeminiPart[]; callId?: string }>;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** Gemini's 400 can mean an invalid key or an unrelated bad request. Read only bounded machine codes. */
async function geminiErrorCode(response: Response): Promise<ModelProviderError["code"]> {
  const code = statusToErrorCode(response.status);
  if (response.status !== 400 || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    return code;
  }
  const reader = response.body.getReader();
  try {
    const decoder = new TextDecoder();
    let payload = "";
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 16_384) return code;
      payload += decoder.decode(value, { stream: true });
    }
    const parsed = asRecord(JSON.parse(payload + decoder.decode()));
    const error = asRecord(parsed?.error);
    if (error?.status === "UNAUTHENTICATED") return "authentication";
    if (Array.isArray(error?.details) && error.details.some((item: unknown) => {
      const detail = asRecord(item);
      return detail?.["@type"] === "type.googleapis.com/google.rpc.ErrorInfo"
        && (detail.reason === "API_KEY_INVALID" || detail.reason === "API_KEY_EXPIRED" || detail.reason === "API_KEY_SERVICE_BLOCKED");
    })) return "authentication";
  } catch {
    // Malformed or aborted error bodies never become user-visible.
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return code;
}

function geminiParameters(schema: Record<string, unknown>): Record<string, unknown> {
  // Gemini's `parameters` schema does not accept additionalProperties. Bakshi
  // still validates model-supplied arguments before invoking a local tool.
  return Object.fromEntries(Object.entries(schema)
    .filter(([key]) => key !== "additionalProperties")
    .map(([key, value]) => {
      const record = asRecord(value);
      return [key, Array.isArray(value)
        ? value.map((item) => {
          const nested = asRecord(item);
          return nested ? geminiParameters(nested) : item;
        })
        : record ? geminiParameters(record) : value];
    }));
}

/** Text and approved tool results only. The key stays in the request header and is never logged. */
export class GeminiGenerateProvider implements LanguageModelProvider {
  readonly id = "gemini";
  private readonly options: { apiKey: string; model: string; timeoutMs: number; maxOutputTokens: number; slowStartMs?: number };
  private readonly fetcher: typeof fetch;
  // Keep provider-specific search parts out of the transcript sent to fallback providers.
  private readonly toolContext: GeminiToolContext = new WeakMap();

  constructor(
    options: { apiKey: string; model: string; timeoutMs: number; maxOutputTokens: number; slowStartMs?: number },
    fetcher: typeof fetch = fetch,
  ) { this.options = options; this.fetcher = fetcher; }

  get model(): string { return this.options.model; }

  healthCheck(): Promise<ProviderHealth> {
    return probeEndpoint(this.fetcher, {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.options.model)}`,
      headers: { "x-goog-api-key": this.options.apiKey },
      provider: this.id,
      model: this.options.model,
    });
  }

  private requestBody(request: LanguageModelRequest): Record<string, unknown> {
    const contents = geminiContents(request, this.toolContext);
    if (contents.length === 0) throw new ModelProviderError("invalid_response");
    const functionDeclarations = request.tools?.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: geminiParameters(tool.parameters),
    })) ?? [];
    const hasFunctions = functionDeclarations.length > 0;
    const searchEnabled = request.geminiSearch && !request.continuation?.length && !request.noProviderFallback
      && (!hasFunctions || /^gemini-[34][.-]/.test(this.options.model));
    const tools = [
      ...(hasFunctions ? [{ functionDeclarations }] : []),
      ...(searchEnabled ? [{ googleSearch: {} }] : []),
    ];
    // Gemini requires context circulation for mixed tools and for replaying their results.
    // https://ai.google.dev/gemini-api/docs/generate-content/tool-combination#enable
    const circulateToolContext = (hasFunctions && searchEnabled)
      || request.continuation?.some((item) => this.toolContext.has(item));
    return {
      systemInstruction: { parts: [{ text: request.system }] },
      contents,
      generationConfig: {
        maxOutputTokens: this.options.maxOutputTokens,
        ...(request.responseFormat === "json" ? { responseMimeType: "application/json" } : {}),
      },
      ...(tools.length ? { tools } : {}),
      ...(circulateToolContext ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
    };
  }

  async generate(request: LanguageModelRequest): Promise<LanguageModelResponse> {
    if (!this.options.apiKey) throw new ModelProviderError("configuration");
    let response: Response;
    let body: Record<string, unknown>;
    try {
      body = this.requestBody(request);
      response = await this.fetcher(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.options.model)}:generateContent`,
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(this.options.timeoutMs),
          headers: { "x-goog-api-key": this.options.apiKey, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
    } catch (error) {
      throw new ModelProviderError(error instanceof Error && /Timeout|Abort/.test(error.name) ? "timeout" : "unavailable");
    }
    if (!response.ok) throw new ModelProviderError(await geminiErrorCode(response));
    let payload: Record<string, unknown>;
    try { payload = await response.json(); } catch { throw new ModelProviderError("invalid_response"); }
    return parseGeminiResponse(payload, this.options.model, body.toolConfig ? this.toolContext : undefined);
  }

  /** SSE text deltas for voice; callers must not log chunk bodies. */
  async *streamText(request: LanguageModelRequest): AsyncIterable<string> {
    if (!this.options.apiKey) throw new ModelProviderError("configuration");
    if (request.tools?.length) throw new ModelProviderError("invalid_response");
    const open = (signal: AbortSignal) => this.openStream(request, signal);
    // A search is slow for a good reason and may be billed, so it is never asked twice.
    if (request.geminiSearch) yield* open(new AbortController().signal);
    else yield* firstToStart(open, this.options.slowStartMs ?? 3_000);
  }

  private async *openStream(request: LanguageModelRequest, signal: AbortSignal): AsyncGenerator<string> {
    let response: Response;
    try {
      response = await this.fetcher(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.options.model)}:streamGenerateContent?alt=sse`,
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(this.options.timeoutMs)]),
          headers: { "x-goog-api-key": this.options.apiKey, "Content-Type": "application/json" },
          body: JSON.stringify(this.requestBody(request)),
        },
      );
    } catch (error) {
      throw new ModelProviderError(error instanceof Error && /Timeout|Abort/.test(error.name) ? "timeout" : "unavailable");
    }
    if (!response.ok) throw new ModelProviderError(await geminiErrorCode(response));
    if (!response.body) throw new ModelProviderError("invalid_response");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let yielded = false;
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
          let payload: Record<string, unknown>;
          try { payload = JSON.parse(data); } catch { continue; }
          const text = geminiStreamDelta(payload);
          if (text) {
            yielded = true;
            yield text;
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
    if (!yielded) throw new ModelProviderError("invalid_response");
  }
}

/**
 * Gemini sometimes sits 7-9 s before its first word (3 of 17 spoken turns, 2026-12-22; usually
 * 1.3 s). After `slowMs` without a word, ask once more and use whichever answer starts first.
 */
async function* firstToStart(open: (signal: AbortSignal) => AsyncGenerator<string>, slowMs: number): AsyncGenerator<string> {
  const start = () => {
    const abort = new AbortController();
    const stream = open(abort.signal);
    return { abort, first: stream.next().then((result) => ({ stream, result })) };
  };
  const runs = [start()];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const slow = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), slowMs); });
    let winner = await Promise.race([runs[0].first, slow]);
    if (!winner) {
      runs.push(start());
      winner = await Promise.any(runs.map((run) => run.first)).catch((error: AggregateError) => { throw error.errors[0]; });
    }
    if (winner.result.done) return;
    yield winner.result.value;
    yield* winner.stream;
  } finally {
    clearTimeout(timer);
    for (const run of runs) {
      run.first.catch(() => {}); // the loser's abort is expected
      run.abort.abort();
    }
  }
}

function geminiStreamDelta(payload: Record<string, unknown>): string {
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const content = asRecord(asRecord(candidates[0])?.content);
  const parts = Array.isArray(content?.parts) ? content.parts : [];
  const pieces: string[] = [];
  for (const value of parts) {
    const part = asRecord(value);
    if (part && typeof part.text === "string" && part.text) pieces.push(part.text);
  }
  return pieces.join("");
}

function geminiContents(request: LanguageModelRequest, toolContext: GeminiToolContext): Array<{ role: "user" | "model"; parts: GeminiPart[] }> {
  const contents: Array<{ role: "user" | "model"; parts: GeminiPart[] }> = [];
  const push = (role: "user" | "model", parts: GeminiPart[]) => {
    const last = contents.at(-1);
    if (last?.role === role) last.parts.push(...parts);
    else contents.push({ role, parts: [...parts] });
  };
  for (const message of request.messages) {
    if (!message.content.trim()) continue;
    push(message.role === "assistant" ? "model" : "user", [{ text: message.content }]);
  }
  const calls = new Map<string, { name: string; id?: string }>();
  for (const item of request.continuation ?? []) {
    if (item.type === "function_call" && typeof item.call_id === "string" && typeof item.name === "string" && typeof item.arguments === "string") {
      const context = toolContext.get(item);
      calls.set(item.call_id, { name: item.name, id: context?.callId });
      if (context) {
        push("model", context.parts);
        continue;
      }
      let args: unknown = {};
      try { args = JSON.parse(item.arguments); } catch { args = {}; }
      push("model", [{
        functionCall: { name: item.name, args: asRecord(args) ?? {} },
        ...(typeof item.thoughtSignature === "string" ? { thoughtSignature: item.thoughtSignature } : {}),
      }]);
    } else if (item.type === "function_call_output" && typeof item.call_id === "string") {
      const call = calls.get(item.call_id);
      if (!call?.name) throw new ModelProviderError("invalid_response");
      let parsed: unknown = item.output;
      if (typeof parsed === "string") {
        try { parsed = JSON.parse(parsed); } catch { parsed = { result: parsed }; }
      }
      push("user", [{ functionResponse: {
        name: call.name,
        response: asRecord(parsed) ?? { result: parsed },
        ...(call.id !== undefined ? { id: call.id } : {}),
      } }]);
    }
  }
  return contents;
}

function parseGeminiResponse(payload: Record<string, unknown>, fallbackModel: string, toolContext?: GeminiToolContext): LanguageModelResponse {
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const content = asRecord(asRecord(candidates[0])?.content);
  const parts = (Array.isArray(content?.parts) ? content.parts : []).map(asRecord).filter((part) => part !== null);
  const text: string[] = [];
  const toolCalls: ModelToolCall[] = [];
  const output: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (typeof part.text === "string" && part.text.trim()) text.push(part.text.trim());
    const call = asRecord(part.functionCall);
    if (call && typeof call.name === "string") {
      const args = JSON.stringify(asRecord(call.args) ?? {});
      if (args.length > 4_000) throw new ModelProviderError("invalid_response");
      const callId = `gemini-${toolCalls.length}-${call.name}`;
      toolCalls.push({ callId, name: call.name, arguments: args });
      const item = {
        type: "function_call", call_id: callId, name: call.name, arguments: args,
        ...(typeof part.thoughtSignature === "string" ? { thoughtSignature: part.thoughtSignature } : {}),
      };
      output.push(item);
      toolContext?.set(item, { parts, callId: typeof call.id === "string" ? call.id : undefined });
    }
  }
  if ((!text.length && !toolCalls.length) || toolCalls.length > 1) throw new ModelProviderError("invalid_response");
  return { text: text.join("\n"), model: fallbackModel, output, toolCalls };
}
