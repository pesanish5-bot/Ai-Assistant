import { randomUUID } from "node:crypto";
import type { ComputerAllowlist } from "./integrations/allowlist.ts";
import { digestPermissionInput } from "./permissions.ts";

const PLAN_LIFETIME_MS = 120_000;
const MAX_STEPS = 6;
const MAX_TEXT_LENGTH = 2_000;
const STEP_FIELDS = ["kind", "app", "target", "expectedVisible"];
const validatedPlans = new WeakSet<PcPlan>();

interface PcPlanStepDetails {
  readonly app: string;
  readonly target: string;
  readonly expectedVisible: string;
}

export type DesktopPcPlanStep = PcPlanStepDetails & (
  | { readonly kind: "open_app" }
  | { readonly kind: "focus_app" }
  | { readonly kind: "fill_empty_text"; readonly text: string }
);

export type BrowserPcPlanStep =
  | { readonly kind: "browser_open"; readonly url: string }
  | { readonly kind: "browser_snapshot"; readonly host: string }
  | { readonly kind: "browser_click"; readonly host: string; readonly ref: string; readonly label: string }
  | { readonly kind: "browser_type"; readonly host: string; readonly ref: string; readonly label: string; readonly text: string }
  | { readonly kind: "browser_press"; readonly host: string; readonly key: string }
  | { readonly kind: "browser_scroll"; readonly host: string; readonly direction: "up" | "down"; readonly pixels: number };

export type PcPlanStep = DesktopPcPlanStep | BrowserPcPlanStep;

export function isBrowserStep(step: PcPlanStep): step is BrowserPcPlanStep {
  return step.kind.startsWith("browser_");
}

export interface PcPlan {
  readonly id: string;
  readonly ownerSession: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly steps: readonly PcPlanStep[];
  readonly digest: string;
}

