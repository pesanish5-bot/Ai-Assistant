/** Browser-side helpers for the live voice panel (pure, so they can be tested in Node). */

export function floatToPcm16(chunks: readonly Float32Array[]): Int16Array {
  const out = new Int16Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let index = 0;
  for (const chunk of chunks) {
    for (const sample of chunk) out[index++] = Math.max(-32768, Math.min(32767, Math.round(sample * 32768)));
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** Little-endian PCM16 (base64) to floats in [-1, 1). */
export function pcm16Base64ToFloat(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const out = new Float32Array(binary.length >> 1);
  for (let i = 0; i < out.length; i++) {
    let value = binary.charCodeAt(2 * i) | (binary.charCodeAt(2 * i + 1) << 8);
    if (value > 32767) value -= 65536;
    out[i] = value / 32768;
  }
  return out;
}

export interface LiveToolCall { callId: string; name: string; request: string }

/** The ask_bakshi call in a server event, from either event shape xAI/OpenAI send; else null. */
export function toolCallFrom(event: Record<string, unknown>): LiveToolCall | null {
  let source: Record<string, unknown> | undefined;
  if (event.type === "response.function_call_arguments.done") source = event;
  else if (event.type === "response.output_item.done" && (event.item as Record<string, unknown> | undefined)?.type === "function_call") {
    source = event.item as Record<string, unknown>;
  }
  if (!source) return null;
  const callId = source.call_id;
  const name = source.name;
  if (typeof callId !== "string" || typeof name !== "string") return null;
  let request = "";
  try {
    const args = JSON.parse(typeof source.arguments === "string" ? source.arguments : "{}") as { request?: unknown };
    if (typeof args.request === "string") request = args.request.trim();
  } catch { /* malformed arguments: request stays empty */ }
  return { callId, name, request: request.slice(0, 4_000) };
}

/** What Grok is told when Bakshi's brain answers (kept short so it can be spoken). */
export function toolOutputFor(body: unknown): { output: string; approval?: { id: string; description: string; risk: string } } {
  const reply = body as { status?: string; human?: string; error?: string; confirmation?: { id?: unknown; description?: unknown; risk?: unknown } };
  if (reply?.status === "confirmation_required" && typeof reply.confirmation?.id === "string") {
    const description = typeof reply.confirmation.description === "string" ? reply.confirmation.description : "an action";
    const risk = typeof reply.confirmation.risk === "string" ? reply.confirmation.risk : "unknown";
    return {
      output: `Approval needed on screen before Bakshi can do this: ${description}. Ask the user to approve or decline it on screen.`,
      approval: { id: reply.confirmation.id, description, risk },
    };
  }
  if (typeof reply?.human === "string" && reply.human.trim()) return { output: reply.human.trim().slice(0, 6_000) };
  return { output: `Bakshi could not do that${typeof reply?.error === "string" ? `: ${reply.error}` : "."}` };
}
