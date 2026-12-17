import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../core/config.ts";
import { parseComputerAllowlist } from "../core/integrations/allowlist.ts";
import { validatePcPlan, type PcPlan, type PcPlanStep } from "../core/pcPlan.ts";
import { createDesktopPcPlanDeps, runPcPlan, stepNeedsApproval, type PcPlanRunnerDeps } from "../core/pcPlanRunner.ts";
import type { ToolExecutionContext } from "../core/tools.ts";

const session = "owner-session";
const allowlist = parseComputerAllowlist({ apps: [
  { id: "notes", label: "Notes", path: "C:\\Apps\\Notes.exe", processName: "Notes" },
] });
const steps = [
  { kind: "open_app", app: "notes", target: "Notes", expectedVisible: "Untitled" },
  { kind: "focus_app", app: "notes", target: "Notes", expectedVisible: "Untitled" },
  { kind: "fill_empty_text", app: "notes", target: "Draft", expectedVisible: "Hello", text: "Hello" },
] satisfies PcPlanStep[];

const done = { status: "done", reason: "verified" };
const later = { status: "not_run", reason: "plan_ended" };
const stopped = { status: "cancelled", reason: "stopped" };

function planWith(selected: readonly PcPlanStep[] = steps, now = Date.now()): PcPlan {
  return validatePcPlan({ steps: selected }, session, allowlist, now);
}

function fakes(plan: PcPlan, mode: "whole" | "step") {
  const calls: string[] = [];
  const deps: PcPlanRunnerDeps = {
    enabled: true,
    approval: { digest: plan.digest, mode },
    getOwnerSession: () => session,
    async askApproval(step) { calls.push(`ask:${step.kind}`); return "yes"; },
    async prepareFill(step) {
      calls.push(`prepare:${step.kind}`);
      return async () => { calls.push(`run:${step.kind}`); };
    },
    async executeStep(step) { calls.push(`run:${step.kind}`); },
    async verifyVisible(step) { calls.push(`read:${step.kind}`); return true; },
  };
  return { calls, deps };
}

for (const mode of ["whole", "step"] as const) {
  test(`${mode} mode runs the approved steps in order and checks each result`, async () => {
    const plan = planWith();
    const { calls, deps } = fakes(plan, mode);
    assert.deepEqual(await runPcPlan(plan, mode, deps, new AbortController().signal), [done, done, done]);
    const expectedCalls = steps.flatMap(({ kind }) => [
      ...(mode === "step" ? [`ask:${kind}`] : []),
      ...(kind === "fill_empty_text" ? [`prepare:${kind}`] : []),
      `run:${kind}`, `read:${kind}`,
    ]);
    assert.deepEqual(calls, expectedCalls);
  });
}

test("step mode ends at a no and leaves the rest unrun", async () => {
  const plan = planWith();
  const { calls, deps } = fakes(plan, "step");
  deps.askApproval = async (_step, index) => index === 0 ? "yes" : "no";
  assert.deepEqual(await runPcPlan(plan, "step", deps, new AbortController().signal), [
    done, { status: "cancelled", reason: "approval_denied" }, later,
  ]);
  assert.deepEqual(calls, ["run:open_app", "read:open_app"]);
});

test("a pending step question is cancelled when the plan expires", async (context) => {
  context.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
  const plan = planWith();
  const { calls, deps } = fakes(plan, "step");
  const asked = Promise.withResolvers<AbortSignal>();
  deps.askApproval = async (_step, _index, signal) => {
    asked.resolve(signal);
    return new Promise(() => {});
  };
  const running = runPcPlan(plan, "step", deps, new AbortController().signal);
  const question = await asked.promise;
  context.mock.timers.tick(120_000);
  assert.deepEqual(await running, [{ status: "cancelled", reason: "approval_timeout" }, later, later]);
  assert.equal(question.aborted, true);
  assert.deepEqual(calls, []);
});

test("Stop before the first step has no side effects", async () => {
  const plan = planWith();
  const { calls, deps } = fakes(plan, "whole");
  assert.deepEqual(await runPcPlan(plan, "whole", deps, AbortSignal.abort()), [stopped, later, later]);
  assert.deepEqual(calls, []);
});

