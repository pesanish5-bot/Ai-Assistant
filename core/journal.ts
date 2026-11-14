import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { calendarDate } from "./vault.ts";

/**
 * Episodic memory: what the user asked and what Ultron actually did.
 *
 * Entries stay on this machine under `state/journal/YYYY-MM-DD.jsonl`. They are
 * shared with a cloud model only through the approval-gated `memory.recall`
 * tool, never injected into prompts wholesale.
 */
export interface JournalEntry {
  id: string;
  timestamp: string;
  /** Local calendar date in the configured timezone. */
  date: string;
  source: "text" | "voice";
  /** Skill or workflow that handled the turn, e.g. `conversation`, `plan`. */
  route: string;
  status: "ok" | "error" | "confirmation_required" | "unsupported";
  /** What the user asked for, bounded. Redacted for dictation. */
  request: string;
  /** What Ultron answered or did, bounded. */
  outcome: string;
  /** Tools that actually executed during the turn. */
  tools: string[];
}

export type JournalPeriod = "today" | "yesterday" | "last_7_days" | "last_30_days" | "all";

export interface JournalQuery {
  query?: string;
  period?: JournalPeriod;
  limit?: number;
}

export interface Journal {
  append(entry: Omit<JournalEntry, "id" | "date" | "timestamp"> & { timestamp?: Date }): Promise<JournalEntry | null>;
  recall(query?: JournalQuery): Promise<JournalEntry[]>;
  forget(target: { period: JournalPeriod } | { id: string }): Promise<number>;
  prune(): Promise<number>;
}

const REQUEST_LIMIT = 400;
const OUTCOME_LIMIT = 500;
const DATE_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;

