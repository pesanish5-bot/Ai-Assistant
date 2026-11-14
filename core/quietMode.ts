import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { resolveUltronDataDir } from "./dataDir.ts";

export type QuietModeSource = "manual" | "quiet_hours" | "voice_command";

export interface QuietModeState {
  enabled: boolean;
  source: QuietModeSource;
  updatedAt: string;
}

export function quietModePath(
  environment: Record<string, string | undefined> = process.env,
  workingDirectory = process.cwd(),
): string {
  return join(resolveUltronDataDir(environment, workingDirectory), "state", "quiet-mode.json");
}

/** Missing file = quiet off. Damaged file = quiet on (fail safe / less proactive). */
export function readQuietMode(path = quietModePath()): QuietModeState {
  try {
    const value: unknown = JSON.parse(readFileSync(/* turbopackIgnore: true */ path, "utf8"));
    if (typeof value !== "object" || value === null || !("enabled" in value)) {
      return { enabled: true, source: "manual", updatedAt: new Date(0).toISOString() };
    }
    const enabled = (value as { enabled?: unknown }).enabled === true;
    const sourceRaw = (value as { source?: unknown }).source;
    const source: QuietModeSource =
      sourceRaw === "quiet_hours" || sourceRaw === "voice_command" || sourceRaw === "manual"
        ? sourceRaw
        : "manual";
    const updatedAtRaw = (value as { updatedAt?: unknown }).updatedAt;
    const updatedAt = typeof updatedAtRaw === "string" ? updatedAtRaw : new Date(0).toISOString();
    return { enabled, source, updatedAt };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { enabled: false, source: "manual", updatedAt: new Date(0).toISOString() };
    }
    return { enabled: true, source: "manual", updatedAt: new Date(0).toISOString() };
  }
}

export function writeQuietMode(
  enabled: boolean,
  source: QuietModeSource = "manual",
  path = quietModePath(),
): QuietModeState {
  if (typeof enabled !== "boolean") throw new TypeError("Quiet mode must be on or off.");
  const state: QuietModeState = { enabled, source, updatedAt: new Date().toISOString() };
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(state), { encoding: "utf8", flag: "wx" });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  return state;
}
