import { lstat, open } from "node:fs/promises";
import path from "node:path";

const TAIL_BYTES = 64 * 1024;
const MAX_APPROVALS = 10;
const TOOLS = new Map([
  ["computer.screen.look", "Screenshot"], ["computer.screen.watch", "Watch window"], ["computer.window.read", "Window text"],
  ["computer.ui.act", "Click/type"], ["computer.clipboard.read", "Clipboard"],
  ["computer.app.open", "Open app"], ["computer.window.focus", "Focus app"],
  ["computer.media.play", "Media search"], ["computer.text.type", "Type text"],
  ["computer.pc_plan", "PC plan"],
  ["dev.patch.apply", "Patch"], ["dev.patch.undo", "Undo patch"], ["dev.project.run", "Project command"],
  ["android.app.open", "Open Android app"], ["android.media.key", "Android media key"],
]);
const DECISIONS = new Map([
  ["approved", "Approved"], ["denied", "Denied"], ["expired", "Expired"],
  ["rejected", "Not confirmed"], ["mismatch", "Not confirmed"],
]);
const OUTCOMES = new Map([
  ["done", "Done"], ["failed", "Failed"], ["cancelled", "Cancelled"],
]);

export interface RecentApproval {
  timestamp: string;
  tool: string;
  decision: string;
  outcome?: string;
  steps?: { step: number; outcome: string }[];
}

/** Newest first. Return normalized UTC timestamps and fixed labels, not log fields. */
export function parseRecentApprovals(text: string): RecentApproval[] {
  const recent: RecentApproval[] = [];
  const results = new Map<string, Pick<RecentApproval, "outcome" | "steps">>();
  const lines = text.split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0 && recent.length < MAX_APPROVALS; index--) {
    let entry: {
      timestamp?: unknown; toolName?: unknown; decision?: unknown;
      challengeId?: unknown; outcome?: unknown; step?: unknown;
    } | null;
    try { entry = JSON.parse(lines[index]); } catch { continue; }
    if (typeof entry?.timestamp !== "string") continue;
    const at = Date.parse(entry.timestamp);
    if (!Number.isFinite(at) || new Date(at).toISOString() !== entry.timestamp) continue;
    const challengeId = typeof entry.challengeId === "string" ? entry.challengeId : undefined;
    const outcome = typeof entry.outcome === "string" ? OUTCOMES.get(entry.outcome) : undefined;
    if (outcome && challengeId) {
      const result = results.get(challengeId) ?? {};
      const step = entry.step;
      if (step === undefined) {
        result.outcome ??= outcome;
      } else if (typeof step === "number" && Number.isSafeInteger(step) && step > 0) {
        const steps = result.steps ??= [];
        if (!steps.some(item => item.step === step)) steps.push({ step, outcome });
      }
      results.set(challengeId, result);
      continue;
    }
    const decision = typeof entry.decision === "string" ? DECISIONS.get(entry.decision) : undefined;
    if (!decision) continue;
    const result = decision === "Approved" && challengeId ? results.get(challengeId) : undefined;
    recent.push({
      timestamp: entry.timestamp,
      tool: (typeof entry.toolName === "string" ? TOOLS.get(entry.toolName) : undefined) ?? "Other",
      decision,
      ...(result?.outcome ? { outcome: result.outcome } : {}),
      ...(result?.steps ? { steps: result.steps.sort((a, b) => a.step - b.step) } : {}),
    });
    if (result && challengeId) results.delete(challengeId);
  }
  return recent;
}

export async function readRecentApprovals(dataDir: string): Promise<RecentApproval[]> {
  const file = path.join(dataDir, "state", "actions.log");
  try {
    if (!(await lstat(file)).isFile()) return [];
    const handle = await open(file, "r");
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) return [];
      const start = Math.max(0, stat.size - TAIL_BYTES);
      const buffer = Buffer.alloc(stat.size - start);
      let read = 0;
      while (read < buffer.length) {
        const next = await handle.read(buffer, read, buffer.length - read, start + read);
        if (!next.bytesRead) break;
        read += next.bytesRead;
      }
      const bytes = buffer.subarray(0, read);
      const first = start ? bytes.indexOf(10) : -1;
      const end = bytes.lastIndexOf(10);
      if (end <= first || end < 0) return [];
      return parseRecentApprovals(bytes.subarray(first + 1, end + 1).toString("utf8"));
    } finally { await handle.close(); }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error("Approval history is unavailable.");
  }
}
