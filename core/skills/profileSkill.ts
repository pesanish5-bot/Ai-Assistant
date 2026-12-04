import { join } from "node:path";
import {
  loadCompanionProfile,
  saveCompanionProfile,
  type CompanionCoaching,
  type CompanionHumor,
  type CompanionTone,
} from "../companionProfile.ts";
import { readQuietMode, writeQuietMode } from "../quietMode.ts";
import type { SkillDefinition, SkillResult } from "./types.ts";

export interface ProfileSkillData {
  action: "show" | "set" | "quiet_on" | "quiet_off" | "commitment_add";
  profile?: Awaited<ReturnType<typeof loadCompanionProfile>>;
  quietEnabled?: boolean;
}

function parseHhMmRange(text: string): { start: string; end: string } | null {
  const match = text.match(/\b([01]\d|2[0-3]):([0-5]\d)\s*(?:-|–|to)\s*([01]\d|2[0-3]):([0-5]\d)\b/i);
  if (!match) return null;
  return { start: `${match[1]}:${match[2]}`, end: `${match[3]}:${match[4]}` };
}

function quietPathFor(dataDir: string): string {
  return join(dataDir, "state", "quiet-mode.json");
}

function showResult(
  action: ProfileSkillData["action"],
  profile: Awaited<ReturnType<typeof loadCompanionProfile>>,
  summary: string,
  now: Date,
  quietPath: string,
): SkillResult<ProfileSkillData> {
  const quiet = readQuietMode(quietPath);
  return {
    skill: "profile",
    timestamp: now.toISOString(),
    summary,
    sections: [
      {
        title: "Companion",
        items: [
          `Tone: ${profile.tone}`,
          `Humor: ${profile.humor}`,
          `Coaching: ${profile.coaching}`,
          `Quiet hours: ${profile.quietHours ? `${profile.quietHours.start}–${profile.quietHours.end}` : "off"}`,
          `Quiet mode: ${quiet.enabled ? "on" : "off"}`,
          ...profile.studyCommitments.map(
            (item) => `Commitment: ${item.title} (${item.hoursPerWeek} h/week${item.due ? `, due ${item.due}` : ""})`,
          ),
        ],
      },
    ],
    data: { action, profile, quietEnabled: quiet.enabled },
    warnings: [],
  };
}

export function createProfileSkill(): SkillDefinition<ProfileSkillData> {
  return {
    id: "profile",
    name: "Companion profile",
    description: "Show or edit Bakshi's local companion tone, humor, coaching, quiet hours, and quiet mode.",
    priority: 9,
    routes: [
      {
        phrases: [
          "show companion profile",
          "show my companion profile",
          "my companion profile",
          "companion settings",
          "show profile settings",
        ],
        weight: 14,
      },
      {
        phrases: [
          "set tone",
          "set humor",
          "set coaching",
          "set quiet hours",
          "clear quiet hours",
          "quiet mode on",
          "quiet mode off",
          "enable quiet mode",
          "disable quiet mode",
          "add study commitment",
        ],
        weight: 13,
      },
    ],
    async execute(context): Promise<SkillResult<ProfileSkillData>> {
      const message = context.message.trim();
      const quietPath = quietPathFor(context.config.dataDir);

      if (/^(?:quiet mode on|enable quiet mode)\b/i.test(message)) {
        const state = writeQuietMode(true, "voice_command", quietPath);
        return {
          skill: "profile",
          timestamp: context.now.toISOString(),
          summary: "Quiet mode is on. Wake and proactive study checks stay muted until you turn it off.",
          sections: [],
          data: { action: "quiet_on", quietEnabled: state.enabled },
          warnings: [],
        };
      }
      if (/^(?:quiet mode off|disable quiet mode)\b/i.test(message)) {
        const state = writeQuietMode(false, "voice_command", quietPath);
        return {
          skill: "profile",
          timestamp: context.now.toISOString(),
          summary: "Quiet mode is off. Wake detection can run when Voice is On.",
          sections: [],
          data: { action: "quiet_off", quietEnabled: state.enabled },
          warnings: [],
        };
      }

      const toneMatch = message.match(/^set tone\s+(direct|warm|formal)\b/i);
      if (toneMatch) {
        const profile = await saveCompanionProfile(context.vault, { tone: toneMatch[1].toLowerCase() as CompanionTone }, context.now);
        return showResult("set", profile, `Tone set to ${profile.tone}.`, context.now, quietPath);
      }
      const humorMatch = message.match(/^set humor\s+(off|light|playful)\b/i);
      if (humorMatch) {
        const profile = await saveCompanionProfile(context.vault, { humor: humorMatch[1].toLowerCase() as CompanionHumor }, context.now);
        return showResult("set", profile, `Humor set to ${profile.humor}.`, context.now, quietPath);
      }
      const coachingMatch = message.match(/^set coaching\s+(none|gentle|strict)\b/i);
      if (coachingMatch) {
        const profile = await saveCompanionProfile(
          context.vault,
          { coaching: coachingMatch[1].toLowerCase() as CompanionCoaching },
          context.now,
        );
        return showResult("set", profile, `Coaching set to ${profile.coaching}.`, context.now, quietPath);
      }
      if (/^clear quiet hours\b/i.test(message)) {
        const profile = await saveCompanionProfile(context.vault, { clearQuietHours: true }, context.now);
        return showResult("set", profile, "Quiet hours cleared.", context.now, quietPath);
      }
      if (/^set quiet hours\b/i.test(message)) {
        const range = parseHhMmRange(message);
        if (!range) {
          return {
            skill: "profile",
            timestamp: context.now.toISOString(),
            summary: "Say: set quiet hours 22:00-07:00",
            sections: [],
            data: { action: "set" },
            warnings: [],
          };
        }
        const profile = await saveCompanionProfile(context.vault, { quietHours: range }, context.now);
        return showResult("set", profile, `Quiet hours set to ${range.start}–${range.end}.`, context.now, quietPath);
      }
      const commitMatch = message.match(
        /^add study commitment\s+(.+?)\s+(\d+(?:\.\d+)?)\s*h(?:ours?)?(?:\s*\/\s*week)?(?:\s+due\s+(.+))?$/i,
      );
      if (commitMatch) {
        const current = await loadCompanionProfile(context.vault);
        const title = commitMatch[1].trim().slice(0, 120);
        const hoursPerWeek = Number(commitMatch[2]);
        const due = commitMatch[3]?.trim();
        const studyCommitments = [
          ...current.studyCommitments,
          {
            id: `commit-${Date.now()}`,
            title,
            hoursPerWeek,
            ...(due ? { due: due.slice(0, 32) } : {}),
          },
        ].slice(-12);
        const profile = await saveCompanionProfile(context.vault, { studyCommitments }, context.now);
        return showResult(
          "commitment_add",
          profile,
          `Added study commitment: ${title} (${hoursPerWeek} h/week).`,
          context.now,
          quietPath,
        );
      }

      const profile = await loadCompanionProfile(context.vault);
      return showResult("show", profile, "Here is your companion profile.", context.now, quietPath);
    },
  };
}
