import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { loadCompanionProfile, withinQuietHours } from "../companionProfile.ts";
import {
  evaluateAgreement,
  studyStreakOnCheckIn,
  type AccountabilityAgreement,
} from "../coach/eligibility.ts";
import { readQuietMode } from "../quietMode.ts";
import type { Vault, VaultEntry } from "../vault.ts";
import type { SkillDefinition, SkillResult } from "./types.ts";

export interface CoachSkillData {
  action: "create" | "list" | "check" | "satisfy" | "pause" | "help";
  agreements?: AccountabilityAgreement[];
  eligible?: AccountabilityAgreement[];
}

function parseWindow(message: string): { start: string; end: string } | null {
  const match = message.match(/\b([01]\d|2[0-3]):([0-5]\d)\s*(?:-|–|to)\s*([01]\d|2[0-3]):([0-5]\d)\b/i);
  if (!match) return null;
  return { start: `${match[1]}:${match[2]}`, end: `${match[3]}:${match[4]}` };
}

function asAgreement(entry: VaultEntry): AccountabilityAgreement | null {
  const data = entry.data ?? {};
  const title = typeof data.title === "string" ? data.title : entry.title;
  const cadence = data.cadence === "weekday" ? "weekday" : data.cadence === "daily" ? "daily" : null;
  const status = data.status === "paused" || data.status === "done" || data.status === "active" ? data.status : null;
  const window = data.windowLocal;
  if (!cadence || !status || !window || typeof window !== "object") return null;
  const start = typeof (window as { start?: unknown }).start === "string" ? String((window as { start: string }).start) : "";
  const end = typeof (window as { end?: unknown }).end === "string" ? String((window as { end: string }).end) : "";
  if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return null;
  return {
    id: entry.id,
    title,
    cadence,
    windowLocal: { start, end },
    status,
    streak: typeof data.streak === "number" ? data.streak : 0,
    ...(typeof data.lastSatisfiedAt === "string" ? { lastSatisfiedAt: data.lastSatisfiedAt } : {}),
    requiresQuietOff: data.requiresQuietOff !== false,
  };
}

async function listAgreements(vault: Vault): Promise<AccountabilityAgreement[]> {
  const entries = await vault.search({ kind: "accountability_agreement", namespace: "knowledge", limit: 50 });
  return entries.map(asAgreement).filter((item): item is AccountabilityAgreement => item !== null);
}

