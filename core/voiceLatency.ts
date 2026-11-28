import { open } from "node:fs/promises";
import path from "node:path";

export interface VoiceTurnTiming {
  at: number;
  replyMs: number;
  transcriptionMs: number | null;
  early: "hit" | "miss" | null;
  fillerMs?: number;
}

export interface VoiceLatencySummary {
  last: VoiceTurnTiming | null;
  medianReplyMs: number | null;
  count: number;
  earlyHits: number;
}

const TAIL_BYTES = 64 * 1024;
const TIMING_LINE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}),(\d{3}) stage=([a-z0-9_]+) duration_ms=(\d{1,8})$/;
export const MAX_STARTUP_MS = 86_400_000;
export const STARTUP_STAGES = [
  "startup_process_start", "startup_stt_load", "startup_tts_load", "startup_warmup_done", "startup_ready",
] as const;

/** Python's logger writes local wall-clock time without an offset. Reject rolled-over dates. */
function timestamp(parts: RegExpExecArray): number | null {
  const [year, month, day, hour, minute, second, ms] = parts.slice(1, 8).map(Number);
  const date = new Date(year, month - 1, day, hour, minute, second, ms);
  if (year < 1970 || date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day
    || date.getHours() !== hour || date.getMinutes() !== minute || date.getSeconds() !== second) return null;
  return date.getTime();
}

/** Only fixed stage names and numeric measurements leave this boundary. No raw log text. */
export function parseVoiceTimingMetrics(text: string) {
  const turns: VoiceTurnTiming[] = [];
  const fillers: Array<{ at: number; ms: number }> = [];
  const startup: Array<{ stage: (typeof STARTUP_STAGES)[number]; at: number; ms: number }> = [];
  let completed: VoiceTurnTiming | undefined;
  let captured = false;
  let transcriptionMs: number | null = null;
  let early: VoiceTurnTiming["early"] = null;
  for (const line of text.split(/\r?\n/)) {
    const match = TIMING_LINE.exec(line);
    if (!match) continue;
    const duration = Number(match[9]);
    const at = timestamp(match);
    if (at === null) continue;
    const startupStage = STARTUP_STAGES.find(stage => stage === match[8]);
    if (startupStage) {
      if (duration <= MAX_STARTUP_MS && (startupStage !== "startup_process_start" || duration === 0)) {
        startup.push({ stage: startupStage, at, ms: duration });
        if (startupStage === "startup_process_start") {
          completed = undefined; captured = false; transcriptionMs = null; early = null;
        }
      }
      continue;
    }
    if (duration > 120_000 || match[9].length > 6) continue;
    if (match[8] !== "speech_end_to_filler") completed = undefined;
    switch (match[8]) {
      case "capture": captured = true; transcriptionMs = null; early = null; break;
      case "transcription": if (captured) transcriptionMs = duration; break;
      case "stt_early_hit": if (captured) early = "hit"; break;
      case "stt_early_miss": if (captured) early = "miss"; break;
      case "speech_end_to_audio_write":
        // A bounded tail may omit capture: keep the reply but leave its other fields unknown.
        completed = { at, replyMs: duration, transcriptionMs, early };
        turns.push(completed);
        captured = false; transcriptionMs = null; early = null;
        break;
      case "speech_end_to_filler":
        fillers.push({ at, ms: duration });
        // TurnLatencySession writes this immediately after its answer metric.
        // Other stages (including the next completion marker) break the pair.
        if (completed) completed.fillerMs = duration;
        completed = undefined;
        break;
    }
  }
  return { turns: turns.sort((a, b) => a.at - b.at), fillers, startup };
}

export function parseVoiceTimings(text: string): VoiceTurnTiming[] {
  return parseVoiceTimingMetrics(text).turns;
}

export function summarizeVoiceTimings(turns: readonly VoiceTurnTiming[], limit = 10): VoiceLatencySummary {
  const take = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 10;
  const recent = take ? turns.slice(-take) : [];
  const values = recent.map((turn) => turn.replyMs).sort((a, b) => a - b);
  const count = recent.length;
  const middle = Math.floor(count / 2);
  const medianReplyMs = count ? (count % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2) : null;
  return { last: recent.at(-1) ?? null, medianReplyMs, count, earlyHits: recent.filter((turn) => turn.early === "hit").length };
}

async function readTail(file: string): Promise<{ text: string; truncated: boolean }> {
  try {
    const handle = await open(file, "r");
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) return { text: "", truncated: false };
      const start = Math.max(0, stat.size - TAIL_BYTES);
      const buffer = Buffer.alloc(Math.min(stat.size, TAIL_BYTES));
      let read = 0;
      while (read < buffer.length) {
        const { bytesRead } = await handle.read(buffer, read, buffer.length - read, start + read);
        if (!bytesRead) break;
        read += bytesRead;
      }
      const bytes = buffer.subarray(0, read);
      // Drop a possibly cut leading line and a trailing write that has not finished yet.
      const from = start ? bytes.indexOf(10) + 1 : 0;
      const end = bytes.lastIndexOf(10) + 1;
      return { text: from < end ? bytes.subarray(from, end).toString("utf8") : "", truncated: start > 0 };
    } finally { await handle.close(); }
  } catch {
    // Missing, rotated-away, denied, damaged or non-regular files expose no diagnostics text.
    return { text: "", truncated: false };
  }
}

export async function readVoiceLatency(dataDir: string): Promise<VoiceLatencySummary> {
  try {
    const file = path.join(dataDir, "runtime", "voice-timings.log");
    const current = await readTail(file);
    let turns = parseVoiceTimings(current.text);
    if (turns.length < 10) {
      const previous = await readTail(file + ".1");
      // Join rotation seams, but never associate markers across an omitted >64 KiB gap.
      turns = current.truncated
        ? [...parseVoiceTimings(previous.text), ...turns].sort((a, b) => a.at - b.at)
        : parseVoiceTimings(previous.text + current.text);
    }
    return summarizeVoiceTimings(turns);
  } catch {
    return summarizeVoiceTimings([]);
  }
}
