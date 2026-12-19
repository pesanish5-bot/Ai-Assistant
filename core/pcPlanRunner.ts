import type { BakshiConfig } from "./config.ts";
import { loadComputerAllowlist, resolveAllowlistedApp, type ComputerAllowlist } from "./integrations/allowlist.ts";
import { createAppOpenTool, createWindowFocusTool } from "./integrations/computerActions.ts";
import { createDesktopAppsTool, listVisibleApplications } from "./integrations/desktop.ts";
import { findUiTarget, oneShotRunner, performUiAction } from "./integrations/uiAction.ts";
import { readWindowText } from "./integrations/windowText.ts";
import type { OwnBrowser } from "./integrations/ownBrowser.ts";
import { assertPcPlanCurrent, isBrowserStep, type BrowserPcPlanStep, type DesktopPcPlanStep, type PcPlan, type PcPlanStep } from "./pcPlan.ts";
import type { ToolExecutionContext } from "./tools.ts";

type FillStep = Extract<DesktopPcPlanStep, { kind: "fill_empty_text" }>;
type Mode = "whole" | "step";
type Approval = "yes" | "no" | "timeout";

export interface PcPlanRunnerDeps {
  enabled: boolean;
  /** Digest and mode recorded by the trusted approval caller. */
  approval: { digest: string; mode: Mode };
  getOwnerSession: () => string;
  /** Implementations must honor Stop before dispatching an operating system action. */
  executeStep: (step: Exclude<DesktopPcPlanStep, FillStep>, signal: AbortSignal, assertCurrent: () => void) => Promise<void>;
  /** Check the foreground window and empty field, then return a write bound to that exact field. */
  prepareFill: (step: FillStep, signal: AbortSignal, assertCurrent: () => void) => Promise<(() => Promise<void>) | null>;
  verifyVisible: (step: DesktopPcPlanStep, signal: AbortSignal, assertCurrent: () => void) => Promise<boolean>;
  executeBrowserStep?: (step: BrowserPcPlanStep, signal: AbortSignal, assertCurrent: () => void, approveClick: () => Promise<void>) => Promise<string[] | undefined>;
  onBrowserSnapshot?: (index: number, lines: string[]) => void;
  canRunStep?: (step: PcPlanStep) => boolean;
  onStepOutcome?: (index: number, outcome: PcPlanStepOutcome) => void;
  /** Trusted question for the given zero-based step index. Abort must close the question. */
  askApproval?: (step: PcPlanStep, index: number, signal: AbortSignal) => Promise<Approval>;
}

type FailureReason = "plan_not_current" | "approval_failed" | "unsafe_fill_target" | "action_failed" | "expected_not_visible";

export type PcPlanStepOutcome =
  | { status: "done"; reason: "verified" }
  | { status: "failed"; reason: FailureReason }
  | { status: "cancelled"; reason: "stopped" | "approval_denied" | "approval_timeout" }
  | { status: "not_run"; reason: "disabled" | "approval_mismatch" | "already_used" | "plan_ended" };

const usedPlans = new WeakSet<PcPlan>();
const planNotCurrent = Symbol("plan_not_current");
const approvalDenied = Symbol("approval_denied");
const approvalTimeout = Symbol("approval_timeout");

export function stepNeedsApproval(step: PcPlanStep): boolean {
  // Browser clicks are classified from live element metadata by OwnBrowser.
  if (isBrowserStep(step)) return false;
  return step.kind !== "open_app" && step.kind !== "focus_app" && step.kind !== "fill_empty_text";
}

async function untilStopped<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let onStop!: () => void;
  const stopped = new Promise<never>((_, reject) => {
    onStop = () => reject(signal.reason);
  });
  signal.addEventListener("abort", onStop, { once: true });
  try {
    return await Promise.race([stopped, Promise.resolve().then(() => {
      signal.throwIfAborted();
      return operation();
    })]);
  } finally {
    signal.removeEventListener("abort", onStop);
  }
}

