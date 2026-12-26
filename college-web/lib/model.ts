import { ModelProviderError, statusToErrorCode } from "../../core/llm.ts";
import { dollars } from "./config.ts";
import { LimitReached, type Source } from "./db.ts";
import { site } from "./site.ts";

type Block = { type: "text"; text: string } | { type: "image"; source: { type: "base64"; media_type: string; data: string } };
export interface Ask {
  student: string;
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string | Block[] }>;
  maxTokens?: number;
  effort?: "low" | "medium";
  search?: boolean;
  onText?: (text: string) => void;
}
export interface Answer { text: string; sources: Source[]; usage: { inputTokens: number; outputTokens: number }; cut: boolean; model: string }

/** What came with one line of the stream. `stop` is there only when the answer is finished. */
interface Heard { text?: string; source?: { url?: unknown; title?: unknown }; input?: number; output?: number; searches?: number; stop?: "end" | "cut" | "refused" }
interface Ai {
  model: string;
  /** Dollars per million tokens, and per search. */
  price: (input: number) => { input: number; output: number };
  request: (ask: Ask) => { path: string; headers: Record<string, string>; body: object };
  hear: (event: never) => Heard;
}

const MAX_SEARCHES = 2;
const SEARCH_PRICE = 0.01;
/** What the results of one search can add to the prompt; generous, because it is only set aside. */
const SEARCH_TOKENS = 60_000;
const PICTURE_TOKENS = 5_000;
const number = (value: unknown) => typeof value === "number" && value >= 0 ? value : undefined;

/** Prices from platform.claude.com, 2026-12-24. A prompt over 100,000 tokens costs five times as much. */
const claude: Ai = {
  model: "claude-haiku-5-5",
  price: input => input > 100_000 ? { input: 0.5, output: 2.5 } : { input: 0.1, output: 0.5 },
  request: ({ system, messages, maxTokens, effort, search }) => ({
    path: "https://api.anthropic.com/v1/messages",
    headers: { "x-api-key": process.env.ANTHROPIC_API_KEY!.trim(), "anthropic-version": "2026-10-21" },
    body: {
      model: "claude-haiku-5-5", max_tokens: maxTokens, stream: true, output_config: { effort }, system, messages,
      ...(search ? { tools: [{ type: "web_search_20250305", name: "web_search", max_uses: MAX_SEARCHES, user_location: { type: "approximate", country: "IN", timezone: "Asia/Kolkata" } }] } : {}),
    },
  }),
  hear: (event: { type: string; message?: { usage?: Record<string, unknown> }; usage?: Record<string, unknown>; delta?: { type?: string; text?: string; stop_reason?: string; citation?: Heard["source"] } }) => {
    if (event.type === "error") throw new ModelProviderError("unavailable");
    const usage = event.type === "message_start" ? event.message?.usage : event.type === "message_delta" ? event.usage : undefined;
    const cached = (number(usage?.cache_creation_input_tokens) ?? 0) + (number(usage?.cache_read_input_tokens) ?? 0);
    const reason = event.type === "message_delta" ? event.delta?.stop_reason : undefined;
    return {
      ...(event.delta?.type === "text_delta" ? { text: event.delta.text } : {}),
      ...(event.delta?.type === "citations_delta" ? { source: event.delta.citation } : {}),
      input: number(usage?.input_tokens) === undefined ? undefined : number(usage?.input_tokens)! + cached,
      output: number(usage?.output_tokens),
      searches: number((usage?.server_tool_use as { web_search_requests?: unknown } | undefined)?.web_search_requests),
      // shortcut: a paused search turn is shown as far as it got; continue it when students see cut answers.
      ...(reason ? { stop: reason === "end_turn" ? "end" : reason === "refusal" ? "refused" : "cut" } : {}),
    };
  },
};

