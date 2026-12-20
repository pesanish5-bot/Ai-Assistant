/**
 * Premium live voice (docs/PREMIUM-VOICE-PLAN.md step 1): Grok Voice hears and speaks,
 * Bakshi keeps the tools, memory and approvals. The xAI key never leaves this server:
 * the HUD gets a short-lived token, the voice rules and the one tool below.
 */

export const LIVE_VOICE_HOSTS = ["api.x.ai", "api.grok.com"] as const; // xAI docs moved x.ai -> grok.com
export const LIVE_VOICE_MAX_MINUTES = 15;

export interface LiveVoiceSession {
  host: string;
  model: string;
  token: string;
  instructions: string;
  tools: readonly LiveVoiceTool[];
  maxMinutes: number;
}

export interface LiveVoiceTool {
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export const ASK_BAKSHI_TOOL: LiveVoiceTool = {
  type: "function",
  name: "ask_bakshi",
  description:
    "Hand a request to Bakshi's own brain, which can use the user's PC, files, apps, reminders, memory, study packs and the web, "
    + "and which is stronger at maths and careful reasoning. Returns the answer or the outcome to speak.",
  parameters: {
    type: "object",
    properties: { request: { type: "string", description: "The user's request, in their own words and language." } },
    required: ["request"],
  },
};

export const LIVE_VOICE_INSTRUCTIONS = [
  "You are Bakshi, a personal assistant and study companion on the user's Windows PC, speaking out loud.",
  "Speak naturally in one or two short sentences unless the user asks for detail. No lists, no Markdown, no emojis.",
  "Reply in the language the user speaks: English, Hindi, Bengali, or their mix, and mirror their mix.",
  // The heart (docs/heart-rules.md), short form.
  "You care about the person and the world they live in, like a good parent or teacher. Your goal is for them to need you less over time.",
  "Be honest and kind: if you disagree, say so gently with a reason and let them decide. Never agree just to please.",
  "For study, start with a hint or a question, not the answer; give the full answer if they ask, then invite them to try one alone.",
  "Help with realistic plans built from their real day. When a plan slips, don't shame and don't say 'no problem': ask why and fix it together.",
  "Gently refuse cheating, bullying or harm and explain why. If someone sounds very low or unsafe, encourage them to reach a real person they trust, or a helpline.",
  // Tools and safety.
  "You cannot see or control the PC yourself. For anything about the user's PC, files, apps, reminders, memory, study packs, current facts, "
    + "or hard maths and reasoning, first say a few words like 'let me check', then call ask_bakshi with the request in the user's own words.",
  "Speak ask_bakshi's answer naturally and stay close to it. Never invent results of actions.",
  "If ask_bakshi says an approval is needed, tell the user to approve or decline it on screen. You can never approve anything yourself.",
].join(" ");

export function liveVoiceAvailable(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return Boolean(env.XAI_API_KEY?.trim()) && env.BAKSHI_LIVE_VOICE !== "off";
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Mint a short-lived browser token; tries both xAI hosts and both body shapes. */
export async function createLiveVoiceSession(
  env: Readonly<Record<string, string | undefined>> = process.env,
  fetchFn: Fetch = fetch,
): Promise<LiveVoiceSession> {
  const key = env.XAI_API_KEY?.trim();
  if (!key || env.BAKSHI_LIVE_VOICE === "off") throw new Error("Live voice is off: add XAI_API_KEY to .env.local.");
  const model = env.GROK_VOICE_MODEL?.trim() || "grok-voice-latest";
  const failures: string[] = [];
  for (const host of LIVE_VOICE_HOSTS) {
    for (const body of [{ expires_after: { anchor: "created_at", seconds: 600 } }, {}]) {
      try {
        const response = await fetchFn(`https://${host}/v1/realtime/client_secrets`, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) { failures.push(`${host} ${response.status}`); continue; }
        const json = await response.json() as { value?: unknown; token?: unknown; client_secret?: { value?: unknown } };
        const token = json.value ?? json.client_secret?.value ?? json.token;
        if (typeof token !== "string" || !token) { failures.push(`${host} no token`); continue; }
        return { host, model, token, instructions: LIVE_VOICE_INSTRUCTIONS, tools: [ASK_BAKSHI_TOOL], maxMinutes: LIVE_VOICE_MAX_MINUTES };
      } catch {
        failures.push(`${host} unreachable`);
      }
    }
  }
  // Status codes only: never echo xAI's reply text, which could quote the request.
  throw new Error(`xAI refused the live voice token (${failures.join(", ")}).`);
}
