import { ModelProviderError, statusToErrorCode } from "../../core/llm.ts";
import { dollars } from "./config.ts";
import type { Source } from "./db.ts";
import { site } from "./site.ts";

/** Dollars per million tokens, checked on platform.claude.com on 2026-12-24. A prompt over 100,000 tokens costs five times as much. */
const PRICE = { input: 0.1, output: 0.5, longInput: 0.5, longOutput: 2.5, search: 0.01 };
const LONG = 100_000;
const MAX_SEARCHES = 2;
/** What the results of one search can add to the prompt; generous, because it is only set aside. */
const SEARCH_TOKENS = 60_000;
const PICTURE_TOKENS = 5_000;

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
export interface Answer { text: string; sources: Source[]; usage: { inputTokens: number; outputTokens: number }; cut: boolean }

export function cost(input: number, output: number, searches = 0): number {
  const long = input > LONG;
  return dollars((input * (long ? PRICE.longInput : PRICE.input) + output * (long ? PRICE.longOutput : PRICE.output)) / 1e6 + searches * PRICE.search);
}

export const picture = (jpeg: Buffer): Block => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg.toString("base64") } });

/** A pretend model on this computer, for tests and for trying the pages without spending anything. */
function endpoint(): string {
  const test = process.env.COLLEGE_TEST_MODEL;
  if (test && /^http:\/\/127\.0\.0\.1:\d+$/.test(test) && process.env.NODE_ENV !== "production") return `${test}/v1/messages`;
  return "https://api.anthropic.com/v1/messages";
}

export const configured = () => Boolean(process.env.ANTHROPIC_API_KEY?.trim());

/** The only place that asks the model: every call is paid for from the caps first. */
export async function askClaude({ student, system, messages, maxTokens = 16_000, effort = "medium", search = false, onText }: Ask): Promise<Answer> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new ModelProviderError("configuration");
  // One token is at least two bytes in the languages students write in here; pictures are counted apart.
  const texts = messages.flatMap(({ content }) => typeof content === "string" ? [content] : content.flatMap(block => block.type === "text" ? [block.text] : []));
  const pictures = messages.flatMap(({ content }) => typeof content === "string" ? [] : content.filter(({ type }) => type === "image")).length;
  const most = Math.ceil((Buffer.byteLength(system) + texts.reduce((sum, text) => sum + Buffer.byteLength(text), 0)) / 2) + 1_000 + pictures * PICTURE_TOKENS + (search ? MAX_SEARCHES * SEARCH_TOKENS : 0);
  const settle = site().db.hold(student, cost(most, maxTokens, search ? MAX_SEARCHES : 0));

  let response: Response;
  try {
    response = await fetch(endpoint(), {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(240_000),
      headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21" },
      body: JSON.stringify({
        model: "claude-haiku-5-5", max_tokens: maxTokens, stream: true, output_config: { effort }, system, messages,
        ...(search ? { tools: [{ type: "web_search_20250305", name: "web_search", max_uses: MAX_SEARCHES, user_location: { type: "approximate", country: "IN", timezone: "Asia/Kolkata" } }] } : {}),
      }),
    });
  } catch (error) {
    // Never reached it: nothing was spent. After a timeout nobody knows, so the money stays set aside.
    if (["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN"].includes(String((error as { cause?: { code?: unknown } }).cause?.code))) settle(0);
    throw new ModelProviderError((error as Error).name === "TimeoutError" ? "timeout" : "unavailable");
  }
  if (!response.ok || !response.body) {
    settle(0);
    await response.body?.cancel();
    throw new ModelProviderError(response.status === 529 ? "rate_limit" : statusToErrorCode(response.status));
  }

  let text = "";
  let stop: string | undefined;
  let usage: Record<string, unknown> = {};
  const sources = new Map<string, Source>();
  const count = (name: string) => { const value = usage[name]; return typeof value === "number" && value >= 0 ? value : 0; };
  let rest = "";
  const read = (line: string) => {
    if (!line.startsWith("data:")) return;
    const event = JSON.parse(line.slice(5)) as { type: string; message?: { usage?: object }; usage?: object; delta?: { type?: string; text?: string; stop_reason?: string; citation?: { url?: unknown; title?: unknown } } };
    if (event.type === "error") throw new ModelProviderError("unavailable");
    if (event.type === "message_start") usage = { ...event.message?.usage };
    if (event.type === "message_delta") { stop = event.delta?.stop_reason; usage = { ...usage, ...event.usage }; }
    if (event.type !== "content_block_delta") return;
    if (event.delta?.type === "text_delta" && event.delta.text) { text += event.delta.text; onText?.(event.delta.text); }
    const from = event.delta?.type === "citations_delta" ? event.delta.citation : undefined;
    if (typeof from?.url === "string" && /^https?:\/\//.test(from.url)) sources.set(from.url, { url: from.url, title: typeof from.title === "string" && from.title ? from.title.slice(0, 200) : new URL(from.url).hostname });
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
  if (!stop) throw new ModelProviderError("invalid_response");
  const input = count("input_tokens") + count("cache_creation_input_tokens") + count("cache_read_input_tokens");
  const output = count("output_tokens");
  const searches = Number((usage.server_tool_use as { web_search_requests?: unknown } | undefined)?.web_search_requests) || 0;
  settle(cost(input, output, searches));
  if (stop === "refusal") return { text: text.trim() || "I can't help with that one. Is there something else from your course you want to work on?", sources: [], usage: { inputTokens: input, outputTokens: output }, cut: false };
  // shortcut: a paused search turn is shown as far as it got; continue it when students see cut answers.
  if (!text.trim()) throw new ModelProviderError("invalid_response");
  return { text: text.trim(), sources: [...sources.values()].slice(0, 8), usage: { inputTokens: input, outputTokens: output }, cut: stop !== "end_turn" };
}
