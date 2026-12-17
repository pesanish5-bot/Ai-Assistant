import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { POST as planRequest } from "../app/api/pc-plan/route.ts";
import { POST as voiceEvent } from "../app/api/interaction/route.ts";
import { MemoryActionLog } from "../core/actionLog.ts";
import { loadConfig } from "../core/config.ts";
import { writeFeatures } from "../core/features.ts";
import { MemoryLogger } from "../core/observability.ts";
import { PcPlanApproval, type PcPlanView } from "../core/pcPlanApproval.ts";
import type { BakshiRuntime } from "../core/runtime.ts";
import { handlePcPlanEscape } from "../lib/hudEvents.ts";

const origin = "http://localhost:3000";
const hudHeaders = { origin, "sec-fetch-site": "same-origin" };
const steps = [
  { kind: "open_app", app: "notes", target: "Notes", expectedVisible: "Untitled" },
  { kind: "fill_empty_text", app: "notes", target: "Draft", expectedVisible: "Hello", text: "Hello\n  world" },
];
const runtimeGlobal = globalThis as typeof globalThis & { __bakshiRuntime?: BakshiRuntime };

function post(body: object, headers: Record<string, string> = hudHeaders) {
  return planRequest(new Request(`${origin}/api/pc-plan`, { method: "POST", headers, body: JSON.stringify(body) }));
}

async function fixture(t: TestContext, options: { enabled?: boolean; holdFill?: boolean; holdOpen?: boolean } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), "bakshi-pc-plan-"));
  t.after(async () => {
    runtimeGlobal.__bakshiRuntime?.pcPlans.stop();
    delete runtimeGlobal.__bakshiRuntime;
    await rm(dataDir, { recursive: true, force: true });
  });
  await mkdir(join(dataDir, "config"));
  await writeFile(join(dataDir, "config", "computer-allowlist.json"), JSON.stringify({ apps: [
    { id: "notes", label: "Notes", path: "C:\\Apps\\Notes.exe", processName: "Notes" },
  ] }));
  const config = loadConfig({ BAKSHI_PC_PLANS: options.enabled === false ? undefined : "on", BAKSHI_DATA_DIR: dataDir });
  const logger = new MemoryLogger();
  const actionLog = new MemoryActionLog();
  const calls: string[] = [];
  const action = Promise.withResolvers<void>();
  let actionSignal: AbortSignal | undefined;
  const pcPlans = new PcPlanApproval(config, logger, actionLog, approval => ({
    ...approval,
    enabled: true,
    async executeStep(step, signal) {
      calls.push(step.kind);
      actionSignal = signal;
      if (options.holdOpen) await action.promise;
    },
    async prepareFill(step, signal) {
      return async () => {
        calls.push(step.kind);
        actionSignal = signal;
        if (options.holdFill) await action.promise;
      };
    },
    async verifyVisible() { return true; },
  }));
  runtimeGlobal.__bakshiRuntime = { config, pcPlans } as unknown as BakshiRuntime;

  async function stage() {
    const response = await post({ action: "propose", plan: { steps } });
    assert.equal(response.status, 201);
    const { plan } = await response.json() as { plan: PcPlanView };
    assert.equal(plan.phase, "pending");
    assert.deepEqual(calls, []);
    return plan;
  }

  async function view() {
    const response = await post({ action: "view" });
    assert.equal(response.status, 200);
    const { plan } = await response.json() as { plan: PcPlanView };
    return plan;
  }

  return { stage, view, calls, action, getSignal: () => actionSignal, dataDir, actionLog };
}

test("whole-plan approval exposes a preview and each verified outcome as it finishes", async t => {
  const { stage, view, calls, action, actionLog } = await fixture(t, { holdFill: true });
  const { id, steps: preview } = await stage();
  assert.deepEqual(preview, [
    ["1. Open app (notes)", "Target: Notes", "Expected: Untitled"],
    ["2. Fill one empty text field (notes)", "Target: Draft", "Expected: Hello", "Exact text:", "Hello\n  world"],
  ]);
  assert.equal((await post({ action: "whole", id })).status, 200);
  assert.equal((await post({ action: "whole", id })).status, 409);
  assert.equal((await post({ action: "propose", plan: { steps } })).status, 409);
  const running = await view();
  assert.equal(running.phase, "running");
  assert.deepEqual(running.outcomes.map(result => result?.status), ["done", undefined]);
  assert.deepEqual(calls, ["open_app", "fill_empty_text"]);
  assert.equal(actionLog.entries.length, 2);
  action.resolve();
  await setImmediate();
  assert.deepEqual((await view()).outcomes.map(result => result?.status), ["done", "done"]);
  assert.equal((await view()).phase, "finished");
  const [approval, ...results] = actionLog.entries;
  assert.ok(approval && "decision" in approval);
  assert.equal(approval.decision, "approved");
  assert.equal(approval.challengeId, id);
  assert.deepEqual(results.map(({ timestamp, ...entry }) => entry), [
    { challengeId: id, step: 1, outcome: "done", reason: "verified" },
    { challengeId: id, step: 2, outcome: "done", reason: "verified" },
  ]);
  assert.doesNotMatch(JSON.stringify(actionLog.entries), /Notes|Draft|Untitled|Hello|world/i);
});

test("step-by-step approval requires the current step's separate decision", async t => {
  const { stage, view, calls } = await fixture(t);
  const { id } = await stage();
  assert.equal((await post({ action: "step", id })).status, 200);
  assert.equal((await view()).nextStep, 0);
  assert.deepEqual(calls, []);
  assert.equal((await post({ action: "do-step", id, index: 1 })).status, 409);
  assert.equal((await post({ action: "do-step", id, index: 0 })).status, 200);
  await setImmediate();
  assert.equal((await view()).nextStep, 1);
  assert.deepEqual(calls, ["open_app"]);
  assert.equal((await post({ action: "do-step", id, index: 0 })).status, 409);
  assert.equal((await post({ action: "do-step", id, index: 1 })).status, 200);
  await setImmediate();
  assert.equal((await view()).phase, "finished");
  assert.deepEqual(calls, ["open_app", "fill_empty_text"]);
});

