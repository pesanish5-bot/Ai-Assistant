import type { ActionLog, ActionLogEntry } from "./actionLog.ts";
import type { BakshiConfig } from "./config.ts";
import { readFeatures } from "./features.ts";
import { loadComputerAllowlist } from "./integrations/allowlist.ts";
import type { OwnBrowser } from "./integrations/ownBrowser.ts";
import { assertPcPlanCurrent, isBrowserStep, pcPlanStepPreviewLines, validatePcPlan, type PcPlan, type PcPlanStep } from "./pcPlan.ts";
import { createDesktopPcPlanDeps, runPcPlan, type PcPlanRunnerDeps, type PcPlanStepOutcome } from "./pcPlanRunner.ts";
import type { Logger } from "./observability.ts";

const OWNER_SESSION = "local";
type Mode = PcPlanRunnerDeps["approval"]["mode"];
type Phase = "pending" | "running" | "finished" | "cancelled" | "expired";

export interface PcPlanView {
  id: string;
  phase: Phase;
  steps: string[][];
  nextStep: number | null;
  outcomes: (PcPlanStepOutcome | null)[];
}

interface PlanApproval {
  plan: PcPlan;
  phase: Phase;
  stop: AbortController;
  outcomes: (PcPlanStepOutcome | null)[];
  snapshots: Map<number, string[]>;
  question?: { index: number; approve: () => void };
}

export class PcPlanApprovalError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PcPlanApprovalError";
    this.status = status;
  }
}

/** The local HUD owns one approval at a time, with no persisted or reusable grants. */
export class PcPlanApproval {
  private current?: PlanApproval;
  private readonly config: BakshiConfig;
  private readonly logger: Logger;
  private readonly actionLog: ActionLog;
  private readonly desktopDeps: typeof createDesktopPcPlanDeps;
  private readonly ownBrowser?: OwnBrowser;

  constructor(config: BakshiConfig, logger: Logger, actionLog: ActionLog, desktopDeps = createDesktopPcPlanDeps, ownBrowser?: OwnBrowser) {
    this.config = config;
    this.logger = logger;
    this.actionLog = actionLog;
    this.desktopDeps = desktopDeps;
    this.ownBrowser = ownBrowser;
  }

  private appendAction(entry: ActionLogEntry) {
    void this.actionLog.append(entry).catch(() => {
      this.logger.log("error", "action_log.append_failed", { tool: "computer.pc_plan" });
    });
  }

  private expirePending() {
    if (this.current?.phase === "pending" && Date.now() >= Date.parse(this.current.plan.expiresAt)) {
      this.current.phase = "expired";
    }
    if (this.current && this.current.phase !== "running" && Date.now() >= Date.parse(this.current.plan.expiresAt) + 120_000) {
      this.current = undefined;
    }
  }

  view(): PcPlanView | null {
    this.expirePending();
    const entry = this.current;
    if (!entry) return null;
    const steps = entry.plan.steps.map((step, index) => [...pcPlanStepPreviewLines(step, index), ...(entry.snapshots.get(index) ?? [])]);
    return { id: entry.plan.id, phase: entry.phase, steps, nextStep: entry.question?.index ?? null, outcomes: [...entry.outcomes] };
  }

  async propose(input: unknown): Promise<void> {
    this.requireAvailable();
    const allowlist = await loadComputerAllowlist(this.config.dataDir);
    this.expirePending();
    if (this.current?.phase === "pending" || this.current?.phase === "running") {
      throw new PcPlanApprovalError("Review or stop the current PC plan first.", 409);
    }
    let plan: PcPlan;
    try { plan = validatePcPlan(input, OWNER_SESSION, allowlist); }
    catch (error) { throw new PcPlanApprovalError((error as Error).message, 400); }
    this.requireAvailable(plan);
    this.current = { plan, phase: "pending", stop: new AbortController(), outcomes: plan.steps.map(() => null), snapshots: new Map() };
  }

  private requireAvailable(plan?: PcPlan) {
    if (this.config.pcPlansEnabled !== true) throw new PcPlanApprovalError("PC plans are off.", 404);
    if (plan?.steps.some(step => !this.canRunStep(step)) || (!plan && !this.ownBrowser?.enabled && !readFeatures(this.config).windowRead.enabled)) {
      throw new PcPlanApprovalError("This PC plan needs a feature that is off.", 409);
    }
  }

