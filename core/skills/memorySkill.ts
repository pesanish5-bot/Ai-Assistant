import type { Journal, JournalEntry, JournalPeriod } from "../journal.ts";
import { calendarDate } from "../vault.ts";
import type { SkillDefinition, SkillResult } from "./types.ts";

export interface MemorySkillData {
  action: "show" | "forget" | "save_summary" | "disabled";
  period: JournalPeriod;
  count: number;
  cloudUsed: false;
  noteId?: string;
}

const PERIOD_LABEL: Record<JournalPeriod, string> = {
  today: "today",
  yesterday: "yesterday",
  last_7_days: "the last 7 days",
  last_30_days: "the last 30 days",
  all: "all recorded history",
};

function periodFrom(message: string, fallback: JournalPeriod): JournalPeriod {
  const text = message.toLowerCase();
  if (/\byesterday\b/.test(text)) return "yesterday";
  if (/\b(?:this|last|past)\s+week\b|\b7\s+days\b/.test(text)) return "last_7_days";
  if (/\b(?:this|last|past)\s+month\b|\b30\s+days\b/.test(text)) return "last_30_days";
  if (/\b(?:all|everything|entire|whole)\b/.test(text)) return "all";
  if (/\btoday\b|\bthis\s+session\b/.test(text)) return "today";
  return fallback;
}

function clock(entry: JournalEntry, timezone: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: timezone, hour: "numeric", minute: "2-digit", hour12: true,
  }).format(new Date(entry.timestamp));
}

function describe(entry: JournalEntry, timezone: string, withDate: boolean): string {
  const when = withDate ? `${entry.date} ${clock(entry, timezone)}` : clock(entry, timezone);
  const tools = entry.tools.length ? ` [ran: ${entry.tools.join(", ")}]` : "";
  const failed = entry.status === "error" ? " (failed)" : "";
  return `${when} — ${entry.request}${tools}${failed}`;
}

/**
 * Local, model-free commands over the activity journal: review it, delete it,
 * or pin today's work into the Vault as a durable note.
 */
export function createMemorySkill(journal: Journal, enabled = true): SkillDefinition<MemorySkillData> {
  return {
    id: "memory",
    name: "Activity memory",
    description: "Review, save, or delete Bakshi's local record of what you asked and what it did.",
    priority: 7,
    routes: [
      {
        phrases: [
          "show my activity",
          "show activity",
          "activity log",
          "show activity log",
          "show what i did",
          "show my recent activity",
        ],
        weight: 14,
      },
      {
        phrases: [
          "forget today's activity",
          "forget todays activity",
          "forget yesterday's activity",
          "forget my activity",
          "clear activity history",
          "clear my activity",
          "delete activity history",
          "delete my activity",
        ],
        weight: 16,
      },
      {
        phrases: [
          "remember what we changed",
          "remember what we did",
          "remember what i did",
          "remember this session",
          "save session summary",
          "save a session summary",
          "save today's work",
        ],
        weight: 16,
      },
    ],
    async execute(context): Promise<SkillResult<MemorySkillData>> {
      const timestamp = context.now.toISOString();
      const timezone = context.config.timezone;
      const text = context.message.toLowerCase();

      if (!enabled) {
        return {
          skill: "memory", timestamp,
          summary: "The activity journal is turned off, so there is nothing to review or save.",
          sections: [],
          data: { action: "disabled", period: "today", count: 0, cloudUsed: false },
          warnings: ["Set BAKSHI_MEMORY_JOURNAL=on in .env.local and restart Bakshi to record activity."],
        };
      }

      if (/^\s*(?:forget|clear|delete)\b/.test(text)) {
        const period = periodFrom(text, /\bhistory\b|\bmy activity\b/.test(text) ? "all" : "today");
        const removed = await journal.forget({ period });
        return {
          skill: "memory", timestamp,
          summary: removed
            ? `Deleted ${removed} activity ${removed === 1 ? "entry" : "entries"} from ${PERIOD_LABEL[period]}.`
            : `There was no recorded activity for ${PERIOD_LABEL[period]}.`,
          sections: [],
          data: { action: "forget", period, count: removed, cloudUsed: false },
          warnings: [],
        };
      }

      if (/^\s*(?:remember|save)\b/.test(text)) {
        const period = periodFrom(text, "today");
        const entries = (await journal.recall({ period, limit: 50 }))
          // The command that asked for the summary is not part of the work.
          .filter((entry) => entry.route !== "memory")
          .sort((left, right) => left.timestamp.localeCompare(right.timestamp));
        if (entries.length === 0) {
          return {
            skill: "memory", timestamp,
            summary: `There is no recorded activity for ${PERIOD_LABEL[period]} to save yet.`,
            sections: [],
            data: { action: "save_summary", period, count: 0, cloudUsed: false },
            warnings: [],
          };
        }
        const date = calendarDate(context.now, timezone);
        const tools = [...new Set(entries.flatMap((entry) => entry.tools))];
        const content = [
          `Work recorded by Bakshi for ${PERIOD_LABEL[period]} (saved ${date}).`,
          "",
          "## What was asked",
          ...entries.map((entry) => `- ${describe(entry, timezone, period !== "today")}`),
          "",
          "## What Bakshi answered or did",
          ...entries.filter((entry) => entry.outcome).map((entry) => `- ${clock(entry, timezone)} — ${entry.outcome}`),
          ...(tools.length ? ["", "## Tools that ran", ...tools.map((tool) => `- ${tool}`)] : []),
        ].join("\n");
        const note = await context.vault.upsertWiki({
          title: `Session summary ${date}`,
          slug: `session-summary-${date}`,
          kind: "note",
          namespace: "memory",
          type: "session-summary",
          summary: `${entries.length} recorded ${entries.length === 1 ? "request" : "requests"} from ${PERIOD_LABEL[period]}.`,
          content,
          tags: ["session-summary", "activity"],
          data: { period, entries: entries.length, tools },
        });
        return {
          skill: "memory", timestamp,
          summary: `Saved a session summary of ${entries.length} ${entries.length === 1 ? "request" : "requests"} to your Vault.`,
          sections: [{ title: "Saved", items: [note.title] }],
          data: { action: "save_summary", period, count: entries.length, cloudUsed: false, noteId: note.id },
          warnings: [],
        };
      }

      const period = periodFrom(text, "today");
      const entries = (await journal.recall({ period, limit: 25 }))
        .filter((entry) => entry.route !== "memory")
        .sort((left, right) => left.timestamp.localeCompare(right.timestamp));
      return {
        skill: "memory", timestamp,
        summary: entries.length
          ? `Here is what I recorded for ${PERIOD_LABEL[period]}.`
          : `I have no recorded activity for ${PERIOD_LABEL[period]}.`,
        sections: entries.length
          ? [{ title: "Activity", items: entries.map((entry) => describe(entry, timezone, period !== "today")) }]
          : [],
        data: { action: "show", period, count: entries.length, cloudUsed: false },
        warnings: [],
      };
    },
  };
}
