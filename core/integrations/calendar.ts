import { calendarDate } from "../vault.ts";

export interface CalendarEvent {
  uid: string;
  title: string;
  startsAt: string;
  endsAt?: string;
  location?: string;
  allDay?: boolean;
}

const FOLD = /\r?\n[ \t]/g;

function unfold(ics: string): string {
  return ics.replace(FOLD, "");
}

function unescapeText(value: string): string {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function parseIcsDate(raw: string): { iso: string; allDay: boolean } | null {
  const value = raw.trim();
  if (/^\d{8}$/.test(value)) {
    const year = value.slice(0, 4);
    const month = value.slice(4, 6);
    const day = value.slice(6, 8);
    return { iso: `${year}-${month}-${day}T00:00:00.000Z`, allDay: true };
  }
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(value);
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}${match[7] ? "Z" : ".000Z"}`;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  return { iso: date.toISOString(), allDay: false };
}

/** Parse a bounded ICS document into calendar events. */
export function parseIcsEvents(ics: string, limit = 80): CalendarEvent[] {
  const text = unfold(ics).slice(0, 500_000);
  const blocks = text.split(/BEGIN:VEVENT/i).slice(1);
  const events: CalendarEvent[] = [];
  for (const block of blocks) {
    if (events.length >= limit) break;
    const body = block.split(/END:VEVENT/i)[0] ?? "";
    const lines = body.split(/\r?\n/);
    let uid = "";
    let title = "";
    let starts: { iso: string; allDay: boolean } | null = null;
    let ends: { iso: string; allDay: boolean } | null = null;
    let location = "";
    for (const line of lines) {
      const [rawKey, ...rest] = line.split(":");
      if (!rawKey || rest.length === 0) continue;
      const key = rawKey.split(";")[0]!.toUpperCase();
      const value = rest.join(":");
      if (key === "UID") uid = value.trim().slice(0, 180);
      else if (key === "SUMMARY") title = unescapeText(value).slice(0, 180);
      else if (key === "LOCATION") location = unescapeText(value).slice(0, 180);
      else if (key === "DTSTART") starts = parseIcsDate(value);
      else if (key === "DTEND") ends = parseIcsDate(value);
    }
    if (!starts || !title) continue;
    events.push({
      uid: uid || `${starts.iso}:${title}`,
      title,
      startsAt: starts.iso,
      ...(ends ? { endsAt: ends.iso } : {}),
      ...(location ? { location } : {}),
      ...(starts.allDay ? { allDay: true } : {}),
    });
  }
  return events.sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));
}

export function eventsForLocalDay(events: CalendarEvent[], now: Date, timeZone: string): CalendarEvent[] {
  const day = calendarDate(now, timeZone);
  return events.filter((event) => {
    const stamp = calendarDate(new Date(event.startsAt), timeZone);
    return stamp === day;
  });
}

export async function fetchIcsFeed(
  url: string,
  fetcher: typeof fetch = fetch,
): Promise<CalendarEvent[]> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("Calendar feeds must use https.");
  const response = await fetcher(url, {
    headers: { Accept: "text/calendar, text/plain;q=0.9, */*;q=0.1" },
    signal: AbortSignal.timeout(12_000),
    redirect: "follow",
  });
  if (!response.ok) throw new Error("Calendar feed request failed.");
  const body = await response.text();
  if (!/BEGIN:VCALENDAR/i.test(body)) throw new Error("Response was not a calendar feed.");
  return parseIcsEvents(body);
}
