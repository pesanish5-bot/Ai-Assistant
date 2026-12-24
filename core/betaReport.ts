import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ActionLogDecision } from "./actionLog.ts";
import { parseVoiceTimingMetrics } from "./voiceLatency.ts";
import { checklistCounts, readTestChecklist } from "./testChecklistStore.ts";

const DECISIONS = ["approved", "denied", "expired", "mismatch", "rejected"] as const satisfies readonly ActionLogDecision[];
// Fixed write-tool labels only. Unknown names still count, but cannot expose raw log text.
const AUDIT_TOOLS = new Set([
  "android.app.open", "android.media.key", "computer.app.open", "computer.media.play",
  "computer.screen.look", "computer.screen.watch", "computer.text.type", "computer.ui.act", "computer.window.focus",
  "computer.window.read", "dev.patch.apply", "dev.patch.undo", "dev.project.run",
]);
const OTHER_TOOLS = "Other tools";
const SESSION_GAP_MS = 30 * 60_000;

interface BetaInput {
  /** Separate chunks only where rotation files are missing; a turn cannot span a missing file. */
  timings: string | readonly string[];
  actions: string;
  now: Date;
  days: number;
  checklist?: ReturnType<typeof checklistCounts>;
}

function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function isDecision(value: unknown): value is ActionLogDecision {
  return DECISIONS.some((decision) => decision === value);
}

function parseApprovals(actions: string, from: number, to: number) {
  const counts: Record<string, Record<ActionLogDecision, number>> = {};
  for (const line of actions.split(/\r?\n/)) {
    let entry: { timestamp?: unknown; toolName?: unknown; decision?: unknown } | null;
    try { entry = JSON.parse(line); } catch { continue; }
    if (typeof entry?.timestamp !== "string" || !isDecision(entry.decision)) continue;
    const at = Date.parse(entry.timestamp);
    if (!Number.isFinite(at) || at < from || at > to || new Date(at).toISOString() !== entry.timestamp) continue;

    const tool = typeof entry.toolName === "string" && AUDIT_TOOLS.has(entry.toolName) ? entry.toolName : OTHER_TOOLS;
    const row = counts[tool] ??= { approved: 0, denied: 0, expired: 0, mismatch: 0, rejected: 0 };
    row[entry.decision]++;
  }
  return counts;
}

function percentiles(values: number[]) {
  values.sort((a, b) => a - b);
  const count = values.length;
  const mid = Math.floor(count / 2);
  return {
    count,
    medianMs: count ? (count % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2) : null,
    p95Ms: values[Math.ceil(count * 0.95) - 1] ?? null,
  };
}

/** Aggregate completed, timed replies over the local calendar window ending now. */
export function summarizeBeta({ timings, actions, now, days, checklist = checklistCounts() }: BetaInput) {
  if (!Number.isInteger(days) || days < 1 || days > 90 || !Number.isFinite(now.getTime())) {
    throw new RangeError("Invalid beta report period.");
  }
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const from = start.getTime();
  const to = now.getTime();
  const chunks = (typeof timings === "string" ? [timings] : timings).map(parseVoiceTimingMetrics);
  const turns = chunks.flatMap((chunk) => chunk.turns)
    .filter(({ at }) => at >= from && at <= to)
    .sort((a, b) => a.at - b.at);
  const values = turns.map(({ replyMs }) => replyMs);
  const replyPercentiles = percentiles(values);
  const filler = percentiles(chunks.flatMap((chunk) => chunk.fillers).filter(({ at }) => at >= from && at <= to).map(({ ms }) => ms));
  const startupMarks = chunks.flatMap(chunk => chunk.startup).filter(({ at }) => at >= from && at <= to);
  const startupStats = (stage: (typeof startupMarks)[number]["stage"]) =>
    percentiles(startupMarks.filter(mark => mark.stage === stage).map(mark => mark.ms));
  const turnsByDay: Record<string, number> = {};
  let sessions = 0;
  let previous = -Infinity;
  for (const { at } of turns) {
    const day = localDay(new Date(at));
    turnsByDay[day] = (turnsByDay[day] ?? 0) + 1;
    if (at - previous > SESSION_GAP_MS) sessions++;
    previous = at;
  }

  return {
    period: { from: localDay(start), to: localDay(now) },
    activeDays: Object.keys(turnsByDay).length,
    sessions,
    turnsByDay,
    voice: {
      ...replyPercentiles,
      minMs: values[0] ?? null, maxMs: values.at(-1) ?? null,
      earlyHits: turns.filter(({ early }) => early === "hit").length,
      earlyAttempts: turns.filter(({ early }) => early !== null).length,
    },
    slowTurns: {
      filler: { count: filler.count, medianMs: filler.medianMs },
      withFiller: percentiles(turns.filter((turn) => turn.fillerMs !== undefined).map((turn) => turn.replyMs)),
      withoutFiller: percentiles(turns.filter((turn) => turn.fillerMs === undefined).map((turn) => turn.replyMs)),
    },
    startup: {
      attempts: startupStats("startup_process_start").count,
      startup_stt_load: startupStats("startup_stt_load"),
      startup_tts_load: startupStats("startup_tts_load"),
      startup_warmup_done: startupStats("startup_warmup_done"),
      startup_ready: startupStats("startup_ready"),
    },
    approvals: parseApprovals(actions, from, to),
    checklist,
  };
}

