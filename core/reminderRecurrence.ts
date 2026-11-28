const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export type ReminderRepeat =
  | { kind: "interval"; minutes: number }
  | { kind: "calendar"; days: "daily" | "weekdays" | number; hour: number; minute: number; timeZone: string };

function clock(timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
}

export function isReminderRepeat(value: unknown): value is ReminderRepeat {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  if (r.kind === "interval") return typeof r.minutes === "number" && Number.isInteger(r.minutes) && r.minutes >= 5 && r.minutes <= 1440;
  if (r.kind !== "calendar" || (r.days !== "daily" && r.days !== "weekdays"
    && !(typeof r.days === "number" && Number.isInteger(r.days) && r.days >= 0 && r.days <= 6))
    || typeof r.hour !== "number" || !Number.isInteger(r.hour) || r.hour < 0 || r.hour > 23
    || typeof r.minute !== "number" || !Number.isInteger(r.minute) || r.minute < 0 || r.minute > 59
    || typeof r.timeZone !== "string" || r.timeZone.length > 80) return false;
  try { clock(r.timeZone); return true; } catch { return false; }
}

/** First occurrence strictly after the reference. Intervals remain anchored to the scheduled event. */
export function nextOccurrence(repeat: ReminderRepeat, scheduled: Date, after: Date): Date {
  const anchor = scheduled.getTime();
  const reference = Math.max(anchor, after.getTime());
  if (repeat.kind === "interval") {
    const gap = repeat.minutes * MINUTE;
    return new Date(anchor + (Math.floor((reference - anchor) / gap) + 1) * gap);
  }
  const formatter = clock(repeat.timeZone);
  const wall = (instant: number): number => {
    const fields = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(({ type, value }) => [type, +value]));
    return Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute, fields.second);
  };
  const localStart = Math.floor(wall(reference) / DAY) * DAY;
  for (let offset = 0; offset < 16; offset++) {
    const day = localStart + offset * DAY;
    const weekday = new Date(day).getUTCDay();
    if (repeat.days === "weekdays" && (weekday === 0 || weekday === 6)) continue;
    if (typeof repeat.days === "number" && repeat.days !== weekday) continue;
    const desired = day + (repeat.hour * 60 + repeat.minute) * MINUTE;
    // Probe both sides of offset transitions rather than use a fixed UTC offset.
    // A missing local time is skipped; an overlapping local time runs once (earlier).
    let earliest = Infinity;
    for (const displacement of [-36, -18, 0, 18, 36]) {
      const probe = desired + displacement * 60 * MINUTE;
      const candidate = desired - (wall(probe) - probe);
      if (wall(candidate) === desired) earliest = Math.min(earliest, candidate);
    }
    if (Number.isFinite(earliest) && earliest > reference) return new Date(earliest);
  }
  throw new Error("No next reminder occurrence could be scheduled.");
}

const FREQUENCY = "(?:day|weekday|Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)";
const CALENDAR = FREQUENCY + String.raw`\s+at\s+\d{1,2}(?::\d{2})?(?:\s*(?:am|pm))?`;
const INTERVAL = String.raw`\d{1,4}\s+(?:minutes?|hours?)`;
const SCHEDULE = "(" + CALENDAR + "|" + INTERVAL + ")";
const LEADING = new RegExp("^every\\s+" + SCHEDULE + "\\s+(?:to|about)\\s+(.+)$", "i");
const TRAILING = new RegExp("^(.+?)\\s+every\\s+" + SCHEDULE + "$", "i");
const REPEAT_CUE = new RegExp("^remind(?:er)?(?:\\s+me)?\\s+every\\b|\\bevery\\s+(?:" + FREQUENCY + "\\b|\\d+(?:\\.\\d+)?\\s+(?:minutes?|hours?)\\b)", "i");
export function requestsRecurrence(message: string): boolean { return REPEAT_CUE.test(message); }

export function parseRecurringReminder(message: string, now: Date, timeZone: string) {
  message = message.trim().replace(/[.!?]+$/, "");
  const prefix = /^remind(?:er)?(?:\s+me)?\s+/i.exec(message);
  if (!prefix) return null;
  const body = message.slice(prefix[0].length).replace(/^(?:to|about)\s+/i, "");
  const leading = LEADING.exec(body);
  const trailing = /^every\b/i.test(body) ? null : TRAILING.exec(body);
  const schedule = leading?.[1] ?? trailing?.[2];
  const text = (leading?.[2] ?? trailing?.[1])?.trim();
  if (!schedule || !text) return null;
  const interval = /^(\d+)\s+(minutes?|hours?)$/i.exec(schedule);
  let repeat: ReminderRepeat;
  if (interval) {
    repeat = { kind: "interval", minutes: +interval[1] * (/^h/i.test(interval[2]) ? 60 : 1) };
  } else {
    const m = /^([a-z]+)\s+at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(schedule);
    if (!m) return null;
    const frequency = m[1].toLowerCase();
    const hour = +m[2];
    if (m[4] && (hour < 1 || hour > 12)) return null;
    repeat = {
      kind: "calendar",
      days: frequency === "day" ? "daily" : frequency === "weekday" ? "weekdays" : DAYS.findIndex((day) => day.toLowerCase() === frequency),
      hour: m[4] ? hour % 12 + (m[4].toLowerCase() === "pm" ? 12 : 0) : hour,
      minute: +(m[3] ?? "0"), timeZone,
    };
  }
  if (!isReminderRepeat(repeat)) return null;
  return { kind: "reminder" as const, text, fireAt: nextOccurrence(repeat, now, now), repeat };
}

export function describeRecurrence(repeat: ReminderRepeat): string {
  if (repeat.kind === "interval") {
    if (repeat.minutes % 60 === 0) return "every " + repeat.minutes / 60 + (repeat.minutes === 60 ? " hour" : " hours");
    return "every " + repeat.minutes + " minutes";
  }
  return "every " + (repeat.days === "daily" ? "day" : repeat.days === "weekdays" ? "weekday" : DAYS[repeat.days]);
}