const STOPWORDS = new Set([
  "a", "an", "and", "are", "about", "did", "do", "for", "from", "had", "have", "i", "in", "is", "it", "me", "my",
  "of", "on", "or", "our", "that", "the", "this", "to", "was", "we", "were", "what", "when", "with", "working",
  "yesterday", "today", "you",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}_.#+-]+/u)
    .map((token) => token.replace(/^[.#+-]+|[.#+-]+$/g, ""))
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

function bounded(text: string, limit: number): string {
  const single = text.replace(/\s+/g, " ").trim();
  return single.length > limit ? `${single.slice(0, limit - 1)}…` : single;
}

function isEntry(value: unknown): value is JournalEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<JournalEntry>;
  return typeof entry.id === "string"
    && typeof entry.timestamp === "string"
    && typeof entry.date === "string"
    && (entry.source === "text" || entry.source === "voice")
    && typeof entry.route === "string"
    && typeof entry.request === "string"
    && typeof entry.outcome === "string"
    && Array.isArray(entry.tools);
}

function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

/** Inclusive local-date bounds for a named period. */
export function periodBounds(period: JournalPeriod, today: string): { from: string; to: string } {
  switch (period) {
    case "today": return { from: today, to: today };
    case "yesterday": { const day = shiftDate(today, -1); return { from: day, to: day }; }
    case "last_7_days": return { from: shiftDate(today, -6), to: today };
    case "last_30_days": return { from: shiftDate(today, -29), to: today };
    case "all": return { from: "0000-01-01", to: "9999-12-31" };
  }
}

/**
 * Rank entries against a query with a small BM25-style score. Term frequency is
 * damped and rarer terms count more; ties fall back to recency. No embeddings:
 * at journal scale (a few thousand short entries) lexical ranking is fast,
 * explainable, and needs no model or vector store.
 */
export function rankJournalEntries(entries: JournalEntry[], query: string): JournalEntry[] {
  const terms = [...new Set(tokenize(query))];
  if (terms.length === 0) return [...entries].sort((left, right) => right.timestamp.localeCompare(left.timestamp));

  const documents = entries.map((entry) => tokenize(`${entry.request} ${entry.outcome} ${entry.route} ${entry.tools.join(" ")}`));
  const averageLength = documents.reduce((total, tokens) => total + tokens.length, 0) / Math.max(1, documents.length);
  const documentFrequency = new Map<string, number>();
  for (const term of terms) {
    documentFrequency.set(term, documents.filter((tokens) => tokens.includes(term)).length);
  }

  const k1 = 1.2;
  const b = 0.75;
  return entries
    .map((entry, index) => {
      const tokens = documents[index];
      let score = 0;
      for (const term of terms) {
        const frequency = tokens.filter((token) => token === term).length;
        if (frequency === 0) continue;
        const matches = documentFrequency.get(term) ?? 0;
        const idf = Math.log(1 + (entries.length - matches + 0.5) / (matches + 0.5));
        score += idf * ((frequency * (k1 + 1)) / (frequency + k1 * (1 - b + b * (tokens.length / Math.max(1, averageLength)))));
      }
      return { entry, score };
    })
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score || right.entry.timestamp.localeCompare(left.entry.timestamp))
    .map((item) => item.entry);
}

export class FileJournal implements Journal {
  private readonly directory: string;
  private readonly timezone: string;
  private readonly retentionDays: number;
  private readonly clock: () => Date;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    dataDir: string,
    options: { timezone: string; retentionDays?: number; clock?: () => Date },
  ) {
    this.directory = path.join(dataDir, "state", "journal");
    this.timezone = options.timezone;
    this.retentionDays = options.retentionDays ?? 30;
    this.clock = options.clock ?? (() => new Date());
  }

  private today(): string {
    return calendarDate(this.clock(), this.timezone);
  }

  /** Serialize writes so concurrent turns cannot interleave partial lines. */
  private serialized<T>(work: () => Promise<T>): Promise<T> {
    const next = this.chain.then(work, work);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async dates(): Promise<string[]> {
    try {
      return (await readdir(this.directory))
        .map((name) => DATE_FILE.exec(name)?.[1])
        .filter((date): date is string => Boolean(date))
        .sort();
    } catch {
      return [];
    }
  }

  private async readDate(date: string): Promise<JournalEntry[]> {
    let raw: string;
    try {
      raw = await readFile(path.join(this.directory, `${date}.jsonl`), "utf8");
    } catch {
      return [];
    }
    const entries: JournalEntry[] = [];
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      try {
        const parsed: unknown = JSON.parse(line);
        if (isEntry(parsed)) entries.push(parsed);
      } catch {
        // A torn line from an interrupted write is skipped, not fatal.
      }
    }
    return entries;
  }

  async append(
    entry: Omit<JournalEntry, "id" | "date" | "timestamp"> & { timestamp?: Date },
  ): Promise<JournalEntry | null> {
    const at = entry.timestamp ?? this.clock();
    const stored: JournalEntry = {
      id: randomUUID(),
      timestamp: at.toISOString(),
      date: calendarDate(at, this.timezone),
      source: entry.source,
      route: entry.route.slice(0, 60),
      status: entry.status,
      request: bounded(entry.request, REQUEST_LIMIT),
      outcome: bounded(entry.outcome, OUTCOME_LIMIT),
      tools: entry.tools.slice(0, 12).map((tool) => tool.slice(0, 80)),
    };
    return this.serialized(async () => {
      await mkdir(this.directory, { recursive: true });
      await appendFile(path.join(this.directory, `${stored.date}.jsonl`), `${JSON.stringify(stored)}\n`, "utf8");
      return stored;
    });
  }

  async recall(query: JournalQuery = {}): Promise<JournalEntry[]> {
    await this.chain;
    const limit = Math.min(Math.max(query.limit ?? 12, 1), 50);
    const { from, to } = periodBounds(query.period ?? "last_7_days", this.today());
    const dates = (await this.dates()).filter((date) => date >= from && date <= to);
    const entries = (await Promise.all(dates.map((date) => this.readDate(date)))).flat();
    return rankJournalEntries(entries, query.query ?? "").slice(0, limit);
  }

  async forget(target: { period: JournalPeriod } | { id: string }): Promise<number> {
    return this.serialized(async () => {
      if ("id" in target) {
        for (const date of await this.dates()) {
          const entries = await this.readDate(date);
          const kept = entries.filter((entry) => entry.id !== target.id);
          if (kept.length === entries.length) continue;
          await this.writeDate(date, kept);
          return 1;
        }
        return 0;
      }
      const { from, to } = periodBounds(target.period, this.today());
      let removed = 0;
      for (const date of (await this.dates()).filter((item) => item >= from && item <= to)) {
        removed += (await this.readDate(date)).length;
        await rm(path.join(this.directory, `${date}.jsonl`), { force: true });
      }
      return removed;
    });
  }

  private async writeDate(date: string, entries: JournalEntry[]): Promise<void> {
    const file = path.join(this.directory, `${date}.jsonl`);
    if (entries.length === 0) {
      await rm(file, { force: true });
      return;
    }
    await writeFile(file, `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`, "utf8");
  }

  /** Delete whole days older than the retention window. Returns files removed. */
  async prune(): Promise<number> {
    return this.serialized(async () => {
      const cutoff = shiftDate(this.today(), -this.retentionDays);
      let removed = 0;
      for (const date of await this.dates()) {
        if (date >= cutoff) continue;
        await rm(path.join(this.directory, `${date}.jsonl`), { force: true });
        removed += 1;
      }
      return removed;
    });
  }
}

/** In-memory journal for tests and for `ULTRON_MEMORY_JOURNAL=off` (as a no-op when disabled). */
export class MemoryJournal implements Journal {
  readonly entries: JournalEntry[] = [];
  private readonly timezone: string;
  private readonly clock: () => Date;
  private readonly enabled: boolean;

  constructor(options: { timezone?: string; clock?: () => Date; enabled?: boolean } = {}) {
    this.timezone = options.timezone ?? "UTC";
    this.clock = options.clock ?? (() => new Date());
    this.enabled = options.enabled ?? true;
  }

  async append(
    entry: Omit<JournalEntry, "id" | "date" | "timestamp"> & { timestamp?: Date },
  ): Promise<JournalEntry | null> {
    if (!this.enabled) return null;
    const at = entry.timestamp ?? this.clock();
    const stored: JournalEntry = {
      id: randomUUID(),
      timestamp: at.toISOString(),
      date: calendarDate(at, this.timezone),
      source: entry.source,
      route: entry.route,
      status: entry.status,
      request: bounded(entry.request, REQUEST_LIMIT),
      outcome: bounded(entry.outcome, OUTCOME_LIMIT),
      tools: [...entry.tools],
    };
    this.entries.push(stored);
    return stored;
  }

  async recall(query: JournalQuery = {}): Promise<JournalEntry[]> {
    const limit = Math.min(Math.max(query.limit ?? 12, 1), 50);
    const { from, to } = periodBounds(query.period ?? "last_7_days", calendarDate(this.clock(), this.timezone));
    const inRange = this.entries.filter((entry) => entry.date >= from && entry.date <= to);
    return rankJournalEntries(inRange, query.query ?? "").slice(0, limit);
  }

  async forget(target: { period: JournalPeriod } | { id: string }): Promise<number> {
    const before = this.entries.length;
    if ("id" in target) {
      const index = this.entries.findIndex((entry) => entry.id === target.id);
      if (index >= 0) this.entries.splice(index, 1);
    } else {
      const { from, to } = periodBounds(target.period, calendarDate(this.clock(), this.timezone));
      for (let index = this.entries.length - 1; index >= 0; index--) {
        const entry = this.entries[index];
        if (entry.date >= from && entry.date <= to) this.entries.splice(index, 1);
      }
    }
    return before - this.entries.length;
  }

  async prune(): Promise<number> {
    return 0;
  }
}
