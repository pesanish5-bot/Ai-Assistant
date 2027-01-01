import { CHAT_RULES } from "./chatting.ts";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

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
    "Hand a request to Bakshi's own brain, which can use the user's PC, files, apps, reminders, memory, its own features and settings, study packs, the student's own course, exams, marks and files, the web, and jobs on websites (finding, searching, filling in), "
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
  CHAT_RULES,
  // Tools and safety.
  "You cannot see or control the PC yourself. For anything about the user's PC, files, apps, reminders, memory, what you can do and which features you have (such as hand gestures), studying (their course, exams, marks, notes, the next question and their answers to it), current facts, "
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
  maxMinutes: number = LIVE_VOICE_MAX_MINUTES,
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
        return { host, model, token, instructions: LIVE_VOICE_INSTRUCTIONS, tools: [ASK_BAKSHI_TOOL], maxMinutes };
      } catch {
        failures.push(`${host} unreachable`);
      }
    }
  }
  // Status codes only: never echo xAI's reply text, which could quote the request.
  throw new Error(`xAI refused the live voice token (${failures.join(", ")}).`);
}

// ---- Owner switch and minute limits (paid voice must never run on someone else's whim) ----

export interface LiveVoiceLimits {
  /** Longest single session. */
  sessionMinutes: number;
  /** Total per local day; null = no daily limit (the owner's own PC). */
  dailyMinutes: number | null;
}

/** Testers get e.g. BAKSHI_LIVE_VOICE_DAILY_MINUTES=15 and BAKSHI_LIVE_VOICE_SESSION_MINUTES=5 in their .env.local. */
export function liveVoiceLimits(env: Readonly<Record<string, string | undefined>> = process.env): LiveVoiceLimits {
  const minutes = (raw: string | undefined): number | null => {
    const value = Number(raw);
    return raw?.trim() && Number.isFinite(value) && value >= 0 ? Math.min(value, 600) : null;
  };
  return {
    sessionMinutes: Math.min(minutes(env.BAKSHI_LIVE_VOICE_SESSION_MINUTES) ?? LIVE_VOICE_MAX_MINUTES, LIVE_VOICE_MAX_MINUTES),
    dailyMinutes: minutes(env.BAKSHI_LIVE_VOICE_DAILY_MINUTES),
  };
}

export interface LiveVoiceUsage {
  day: string;
  usedSeconds: number;
  /** A session that started and hasn't reported its end yet. */
  open?: { startedAt: number; maxSeconds: number };
}

export function localDay(now: number): string {
  const date = new Date(now);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Count an unreported session as the time since it started, never more than its cap. */
function settle(usage: LiveVoiceUsage, now: number, reportedSeconds?: number): LiveVoiceUsage {
  const fresh = usage.day === localDay(now) ? usage : { day: localDay(now), usedSeconds: 0, open: usage.open };
  if (!fresh.open) return { day: fresh.day, usedSeconds: fresh.usedSeconds };
  const elapsed = Math.max(0, Math.round((now - fresh.open.startedAt) / 1000));
  // Trust a shorter report from the HUD only within what really elapsed.
  const spent = Math.min(reportedSeconds === undefined ? elapsed : Math.max(0, reportedSeconds), elapsed, fresh.open.maxSeconds);
  return { day: fresh.day, usedSeconds: fresh.usedSeconds + spent };
}

/** How long the next session may run, or 0 when today's minutes are used up. */
export function startLiveVoiceSession(usage: LiveVoiceUsage, now: number, limits: LiveVoiceLimits): { usage: LiveVoiceUsage; maxSeconds: number } {
  const settled = settle(usage, now);
  const left = limits.dailyMinutes === null ? Infinity : limits.dailyMinutes * 60 - settled.usedSeconds;
  const maxSeconds = Math.max(0, Math.floor(Math.min(limits.sessionMinutes * 60, left)));
  return { usage: maxSeconds > 0 ? { ...settled, open: { startedAt: now, maxSeconds } } : settled, maxSeconds };
}

export function endLiveVoiceSession(usage: LiveVoiceUsage, now: number, reportedSeconds?: number): LiveVoiceUsage {
  return settle(usage, now, reportedSeconds);
}

export function secondsLeftToday(usage: LiveVoiceUsage, now: number, limits: LiveVoiceLimits): number | null {
  if (limits.dailyMinutes === null) return null;
  return Math.max(0, limits.dailyMinutes * 60 - settle(usage, now).usedSeconds);
}

export function readJsonFile<T>(file: string, fallback: T): T {
  try { return JSON.parse(readFileSync(file, "utf8")) as T; } catch { return fallback; }
}

export function writeJsonFile(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(value), "utf8");
  renameSync(temporary, file);
}

export function readUsage(file: string): LiveVoiceUsage {
  const value = readJsonFile<Partial<LiveVoiceUsage>>(file, {});
  const open = value.open && Number.isFinite(value.open.startedAt) && Number.isFinite(value.open.maxSeconds) ? value.open : undefined;
  return { day: typeof value.day === "string" ? value.day : "", usedSeconds: Number.isFinite(value.usedSeconds) ? Number(value.usedSeconds) : 0, ...(open ? { open } : {}) };
}

/** The owner's on/off switch; off unless switched on from the owner's own PC. */
export function readPremiumVoiceSwitch(file: string): boolean {
  return readJsonFile<{ enabled?: unknown }>(file, {}).enabled === true;
}

/** Where the switch and the shared Grok + Fish minute count live. */
export function premiumVoiceFiles(dataDir: string): { switchFile: string; usageFile: string } {
  return { switchFile: join(dataDir, "state", "premium-voice.json"), usageFile: join(dataDir, "state", "live-voice-usage.json") };
}

/** Bakshi's voice spoken by Grok or Fish counts its audio seconds against the same daily minutes. */
export function addSpokenSeconds(usage: LiveVoiceUsage, now: number, seconds: number): LiveVoiceUsage {
  const fresh = usage.day === localDay(now) ? usage : { day: localDay(now), usedSeconds: 0, open: usage.open };
  return { ...fresh, usedSeconds: fresh.usedSeconds + Math.max(0, Math.round(seconds)) };
}
