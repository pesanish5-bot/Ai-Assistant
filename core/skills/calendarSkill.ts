import { eventsForLocalDay, fetchIcsFeed, parseIcsEvents, type CalendarEvent } from "../integrations/calendar.ts";
import { calendarDate } from "../vault.ts";
import type { SkillDefinition, SkillResult } from "./types.ts";

interface CalendarSkillData {
  action: "listed" | "imported" | "needs_input" | "unavailable";
  events: Array<Pick<CalendarEvent, "uid" | "title" | "startsAt" | "endsAt" | "location" | "allDay">>;
  source: "vault" | "ics" | "none";
}

function formatEvent(event: CalendarEvent, timeZone: string): string {
  const when = event.allDay
    ? "all day"
    : new Intl.DateTimeFormat("en-IN", {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(event.startsAt));
  return `${when} — ${event.title}${event.location ? ` @ ${event.location}` : ""}`;
}

/** Local calendar via Vault events and optional https ICS feed. */
export function createCalendarSkill(deps: {
  fetchIcs?: typeof fetchIcsFeed;
} = {}): SkillDefinition<CalendarSkillData> {
  const fetchIcs = deps.fetchIcs ?? fetchIcsFeed;
  return {
    id: "calendar",
    name: "Calendar",
    description: "List today's meetings from Vault calendar events or an optional ICS feed.",
    priority: 6,
    routes: [
      {
        phrases: [
          "what's on my calendar",
          "what is on my calendar",
          "show my calendar",
          "today's meetings",
          "todays meetings",
          "my schedule",
          "import calendar",
          "sync calendar",
        ],
        weight: 13,
      },
    ],
    async execute(context): Promise<SkillResult<CalendarSkillData>> {
      const message = context.message.trim();
      const timeZone = context.config.timezone;
      const day = calendarDate(context.now, timeZone);

      const importMatch = message.match(/^(?:import|sync)\s+calendar(?:\s+(https:\/\/\S+))?$/i);
      if (importMatch) {
        const url = (importMatch[1] ?? context.config.calendar?.icsUrl ?? "").trim();
        if (!url) {
          return {
            skill: "calendar",
            timestamp: context.now.toISOString(),
            summary: "Set BAKSHI_CALENDAR_ICS_URL or say import calendar https://… to load a read-only ICS feed.",
            sections: [],
            data: { action: "needs_input", events: [], source: "none" },
            warnings: ["No ICS URL configured."],
          };
        }
        try {
          const events = await fetchIcs(url);
          for (const event of events.slice(0, 40)) {
            await context.vault.save({
              namespace: "knowledge",
              kind: "calendar_event",
              title: event.title,
              content: [
                event.title,
                `Starts: ${event.startsAt}`,
                event.endsAt ? `Ends: ${event.endsAt}` : "",
                event.location ? `Location: ${event.location}` : "",
              ].filter(Boolean).join("\n"),
              tags: ["calendar", day],
              data: {
                uid: event.uid,
                startsAt: event.startsAt,
                ...(event.endsAt ? { endsAt: event.endsAt } : {}),
                ...(event.location ? { location: event.location } : {}),
                ...(event.allDay ? { allDay: true } : {}),
                source: "ics",
              },
            });
          }
          const today = eventsForLocalDay(events, context.now, timeZone);
          return {
            skill: "calendar",
            timestamp: context.now.toISOString(),
            summary: `Imported ${Math.min(events.length, 40)} calendar events. ${today.length} are today.`,
            sections: today.length
              ? [{ title: `Today (${day})`, items: today.map((event) => formatEvent(event, timeZone)) }]
              : [],
            data: {
              action: "imported",
              source: "ics",
              events: today.map(({ uid, title, startsAt, endsAt, location, allDay }) => ({
                uid, title, startsAt, ...(endsAt ? { endsAt } : {}), ...(location ? { location } : {}), ...(allDay ? { allDay } : {}),
              })),
            },
            warnings: [],
          };
        } catch {
          return {
            skill: "calendar",
            timestamp: context.now.toISOString(),
            summary: "The calendar feed could not be loaded.",
            sections: [],
            data: { action: "unavailable", events: [], source: "none" },
            warnings: ["ICS fetch failed."],
          };
        }
      }

      const vaultEntries = await context.vault.search({ namespace: "knowledge", kind: "calendar_event", limit: 80 });
      const fromVault: CalendarEvent[] = vaultEntries.flatMap((entry) => {
        const startsAt = typeof entry.data.startsAt === "string" ? entry.data.startsAt : "";
        if (!startsAt) return [];
        return [{
          uid: typeof entry.data.uid === "string" ? entry.data.uid : entry.id,
          title: entry.title,
          startsAt,
          ...(typeof entry.data.endsAt === "string" ? { endsAt: entry.data.endsAt } : {}),
          ...(typeof entry.data.location === "string" ? { location: entry.data.location } : {}),
          ...(entry.data.allDay === true ? { allDay: true } : {}),
        }];
      });

      let source: CalendarSkillData["source"] = fromVault.length ? "vault" : "none";
      let events = eventsForLocalDay(fromVault, context.now, timeZone);

      if (!events.length && context.config.calendar?.icsUrl) {
        try {
          const feed = await fetchIcs(context.config.calendar.icsUrl);
          events = eventsForLocalDay(feed, context.now, timeZone);
          source = "ics";
        } catch {
          // Fall through to empty/unavailable messaging.
        }
      }

      if (!events.length && source === "none" && !context.config.calendar?.icsUrl) {
        return {
          skill: "calendar",
          timestamp: context.now.toISOString(),
          summary: "No calendar is connected yet. Set BAKSHI_CALENDAR_ICS_URL for a read-only ICS feed, or import calendar https://…",
          sections: [],
          data: { action: "unavailable", events: [], source: "none" },
          warnings: ["Outlook/Google OAuth are not connected; ICS/Vault only."],
        };
      }

      return {
        skill: "calendar",
        timestamp: context.now.toISOString(),
        summary: events.length
          ? `You have ${events.length} calendar item${events.length === 1 ? "" : "s"} today.`
          : "Nothing on the calendar for today.",
        sections: events.length
          ? [{ title: `Today (${day})`, items: events.map((event) => formatEvent(event, timeZone)) }]
          : [],
        data: {
          action: "listed",
          source,
          events: events.map(({ uid, title, startsAt, endsAt, location, allDay }) => ({
            uid, title, startsAt, ...(endsAt ? { endsAt } : {}), ...(location ? { location } : {}), ...(allDay ? { allDay } : {}),
          })),
        },
        warnings: source === "none" ? ["No events matched today."] : [],
      };
    },
  };
}

export function parseManualIcs(content: string): CalendarEvent[] {
  return parseIcsEvents(content);
}
