"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PcPlanView } from "../core/pcPlanApproval.ts";
import type { PcPlanStepOutcome } from "../core/pcPlanRunner.ts";
import { handlePcPlanEscape } from "../lib/hudEvents.ts";
import s from "./hud/Hud.module.css";

type Decision = "whole" | "step" | "cancel" | "do-step" | "stop";

const outcomeLabels: Record<PcPlanStepOutcome["reason"], string> = {
  verified: "Done",
  plan_not_current: "Failed · Plan expired or is no longer available",
  approval_failed: "Failed · Could not confirm this step",
  unsafe_fill_target: "Failed · Could not confirm an empty field",
  action_failed: "Failed · Could not complete the action",
  expected_not_visible: "Failed · Could not see the expected result",
  stopped: "Stopped",
  approval_denied: "Cancelled",
  approval_timeout: "Cancelled · Step approval expired",
  disabled: "Not run · PC plans are off",
  approval_mismatch: "Not run · Approval did not match",
  already_used: "Not run · Plan already used",
  plan_ended: "Not run",
};

function post(route: string, body: object, signal = AbortSignal.timeout(4_000)) {
  return fetch(route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

/** `/api/pc-plan` has the plans for apps, `/api/pc-job` the jobs asked for in the chat. */
export default function PcPlanPanel({ route = "/api/pc-plan" }: { route?: string }) {
  const [plan, setPlan] = useState<PcPlanView | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const planId = plan?.id;
  const phase = plan?.phase;

  useEffect(() => {
    const lifetime = new AbortController();
    let timer: number;
    let busyPlan = false;
    async function poll() {
      try {
        const response = await post(route, { action: "view" }, AbortSignal.any([lifetime.signal, AbortSignal.timeout(4_000)]));
        if (response.status === 401 || response.status === 403 || response.status === 404) {
          setPlan(null);
          return;
        }
        if (response.ok) {
          const body = await response.json() as { plan: PcPlanView | null };
          busyPlan = body.plan?.phase === "running" || body.plan?.phase === "pending";
          if (!lifetime.signal.aborted) setPlan(body.plan);
        }
      } catch {
        // Preserve the last plan so Stop remains available during a transient failure.
      }
      if (!lifetime.signal.aborted) timer = window.setTimeout(poll, busyPlan || route === "/api/pc-plan" ? 400 : 1_500);
    }
    void poll();
    return () => { lifetime.abort(); window.clearTimeout(timer); };
  }, [route]);

  const decide = useCallback(async (action: Decision, id: string, index?: number) => {
    if (action !== "stop") setBusy(true);
    setError("");
    try {
      const response = await post(route, { action, id, index });
      if (!response.ok) {
        const body = await response.json() as { error: string };
        throw new Error(body.error);
      }
    } catch (failure) {
      setError(failure instanceof TypeError ? "Could not reach Bakshi. Try again." :
        failure instanceof Error ? failure.message : "Could not update the PC plan. Try again.");
    } finally {
      if (action !== "stop") setBusy(false);
    }
  }, [route]);

  useEffect(() => {
    if (!planId) return;
    heading.current?.focus();
  }, [planId]);

  useEffect(() => {
    if (!planId || (phase !== "pending" && phase !== "running")) return;
    const onKey = (event: KeyboardEvent) => handlePcPlanEscape(event, () => void decide("stop", planId));
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [decide, phase, planId]);

  if (!plan || plan.id === dismissed) return null;
  const nextStep = plan.nextStep;
  const ended = phase === "finished" || phase === "cancelled" || phase === "expired";

  return (
    <section className={`${s.approval} ${s.pcPlan}`} aria-label={ended ? "PC plan results" : "Approval needed"}>
      <h2 ref={heading} tabIndex={-1}>PC plan</h2>
      <ol className={s.pcPlanSteps}>
        {plan.steps.map(([title, ...details], index) => {
          const outcome = plan.outcomes[index];
          return (
            <li key={index}>
              <strong>{title?.replace(/^\d+\. /, "")}</strong>
              <p>{details.join("\n")}</p>
              <p role="status" className={s.fine}>{outcome && outcomeLabels[outcome.reason]}</p>
            </li>
          );
        })}
      </ol>
      <p role="status">
        {phase === "running" && (nextStep === null ? "Running…" : `Next: ${plan.steps[nextStep]?.[0]}`)}
        {phase === "cancelled" && "Plan cancelled."}
        {phase === "expired" && "Plan expired."}
        {phase === "finished" && "Plan ended."}
      </p>
      {error && <p role="alert">{error}</p>}
      <div className={s.approvalActions}>
        {phase === "pending" && <>
          <button type="button" className={s.primary} disabled={busy} onClick={() => void decide("step", plan.id)}>Step by step</button>
          <button type="button" disabled={busy} onClick={() => void decide("whole", plan.id)}>Run the whole plan</button>
          <button type="button" onClick={() => void decide("cancel", plan.id)}>Cancel</button>
        </>}
        {phase === "running" && <>
          {nextStep !== null && <button type="button" className={s.primary} disabled={busy} onClick={() => void decide("do-step", plan.id, nextStep)}>Do this step</button>}
          <button type="button" onClick={() => void decide("stop", plan.id)}>Stop</button>
        </>}
        {ended && <button type="button" onClick={() => { setError(""); setDismissed(plan.id); }}>Close</button>}
      </div>
    </section>
  );
}