/** The same model as Bakshi on the PC. Prices from ai.google.dev, 2026-12-24; thinking counts as output. */
const gemini: Ai = {
  model: "gemini-3.5-flash-lite",
  price: () => ({ input: 0.3, output: 2.5 }),
  request: ({ system, messages, maxTokens }) => ({
    path: "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse",
    headers: { "x-goog-api-key": process.env.GEMINI_API_KEY!.trim() },
    body: {
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map(({ role, content }) => ({ role: role === "user" ? "user" : "model",
        parts: typeof content === "string" ? [{ text: content }] : content.map(block => block.type === "text" ? { text: block.text } : { inlineData: { mimeType: block.source.media_type, data: block.source.data } }) })),
      generationConfig: { maxOutputTokens: maxTokens },
    },
  }),
  hear: (event: { error?: unknown; promptFeedback?: { blockReason?: string }; candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>; usageMetadata?: Record<string, unknown> }) => {
    if (event.error) throw new ModelProviderError("unavailable");
    const [candidate] = event.candidates ?? [];
    const usage = event.usageMetadata;
    const reason = event.promptFeedback?.blockReason ? "blocked" : candidate?.finishReason;
    return {
      text: candidate?.content?.parts?.map(part => part.thought ? "" : part.text ?? "").join(""),
      input: number(usage?.promptTokenCount),
      output: usage && (number(usage.candidatesTokenCount) ?? 0) + (number(usage.thoughtsTokenCount) ?? 0),
      ...(reason ? { stop: reason === "STOP" ? "end" : reason === "MAX_TOKENS" ? "cut" : "refused" } : {}),
    };
  },
};

export interface AiFacts { company: "Google" | "Anthropic"; free: boolean; search: boolean }

/** Which model answers; nothing when the settings are not complete. A Gemini key needs its plan named: it decides what students are told and whether money is counted. */
export function ai(): AiFacts | undefined {
  if (process.env.GEMINI_API_KEY?.trim()) {
    const plan = process.env.GEMINI_PLAN?.trim();
    // Google's own search needs the paid plan and is not built here.
    return plan === "free" || plan === "paid" ? { company: "Google", free: plan === "free", search: false } : undefined;
  }
  return process.env.ANTHROPIC_API_KEY?.trim() ? { company: "Anthropic", free: false, search: true } : undefined;
}
const chosen = ({ company }: AiFacts) => company === "Google" ? gemini : claude;
export const modelOf = (facts: AiFacts): string => chosen(facts).model;

/** In millionths of a dollar. */
export function cost(facts: AiFacts, input: number, output: number, searches = 0): number {
  if (facts.free) return 0;
  const price = chosen(facts).price(input);
  return dollars((input * price.input + output * price.output) / 1e6 + searches * SEARCH_PRICE);
}

export const picture = (jpeg: Buffer): Block => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg.toString("base64") } });

/** A pretend model on this computer, for tests and for trying the pages without spending anything. */
function address(real: string): string {
  const test = process.env.COLLEGE_TEST_MODEL;
  if (test && /^http:\/\/127\.0\.0\.1:\d+$/.test(test) && process.env.NODE_ENV !== "production") return test + new URL(real).pathname;
  return real;
}

