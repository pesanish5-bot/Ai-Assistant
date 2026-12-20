/** The initial Live 3 integration never delegates an eager, resumed or interim transcript. */
export function committedFishTurn(event: unknown): { id: string; text: string } | null {
  if (!event || typeof event !== "object") return null;
  const frame = event as Record<string, unknown>;
  if (frame.type !== "turn.committed" || frame.kind !== "turn"
    || typeof frame.turn_id !== "string" || !frame.turn_id || frame.turn_id.length > 128
    || typeof frame.text !== "string") return null;
  const text = frame.text.trim();
  return text && text.length <= 4_000 ? { id: frame.turn_id, text } : null;
}

/** Cap a single Fish reply frame by its UTF-8 size (not its UTF-16 string length). */
export function fishReplyFrame(id: string, text: string, maxBytes = 4096) {
  const encoder = new TextEncoder();
  let spoken = "";
  let bytes = 0;
  for (const point of text) {
    const size = encoder.encode(point).length;
    if (bytes + size > maxBytes) break;
    spoken += point;
    bytes += size;
  }
  return { type: "reply.text" as const, reply_id: id, text: spoken, last: true };
}