function readRecord(value: unknown, description: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${description} must be an object.`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error(`${description} must be a plain object.`);
  }

  const record = Object.create(null) as Record<string, unknown>;
  for (const key of Reflect.ownKeys(value)) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || !field?.enumerable || !Object.hasOwn(field, "value")) {
      throw new Error(`${description} must contain only JSON fields.`);
    }
    record[key] = field.value;
  }
  return record;
}

function requireFields(record: Record<string, unknown>, fields: readonly string[], description: string): void {
  if (Object.keys(record).some((key) => !fields.includes(key))) {
    throw new Error(`${description} has an unexpected field.`);
  }
  for (const field of fields) {
    if (!Object.hasOwn(record, field)) throw new Error(`${description} is missing ${field}.`);
  }
}

function readLabel(value: unknown, description: string, maxLength: number): string {
  if (typeof value !== "string" || value.length > maxLength || !value.trim() ||
      /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(value)) {
    throw new Error(`${description} must be a single line of 1 to ${maxLength} characters.`);
  }
  return value;
}

export function isSensitiveTarget(target: string): boolean {
  const words = target.normalize("NFKC").replace(/\p{Cf}/gu, "")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  const compact = words.replace(/[^a-z0-9]/g, "");
  const localized = words.replace(/[^\p{L}\p{M}\p{N}]/gu, "");
  return /\b(?:otp|totp|hotp|2fa|mfa|pin|cvv2?|cvc2?|csc|iban)\b/.test(words) ||
    /password|passwd|passphrase|passcode|pincode|loginpin/.test(compact) ||
    /onetime|verificationcode|securitycode|auth(?:entication|enticator)?code|recoverycode|smscode|2facode|mfacode/.test(compact) ||
    /payment|creditcard|debitcard|cardnumber|cardholder|cardexpir|cardcvv|cardcvc|expir(?:y|ation)date|billing|routingnumber|accountnumber/.test(compact) ||
    /पासवर्ड|गुप्तशब्द|ओटीपी|पिनकोड|सत्यापनकोड|सुरक्षाकोड|भुगतान|पेमेंट|कार्डनंबर|खातानंबर/.test(localized) ||
    /পাসওয়ার্ড|পাসওয়ার্ড|গুপ্তশব্দ|ওটিপি|পিনকোড|যাচাইকোড|নিরাপত্তাকোড|পেমেন্ট|পরিশোধ|কার্ডনম্বর|অ্যাকাউন্টনম্বর/.test(localized) ||
    /(?:^|[^\p{L}\p{M}])(?:पिन|পিন)(?![\p{L}\p{M}])/u.test(words);
}

function readText(text: unknown, description: string): string {
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_TEXT_LENGTH) {
    throw new Error(`${description} text must contain 1 to ${MAX_TEXT_LENGTH} characters.`);
  }
  if (/(?![\u200C\u200D])\p{Cf}/u.test(text)) {
    throw new Error(`${description} text contains unsupported format characters.`);
  }
  return text;
}

// A browser proposal binds the exact host and accessible label to the approval.
// The runner must independently confirm both against the live page.
function readBrowserStep(record: Record<string, unknown>, description: string): BrowserPcPlanStep {
  const { kind } = record;
  if (kind === "browser_open") {
    requireFields(record, ["kind", "url"], description);
    const url = readLabel(record.url, `${description} URL`, 2_000);
    if (!url.startsWith("https://")) throw new Error("Browser steps require HTTPS.");
    return Object.freeze({ kind, url });
  }
  const host = readLabel(record.host, `${description} host`, 253);
  if (!/^[a-z0-9.-]+\.[a-z]{2,63}$/.test(host)) throw new Error("Browser steps require an exact host.");
  switch (kind) {
    case "browser_snapshot":
      requireFields(record, ["kind", "host"], description);
      return Object.freeze({ kind, host });
    case "browser_click":
    case "browser_type": {
      requireFields(record, ["kind", "host", "ref", "label", ...(kind === "browser_type" ? ["text"] : [])], description);
      const ref = readLabel(record.ref, `${description} ref`, 24);
      if (!/^@e[1-9][0-9]*$/.test(ref)) throw new Error("Browser steps require a snapshot ref.");
      const label = readLabel(record.label, `${description} label`, 160);
      if (kind === "browser_click") return Object.freeze({ kind, host, ref, label });
      const text = readText(record.text, description);
      if (/\p{Cc}/u.test(text) || text.startsWith("-")) throw new Error("Browser text must be literal single-line text.");
      return Object.freeze({ kind, host, ref, label, text });
    }
    case "browser_press": {
      requireFields(record, ["kind", "host", "key"], description);
      const key = readLabel(record.key, `${description} key`, 20);
      if (!["Tab", "Escape", "PageUp", "PageDown"].includes(key)) throw new Error("Only navigation keys are allowed in browser plans.");
      return Object.freeze({ kind, host, key });
    }
    case "browser_scroll": {
      requireFields(record, ["kind", "host", "direction", "pixels"], description);
      const { direction, pixels } = record;
      if ((direction !== "up" && direction !== "down") || typeof pixels !== "number" || !Number.isInteger(pixels) || pixels < 1 || pixels > 2_000) {
        throw new Error("Browser scroll requires up or down and 1 to 2000 pixels.");
      }
      return Object.freeze({ kind, host, direction, pixels });
    }
    default: throw new Error(`${description} has an unknown kind.`);
  }
}

function readStep(value: unknown, index: number, allowlist: ComputerAllowlist): PcPlanStep {
  const description = `Step ${index + 1}`;
  const record = readRecord(value, description);
  const { kind } = record;
  if (!Object.hasOwn(record, "kind")) throw new Error(`${description} is missing kind.`);
  if (typeof kind === "string" && kind.startsWith("browser_")) return readBrowserStep(record, description);
  if (kind !== "open_app" && kind !== "focus_app" && kind !== "fill_empty_text") {
    throw new Error(`${description} has an unknown kind.`);
  }

  requireFields(record, kind === "fill_empty_text" ? [...STEP_FIELDS, "text"] : STEP_FIELDS, description);
  const app = readLabel(record.app, `${description} app`, 40);
  if (!allowlist.apps.some((entry) => entry.id === app)) {
    throw new Error(`${description} specifies an app outside the computer allowlist.`);
  }
  const target = readLabel(record.target, `${description} target`, 160);
  if (isSensitiveTarget(target)) {
    throw new Error(`${description} targets a password, one-time code, or payment field.`);
  }
  const expectedVisible = readLabel(record.expectedVisible, `${description} expected result`, 300);
  if (kind !== "fill_empty_text") return Object.freeze({ kind, app, target, expectedVisible });

  const text = readText(record.text, description);
  return Object.freeze({ kind, app, target, expectedVisible, text });
}

/** Validate a decoded model proposal. The caller supplies the current owner session and allowlist. */
export function validatePcPlan(
  input: unknown,
  ownerSession: string,
  allowlist: ComputerAllowlist,
  now = Date.now(),
): PcPlan {
  const record = readRecord(input, "Plan");
  requireFields(record, ["steps"], "Plan");
  const proposedSteps = record.steps;
  if (!Array.isArray(proposedSteps) || proposedSteps.length < 1 || proposedSteps.length > MAX_STEPS) {
    throw new Error(`Plan must have 1 to ${MAX_STEPS} steps.`);
  }
  if (Reflect.ownKeys(proposedSteps).length !== proposedSteps.length + 1) {
    throw new Error("Plan steps must be a list with no gaps or extra fields.");
  }

  const steps: PcPlanStep[] = [];
  for (let index = 0; index < proposedSteps.length; index += 1) {
    const entry = Object.getOwnPropertyDescriptor(proposedSteps, index);
    if (!entry?.enumerable || !Object.hasOwn(entry, "value")) {
      throw new Error("Plan steps must be a list with no gaps or extra fields.");
    }
    steps.push(readStep(entry.value, index, allowlist));
  }
  if (!ownerSession.trim()) throw new Error("Plan requires an owner session.");

  const plan = {
    id: randomUUID(),
    ownerSession,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + PLAN_LIFETIME_MS).toISOString(),
    steps: Object.freeze(steps),
  };
  const validated = Object.freeze({ ...plan, digest: digestPermissionInput(plan) });
  validatedPlans.add(validated);
  return validated;
}

/** Check the session and expiry of a plan returned by validatePcPlan. */
export function assertPcPlanCurrent(plan: PcPlan, ownerSession: string, now = Date.now()): void {
  if (!validatedPlans.has(plan)) throw new Error("Plan was not validated in this process.");
  if (plan.ownerSession !== ownerSession) throw new Error("Plan belongs to a different owner session.");
  if (!Number.isFinite(now) || now >= Date.parse(plan.expiresAt)) throw new Error("Plan has expired.");
}

/** Display as plain text with whitespace preserved. Each text entry may contain newlines. */
export function pcPlanStepPreviewLines(step: PcPlanStep, index: number): string[] {
  if (isBrowserStep(step)) {
    const prefix = `${index + 1}.`;
    switch (step.kind) {
      case "browser_open": return [`${prefix} Open in Bakshi's browser`, step.url];
      case "browser_snapshot": return [`${prefix} Snapshot browser (${step.host})`];
      case "browser_click": return [`${prefix} Click browser (${step.host})`, `Label: ${step.label}`, `Ref: ${step.ref}`];
      case "browser_type": return [`${prefix} Type in browser (${step.host})`, `Label: ${step.label}`, `Ref: ${step.ref}`, "Exact text:", step.text];
      case "browser_press": return [`${prefix} Press ${step.key} (${step.host})`];
      case "browser_scroll": return [`${prefix} Scroll ${step.direction} ${step.pixels} pixels (${step.host})`];
    }
  }
    const action = {
      open_app: "Open app",
      focus_app: "Bring app to the front",
      fill_empty_text: "Fill one empty text field",
    }[step.kind];
    const lines = [`${index + 1}. ${action} (${step.app})`, `Target: ${step.target}`, `Expected: ${step.expectedVisible}`];
    if (step.kind === "fill_empty_text") lines.push("Exact text:", step.text);
  return lines;
}

export function pcPlanPreviewLines(plan: PcPlan): string[] {
  return [`Plan ${plan.id}`, `Created ${plan.createdAt}`, `Expires ${plan.expiresAt}`, ...plan.steps.flatMap(pcPlanStepPreviewLines)];
}
