import {
  createFileReminderStore,
  parseAbsoluteReminder,
  parseRelativeDelay,
  type Reminder,
  type ReminderStore,
} from "../reminders.ts";
import { describeRecurrence, parseRecurringReminder, requestsRecurrence } from "../reminderRecurrence.ts";
import type { SkillDefinition, SkillResult } from "./types.ts";

interface ReminderSkillData {
  action: "created" | "listed" | "cancelled" | "needs_input";
  reminders: Array<Pick<Reminder, "id" | "kind" | "text" | "fireAt">>;
}

function summarize(reminder: Reminder, timeZone: string): string {
  const when = new Intl.DateTimeFormat("en-IN", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(reminder.fireAt));
  return `${reminder.kind}: ${reminder.text} at ${when}${reminder.repeat ? " (" + describeRecurrence(reminder.repeat) + ")" : ""}`;
}

/** Local timers/reminders; the activation host speaks them when due. */
export function createReminderSkill(storeFactory?: (dataDir: string) => ReminderStore): SkillDefinition<ReminderSkillData> {
  return {
    id: "reminders",
    name: "Reminders",
    description: "Set, list, and cancel local timers and reminders that Bakshi speaks when due.",
    priority: 7,
    routes: [
      {
        phrases: [
          "set a timer",
          "set timer",
          "timer for",
          "remind me",
          "reminder",
          "set a reminder",
          "set an alarm",
          "list reminders",
          "show reminders",
          "cancel reminder",
          "cancel the reminder",
          "cancel timer",
          "cancel the timer",
          "list timers",
          "show timers",
          "what are my reminders",
        ],
        weight: 14,
      },
    ],
    async execute(context): Promise<SkillResult<ReminderSkillData>> {
      const store = (storeFactory ?? createFileReminderStore)(context.config.dataDir);
      const message = context.message.trim().replace(/[.!?]+$/, "");
      const timeZone = context.config.timezone;

      if (/^(?:list|show)\s+(?:reminders?|timers?)$/i.test(message) || /^what(?:'s| is| are)?\s+my\s+reminders?$/i.test(message)) {
        const reminders = await store.list({ includePast: false });
        return {
          skill: "reminders",
          timestamp: context.now.toISOString(),
          summary: reminders.length ? `You have ${reminders.length} upcoming reminder${reminders.length === 1 ? "" : "s"}.` : "No upcoming reminders.",
          sections: reminders.length
            ? [{ title: "Upcoming", items: reminders.map((item) => summarize(item, timeZone)) }]
            : [],
          data: {
            action: "listed",
            reminders: reminders.map(({ id, kind, text, fireAt }) => ({ id, kind, text, fireAt })),
          },
          warnings: [],
        };
      }

      const cancel = message.match(/^cancel\s+(?:the\s+)?(?:reminder|timer)(?:\s+(.+))?$/i);
      if (cancel) {
        const query = (cancel[1] ?? "").trim().toLowerCase();
        const upcoming = await store.list({ includePast: false });
        const matches = query
          ? upcoming.filter((item) => item.text.toLowerCase().includes(query) || item.id.startsWith(query))
          : upcoming;
        if (matches.length !== 1) {
          return {
            skill: "reminders",
            timestamp: context.now.toISOString(),
            summary: matches.length
              ? "Say cancel reminder plus the exact text so Bakshi cancels one."
              : "No matching upcoming reminder was found.",
            sections: matches.length
              ? [{ title: "Candidates", items: matches.map((item) => summarize(item, timeZone)) }]
              : [],
            data: {
              action: "needs_input",
              reminders: matches.map(({ id, kind, text, fireAt }) => ({ id, kind, text, fireAt })),
            },
            warnings: [],
          };
        }
        const cancelled = await store.cancel(matches[0].id);
        return {
          skill: "reminders",
          timestamp: context.now.toISOString(),
          summary: cancelled ? `Cancelled: ${cancelled.text}.` : "That reminder could not be cancelled.",
          sections: [],
          data: {
            action: "cancelled",
            reminders: cancelled
              ? [{ id: cancelled.id, kind: cancelled.kind, text: cancelled.text, fireAt: cancelled.fireAt }]
              : [],
          },
          warnings: [],
        };
      }

      const repeat = requestsRecurrence(message);
      const parsed = repeat ? parseRecurringReminder(message, context.now, timeZone)
        : parseRelativeDelay(message, context.now) ?? parseAbsoluteReminder(message, context.now, timeZone);
      if (!parsed) {
        return {
          skill: "reminders",
          timestamp: context.now.toISOString(),
          summary: repeat
            ? 'Try "remind me every weekday at 8 am to stretch" or "remind me every 5 minutes to stretch". Repeating intervals must be from 5 minutes to 24 hours.'
            : 'Say something like "remind me in 20 minutes to stretch" or "set a timer for 5 minutes".',
          sections: [],
          data: { action: "needs_input", reminders: [] },
          warnings: ["No schedule time was recognized."],
        };
      }

      const created = await store.create(parsed);
      return {
        skill: "reminders",
        timestamp: context.now.toISOString(),
        summary: `Okay — ${summarize(created, timeZone)}. I'll announce it while Bakshi is running, Voice is On and the PC is unlocked, even in Quiet Mode. Otherwise it stays pending.`,
        sections: [],
        data: {
          action: "created",
          reminders: [{ id: created.id, kind: created.kind, text: created.text, fireAt: created.fireAt }],
        },
        warnings: [],
      };
    },
  };
}
