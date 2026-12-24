import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { isReminderRepeat, nextOccurrence, type ReminderRepeat } from "./reminderRecurrence.ts";

export type ReminderKind = "timer" | "reminder" | "alarm";

export interface Reminder {
  id: string;
  kind: ReminderKind;
  text: string;
  fireAt: string;
  createdAt: string;
  spoken: boolean;
  cancelled: boolean;
  deliveryId?: string;
  leaseUntil?: string;
  repeat?: ReminderRepeat;
  /** Not worth saying after this ("YouTube is open"). */
  expiresAt?: string;
}

export interface ReminderStore {
  list(options?: { includeCancelled?: boolean; includePast?: boolean }): Promise<Reminder[]>;
  create(input: { kind: ReminderKind; text: string; fireAt: Date; repeat?: ReminderRepeat; expiresAt?: Date }): Promise<Reminder>;
  cancel(id: string): Promise<Reminder | null>;
  due(now?: Date): Promise<Reminder[]>;
  markSpoken(id: string): Promise<Reminder | null>;
  claimDue(now?: Date): Promise<Reminder | null>;
  finishDelivery(id: string, deliveryId: string, spoken: boolean, now?: Date): Promise<Reminder | null>;
}

// One Next server owns the file; the voice host only uses its authenticated API.
// Symbol.for also shares the queue across Next route bundles / development reloads.
const queueKey = Symbol.for("bakshi.reminderWrites");
const globals = globalThis as typeof globalThis & { [queueKey]?: Map<string, Promise<unknown>> };
const writes = globals[queueKey] ??= new Map<string, Promise<unknown>>();

function serialize<T>(file: string, operation: () => Promise<T>): Promise<T> {
  const key = path.resolve(file).toLowerCase();
  const previous = writes.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(operation);
  writes.set(key, next);
  void next.finally(() => { if (writes.get(key) === next) writes.delete(key); }).catch(() => undefined);
  return next;
}

function remindersPath(dataDir: string): string {
  return path.join(dataDir, "state", "reminders.json");
}

async function readAll(filePath: string): Promise<Reminder[]> {
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as { reminders?: unknown };
    if (!Array.isArray(parsed?.reminders) || parsed.reminders.length > 200) throw new Error("Invalid reminder store.");
    const valid = parsed.reminders.every((item) => {
      if (!item || typeof item !== "object") return false;
      const row = item as Reminder;
      return typeof row.id === "string"
        && (row.kind === "timer" || row.kind === "reminder" || row.kind === "alarm")
        && typeof row.text === "string" && row.text.length <= 240
        && Number.isFinite(Date.parse(row.fireAt))
        && Number.isFinite(Date.parse(row.createdAt))
        && (row.deliveryId === undefined || typeof row.deliveryId === "string")
        && (row.leaseUntil === undefined || Number.isFinite(Date.parse(row.leaseUntil)))
        && (row.repeat === undefined || isReminderRepeat(row.repeat))
        && (row.expiresAt === undefined || Number.isFinite(Date.parse(row.expiresAt)))
        && typeof row.spoken === "boolean"
        && typeof row.cancelled === "boolean";
    });
    if (!valid) throw new Error("Invalid reminder store.");
    return parsed.reminders as Reminder[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error("Reminder storage is unavailable or damaged; existing data was not changed.");
  }
}

