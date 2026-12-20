import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MODEL_PATTERN, type BakshiConfig } from "./config.ts";

/**
 * D-105: choose the brain from the HUD. "Default" is the .env.local brain; any
 * other choice is an OpenRouter model, using OPENROUTER_API_KEY from settings.
 * The HUD only ever sends a model id that is on OpenRouter's own public list,
 * never a provider, key or URL.
 */

export const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
const LIST_TTL_MS = 10 * 60_000;

export interface BrainModelOption {
  id: string;
  name: string;
  /** Free to use: OpenRouter's prompt and completion prices are both 0. */
  free: boolean;
  /** At least one of the two prices is missing or invalid. */
  priceUnknown: boolean;
}

export function brainChoicePath(dataDir: string): string {
  return path.join(dataDir, "state", "brain-choice.json");
}

/** The saved OpenRouter model id, or null for the default brain. */
export function readBrainChoice(file: string): string | null {
  try {
    const body = JSON.parse(readFileSync(file, "utf8")) as { model?: unknown };
    return typeof body.model === "string" && MODEL_PATTERN.test(body.model) ? body.model : null;
  } catch {
    return null;
  }
}

export function writeBrainChoice(file: string, model: string | null): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify({ model, changedAt: new Date().toISOString() }), "utf8");
  renameSync(temporary, file);
}

/** The config with the chosen OpenRouter model as the main brain (fallback and tiers kept). */
export function configWithBrainChoice(config: BakshiConfig, model: string | null): BakshiConfig {
  if (!model || !config.openRouterApiKey || !config.brain || !MODEL_PATTERN.test(model)) return config;
  const { baseUrl: _baseUrl, ...limits } = config.brain;
  return { ...config, brain: { ...limits, provider: "openrouter", model, apiKey: config.openRouterApiKey } };
}

let cached: { at: number; models: BrainModelOption[] } | null = null;

/** OpenRouter's public model list (no key sent), free models first, cached 10 minutes. */
export async function listOpenRouterModels(fetcher: typeof fetch = fetch, now = Date.now()): Promise<BrainModelOption[]> {
  if (cached && now - cached.at < LIST_TTL_MS) return cached.models;
  try {
    const response = await fetcher(OPENROUTER_MODELS_URL, { signal: AbortSignal.timeout(8_000) });
    if (!response.ok) throw new Error(`OpenRouter model list: ${response.status}`);
    const body = await response.json() as { data?: unknown };
    const models = parseOpenRouterModels(body.data);
    if (!models.length) throw new Error("OpenRouter model list was empty");
    cached = { at: now, models };
    return models;
  } catch (error) {
    if (cached) return cached.models; // an old list beats no menu
    throw error;
  }
}

function parsePrice(value: unknown): number | null {
  if (typeof value === "string") {
    const text = value.trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null;
    value = Number(text);
    // A nonzero decimal may round to zero when its exponent is too small.
    if (value === 0 && /[1-9]/.test(text.split(/[eE]/, 1)[0])) return null;
  }
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

export function parseOpenRouterModels(data: unknown): BrainModelOption[] {
  if (!Array.isArray(data)) return [];
  const models: BrainModelOption[] = [];
  for (const entry of data) {
    if (typeof entry !== "object" || entry === null) continue;
    const { id, name, pricing, architecture } = entry as {
      id?: unknown; name?: unknown;
      pricing?: { prompt?: unknown; completion?: unknown };
      architecture?: { output_modalities?: unknown };
    };
    if (typeof id !== "string" || !MODEL_PATTERN.test(id)) continue;
    const outputs = architecture?.output_modalities;
    // Text-only output: audio/music models (gpt-audio, Lyria) failed every voice turn (2026-12-19).
    if (!Array.isArray(outputs) || !outputs.length || !outputs.every((kind) => kind === "text")) continue;
    const prompt = parsePrice(pricing?.prompt);
    const completion = parsePrice(pricing?.completion);
    const free = prompt === 0 && completion === 0;
    const priceUnknown = prompt === null || completion === null;
    const label = typeof name === "string" && name.trim() ? name.trim().slice(0, 100) : id;
    models.push({ id, name: label, free, priceUnknown });
  }
  return models.sort((a, b) => Number(b.free) - Number(a.free) || Number(a.priceUnknown) - Number(b.priceUnknown) || a.name.localeCompare(b.name));
}

/** Tests only. */
export function resetOpenRouterModelCache(): void {
  cached = null;
}