export function formatBetaReport(summary: ReturnType<typeof summarizeBeta>): string {
  const { period, activeDays, sessions, voice, turnsByDay, approvals, slowTurns, checklist, startup } = summary;
  const tools = Object.keys(approvals).sort();
  const seconds = (ms: number | null) => ms === null ? "n/a" : `${(ms / 1000).toFixed(2)} s`;
  const gate = (passed: boolean, label: string) => `- ${passed ? "✅" : "❌"} ${label}`;
  const earlyRate = voice.earlyAttempts
    ? `${(100 * voice.earlyHits / voice.earlyAttempts).toFixed(1)}% (${voice.earlyHits}/${voice.earlyAttempts} marked turns)`
    : "n/a (no marked turns)";
  const warnings = tools.reduce((total, tool) => total + approvals[tool].mismatch + approvals[tool].rejected, 0);
  const durationLine = (label: string, stats: typeof slowTurns.withFiller, unit = "turn(s)") =>
    "- " + label + ": " + stats.count + " " + unit + ", median " + seconds(stats.medianMs) + ", p95 " + seconds(stats.p95Ms);
  return [
    "# Bakshi beta usage report", "",
    `Period: ${period.from} through ${period.to} (local dates)`,
    `Active voice days: ${activeDays} · Sessions: ${sessions} (gaps > 30 min)`,
    ...(!voice.count && !tools.length ? ["", "No data yet in this period."] : []),
    "", "## Voice", "",
    `- Completed timed turns: ${voice.count}`,
    `- Speech end to first audio write: median ${seconds(voice.medianMs)}, p95 ${seconds(voice.p95Ms)}, min ${seconds(voice.minMs)}, max ${seconds(voice.maxMs)}`,
    `- Early-recognition hit rate: ${earlyRate}`,
    ...Object.entries(turnsByDay).map(([day, count]) => `- ${day}: ${count} turns`),
    "", "## Beta usage targets", "",
    gate(voice.count >= 30, ">= 30 turns"),
    gate(sessions >= 3, ">= 3 sessions"),
    gate(voice.medianMs !== null && voice.medianMs <= 3000, "median <= 3.0 s"),
    gate(voice.p95Ms !== null && voice.p95Ms <= 6000, "p95 <= 6.0 s"),
    "", "## Logged approval decisions", "",
    ...(tools.length ? [
      "| Tool | Approved | Denied | Expired | Mismatch | Rejected |",
      "| --- | ---: | ---: | ---: | ---: | ---: |",
      ...tools.map((tool) => `| ${tool} | ${DECISIONS.map((decision) => approvals[tool][decision]).join(" | ")} |`),
    ] : ["No approval decisions recorded in this period."]),
    ...(warnings ? ["", `⚠️ ${warnings} rejected/mismatch decision(s). Review missing trusted approvals (for example, Continue before Yes) or approval-binding mismatches.`] : []),
    "", "## Slow turns", "",
    "- Speech end to filler: " + slowTurns.filler.count + " samples, median " + seconds(slowTurns.filler.medianMs),
    durationLine("With filler", slowTurns.withFiller),
    durationLine("Without filler", slowTurns.withoutFiller),
    "- Filler is an approximation for slow turns, not a tool-use label.",
    "", "## Start-up", "",
    "- Voice process starts in this period: " + startup.attempts,
    durationLine("Worker entry to models ready", startup.startup_ready, "sample(s)"),
    durationLine("Speech recognition model load", startup.startup_stt_load, "sample(s)"),
    durationLine("Voice model load", startup.startup_tts_load, "sample(s)"),
    durationLine("Warm-up including both loads", startup.startup_warmup_done, "sample(s)"),
    "- Worker entry to ready includes time spent with Voice Off before warm-up.",
    "", "## Checklist", "",
    "- " + checklist.passed + " passed · " + checklist.failed + " failed · " + checklist.unchecked + " not checked",
    ...(checklist.failures.length ? ["- Failed: " + checklist.failures.join(", ")] : []),
  ].join("\n");
}

async function readIfPresent(file: string): Promise<string | null> {
  try { return await readFile(file, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Read only the fixed logs and checklist marks; no state is written. */
export async function readBetaReport(dataDir: string, days: number, now = new Date()) {
  const file = path.join(dataDir, "runtime", "voice-timings.log");
  const [actions, ...rotations] = await Promise.all([
    readIfPresent(path.join(dataDir, "state", "actions.log")),
    ...[".3", ".2", ".1", ""].map((suffix) => readIfPresent(file + suffix)),
  ]);
  const timings: string[] = [];
  let adjacent: string[] = [];
  for (const text of [...rotations, null]) {
    if (text !== null) adjacent.push(text);
    else if (adjacent.length) {
      timings.push(adjacent.join("\n"));
      adjacent = [];
    }
  }
  return summarizeBeta({ timings, actions: actions ?? "", now, days, checklist: checklistCounts(readTestChecklist(dataDir)) });
}