test("cancel removes approval eligibility before any action", async t => {
  const { stage, view, calls } = await fixture(t);
  const { id } = await stage();
  assert.equal((await post({ action: "cancel", id })).status, 200);
  assert.equal((await view()).phase, "cancelled");
  assert.equal((await post({ action: "whole", id })).status, 409);
  assert.deepEqual(calls, []);
});

for (const source of ["Stop button", "Escape", "voice stop"] as const) {
  test(`${source} aborts the active runner and prevents later actions`, async t => {
    const { stage, view, calls, getSignal, action, actionLog } = await fixture(t, { holdOpen: true });
    const { id } = await stage();
    assert.equal((await post({ action: "whole", id })).status, 200);
    const signal = getSignal();
    assert.equal(signal?.aborted, false);

    if (source === "Stop button") assert.equal((await post({ action: "stop", id })).status, 200);
    if (source === "Escape") {
      const stop = Promise.withResolvers<Response>();
      let prevented = false;
      handlePcPlanEscape({ key: "Escape", repeat: false, altKey: false, ctrlKey: false, metaKey: false,
        preventDefault: () => { prevented = true; } }, () => stop.resolve(post({ action: "stop", id })));
      assert.equal(prevented, true);
      assert.equal((await stop.promise).status, 200);
    }
    if (source === "voice stop") {
      const launcherCredential = randomUUID();
      process.env.BAKSHI_LOCAL_EVENT_TOKEN = launcherCredential;
      t.after(() => { delete process.env.BAKSHI_LOCAL_EVENT_TOKEN; });
      const request = (timestamp: number, headers?: Record<string, string>) => voiceEvent(new Request(`${origin}/api/interaction`, {
        method: "POST", headers, body: JSON.stringify({ name: "voice.cancelled", timestamp, payload: { reason: "pc_plan_stop" } }),
      }));
      const headers = { authorization: `Bearer ${launcherCredential}` };
      assert.equal((await request(Date.now() / 1_000)).status, 401);
      assert.equal((await request(0, headers)).status, 200);
      assert.equal(signal?.aborted, false);
      assert.equal((await request(Date.now() / 1_000, headers)).status, 200);
    }

    assert.equal(signal?.aborted, true);
    action.resolve();
    await setImmediate();
    assert.deepEqual((await view()).outcomes.map(result => result?.reason), ["stopped", "plan_ended"]);
    assert.deepEqual(calls, ["open_app"]);
    assert.deepEqual(actionLog.entries.slice(1).map(({ timestamp, ...entry }) => entry), [
      { challengeId: id, step: 1, outcome: "cancelled", reason: "stopped" },
      { challengeId: id, step: 2, outcome: "cancelled", reason: "plan_ended" },
    ]);
  });
}

test("Stop closes a waiting step question", async t => {
  const { stage, view, calls } = await fixture(t);
  const { id } = await stage();
  assert.equal((await post({ action: "step", id })).status, 200);
  assert.equal((await view()).nextStep, 0);
  assert.equal((await post({ action: "stop", id })).status, 200);
  assert.equal((await view()).nextStep, null);
  assert.equal((await post({ action: "do-step", id, index: 0 })).status, 409);
  assert.deepEqual(calls, []);
});

test("local unauthenticated clients cannot approve or read a PC plan", async t => {
  const { stage, view, calls } = await fixture(t);
  const { id } = await stage();
  assert.equal((await post({ action: "whole", id }, {})).status, 401);
  assert.equal((await post({ action: "view" }, {})).status, 401);
  assert.equal((await post({ action: "step", id }, { origin: "https://example.test", "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await view()).phase, "pending");
  assert.deepEqual(calls, []);
});

test("expired approval is refused", async t => {
  const { stage, view, calls } = await fixture(t);
  const clock = t.mock.method(Date, "now", () => 1_000);
  const { id } = await stage();
  clock.mock.mockImplementation(() => 121_000);
  assert.equal((await post({ action: "whole", id })).status, 409);
  assert.equal((await view()).phase, "expired");
  assert.deepEqual(calls, []);
});

test("the default launch configuration disables the entire plan route", async t => {
  const { calls } = await fixture(t, { enabled: false });
  assert.equal((await post({ action: "view" })).status, 404);
  assert.equal((await post({ action: "propose", plan: { steps } })).status, 404);
  assert.deepEqual(calls, []);
});

test("the HUD feature switches still apply to an approved plan", async t => {
  const { stage, view, calls, dataDir, actionLog } = await fixture(t);
  const { id } = await stage();
  assert.equal((await post({ action: "step", id })).status, 200);
  assert.equal((await post({ action: "do-step", id, index: 0 })).status, 200);
  await setImmediate();
  writeFeatures(dataDir, { uiAction: false });
  assert.equal((await post({ action: "do-step", id, index: 1 })).status, 200);
  await setImmediate();
  assert.deepEqual((await view()).outcomes.map(result => result?.status), ["done", "failed"]);
  assert.deepEqual(calls, ["open_app"]);
  assert.deepEqual(actionLog.entries.slice(1).map(({ timestamp, ...entry }) => entry), [
    { challengeId: id, step: 1, outcome: "done", reason: "verified" },
    { challengeId: id, step: 2, outcome: "failed", reason: "plan_not_current" },
  ]);
});
