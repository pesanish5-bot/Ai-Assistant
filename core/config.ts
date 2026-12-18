import path from "node:path";

/** Every brain endpoint Bakshi can talk to. `local` is an OpenAI-compatible server on this machine (Ollama, LM Studio). */
export type BrainProviderId =
  | "gemini"
  | "openai"
  | "anthropic"
  | "openrouter"
  | "openai-compatible"
  | "local";

export interface BrainEndpointConfig {
  provider: BrainProviderId;
  model: string;
  apiKey?: string;
  /** Only for `openai-compatible` and `local`. */
  baseUrl?: string;
  timeoutMs: number;
  maxOutputTokens: number;
}

export interface BakshiConfig {
  dataDir: string;
  vaultDir: string;
  timezone: string;
  /** Exact opt-in; code patch tools are absent unless explicitly enabled. */
  patchToolsEnabled?: boolean;
  /** Local PC plans require an exact opt-in and trusted plan approval. */
  pcPlansEnabled?: boolean;
  /**
   * One-shot screen sharing (computer use step 1). Present when GEMINI_API_KEY is
   * set and BAKSHI_ENABLE_SCREEN_SHARE is not "0"; every use needs trusted approval.
   */
  screenShare?: { apiKey: string; model: string };
  /** OPENROUTER_API_KEY, when set: lets the HUD brain menu pick any OpenRouter model (D-105). */
  openRouterApiKey?: string;
  /** Computer use step 2: read allowlisted app windows, approved each time. BAKSHI_ENABLE_WINDOW_READ=0 turns it off. */
  windowReadEnabled?: boolean;
  /** Computer use step 3: one approved click/type in an allowlisted app. BAKSHI_ENABLE_UI_ACTIONS=0 turns it off. */
  uiActionEnabled?: boolean;
  /** One approved text snapshot; BAKSHI_ENABLE_CLIPBOARD_READ=0 turns it off. */
  clipboardReadEnabled?: boolean;
  brain?: {
    provider: BrainProviderId | "disabled";
    model: string;
    apiKey?: string;
    baseUrl?: string;
    timeoutMs: number;
    maxOutputTokens: number;
  };
  /** Used when the primary brain is unavailable, rate limited, or times out. */
  brainFallback?: BrainEndpointConfig;
  /** Optional stronger/specialized models. Unset tiers use the primary brain. */
  brainTiers?: {
    reasoning?: BrainEndpointConfig;
    coding?: BrainEndpointConfig;
  };
  agent?: {
    /** Upper bound on model→tool round trips in one turn. */
    maxToolSteps: number;
    /** Upper bound on a single tool execution. */
    toolTimeoutMs: number;
  };
  memory?: {
    /** Local-only activity journal that powers "what was I working on" recall. */
    journalEnabled: boolean;
    journalContent?: boolean;
    journalRetentionDays: number;
  };
  /** Verbose diagnostics. Never enables logging of prompts, transcripts, or keys. */
  debug?: boolean;
  /** Non-fatal configuration problems worth showing in diagnostics. */
  warnings?: string[];
  github: {
    repositories: string[];
    token?: string;
  };
  web?: {
    braveSearchApiKey?: string;
    geminiSearchEnabled?: boolean;
  };
  /** Optional read-only https ICS calendar feed. */
  calendar?: {
    icsUrl?: string;
  };
}

const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export const MODEL_PATTERN = /^[a-zA-Z0-9_.:\/-]{1,120}$/;
const PROVIDER_IDS: readonly BrainProviderId[] = [
  "gemini", "openai", "anthropic", "openrouter", "openai-compatible", "local",
];
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** Models used only when the user names a provider but no model. Other providers require an explicit model. */
const DEFAULT_MODELS: Partial<Record<BrainProviderId, string>> = {
  gemini: "gemini-3.5-flash-lite",
  openai: "gpt-6-sol",
};

const DEFAULT_LOCAL_BASE_URL = "http://127.0.0.1:11434/v1";

function resolveTimezone(value: string | undefined): string {
  const timezone = value?.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  try {
    Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
  } catch {
    throw new Error(`Invalid BAKSHI_TIMEZONE: ${timezone}. Expected an IANA timezone such as Asia/Kolkata.`);
  }
  return timezone;
}

