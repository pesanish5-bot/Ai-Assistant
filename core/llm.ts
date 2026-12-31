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
  /** One JPEG that belongs to the last message. Only GeminiGenerateProvider sends it. */
  picture?: Buffer;
  /** Room for a page that is longer than a chat answer. Only GeminiGenerateProvider raises its limit to it. */
  maxOutputTokens?: number;
  /** Everything written so far, again and again while `generate` works; the returned answer replaces it. Only GeminiGenerateProvider calls it. */
  onDraft?: (text: string) => void;
}

export interface LanguageModelResponse {
  text: string;
  model: string;
  /** Provider id that actually produced this response (after any fallback). */
  provider?: string;
  output?: Record<string, unknown>[];
  toolCalls?: ModelToolCall[];
  /** Why Google stopped before the end, such as MAX_TOKENS; ENDED or ERROR when its stream broke off. */
  stopped?: string;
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
/** For an hour after a refusal live facts are looked up in Bakshi's own browser instead, which is free. */
export const searchRefusal = { until: 0 };

/** Google refuses Search without billing or past its limit; the talk goes on without it. Any other error stays an error. */
function searchRefused(request: LanguageModelRequest, error: unknown): LanguageModelRequest {
  if (!request.geminiSearch || !(error instanceof ModelProviderError) || !["rate_limit", "configuration", "authentication"].includes(error.code)) throw error;
  searchRefusal.until = Date.now() + 60 * 60_000;
  return { ...request, geminiSearch: undefined,
    system: request.system + "\nGoogle refused the live search this time (it needs billing, or its limit is reached). If the answer needs a live fact, say that you could not check it this time and that they can ask once more, then you try another way; never invent it." };
}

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
        maxOutputTokens: Math.max(this.options.maxOutputTokens, request.maxOutputTokens ?? 0),
        ...(request.responseFormat === "json" ? { responseMimeType: "application/json" } : {}),
      },
      ...(tools.length ? { tools } : {}),
      ...(circulateToolContext ? { toolConfig: { includeServerSideToolInvocations: true } } : {}),
    };
  }

  async generate(request: LanguageModelRequest): Promise<LanguageModelResponse> {
    if (!this.options.apiKey) throw new ModelProviderError("configuration");
    const body = this.requestBody(request);
    // A search may be billed, and a long answer without tools is slow for a good reason: those are asked once.
    if (!request.tools?.length || request.geminiSearch) {
      try { return await this.generateOnce(body, new AbortController().signal); }
      catch (error) { return this.generate(searchRefused(request, error)); }
    }
    return this.generateInPieces(body, request.onDraft);
  }

  /**
   * Choosing a tool only returns text, so asking again cannot run anything twice. Read piece by piece, so that
   * "slow" means "has not begun": waiting for the whole text asked Google three times for every long lesson answer (2026-12-28).
   */
  private async generateInPieces(body: Record<string, unknown>, onDraft?: (text: string) => void): Promise<LanguageModelResponse> {
    const begin = () => firstAnswer(async (signal) => {
      const pieces = this.openPieces(body, signal);
      return { pieces, first: await pieces.next() };
    }, this.options.slowStartMs ?? SLOW_START_MS);
    // Google was too busy for one moment, and the lesson ended there (2026-12-29): once more after a short wait.
    const { value: { pieces, first }, stop } = await begin().catch(async (error) => {
      if (!(error instanceof ModelProviderError) || error.code !== "rate_limit") throw error;
      await new Promise((resolve) => setTimeout(resolve, (this.options.slowStartMs ?? SLOW_START_MS) * 1.5));
      return begin();
    });
    const parts: unknown[] = [];
    let usageMetadata: unknown;
    let finishReason: unknown;
    let broken = "ENDED";
    let said = "";
    try {
      for (let piece = first; !piece.done; piece = await pieces.next()) {
        parts.push(...geminiParts(piece.value));
        usageMetadata = piece.value.usageMetadata ?? usageMetadata;
        const problem = asRecord(piece.value.error);
        if (problem) broken = `ERROR ${String(problem.status ?? problem.code ?? "").slice(0, 40)}`;
        finishReason = asRecord((piece.value.candidates as unknown[] | undefined)?.[0])?.finishReason ?? finishReason;
        const text = geminiStreamDelta(piece.value);
        if (text) { said += text; onDraft?.(said); }
      }
    } catch (error) {
      throw error instanceof ModelProviderError ? error : new ModelProviderError(error instanceof Error && /Timeout|Abort/.test(error.name) ? "timeout" : "unavailable");
    } finally { stop(); }
    if (!finishReason && said) {
      // Google's stream closed in the middle of a page, twice in a row (2026-12-29); in one piece the answer is whole or fails openly.
      console.warn(JSON.stringify({ event: "answer.broke", reason: broken, letters: said.length }));
      // Too busy to finish is also too busy one moment later: now, after 3 seconds and after 7 more.
      for (const wait of [0, 1.5, 4]) {
        await new Promise((resolve) => setTimeout(resolve, (this.options.slowStartMs ?? SLOW_START_MS) * wait));
        try { return await this.generateOnce(body, new AbortController().signal); }
        catch (error) { if (!(error instanceof ModelProviderError) || !["rate_limit", "unavailable"].includes(error.code)) break; }
      }
      // The part that came is better than nothing.
    }
    return parseGeminiResponse({ candidates: [{ content: { parts }, finishReason: finishReason ?? broken }], usageMetadata }, this.options.model, body.toolConfig ? this.toolContext : undefined);
  }

  private async generateOnce(body: Record<string, unknown>, signal: AbortSignal): Promise<LanguageModelResponse> {
    let response: Response;
    try {
      response = await this.fetcher(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.options.model)}:generateContent`,
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(this.options.timeoutMs)]),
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
    if (request.geminiSearch) {
      let started = false;
      try { for await (const text of open(new AbortController().signal)) { started = true; yield text; } }
      catch (error) {
        if (started) throw error;
        yield* this.streamText(searchRefused(request, error));
      }
    } else yield* firstToStart(open, this.options.slowStartMs ?? SLOW_START_MS);
  }

  private async *openStream(request: LanguageModelRequest, signal: AbortSignal): AsyncGenerator<string> {
    const body = this.requestBody(request);
    let said = "", finishReason: unknown;
    for await (const piece of this.openPieces(body, signal)) {
      finishReason = asRecord((piece.candidates as unknown[] | undefined)?.[0])?.finishReason ?? finishReason;
      const text = geminiStreamDelta(piece);
      if (text) { said += text; yield text; }
    }
    if (!said) throw new ModelProviderError("invalid_response");
    if (/[\p{P}\p{S}]\s*$/u.test(said) || finishReason === "MAX_TOKENS") return;
    // "Thanks for making the time to chat" and then nothing (2026-12-31). What was said stands already, so only the rest is asked for.
    console.warn(JSON.stringify({ event: "answer.broke", reason: finishReason ?? "ENDED", letters: said.length, talk: true }));
    if (finishReason || request.geminiSearch) return;
    try {
      const { text } = await this.generateOnce({ ...body, contents: [...body.contents as unknown[], { role: "model", parts: [{ text: said }] },
        { role: "user", parts: [{ text: "Your answer broke off there. Write only the rest of it, from the next word on." }] }] }, signal);
      yield `${/\s$/.test(said) ? "" : " "}${text}`;
    } catch { yield "…"; }
  }

  private async *openPieces(body: Record<string, unknown>, signal: AbortSignal): AsyncGenerator<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.fetcher(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.options.model)}:streamGenerateContent?alt=sse`,
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(this.options.timeoutMs)]),
          headers: { "x-goog-api-key": this.options.apiKey, "Content-Type": "application/json" },
          body: JSON.stringify(body),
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
          yield payload;
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}