export function createCoachSkill(): SkillDefinition<CoachSkillData> {
  return {
    id: "coach",
    name: "Study coach",
    description: "Create and check user-approved study accountability agreements with deterministic eligibility.",
    priority: 8,
    routes: [
      {
        phrases: [
          "make study agreement",
          "create study agreement",
          "check my agreements",
          "check study agreements",
          "log study",
          "pause agreement",
          "study check-in",
        ],
        weight: 13,
      },
      // Alone it logs the day; "I studied entropy, it is done" belongs to the lesson.
      { phrases: ["i studied", "i studied today"], weight: 13, exact: true },
    ],
    async execute(context): Promise<SkillResult<CoachSkillData>> {
      const message = context.message.trim();
      const quietPath = join(context.config.dataDir, "state", "quiet-mode.json");

      const createMatch = message.match(
        /^(?:make|create) study agreement\s+(.+?)(?:\s+(daily|weekday))?(?:\s+(\d{2}:\d{2}\s*(?:-|–|to)\s*\d{2}:\d{2}))?$/i,
      );
      if (createMatch) {
        const title = createMatch[1].trim().slice(0, 120);
        const cadence = (createMatch[2]?.toLowerCase() as "daily" | "weekday" | undefined) ?? "daily";
        const window = parseWindow(createMatch[3] ?? "18:00-22:00") ?? { start: "18:00", end: "22:00" };
        if (!title) {
          return {
            skill: "coach",
            timestamp: context.now.toISOString(),
            summary: "Say: make study agreement DSA daily 18:00-22:00",
            sections: [],
            data: { action: "help" },
            warnings: [],
          };
        }
        const id = randomUUID();
        const agreement: AccountabilityAgreement = {
          id,
          title,
          cadence,
          windowLocal: window,
          status: "active",
          streak: 0,
          requiresQuietOff: true,
        };
        await context.vault.save({
          namespace: "knowledge",
          kind: "accountability_agreement",
          title: `Agreement: ${title}`,
          summary: `${cadence} check between ${window.start} and ${window.end}.`,
          content: [
            `# Study agreement: ${title}`,
            ``,
            `- Cadence: ${cadence}`,
            `- Window: ${window.start}–${window.end}`,
            `- Status: active`,
          ].join("\n"),
          tags: ["coach", "agreement"],
          data: { ...agreement },
        });
        return {
          skill: "coach",
          timestamp: context.now.toISOString(),
          summary: `Agreement saved: "${title}" (${cadence}, ${window.start}–${window.end}). I only check when eligible — never by reading your screen.`,
          sections: [],
          data: { action: "create", agreements: [agreement] },
          warnings: [],
        };
      }

      const agreements = await listAgreements(context.vault);
      const profile = await loadCompanionProfile(context.vault);
      const quiet = readQuietMode(quietPath);
      const signals = {
        now: context.now,
        timeZone: context.config.timezone,
        quietModeEnabled: quiet.enabled,
        insideProfileQuietHours: withinQuietHours(profile, context.now, context.config.timezone),
      };

      if (/^(?:i studied|log study|study check-in)\b/i.test(message)) {
        const eligible = agreements.filter((item) => evaluateAgreement(item, signals).eligible);
        const target = eligible[0] ?? agreements.find((item) => item.status === "active");
        if (!target) {
          return {
            skill: "coach",
            timestamp: context.now.toISOString(),
            summary: "No active study agreement found. Create one with: make study agreement DSA daily 18:00-22:00",
            sections: [],
            data: { action: "help", agreements },
            warnings: [],
          };
        }
        const checkIn = studyStreakOnCheckIn(target, context.now, context.config.timezone);
        if (checkIn.alreadyLoggedToday) {
          return {
            skill: "coach",
            timestamp: context.now.toISOString(),
            summary: `Study was already logged today for "${target.title}". Streak remains ${target.streak}.`,
            sections: [],
            data: { action: "satisfy", agreements: [target] },
            warnings: [],
          };
        }
        const next: AccountabilityAgreement = {
          ...target,
          lastSatisfiedAt: context.now.toISOString(),
          streak: checkIn.streak,
        };
        await context.vault.update(target.id, {
          summary: `Last studied ${next.lastSatisfiedAt}; streak ${next.streak}.`,
          data: { ...next },
        });
        return {
          skill: "coach",
          timestamp: context.now.toISOString(),
          summary: `Logged study for "${target.title}". Streak ${next.streak}.`,
          sections: [],
          data: { action: "satisfy", agreements: [next] },
          warnings: [],
        };
      }

      if (/^pause agreement\b/i.test(message)) {
        const active = agreements.find((item) => item.status === "active");
        if (!active) {
          return {
            skill: "coach",
            timestamp: context.now.toISOString(),
            summary: "No active agreement to pause.",
            sections: [],
            data: { action: "pause", agreements },
            warnings: [],
          };
        }
        const next = { ...active, status: "paused" as const };
        await context.vault.update(active.id, { data: { ...next }, summary: `Paused agreement: ${active.title}` });
        return {
          skill: "coach",
          timestamp: context.now.toISOString(),
          summary: `Paused "${active.title}".`,
          sections: [],
          data: { action: "pause", agreements: [next] },
          warnings: [],
        };
      }

      if (/^(?:check my agreements|check study agreements)\b/i.test(message)) {
        const eligible = agreements.filter((item) => evaluateAgreement(item, signals).eligible);
        const items = agreements.map((item) => {
          const result = evaluateAgreement(item, signals);
          return `${item.title}: ${item.status}, ${item.cadence}, ${item.windowLocal.start}–${item.windowLocal.end}, ${result.eligible ? "eligible now" : result.reason}`;
        });
        return {
          skill: "coach",
          timestamp: context.now.toISOString(),
          summary:
            eligible.length > 0
              ? `You have ${eligible.length} eligible study check${eligible.length === 1 ? "" : "s"} right now.`
              : agreements.length
                ? "No agreement is eligible right now (outside window, quiet mode, or already logged today)."
                : "No study agreements yet. Say: make study agreement DSA daily 18:00-22:00",
          sections: items.length ? [{ title: "Agreements", items }] : [],
          data: { action: "check", agreements, eligible },
          warnings: [],
        };
      }

      if (/^list study agreements\b/i.test(message) || agreements.length) {
        // fall through for list-style when checking phrases already handled
      }

      return {
        skill: "coach",
        timestamp: context.now.toISOString(),
        summary:
          "Coach commands: make study agreement TITLE daily 18:00-22:00 | check my agreements | i studied | pause agreement",
        sections: agreements.length
          ? [{ title: "Agreements", items: agreements.map((item) => `${item.title} (${item.status})`) }]
          : [],
        data: { action: "help", agreements },
        warnings: [],
      };
    },
  };
}