function parseRepositories(value: string | undefined): string[] {
  if (!value?.trim()) return [];

  const repositories = [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))];
  const invalid = repositories.filter((repository) => !REPOSITORY_PATTERN.test(repository));

  if (invalid.length > 0) {
    throw new Error(
      `Invalid BAKSHI_GITHUB_REPOSITORIES value: ${invalid.join(", ")}. Expected owner/repository.`,
    );
  }

  return repositories;
}

function boundedInteger(
  value: string | undefined,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const raw = value?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} to ${maximum}.`);
  }
  return parsed;
}

function flag(value: string | undefined, fallback: boolean): boolean {
  const raw = value?.trim().toLowerCase();
  if (!raw) return fallback;
  if (["1", "true", "on", "yes"].includes(raw)) return true;
  if (["0", "false", "off", "no"].includes(raw)) return false;
  return fallback;
}

/**
 * Prompts must not cross the network in clear text. Plain HTTP is accepted only
 * for a model server on this machine.
 */
export function validateBrainBaseUrl(value: string, name: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL.`);
  }
  if (url.username || url.password) throw new Error(`${name} must not contain credentials.`);
  const loopback = LOOPBACK_HOSTS.has(url.hostname.toLowerCase());
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new Error(`${name} must use https, or http only for a model server on this computer.`);
  }
  return url.toString().replace(/\/+$/, "");
}

function apiKeyFor(provider: BrainProviderId, environment: Record<string, string | undefined>): string | undefined {
  const name = {
    gemini: "GEMINI_API_KEY",
    openai: "OPENAI_API_KEY",
    anthropic: "ANTHROPIC_API_KEY",
    openrouter: "OPENROUTER_API_KEY",
    "openai-compatible": "BAKSHI_LLM_COMPAT_API_KEY",
    local: "",
  }[provider];
  return name ? environment[name]?.trim() || undefined : undefined;
}

/** Name of the environment variable holding a provider's key, for user-facing guidance. */
export function apiKeyVariable(provider: BrainProviderId | "disabled" | undefined): string {
  switch (provider) {
    case "gemini": return "GEMINI_API_KEY";
    case "anthropic": return "ANTHROPIC_API_KEY";
    case "openrouter": return "OPENROUTER_API_KEY";
    case "openai-compatible": return "BAKSHI_LLM_COMPAT_API_KEY";
    case "local": return "BAKSHI_LLM_BASE_URL";
    default: return "OPENAI_API_KEY";
  }
}

interface EndpointEnvironment {
  provider: string | undefined;
  model: string | undefined;
  baseUrl: string | undefined;
  /** Variable prefix used in error messages, e.g. BAKSHI_LLM_FALLBACK. */
  prefix: string;
}

/**
 * Build one optional endpoint (fallback or tier). A named provider with a
 * missing key or model is skipped with a warning so a typo in an optional
 * setting cannot take the primary brain down.
 */
function optionalEndpoint(
  source: EndpointEnvironment,
  environment: Record<string, string | undefined>,
  limits: { timeoutMs: number; maxOutputTokens: number },
  warnings: string[],
): BrainEndpointConfig | undefined {
  const provider = source.provider?.trim().toLowerCase();
  if (!provider) return undefined;
  if (!PROVIDER_IDS.includes(provider as BrainProviderId)) {
    throw new Error(`${source.prefix}_PROVIDER must be one of: ${PROVIDER_IDS.join(", ")}.`);
  }
  const id = provider as BrainProviderId;
  const model = source.model?.trim() || DEFAULT_MODELS[id];
  if (!model) {
    warnings.push(`${source.prefix}_MODEL is required for provider "${id}"; that endpoint is disabled.`);
    return undefined;
  }
  if (!MODEL_PATTERN.test(model)) throw new Error(`Invalid ${source.prefix}_MODEL.`);
  const apiKey = apiKeyFor(id, environment);
  if (id !== "local" && !apiKey) {
    warnings.push(`${apiKeyVariable(id)} is not set; the ${source.prefix} endpoint is disabled.`);
    return undefined;
  }
  let baseUrl: string | undefined;
  if (id === "local") {
    baseUrl = validateBrainBaseUrl(source.baseUrl?.trim() || DEFAULT_LOCAL_BASE_URL, `${source.prefix}_BASE_URL`);
  } else if (id === "openai-compatible") {
    if (!source.baseUrl?.trim()) {
      warnings.push(`${source.prefix}_BASE_URL is required for provider "openai-compatible"; that endpoint is disabled.`);
      return undefined;
    }
    baseUrl = validateBrainBaseUrl(source.baseUrl.trim(), `${source.prefix}_BASE_URL`);
  }
  return {
    provider: id,
    model,
    ...(apiKey ? { apiKey } : {}),
    ...(baseUrl ? { baseUrl } : {}),
    ...limits,
  };
}

