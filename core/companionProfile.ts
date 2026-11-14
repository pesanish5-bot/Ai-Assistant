import type { Vault } from "./vault.ts";

export type CompanionTone = "direct" | "warm" | "formal";
export type CompanionHumor = "off" | "light" | "playful";
export type CompanionCoaching = "none" | "gentle" | "strict";

export interface QuietHours {
  start: string;
  end: string;
}

export interface StudyCommitment {
  id: string;
  title: string;
  hoursPerWeek: number;
  due?: string;
}

export interface CompanionProfile {
  tone: CompanionTone;
  humor: CompanionHumor;
  coaching: CompanionCoaching;
  quietHours: QuietHours | null;
  studyCommitments: StudyCommitment[];
  updatedAt: string;
}

const PROFILE_SLUG = "companion-profile";
const TONES = new Set<CompanionTone>(["direct", "warm", "formal"]);
const HUMORS = new Set<CompanionHumor>(["off", "light", "playful"]);
const COACHING = new Set<CompanionCoaching>(["none", "gentle", "strict"]);

export function defaultCompanionProfile(now = new Date()): CompanionProfile {
  return {
    tone: "warm",
    humor: "light",
    coaching: "gentle",
    quietHours: null,
    studyCommitments: [],
    updatedAt: now.toISOString(),
  };
}

function isHhMm(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function asProfile(data: Record<string, unknown>, fallbackUpdatedAt: string): CompanionProfile {
  const base = defaultCompanionProfile();
  const tone = typeof data.tone === "string" && TONES.has(data.tone as CompanionTone) ? (data.tone as CompanionTone) : base.tone;
  const humor = typeof data.humor === "string" && HUMORS.has(data.humor as CompanionHumor) ? (data.humor as CompanionHumor) : base.humor;
  const coaching =
    typeof data.coaching === "string" && COACHING.has(data.coaching as CompanionCoaching)
      ? (data.coaching as CompanionCoaching)
      : base.coaching;
  let quietHours: QuietHours | null = null;
  if (data.quietHours && typeof data.quietHours === "object" && data.quietHours !== null) {
    const start = "start" in data.quietHours ? String((data.quietHours as QuietHours).start ?? "") : "";
    const end = "end" in data.quietHours ? String((data.quietHours as QuietHours).end ?? "") : "";
    if (isHhMm(start) && isHhMm(end)) quietHours = { start, end };
  }
  const studyCommitments: StudyCommitment[] = [];
  if (Array.isArray(data.studyCommitments)) {
    for (const item of data.studyCommitments) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const title = typeof row.title === "string" ? row.title.trim() : "";
      const hoursPerWeek = typeof row.hoursPerWeek === "number" ? row.hoursPerWeek : Number(row.hoursPerWeek);
      if (!title || !Number.isFinite(hoursPerWeek) || hoursPerWeek <= 0) continue;
      studyCommitments.push({
        id: typeof row.id === "string" && row.id.trim() ? row.id.trim() : `commit-${studyCommitments.length + 1}`,
        title: title.slice(0, 120),
        hoursPerWeek: Math.min(40, Math.max(0.5, hoursPerWeek)),
        ...(typeof row.due === "string" && row.due.trim() ? { due: row.due.trim().slice(0, 32) } : {}),
      });
    }
  }
  return {
    tone,
    humor,
    coaching,
    quietHours,
    studyCommitments: studyCommitments.slice(0, 12),
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : fallbackUpdatedAt,
  };
}

export async function loadCompanionProfile(vault: Vault): Promise<CompanionProfile> {
  const existing = (await vault.readPage(PROFILE_SLUG)) ?? (await vault.latest("profile", "memory"));
  if (!existing) return defaultCompanionProfile();
  return asProfile(existing.data ?? {}, existing.updatedAt);
}

export async function saveCompanionProfile(
  vault: Vault,
  patch: Partial<Omit<CompanionProfile, "updatedAt" | "studyCommitments">> & {
    studyCommitments?: StudyCommitment[];
    clearQuietHours?: boolean;
  },
  now = new Date(),
): Promise<CompanionProfile> {
  const current = await loadCompanionProfile(vault);
  const next: CompanionProfile = {
    tone: patch.tone && TONES.has(patch.tone) ? patch.tone : current.tone,
    humor: patch.humor && HUMORS.has(patch.humor) ? patch.humor : current.humor,
    coaching: patch.coaching && COACHING.has(patch.coaching) ? patch.coaching : current.coaching,
    quietHours: patch.clearQuietHours
      ? null
      : patch.quietHours && isHhMm(patch.quietHours.start) && isHhMm(patch.quietHours.end)
        ? patch.quietHours
        : current.quietHours,
    studyCommitments: patch.studyCommitments ?? current.studyCommitments,
    updatedAt: now.toISOString(),
  };
  const content = [
    `# Companion profile`,
    ``,
    `- Tone: ${next.tone}`,
    `- Humor: ${next.humor}`,
    `- Coaching: ${next.coaching}`,
    `- Quiet hours: ${next.quietHours ? `${next.quietHours.start}–${next.quietHours.end}` : "off"}`,
    `- Study commitments: ${next.studyCommitments.length}`,
    ``,
    ...next.studyCommitments.map((item) => `- ${item.title} (${item.hoursPerWeek} h/week${item.due ? `, due ${item.due}` : ""})`),
  ].join("\n");
  await vault.upsertWiki({
    slug: PROFILE_SLUG,
    kind: "profile",
    namespace: "memory",
    title: "Companion profile",
    summary: `Tone ${next.tone}, humor ${next.humor}, coaching ${next.coaching}.`,
    content,
    tags: ["companion", "profile"],
    data: { ...next },
  });
  return next;
}

/** Only fixed-choice style settings may be sent to the cloud automatically. */
export function formatCompanionGuidance(profile: CompanionProfile): string {
  const tone = TONES.has(profile.tone) ? profile.tone : "warm";
  const humor = HUMORS.has(profile.humor) ? profile.humor : "light";
  const coaching = COACHING.has(profile.coaching) ? profile.coaching : "gentle";
  const lines = [
    "Companion response style (fixed-choice settings only; follow unless the user asks otherwise):",
    `- Tone: ${tone}.`,
    `- Humor: ${humor}.`,
    `- Coaching style: ${coaching}.`,
  ];
  lines.push("Do not claim human feelings or emotional dependency. Stay helpful and honest.");
  return lines.join("\n").slice(0, 1200);
}

export function withinQuietHours(profile: CompanionProfile, now: Date, timeZone: string): boolean {
  if (!profile.quietHours) return false;
  const stamp = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
  const current = stamp.replace(".", ":");
  const { start, end } = profile.quietHours;
  if (start === end) return true;
  if (start < end) return current >= start && current < end;
  return current >= start || current < end;
}
