import { lstat, open } from "node:fs/promises";
import path from "node:path";

const TAIL_BYTES = 64 * 1024;
const MAX_APPROVALS = 10;
const TOOLS = new Map([
  ["computer.screen.look", "Screenshot"], ["computer.window.read", "Window text"],
  ["computer.ui.act", "Click/type"], ["computer.clipboard.read", "Clipboard"],
  ["computer.app.open", "Open app"], ["computer.window.focus", "Focus app"],
  ["computer.media.play", "Media search"], ["computer.text.type", "Type text"],
  ["dev.patch.apply", "Patch"], ["dev.patch.undo", "Undo patch"], ["dev.project.run", "Project command"],
  ["android.app.open", "Open Android app"], ["android.media.key", "Android media key"],
]);
const DECISIONS = new Map([
  ["approved", "Approved"], ["denied", "Denied"], ["expired", "Expired"],
  ["rejected", "Not confirmed"], ["mismatch", "Not confirmed"],
]);

export interface RecentApproval {
  timestamp: string;
  tool: string;
  decision: string;
}

/** Newest first. Return normalized UTC timestamps and fixed labels, not log fields. */
export function parseRecentApprovals(text: string): RecentApproval[] {
  const recent: RecentApproval[] = [];
  const lines = text.split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0 && recent.length < MAX_APPROVALS; index--) {
    let entry: { timestamp?: unknown; toolName?: unknown; decision?: unknown } | null;
    try { entry = JSON.parse(lines[index]); } catch { continue; }
    if (typeof entry?.timestamp !== "string" || typeof entry.decision !== "string") continue;
    const decision = DECISIONS.get(entry.decision);
    const at = Date.parse(entry.timestamp);
    if (!decision || !Number.isFinite(at) || new Date(at).toISOString() !== entry.timestamp) continue;
    recent.push({
      timestamp: entry.timestamp,
      tool: (typeof entry.toolName === "string" ? TOOLS.get(entry.toolName) : undefined) ?? "Other",
      decision,
    });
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