test("Stop during a step reports cancellation and prevents verification and further steps", async () => {
  const plan = planWith();
  const { calls, deps } = fakes(plan, "whole");
  const action = Promise.withResolvers<void>();
  const started = Promise.withResolvers<AbortSignal>();
  const stop = new AbortController();
  deps.executeStep = async (_step, signal) => {
    started.resolve(signal);
    await action.promise;
  };
  const running = runPcPlan(plan, "whole", deps, stop.signal);
  assert.equal(await started.promise, stop.signal);
  stop.abort("private cancellation text");
  assert.deepEqual(await running, [stopped, later, later]);
  action.resolve();
  assert.deepEqual(calls, []);
});

test("Stop closes an in-flight question and a late yes cannot run a step", async () => {
  const plan = planWith();
  const { calls, deps } = fakes(plan, "step");
  const asked = Promise.withResolvers<AbortSignal>();
  const answer = Promise.withResolvers<"yes">();
  const stop = new AbortController();
  deps.askApproval = async (_step, _index, signal) => {
    asked.resolve(signal);
    return answer.promise;
  };
  const running = runPcPlan(plan, "step", deps, stop.signal);
  const question = await asked.promise;
  stop.abort();
  assert.deepEqual(await running, [stopped, later, later]);
  assert.equal(question.aborted, true);
  answer.resolve("yes");
  assert.deepEqual(calls, []);
});

test("an expired or reconstructed plan runs no step", async () => {
  for (const plan of [planWith(steps, Date.now() - 120_000), structuredClone(planWith())]) {
    const { calls, deps } = fakes(plan, "whole");
    assert.deepEqual(await runPcPlan(plan, "whole", deps, new AbortController().signal), [
      { status: "failed", reason: "plan_not_current" }, later, later,
    ]);
    assert.deepEqual(calls, []);
  }
});

test("checks owner session again after the approval wait and before every step", async () => {
  for (const mode of ["whole", "step"] as const) {
    const plan = planWith();
    const { calls, deps } = fakes(plan, mode);
    let owner = session;
    deps.getOwnerSession = () => owner;
    deps.askApproval = async () => { owner = "different-session"; return "yes"; };
    deps.verifyVisible = async () => { owner = "different-session"; return true; };
    const failure = { status: "failed", reason: "plan_not_current" };
    assert.deepEqual(await runPcPlan(plan, mode, deps, new AbortController().signal),
      mode === "whole" ? [done, failure, later] : [failure, later, later]);
    assert.deepEqual(calls, mode === "whole" ? ["run:open_app"] : []);
  }
});

test("an unconfirmed result stops once and the plan cannot be replayed", async () => {
  const plan = planWith();
  const { calls, deps } = fakes(plan, "whole");
  deps.verifyVisible = async () => false;
  assert.deepEqual(await runPcPlan(plan, "whole", deps, new AbortController().signal), [
    { status: "failed", reason: "expected_not_visible" }, later, later,
  ]);
  assert.deepEqual(await runPcPlan(plan, "whole", deps, new AbortController().signal),
    steps.map(() => ({ status: "not_run", reason: "already_used" })));
  assert.deepEqual(calls, ["run:open_app"]);
});

test("action failures expose only fixed reason codes", async () => {
  const plan = planWith();
  const { calls, deps } = fakes(plan, "whole");
  deps.executeStep = async () => { throw new Error("private desktop text"); };
  assert.deepEqual(await runPcPlan(plan, "whole", deps, new AbortController().signal), [
    { status: "failed", reason: "action_failed" }, later, later,
  ]);
  assert.deepEqual(calls, []);
});

test("a changed window or a nonempty field stops before typing", async () => {
  const plan = planWith([steps[2]!, steps[1]!]);
  const { calls, deps } = fakes(plan, "whole");
  deps.prepareFill = async () => null;
  assert.deepEqual(await runPcPlan(plan, "whole", deps, new AbortController().signal), [
    { status: "failed", reason: "unsafe_fill_target" }, later,
  ]);
  assert.deepEqual(calls, []);
});

