/** The initial Live 3 integration never delegates an eager, resumed or interim transcript. */
import { decode, encode } from "@msgpack/msgpack";

export const FISH_DUPLEX_URL = "wss://api.fish.audio/v1/duplex/converse";
export const FISH_SAMPLE_RATE = 24_000;

export function encodeFishFrame(frame: Record<string, unknown>): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(encode(frame));
}

export function decodeFishFrame(bytes: ArrayBuffer): Record<string, unknown> | null {
  if (bytes.byteLength > 131_072) return null;
  try {
    const value: unknown = decode(bytes, { maxStrLength: 32_768, maxBinLength: 131_072,
      maxMapLength: 128, maxArrayLength: 256, maxExtLength: 0 });
    return value && typeof value === "object" && !Array.isArray(value) && "type" in value
      ? value as Record<string, unknown> : null;
  } catch { return null; }
}

/** A final turn is claimed once; generation numbers invalidate stale spoken replies. */
export class FishTurnGate {
  private seen = new Set<string>();
  private generation = 0;

  claim(event: unknown) {
    const turn = committedFishTurn(event);
    if (!turn || this.seen.has(turn.id) || this.seen.size >= 100) return null;
    this.seen.add(turn.id);
    return { ...turn, generation: ++this.generation };
  }
  interrupt() { this.generation++; }
  current(generation: number) { return this.generation === generation; }
}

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
