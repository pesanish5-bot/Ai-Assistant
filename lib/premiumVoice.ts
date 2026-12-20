import { deviceAuthHeaders } from "@/lib/deviceToken";

/** The owner switch and today's minutes, shared by Grok and Fish (GET /api/live-voice). */
export interface PremiumVoiceState {
  available: boolean;
  enabled: boolean;
  limits: { sessionMinutes: number; dailyMinutes: number | null };
  secondsLeftToday: number | null;
}

export async function postPremiumVoice(body: Record<string, unknown>): Promise<Response> {
  return fetch("/api/live-voice", { method: "POST", headers: { "Content-Type": "application/json", ...deviceAuthHeaders() }, body: JSON.stringify(body) });
}

/** Tell Bakshi how long a paid session ran, so testers' daily minutes stay right. */
export function reportPremiumMinutes(startedAt: number): void {
  if (!startedAt) return;
  void postPremiumVoice({ action: "end", seconds: Math.round((Date.now() - startedAt) / 1000) }).catch(() => undefined);
}
