/** Fish Live 3 uses a separate, short-lived credential for the desktop voice session. */
export const FISH_DUPLEX_MAX_SECONDS = 300;

type Environment = Readonly<Record<string, string | undefined>>;
type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export function fishDuplexAvailable(env: Environment = process.env): boolean {
  return env.BAKSHI_FISH_DUPLEX === "on" && Boolean(env.FISH_API_KEY?.trim());
}

function isLocalOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.origin === origin && ["http:", "https:"].includes(url.protocol)
      && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch { return false; }
}

/** Mint a one-use token limited by origin, scope and provider-side session time.
 * The caller must first authorize the local HUD request. No upstream error body is returned.
 */
export async function createFishDuplexToken(origin: string, env: Environment = process.env, fetchFn: Fetch = fetch, maxSeconds = FISH_DUPLEX_MAX_SECONDS) {
  const seconds = Math.max(30, Math.min(Math.floor(maxSeconds), FISH_DUPLEX_MAX_SECONDS));
  if (!fishDuplexAvailable(env)) throw new Error("Fish Live 3 is disabled or not configured.");
  if (!isLocalOrigin(origin)) throw new Error("Fish Live 3 is limited to the local HUD.");
  const response = await fetchFn("https://api.fish.audio/v1/auth/tokens", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.FISH_API_KEY!.trim()}`, "Content-Type": "application/json" },
    redirect: "error",
    body: JSON.stringify({ scopes: ["realtime:write"], ttl_seconds: 60,
      max_session_duration_seconds: seconds, allowed_origins: [origin] }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => { throw new Error("Fish Live 3 could not reach the token service."); });
  if (!response.ok) throw new Error(`Fish Live 3 token request failed (HTTP ${response.status}).`);
  const body: unknown = await response.json().catch(() => null);
  const token = body && typeof body === "object" && "token" in body ? body.token : null;
  if (typeof token !== "string" || !/^ek-fish-[A-Za-z0-9_-]{1,512}$/.test(token)) {
    throw new Error("Fish Live 3 did not return a one-use token.");
  }
  return { token, maxSeconds: seconds };
}
