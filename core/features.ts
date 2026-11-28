import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { UltronConfig } from "./config.ts";

export const FEATURE_KEYS = ["screenShare", "windowRead", "uiAction", "clipboardRead"] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];
type FeatureOverrides = Partial<Record<FeatureKey, boolean>>;
export type FeatureState = Record<FeatureKey, { available: boolean; enabled: boolean }>;

export function parseFeaturePatch(value: unknown): FeatureOverrides | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const patch: FeatureOverrides = {};
  for (const [key, enabled] of Object.entries(value)) {
    const feature = FEATURE_KEYS.find(candidate => candidate === key);
    if (!feature || typeof enabled !== "boolean") return null;
    patch[feature] = enabled;
  }
  return patch;
}

function readOverrides(dataDir: string): FeatureOverrides {
  const file = join(dataDir, "state", "features.json");
  try {
    const saved = parseFeaturePatch(JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8")));
    if (saved) return saved;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return {};
  }
  // Missing settings preserve the launch defaults. Unreadable settings must
  // not reopen a capability the owner previously turned off.
  return { screenShare: false, windowRead: false, uiAction: false, clipboardRead: false };
}

export function featureAvailability(config: UltronConfig): Record<FeatureKey, boolean> {
  return {
    screenShare: Boolean(config.screenShare),
    windowRead: config.windowReadEnabled === true,
    uiAction: config.uiActionEnabled === true,
    clipboardRead: config.clipboardReadEnabled === true,
  };
}

export function readFeatures(config: UltronConfig): FeatureState {
  const available = featureAvailability(config);
  const overrides = readOverrides(config.dataDir);
  const setting = (key: FeatureKey) => ({ available: available[key], enabled: available[key] && overrides[key] !== false });
  return {
    screenShare: setting("screenShare"), windowRead: setting("windowRead"),
    uiAction: setting("uiAction"), clipboardRead: setting("clipboardRead"),
  };
}

/** A synchronous read/merge/atomic rename avoids partial writes and lost updates in this process. */
export function writeFeatures(dataDir: string, patch: FeatureOverrides): void {
  const stateDir = join(dataDir, "state");
  const file = join(stateDir, "features.json");
  const temporary = join(stateDir, "features." + randomUUID() + ".tmp");
  const next = { ...readOverrides(dataDir), ...patch };
  mkdirSync(stateDir, { recursive: true });
  try {
    writeFileSync(temporary, JSON.stringify(next) + "\n", { encoding: "utf8", flag: "wx", mode: 0o600 });
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}
