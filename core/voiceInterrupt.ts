import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { resolveUltronRuntimeDir } from "./dataDir.ts";

export function voiceInterruptPath(): string {
  return join(resolveUltronRuntimeDir(), "voice-interrupt.json");
}

/** Stamp a cancel request the local voice host can observe during thinking/speaking. */
export function requestVoiceInterrupt(path = voiceInterruptPath()): number {
  const requestedAt = Date.now();
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify({ requestedAt }), { encoding: "utf8", flag: "wx" });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  return requestedAt;
}

/** True when a cancel stamp newer than `sinceMs` is present. */
export function voiceInterruptRequested(sinceMs: number, path = voiceInterruptPath()): boolean {
  try {
    const value: unknown = JSON.parse(readFileSync(/* turbopackIgnore: true */ path, "utf8"));
    if (typeof value !== "object" || value === null || !("requestedAt" in value)) return false;
    const requestedAt = (value as { requestedAt?: unknown }).requestedAt;
    return typeof requestedAt === "number" && Number.isFinite(requestedAt) && requestedAt > sinceMs;
  } catch {
    return false;
  }
}

export function clearVoiceInterrupt(path = voiceInterruptPath()): void {
  rmSync(path, { force: true });
}