test("the current step kinds can run with whole-plan approval and other kinds need separate approval", () => {
  for (const step of steps) assert.equal(stepNeedsApproval(step), false);
  for (const kind of ["send", "delete", "change_settings"]) {
    assert.equal(stepNeedsApproval({ ...steps[0], kind } as unknown as PcPlanStep), true);
  }
});

test("the PC plan switch requires exact opt-in and is enforced before asking or executing", async () => {
  for (const value of [undefined, "off", "ON", " on ", "1"]) {
    assert.equal(loadConfig({ BAKSHI_PC_PLANS: value }).pcPlansEnabled, false);
  }
  assert.equal(loadConfig({ BAKSHI_PC_PLANS: "on" }).pcPlansEnabled, true);
  const plan = planWith();
  const { calls, deps } = fakes(plan, "step");
  deps.enabled = loadConfig({}).pcPlansEnabled === true;
  assert.deepEqual(await runPcPlan(plan, "step", deps, new AbortController().signal),
    steps.map(() => ({ status: "not_run", reason: "disabled" })));
  assert.deepEqual(calls, []);
});

test("the runner requires approval of this digest and mode", async () => {
  const plan = planWith();
  const { calls, deps } = fakes(planWith(), "whole");
  const rejected = steps.map(() => ({ status: "not_run", reason: "approval_mismatch" }));
  assert.deepEqual(await runPcPlan(plan, "whole", deps, new AbortController().signal), rejected);
  deps.approval.digest = plan.digest;
  assert.deepEqual(await runPcPlan(plan, "step", deps, new AbortController().signal), rejected);
  assert.deepEqual(calls, []);
});

for (const foregroundChanged of [false, true]) {
  test(`desktop fill ${foregroundChanged ? "refuses a window switch" : "writes once and checks visible text"}`, async () => {
    const plan = planWith([steps[2]!]);
    const scripts: string[] = [];
    const signal = new AbortController().signal;
    const deps = createDesktopPcPlanDeps({
      config: loadConfig({ BAKSHI_PC_PLANS: "on" }),
      context: { requestId: "plan-test" } as unknown as ToolExecutionContext,
      approval: { digest: plan.digest, mode: "whole" },
      getOwnerSession: () => session,
      loadAllowlist: async () => allowlist,
      inspectDesktop: async (readSignal) => {
        assert.equal(readSignal, signal);
        return ["Notes"];
      },
      run: async (file, args, options) => {
        assert.equal(file, "powershell.exe");
        assert.equal(args.at(-2), "-EncodedCommand");
        assert.equal((options as { signal: AbortSignal }).signal, signal);
        const script = Buffer.from(args.at(-1)!, "base64").toString("utf16le");
        scripts.push(script);
        if (scripts.length === 1) {
          assert.match(script, /if \(-not \$pick\).*no_window/);
          assert.match(script, /Current.Value -ceq ''/);
          assert.doesNotMatch(script, /SetValue/);
          return { stdout: '{"window":"123","exact":[{"runtimeId":"1.2","role":"Edit","name":"Draft"}],"partial":[]}', stderr: "" };
        }
        if (scripts.length === 2) {
          assert.match(script, /Current.Value\) .*not_empty/);
          assert.match(script, /GetForegroundWindow\(\) -ne \[IntPtr\]123.*\n\$pattern.SetValue/);
          return { stdout: foregroundChanged ? '{"error":"no_window"}' : '{"done":"typed","verified":true}', stderr: "" };
        }
        assert.match(script, /BakshiRead/);
        return { stdout: '{"title":"Untitled","elements":[{"role":"Edit","text":"Draft Hello"}],"truncated":false}', stderr: "" };
      },
    });
    assert.deepEqual(await runPcPlan(plan, "whole", deps, signal),
      foregroundChanged ? [{ status: "failed", reason: "action_failed" }] : [done]);
    assert.equal(scripts.length, foregroundChanged ? 2 : 3);
  });
}