/** Google says in the refusal which limit it was and how long to wait. Only that is read from it. */
async function refusal(response: Response): Promise<{ day: boolean; wait: number }> {
  if (response.status !== 429) { await response.body?.cancel(); return { day: false, wait: 0 }; }
  const text = (await response.text().catch(() => "")).slice(0, 16_384);
  return { day: /PerDay/.test(text), wait: Number(/"retryDelay":\s*"(\d+)/.exec(text)?.[1] ?? 0) * 1_000 };
}
/** "Busy" is often over in seconds: the first real lesson got one with nobody else there (2026-12-26). */
const WAITS = [2_000, 6_000, 15_000];
const LONGEST = 30_000;

/** The only place that asks a model: every call is paid for from the caps first. */
export async function askModel(asked: Ask): Promise<Answer> {
  const facts = ai();
  if (!facts) throw new ModelProviderError("configuration");
  const ask = { maxTokens: 16_000, effort: "medium" as const, ...asked, search: facts.search && asked.search === true };
  const { model, request, hear } = chosen(facts);
  // One token is at least two bytes in the languages students write in here; pictures are counted apart.
  const texts = ask.messages.flatMap(({ content }) => typeof content === "string" ? [content] : content.flatMap(block => block.type === "text" ? [block.text] : []));
  const pictures = ask.messages.flatMap(({ content }) => typeof content === "string" ? [] : content.filter(({ type }) => type === "image")).length;
  const most = Math.ceil((Buffer.byteLength(ask.system) + texts.reduce((sum, text) => sum + Buffer.byteLength(text), 0)) / 2) + 1_000 + pictures * PICTURE_TOKENS + (ask.search ? MAX_SEARCHES * SEARCH_TOKENS : 0);
  const settle = site().db.hold(ask.student, cost(facts, most, ask.maxTokens, ask.search ? MAX_SEARCHES : 0));

  const { path, headers, body } = request(ask);
  let response: Response;
  for (let tries = 0; ; tries++) {
    try {
      response = await fetch(address(path), { method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(240_000), headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
    } catch (error) {
      // Never reached it: nothing was spent. After a timeout nobody knows, so the money stays set aside.
      if (["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN"].includes(String((error as { cause?: { code?: unknown } }).cause?.code))) settle(0);
      throw new ModelProviderError((error as Error).name === "TimeoutError" ? "timeout" : "unavailable");
    }
    if (response.ok && response.body) break;
    const { day, wait } = await refusal(response);
    if (!day && wait <= LONGEST && tries < WAITS.length && [429, 500, 503, 529].includes(response.status)) {
      console.log(JSON.stringify({ at: new Date().toISOString(), what: `the model answered ${response.status}, trying again` }));
      await new Promise(done => setTimeout(done, process.env.COLLEGE_TEST_MODEL ? 5 : Math.max(wait, WAITS[tries]!)));
      continue;
    }
    settle(0);
    if (day) throw new LimitReached("Bakshi's free answers for today are used up for everyone. They come back at about 1:30 pm. Your chats, files and PDFs stay open.");
    throw new ModelProviderError(statusToErrorCode(response.status));
  }

  let text = "";
  let rest = "";
  const got = { input: 0, output: 0, searches: 0, stop: undefined as Heard["stop"] };
  const sources = new Map<string, Source>();
  const read = (line: string) => {
    if (!line.startsWith("data:")) return;
    const heard = hear(JSON.parse(line.slice(5)) as never);
    got.input = heard.input ?? got.input;
    got.output = heard.output ?? got.output;
    got.searches = heard.searches ?? got.searches;
    got.stop = heard.stop ?? got.stop;
    if (heard.text) { text += heard.text; ask.onText?.(heard.text); }
    const { url, title } = heard.source ?? {};
    if (typeof url === "string" && /^https?:\/\//.test(url)) sources.set(url, { url, title: typeof title === "string" && title ? title.slice(0, 200) : new URL(url).hostname });
  };
  try {
    const decoder = new TextDecoder();
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop()!;
      lines.forEach(read);
    }
    read(rest);
  } catch (error) {
    throw error instanceof ModelProviderError ? error : new ModelProviderError((error as Error).name === "TimeoutError" ? "timeout" : "invalid_response");
  }
  // Only a finished answer tells what it really cost; after a broken one the full amount stays counted.
  if (!got.stop) throw new ModelProviderError("invalid_response");
  settle(cost(facts, got.input, got.output, got.searches));
  const done = { usage: { inputTokens: got.input, outputTokens: got.output }, model };
  if (got.stop === "refused") return { ...done, text: text.trim() || "I can't help with that one. Is there something else from your course you want to work on?", sources: [], cut: false };
  if (!text.trim()) throw new ModelProviderError("invalid_response");
  return { ...done, text: text.trim(), sources: [...sources.values()].slice(0, 8), cut: got.stop === "cut" };
}