/**
 * Gemini often starts in 1.3 s but sometimes sits 4-9 s, twice in a row too (owner's talk,
 * 2026-12-23). Every `slowMs` without an answer, ask once more, at most three requests in all,
 * and use whichever answers first.
 */
const SLOW_START_MS = 1_800;
const MAX_ASKS = 3;

async function firstAnswer<T>(ask: (signal: AbortSignal) => Promise<T>, slowMs: number): Promise<{ value: T; stop: () => void }> {
  const aborts: AbortController[] = [];
  const runs: Array<Promise<{ value: T; index: number }>> = [];
  const stop = (keep = -1) => aborts.forEach((abort, index) => { if (index !== keep) abort.abort(); });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    while (true) {
      const index = aborts.push(new AbortController()) - 1;
      const run = ask(aborts[index].signal).then((value) => ({ value, index }));
      run.catch(() => {}); // a loser's abort is expected
      runs.push(run);
      const slow = new Promise<null>((resolve) => { if (runs.length < MAX_ASKS) timer = setTimeout(() => resolve(null), slowMs); });
      const winner = await Promise.race([Promise.any(runs), slow]);
      clearTimeout(timer);
      if (!winner) continue;
      stop(winner.index);
      return { value: winner.value, stop: () => stop() };
    }
  } catch (error) {
    clearTimeout(timer);
    stop();
    throw error instanceof AggregateError ? error.errors[0] : error;
  }
}

async function* firstToStart(open: (signal: AbortSignal) => AsyncGenerator<string>, slowMs: number): AsyncGenerator<string> {
  const { value: { stream, result }, stop } = await firstAnswer(async (signal) => {
    const stream = open(signal);
    return { stream, result: await stream.next() };
  }, slowMs);
  try {
    if (result.done) return;
    yield result.value;
    yield* stream;
  } finally {
    stop();
  }
}

function geminiParts(payload: Record<string, unknown>): unknown[] {
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const content = asRecord(asRecord(candidates[0])?.content);
  return Array.isArray(content?.parts) ? content.parts : [];
}

function geminiStreamDelta(payload: Record<string, unknown>): string {
  const pieces: string[] = [];
  for (const value of geminiParts(payload)) {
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
  if (request.picture) push("user", [{ inlineData: { mimeType: "image/jpeg", data: request.picture.toString("base64") } }]);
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
  const parts = geminiParts(payload).map(asRecord).filter((part) => part !== null);
  const text: string[] = [];
  const toolCalls: ModelToolCall[] = [];
  const output: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (typeof part.text === "string") text.push(part.text);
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
  // One answer can come in pieces that end in the middle of a sentence: "Not" and " quite!" stood on two lines (2026-12-27).
  const said = text.join("").trim();
  if ((!said && !toolCalls.length) || toolCalls.length > 1) throw new ModelProviderError("invalid_response");
  const count = asRecord(payload.usageMetadata);
  const tokens = (key: string) => typeof count?.[key] === "number" ? count[key] : 0;
  const why = asRecord((payload.candidates as unknown[] | undefined)?.[0])?.finishReason;
  // Thinking is billed as output.
  return { text: said, model: fallbackModel, output, toolCalls, ...(typeof why === "string" && why !== "STOP" ? { stopped: why } : {}), ...(count ? { usage: { inputTokens: tokens("promptTokenCount"), outputTokens: tokens("candidatesTokenCount") + tokens("thoughtsTokenCount") } } : {}) };
}