async function askBeforeStep(
  ask: NonNullable<PcPlanRunnerDeps["askApproval"]>,
  plan: PcPlan,
  index: number,
  signal: AbortSignal,
): Promise<Approval> {
  const remaining = Date.parse(plan.expiresAt) - Date.now();
  if (remaining <= 0) return "timeout";
  const deadline = new AbortController();
  const questionSignal = AbortSignal.any([signal, deadline.signal]);
  const timer = setTimeout(() => deadline.abort(), remaining);
  try {
    return await untilStopped(questionSignal, () => ask(plan.steps[index]!, index, questionSignal));
  } catch (error) {
    if (deadline.signal.aborted && !signal.aborted) return "timeout";
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Internal entry point for a trusted caller holding the original plan approved in this mode. */
export async function runPcPlan(
  plan: PcPlan,
  mode: Mode,
  deps: PcPlanRunnerDeps,
  signal: AbortSignal,
): Promise<PcPlanStepOutcome[]> {
  if (deps.enabled !== true) return plan.steps.map(() => ({ status: "not_run", reason: "disabled" }));
  if ((mode !== "whole" && mode !== "step") || deps.approval?.digest !== plan.digest || deps.approval?.mode !== mode) {
    return plan.steps.map(() => ({ status: "not_run", reason: "approval_mismatch" }));
  }
  if (usedPlans.has(plan)) return plan.steps.map(() => ({ status: "not_run", reason: "already_used" }));
  usedPlans.add(plan);

  const outcomes: PcPlanStepOutcome[] = plan.steps.map(() => ({ status: "not_run", reason: "plan_ended" }));
  for (const [index, step] of plan.steps.entries()) {
    const assertCurrent = () => {
      signal.throwIfAborted();
      try {
        assertPcPlanCurrent(plan, deps.getOwnerSession());
        if (deps.canRunStep?.(step) === false) throw planNotCurrent;
      } catch {
        throw planNotCurrent;
      }
    };
    let failure: FailureReason = "plan_not_current";
    try {
      assertCurrent();
      if (mode === "step" || stepNeedsApproval(step)) {
        failure = "approval_failed";
        const ask = deps.askApproval;
        if (!ask) throw new Error("Step approval is unavailable.");
        const approval = await askBeforeStep(ask, plan, index, signal);
        signal.throwIfAborted();
        if (approval !== "yes") {
          outcomes[index] = { status: "cancelled", reason: approval === "timeout" ? "approval_timeout" : "approval_denied" };
          break;
        }
        assertCurrent();
      }

      if (isBrowserStep(step)) {
        failure = "action_failed";
        const execute = deps.executeBrowserStep;
        if (!execute) throw new Error("Browser plans are unavailable.");
        const lines = await untilStopped(signal, () => execute(step, signal, assertCurrent, async () => {
          if (mode === "step") return; // This exact host and label already received its step approval.
          failure = "approval_failed";
          const ask = deps.askApproval;
          if (!ask) throw new Error("Step approval is unavailable.");
          const answer = await askBeforeStep(ask, plan, index, signal);
          if (answer !== "yes") throw answer === "timeout" ? approvalTimeout : approvalDenied;
          assertCurrent();
          failure = "action_failed";
        }));
        assertCurrent();
        if (lines) deps.onBrowserSnapshot?.(index, lines);
        outcomes[index] = { status: "done", reason: "verified" };
        continue;
      }
      if (step.kind === "fill_empty_text") {
        failure = "unsafe_fill_target";
        const write = await untilStopped(signal, () => deps.prepareFill(step, signal, assertCurrent));
        if (!write) throw new Error("The empty foreground field could not be confirmed.");
        failure = "action_failed";
        await untilStopped(signal, () => {
          assertCurrent();
          return write();
        });
      } else {
        failure = "action_failed";
        await untilStopped(signal, () => {
          assertCurrent();
          return deps.executeStep(step, signal, assertCurrent);
        });
      }

      failure = "expected_not_visible";
      if (await untilStopped(signal, () => {
        assertCurrent();
        return deps.verifyVisible(step, signal, assertCurrent);
      }) !== true) {
        throw new Error("The expected result could not be confirmed.");
      }
      signal.throwIfAborted();
      outcomes[index] = { status: "done", reason: "verified" };
    } catch (error) {
      outcomes[index] = signal.aborted
        ? { status: "cancelled", reason: "stopped" }
        : error === approvalDenied || error === approvalTimeout
          ? { status: "cancelled", reason: error === approvalTimeout ? "approval_timeout" : "approval_denied" }
        : { status: "failed", reason: error === planNotCurrent ? "plan_not_current" : failure };
      break;
    } finally {
      deps.onStepOutcome?.(index, outcomes[index]!);
    }
  }
  return outcomes;
}

type WindowsRunner = typeof oneShotRunner;

/** Build desktop dependencies after trusted approval. This is not a model-callable tool. */
export function createDesktopPcPlanDeps(options: Pick<PcPlanRunnerDeps, "approval" | "getOwnerSession" | "askApproval"> & {
  config: Pick<BakshiConfig, "dataDir" | "pcPlansEnabled" | "windowReadEnabled" | "uiActionEnabled">;
  context: ToolExecutionContext;
  loadAllowlist?: () => Promise<ComputerAllowlist>;
  inspectDesktop?: typeof listVisibleApplications;
  run?: WindowsRunner;
  ownBrowser?: OwnBrowser;
}): PcPlanRunnerDeps {
  const { config, context, approval, getOwnerSession, askApproval } = options;
  const load = options.loadAllowlist ?? (() => loadComputerAllowlist(config.dataDir));
  const inspect = options.inspectDesktop ?? listVisibleApplications;
  const run = options.run ?? oneShotRunner;
  const runner = (signal: AbortSignal, assertCurrent: () => void = () => {}): WindowsRunner =>
    (file, args, processOptions) => {
      signal.throwIfAborted();
      assertCurrent();
      // Pass the existing scripts as UTF-16LE so Windows preserves their quotes and Unicode.
      const script = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n${args.at(-1)!}`;
      const encoded = Buffer.from(script, "utf16le").toString("base64");
      return run(file, [...args.slice(0, -2), "-EncodedCommand", encoded], { ...processOptions, signal });
    };

  return {
    approval,
    getOwnerSession,
    askApproval,
    enabled: config.pcPlansEnabled === true && (config.windowReadEnabled !== false || options.ownBrowser?.enabled === true),
    executeBrowserStep: options.ownBrowser?.runPlanStep.bind(options.ownBrowser),
    canRunStep: step => isBrowserStep(step) ? options.ownBrowser?.enabled === true
      : config.windowReadEnabled !== false && (step.kind !== "fill_empty_text" || config.uiActionEnabled !== false),
    async executeStep(step, signal, assertCurrent) {
      const toolDeps = { loadAllowlist: load, run: runner(signal, assertCurrent) };
      if (step.kind === "open_app") {
        const opened = await createAppOpenTool(config.dataDir, toolDeps).execute({ appId: step.app }, context);
        if (!opened.verified) throw new Error("App launch could not be confirmed.");
      } else if (step.kind === "focus_app") {
        await createWindowFocusTool(config.dataDir, toolDeps).execute({ appId: step.app }, context);
      } else {
        throw new Error("Unsupported desktop plan step.");
      }
    },
    async prepareFill(step, signal, assertCurrent) {
      if (config.uiActionEnabled === false) return null;
      const app = resolveAllowlistedApp(await load(), step.app);
      const runForStep = runner(signal, assertCurrent);
      const target = await findUiTarget(app, step.target, "type", runForStep, true);
      return async () => {
        const result = await performUiAction(app, target, "type", step.text, runForStep, true);
        if (!result.verified) throw new Error("Fill could not be confirmed.");
      };
    },
    async verifyVisible(step, signal, assertCurrent) {
      const app = resolveAllowlistedApp(await load(), step.app);
      assertCurrent();
      const inventory = await createDesktopAppsTool(() => inspect(signal)).execute({ target: "desktop" }, context);
      if (!inventory.applications.some((name) => name.toLowerCase() === app.processName.toLowerCase())) return false;
      const window = await readWindowText(app, runner(signal, assertCurrent));
      // Expected results are literal text from the target app's visible title or controls.
      const expected = step.expectedVisible.replace(/\s+/gu, " ").trim();
      return window.windowTitle.includes(expected) || window.elements.some(({ text }) => text.includes(expected));
    },
  };
}
