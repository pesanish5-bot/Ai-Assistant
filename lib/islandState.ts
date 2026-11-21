import type { FaceState } from "./faceState.ts";

export type IslandState = "hidden" | "listening" | "thinking" | "reply" | "approval";

export function islandState(face: FaceState, pending: boolean, hasReply: boolean): IslandState {
  if (pending) return "approval";
  if (face === "listening") return "listening";
  if (["transcribing", "thinking", "working", "authenticating"].includes(face)) return "thinking";
  if (face === "speaking" || face === "error" || face === "offline" || hasReply) return "reply";
  return "hidden";
}