export function loadConfig(
  environment: Record<string, string | undefined> = process.env,
  workingDirectory = process.cwd(),
): BakshiConfig {
  const configuredDataDir = environment.BAKSHI_DATA_DIR?.trim() || ".bakshi";
  const configuredVaultDir = environment.BAKSHI_VAULT_DIR?.trim();
  const dataDir = path.resolve(workingDirectory, configuredDataDir);
  const timezone = resolveTimezone(environment.BAKSHI_TIMEZONE);
  const token = environment.GITHUB_TOKEN?.trim();
  const geminiKey = environment.GEMINI_API_KEY?.trim();
  const openaiKey = environment.OPENAI_API_KEY?.trim();
  const openRouterKey = environment.OPENROUTER_API_KEY?.trim();
  const warnings: string[] = [];

  const requestedProvider = (environment.BAKSHI_LLM_PROVIDER?.trim().toLowerCase()
    || (geminiKey && !openaiKey ? "gemini" : "openai")) as BrainProviderId | "disabled";
  if (requestedProvider !== "disabled" && !PROVIDER_IDS.includes(requestedProvider)) {
    throw new Error(`BAKSHI_LLM_PROVIDER must be one of: ${PROVIDER_IDS.join(", ")}, or disabled.`);
  }
  const limits = {
    timeoutMs: boundedInteger(environment.BAKSHI_LLM_TIMEOUT_MS, "BAKSHI_LLM_TIMEOUT_MS", 25_000, 2_000, 120_000),
    maxOutputTokens: boundedInteger(environment.BAKSHI_LLM_MAX_OUTPUT_TOKENS, "BAKSHI_LLM_MAX_OUTPUT_TOKENS", 2_048, 64, 16_384),
  };

  const defaultModel = requestedProvider === "disabled" ? DEFAULT_MODELS.openai! : DEFAULT_MODELS[requestedProvider];
  const model = environment.BAKSHI_LLM_MODEL?.trim() || defaultModel || "";
  if (requestedProvider !== "disabled" && !model) {
    throw new Error(`BAKSHI_LLM_MODEL is required for provider "${requestedProvider}".`);
  }
  if (model && !MODEL_PATTERN.test(model)) throw new Error("Invalid BAKSHI_LLM_MODEL.");

  let baseUrl: string | undefined;
  if (requestedProvider === "local") {
    baseUrl = validateBrainBaseUrl(environment.BAKSHI_LLM_BASE_URL?.trim() || DEFAULT_LOCAL_BASE_URL, "BAKSHI_LLM_BASE_URL");
  } else if (requestedProvider === "openai-compatible") {
    if (!environment.BAKSHI_LLM_BASE_URL?.trim()) {
      throw new Error('BAKSHI_LLM_BASE_URL is required for provider "openai-compatible".');
    }
    baseUrl = validateBrainBaseUrl(environment.BAKSHI_LLM_BASE_URL.trim(), "BAKSHI_LLM_BASE_URL");
  }
  const apiKey = requestedProvider === "disabled" ? undefined : apiKeyFor(requestedProvider, environment);

  const brainFallback = optionalEndpoint({
    provider: environment.BAKSHI_LLM_FALLBACK_PROVIDER,
    model: environment.BAKSHI_LLM_FALLBACK_MODEL,
    baseUrl: environment.BAKSHI_LLM_FALLBACK_BASE_URL,
    prefix: "BAKSHI_LLM_FALLBACK",
  }, environment, limits, warnings);
  const reasoning = optionalEndpoint({
    provider: environment.BAKSHI_LLM_REASONING_PROVIDER,
    model: environment.BAKSHI_LLM_REASONING_MODEL,
    baseUrl: environment.BAKSHI_LLM_REASONING_BASE_URL,
    prefix: "BAKSHI_LLM_REASONING",
  }, environment, { ...limits, timeoutMs: Math.max(limits.timeoutMs, 60_000) }, warnings);
  const coding = optionalEndpoint({
    provider: environment.BAKSHI_LLM_CODING_PROVIDER,
    model: environment.BAKSHI_LLM_CODING_MODEL,
    baseUrl: environment.BAKSHI_LLM_CODING_BASE_URL,
    prefix: "BAKSHI_LLM_CODING",
  }, environment, { ...limits, timeoutMs: Math.max(limits.timeoutMs, 60_000) }, warnings);

  return {
    dataDir,
    patchToolsEnabled: environment.BAKSHI_ENABLE_PATCH_TOOLS === "1",
    pcPlansEnabled: environment.BAKSHI_PC_PLANS === "on",
    windowReadEnabled: requestedProvider !== "disabled" && environment.BAKSHI_ENABLE_WINDOW_READ?.trim() !== "0",
    uiActionEnabled: requestedProvider !== "disabled" && environment.BAKSHI_ENABLE_UI_ACTIONS?.trim() !== "0",
    clipboardReadEnabled: requestedProvider !== "disabled" && environment.BAKSHI_ENABLE_CLIPBOARD_READ?.trim() !== "0",
    ...(geminiKey && environment.BAKSHI_ENABLE_SCREEN_SHARE?.trim() !== "0"
      ? { screenShare: { apiKey: geminiKey, model: requestedProvider === "gemini" && model ? model : DEFAULT_MODELS.gemini! } }
      : {}),
    ...(openRouterKey ? { openRouterApiKey: openRouterKey } : {}),
    vaultDir: configuredVaultDir
      ? path.resolve(workingDirectory, configuredVaultDir)
      : path.join(dataDir, "vault"),
    timezone,
    brain: {
      provider: requestedProvider,
      model,
      ...(apiKey ? { apiKey } : {}),
      ...(baseUrl ? { baseUrl } : {}),
      ...limits,
    },
    ...(brainFallback ? { brainFallback } : {}),
    ...(reasoning || coding
      ? { brainTiers: { ...(reasoning ? { reasoning } : {}), ...(coding ? { coding } : {}) } }
      : {}),
    agent: {
      maxToolSteps: boundedInteger(environment.BAKSHI_MAX_AGENT_STEPS, "BAKSHI_MAX_AGENT_STEPS", 4, 1, 8),
      toolTimeoutMs: boundedInteger(environment.BAKSHI_TOOL_TIMEOUT_MS, "BAKSHI_TOOL_TIMEOUT_MS", 30_000, 1_000, 600_000),
    },
    memory: {
      journalEnabled: flag(environment.BAKSHI_MEMORY_JOURNAL, true),
      journalContent: flag(environment.BAKSHI_MEMORY_JOURNAL_CONTENT, false),
      journalRetentionDays: boundedInteger(environment.BAKSHI_MEMORY_RETENTION_DAYS, "BAKSHI_MEMORY_RETENTION_DAYS", 30, 1, 365),
    },
    debug: flag(environment.BAKSHI_DEBUG, false),
    warnings,
    github: {
      repositories: parseRepositories(environment.BAKSHI_GITHUB_REPOSITORIES),
      ...(token ? { token } : {}),
    },
    web: {
      geminiSearchEnabled: environment.BAKSHI_GEMINI_SEARCH?.trim().toLowerCase() === "on",
      ...(environment.BRAVE_SEARCH_API_KEY?.trim()
        ? { braveSearchApiKey: environment.BRAVE_SEARCH_API_KEY.trim() }
        : {}),
    },
    calendar: {
      ...(environment.BAKSHI_CALENDAR_ICS_URL?.trim()
        ? { icsUrl: validateHttpsUrl(environment.BAKSHI_CALENDAR_ICS_URL.trim(), "BAKSHI_CALENDAR_ICS_URL") }
        : {}),
    },
  };
}

function validateHttpsUrl(value: string, name: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid https URL.`);
  }
  if (parsed.protocol !== "https:") throw new Error(`${name} must use https.`);
  return parsed.toString();
}