  private canRunStep(step: PcPlanStep): boolean {
    if (isBrowserStep(step)) return this.ownBrowser?.enabled === true;
    const features = readFeatures(this.config);
    return features.windowRead.enabled && (step.kind !== "fill_empty_text" || features.uiAction.enabled);
  }

  private find(id: string): PlanApproval {
    this.expirePending();
    const entry = this.current;
    if (!entry || entry.plan.id !== id) throw new PcPlanApprovalError("This PC plan is no longer available.", 409);
    return entry;
  }

  approve(id: string, mode: Mode) {
    const entry = this.find(id);
    if (entry.phase === "expired") throw new PcPlanApprovalError("This PC plan has expired.", 409);
    if (entry.phase !== "pending") throw new PcPlanApprovalError("This PC plan is no longer awaiting approval.", 409);
    const { plan } = entry;
    this.requireAvailable(plan);
    try { assertPcPlanCurrent(plan, OWNER_SESSION); }
    catch { throw new PcPlanApprovalError("This PC plan is no longer available.", 409); }
    const deps = this.desktopDeps({
      config: this.config,
      approval: { digest: plan.digest, mode },
      getOwnerSession: () => OWNER_SESSION,
      context: { requestId: plan.id, logger: this.logger },
      ownBrowser: this.ownBrowser,
      askApproval: (_step, index, signal) => new Promise(resolve => {
        if (signal.aborted) { resolve("no"); return; }
        const finish = (answer: "yes" | "no") => {
          delete entry.question;
          signal.removeEventListener("abort", onAbort);
          resolve(answer);
        };
        const onAbort = () => finish("no");
        signal.addEventListener("abort", onAbort, { once: true });
        entry.question = { index, approve: () => finish("yes") };
      }),
    });
    entry.phase = "running";
    this.appendAction({
      timestamp: new Date().toISOString(), challengeId: plan.id, toolName: "computer.pc_plan",
      decision: "approved", method: "authenticated_ui", risk: "reversible_write", inputDigest: plan.digest,
    });
    const logStep = (index: number, outcome: PcPlanStepOutcome) => this.appendAction({
      timestamp: new Date().toISOString(), challengeId: plan.id, step: index + 1,
      outcome: outcome.status === "not_run" ? "cancelled" : outcome.status, reason: outcome.reason,
    });
    void runPcPlan(plan, mode, {
      ...deps,
      canRunStep: step => this.canRunStep(step),
      onBrowserSnapshot: (index, lines) => entry.snapshots.set(index, lines),
      onStepOutcome: (index, outcome) => {
        entry.outcomes[index] = outcome;
        logStep(index, outcome);
      },
    }, entry.stop.signal).then(outcomes => {
      entry.outcomes = outcomes;
      outcomes.forEach((outcome, index) => {
        if (outcome.status === "not_run") logStep(index, outcome);
      });
    }).catch(() => {
      this.logger.log("error", "pc_plan.failed", { requestId: plan.id });
      entry.outcomes = entry.outcomes.map((outcome, index) => {
        if (outcome) return outcome;
        const skipped = { status: "not_run", reason: "plan_ended" } as const;
        logStep(index, skipped);
        return skipped;
      });
    }).finally(() => {
      delete entry.question;
      entry.phase = "finished";
    });
  }

  approveStep(id: string, index: number) {
    const entry = this.find(id);
    if (Date.now() >= Date.parse(entry.plan.expiresAt)) throw new PcPlanApprovalError("This PC plan has expired.", 409);
    if (entry.phase !== "running" || entry.question?.index !== index) {
      throw new PcPlanApprovalError("This step is no longer awaiting approval.", 409);
    }
    entry.question.approve();
  }

  stop(id?: string, spokenAt?: number) {
    const entry = id === undefined ? this.current : this.find(id);
    if (!entry || (spokenAt !== undefined && spokenAt < Date.parse(entry.plan.createdAt))) return false;
    if (entry.phase === "pending") {
      entry.phase = "cancelled";
      return true;
    }
    if (entry.phase !== "running" || entry.stop.signal.aborted) return false;
    entry.stop.abort();
    return true;
  }
}
