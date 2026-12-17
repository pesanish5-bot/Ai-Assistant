import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { PcPlanStepOutcome } from "./pcPlanRunner.ts";
import type { PermissionRisk } from "./permissions.ts";

export type ActionLogDecision = "approved" | "denied" | "expired" | "mismatch" | "rejected";
export type ActionLogMethod = "authenticated_ui" | "voice" | "none";

interface ActionLogDecisionEntry {
  timestamp: string;
  toolName: string;
  risk: PermissionRisk;
  inputDigest: string;
  requestFingerprint?: string;
  challengeId: string;
  decision: ActionLogDecision;
  method: ActionLogMethod;
  speakerVerified?: boolean;
}

export type ToolActionOutcome =
  | { outcome: "done"; reason: "completed" }
  | { outcome: "failed"; reason: "tool_failed" | "tool_timeout" }
  | { outcome: "cancelled"; reason: "tool_aborted" };

export type ActionLogOutcome = ToolActionOutcome["outcome"];

export type ActionLogEntry = ActionLogDecisionEntry | {
  timestamp: string;
  challengeId: string;
  outcome: ActionLogOutcome;
  reason: ToolActionOutcome["reason"] | PcPlanStepOutcome["reason"];
  step?: number;
};

export interface ActionLog {
  append(entry: ActionLogEntry): Promise<void>;
}

/** Append-only NDJSON audit trail for decisions and action results. */
export class AppendOnlyActionLog implements ActionLog {
  private readonly filePath: string;
  private chain: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, "state", "actions.log");
  }

  async append(entry: ActionLogEntry): Promise<void> {
    const line = `${JSON.stringify(entry)}\n`;
    // Report each write failure to its caller without blocking later appends.
    const write = this.chain.then(async () => {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      await appendFile(this.filePath, line, { encoding: "utf8", flag: "a" });
    });
    this.chain = write.catch(() => {});
    await write;
  }
}

export class MemoryActionLog implements ActionLog {
  readonly entries: ActionLogEntry[] = [];

  async append(entry: ActionLogEntry): Promise<void> {
    this.entries.push(entry);
  }
}