async function writeAll(filePath: string, reminders: Reminder[]): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify({ reminders }, null, 2)}\n`, "utf8");
  await rename(temporary, filePath);
}

const expired = (item: Reminder, now: Date) => item.expiresAt !== undefined && Date.parse(item.expiresAt) <= now.getTime();

/** Local durable reminders/timers; the activation host speaks due ones. */
export function createFileReminderStore(dataDir: string, clock = () => new Date()): ReminderStore {
  const filePath = remindersPath(dataDir);
  const finishSpoken = (item: Reminder, now: Date) => {
    if (item.repeat) {
      item.fireAt = nextOccurrence(item.repeat, new Date(item.fireAt), now).toISOString();
      item.spoken = false;
      delete item.deliveryId;
      delete item.leaseUntil;
    } else {
      item.spoken = true;
    }
  };
  const store: ReminderStore = {
    async list(options = {}) {
      const all = await readAll(filePath);
      return all.filter((item) => {
        if (!options.includeCancelled && (item.cancelled || expired(item, clock()))) return false;
        if (!options.includePast && item.spoken) return false;
        return true;
      });
    },
    async create(input) {
      const text = input.text.replace(/[\x00-\x1f\x7f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
      if (!text) throw new Error("Reminder text is required.");
      const fireAtMs = input.fireAt.getTime();
      const now = clock();
      if (!Number.isFinite(fireAtMs) || fireAtMs <= now.getTime()) {
        throw new Error("Reminder time must be in the future.");
      }
      if (input.repeat !== undefined && !isReminderRepeat(input.repeat)) throw new Error("Invalid reminder schedule.");
      const reminder: Reminder = {
        id: randomUUID(),
        kind: input.kind,
        text,
        fireAt: new Date(fireAtMs).toISOString(),
        createdAt: now.toISOString(),
        spoken: false,
        cancelled: false,
        ...(input.repeat ? { repeat: input.repeat } : {}),
        ...(input.expiresAt ? { expiresAt: input.expiresAt.toISOString() } : {}),
      };
      const all = await readAll(filePath);
      const pending = all.filter((item) => !item.cancelled && !item.spoken && !expired(item, now));
      if (pending.length >= 200) throw new Error("Reminder limit reached. Cancel existing reminders first.");
      pending.push(reminder);
      await writeAll(filePath, pending);
      return reminder;
    },
    async cancel(id) {
      const all = await readAll(filePath);
      const match = all.find((item) => item.id === id);
      if (!match || match.cancelled) return null;
      match.cancelled = true;
      await writeAll(filePath, all);
      return match;
    },
    async due(now = clock()) {
      const stamp = now.getTime();
      const all = await readAll(filePath);
      return all.filter((item) => !item.cancelled && !item.spoken && !expired(item, now) && Date.parse(item.fireAt) <= stamp);
    },
    async markSpoken(id) {
      const all = await readAll(filePath);
      const match = all.find((item) => item.id === id);
      if (!match || match.cancelled) return null;
      finishSpoken(match, clock());
      await writeAll(filePath, all);
      return match;
    },
    async claimDue(now = clock()) {
      const all = await readAll(filePath);
      const match = all.filter((item) => !item.cancelled && !item.spoken && !expired(item, now)
        && Date.parse(item.fireAt) <= now.getTime()
        && (!item.leaseUntil || Date.parse(item.leaseUntil) <= now.getTime()))
        .sort((a, b) => Date.parse(a.fireAt) - Date.parse(b.fireAt))[0];
      if (!match) return null;
      match.deliveryId = randomUUID();
      match.leaseUntil = new Date(now.getTime() + 5 * 60_000).toISOString();
      await writeAll(filePath, all);
      return match;
    },
    async finishDelivery(id, deliveryId, spoken, now = clock()) {
      const all = await readAll(filePath);
      const match = all.find((item) => item.id === id && item.deliveryId === deliveryId && !item.cancelled && !item.spoken);
      if (!match) return null;
      if (spoken) finishSpoken(match, now);
      delete match.deliveryId;
      if (spoken) delete match.leaseUntil;
      else match.leaseUntil = new Date(now.getTime() + 60_000).toISOString();
      await writeAll(filePath, all);
      return match;
    },
  };
  return {
    ...store,
    create: (input) => serialize(filePath, () => store.create(input)),
    cancel: (id) => serialize(filePath, () => store.cancel(id)),
    markSpoken: (id) => serialize(filePath, () => store.markSpoken(id)),
    claimDue: (now) => serialize(filePath, () => store.claimDue(now)),
    finishDelivery: (id, attempt, spoken, now) => serialize(filePath, () => store.finishDelivery(id, attempt, spoken, now)),
  };
}

const smallNumbers = [
  "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const tensWords = ["twenty", "thirty", "forty", "fifty"];
const numberWord = String.raw`(?:${smallNumbers.join("|")}|(?:${tensWords.join("|")})(?:[-\s]+(?:${smallNumbers.slice(0, 9).join("|")}))?|an?)`;
const hourUnit = "hours?|hrs?|h";
const minuteUnit = "minutes?|mins?|m";
const secondUnit = "seconds?|secs?|s";
const durationUnit = String.raw`(?:${hourUnit}|${minuteUnit}|${secondUnit})(?=[\s\d:]|$)`;
const commandPrefix = String.raw`(?:set\s+)?(?:an?\s+)?(?:timer|remind(?:er)?(?:\s+me)?|alarm)\s+(?:(?:for|in|to)\s+)?`;
const leadingDuration = new RegExp(String.raw`^(${commandPrefix})((?:(?:\d{1,3}\s*|${numberWord}\s+)${durationUnit}\s*)+)`, "i");
const trailingSpokenDuration = new RegExp(String.raw`^remind me to (.+) (?:in|after) (${numberWord}\s+${durationUnit}.*)$`, "i");
const spokenAmount = new RegExp(String.raw`\b(${numberWord})(?=\s+${durationUnit})`, "gi");
const relativeDelay = new RegExp(
  String.raw`^${commandPrefix}(?:(\d{1,3})\s*(?:${hourUnit})\s*)?(?:(\d{1,3})\s*(?:${minuteUnit})\s*)?(?:(\d{1,3})\s*(?:${secondUnit})\s*)?(?:(?:to|about|for|:)\s+(.+))?$`,
  "i",
);

function normalizeDurationWords(message: string): string {
  return message.replace(leadingDuration, (_match, command: string, duration: string) =>
    command + duration.replace(spokenAmount, (_amount, words: string) => {
      const [first, second] = words.toLowerCase().split(/[-\s]+/);
      if (first === "a" || first === "an") return "1";
      const tens = tensWords.indexOf(first);
      if (tens === -1) return String(smallNumbers.indexOf(first) + 1);
      return String((tens + 2) * 10 + (second ? smallNumbers.indexOf(second) + 1 : 0));
    }),
  );
}

export function parseRelativeDelay(message: string, now: Date): { kind: ReminderKind; text: string; fireAt: Date } | null {
  message = message.trim().replace(/[.!?]+$/, "")
    // "remind me after 5 minutes" means "in 5 minutes"; speech-to-text often hears "in" as "of".
    // Only right after the command: "...take a break after two hours" is the reminder's own text.
    .replace(/^((?:set\s+)?(?:an?\s+)?(?:timer|remind(?:er)?(?:\s+me)?|alarm)\s+)(?:after|of)\s+/i, "$1in ");
  const trailing = /^remind me to (.+) (?:in|after) (\d.*)$/i.exec(message);
  if (trailing) message = `remind me in ${trailing[2]} to ${trailing[1]}`;
  let timer = relativeDelay.exec(message);
  // The digit pattern can match reminder text alone, with no duration captures.
  if (!timer || !(timer[1] || timer[2] || timer[3])) {
    const spokenTrailing = trailingSpokenDuration.exec(message);
    if (spokenTrailing) message = `remind me in ${spokenTrailing[2]} to ${spokenTrailing[1]}`;
    timer = relativeDelay.exec(normalizeDurationWords(message));
  }
  if (!timer) return null;
  const hours = Number(timer[1] ?? 0);
  const minutes = Number(timer[2] ?? 0);
  const seconds = Number(timer[3] ?? 0);
  const delayMs = ((hours * 60 + minutes) * 60 + seconds) * 1_000;
  if (!Number.isFinite(delayMs) || delayMs < 5_000 || delayMs > 24 * 60 * 60 * 1_000) return null;
  const command = message.replace(/^(?:set\s+)?(?:an?\s+)?/i, "");
  const kind: ReminderKind = /^alarm\b/i.test(command) ? "alarm" : /^timer\b/i.test(command) ? "timer" : "reminder";
  const text = (timer[4] ?? (kind === "timer" ? "Timer finished" : "Reminder")).trim();
  return { kind, text, fireAt: new Date(now.getTime() + delayMs) };
}

export function parseAbsoluteReminder(message: string, now: Date, timeZone: string): { kind: ReminderKind; text: string; fireAt: Date } | null {
  const match = message.match(
    /^remind(?:er)?(?:\s+me)?\s+(?:(?:to|about)\s+)?(.+?)\s+at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i,
  );
  if (!match) return null;
  const text = match[1].trim();
  let hour = Number(match[2]);
  const minute = Number(match[3] ?? "0");
  const meridiem = match[4]?.toLowerCase();
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === "pm" && hour < 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  const wallClock = (instant: number) => {
    const fields = Object.fromEntries(formatter.formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
    return Date.UTC(+fields.year, +fields.month - 1, +fields.day, +fields.hour, +fields.minute, +fields.second);
  };
  // Tomorrow is a calendar day in the requested timezone, not always 24 elapsed hours.
  for (let dayOffset = 0; dayOffset <= 1; dayOffset++) {
    const desired = Date.UTC(year, month - 1, day + dayOffset, hour, minute);
    let guess = desired;
    for (let i = 0; i < 4; i++) guess += desired - wallClock(guess);
    if (wallClock(guess) !== desired) return null; // Nonexistent DST wall time: ask again.
    if (guess > now.getTime()) return { kind: "reminder", text, fireAt: new Date(guess) };
  }
  return null;
}
