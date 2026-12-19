import assert from "node:assert/strict";
import { test } from "node:test";
import { parseComputerAllowlist } from "../core/integrations/allowlist.ts";
import { assertPcPlanCurrent, pcPlanPreviewLines, validatePcPlan } from "../core/pcPlan.ts";
import { digestPermissionInput } from "../core/permissions.ts";

const allowlist = parseComputerAllowlist({ apps: [
  { id: "notes", label: "Notes", path: "C:\\Apps\\Notes.exe", processName: "Notes" },
  { id: "writer", label: "Writer", path: "C:\\Apps\\Writer.exe", processName: "Writer" },
] });
const open = { kind: "open_app", app: "notes", target: "Notes window", expectedVisible: "Notes is open." };
const focus = { ...open, kind: "focus_app", expectedVisible: "Notes is in front." };
const fill = {
  ...open, kind: "fill_empty_text", target: "Untitled note", text: "Hello", expectedVisible: "The note contains Hello.",
};
const session = "owner-session";
const createdAt = Date.UTC(2026, 11, 14);

test("validates all three step kinds in order and sets the plan metadata", () => {
  const steps = [open, focus, fill];
  const plan = validatePcPlan({ steps }, session, allowlist, createdAt);
  assert.deepEqual(plan.steps, steps);
  assert.match(plan.id, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/);
  assert.equal(plan.ownerSession, session);
  assert.equal(plan.createdAt, "2026-12-14T00:00:00.000Z");
  assert.equal(plan.expiresAt, "2026-12-14T00:02:00.000Z");
  const { digest, ...payload } = plan;
  assert.equal(digest, digestPermissionInput(payload));
});

test("rejects a whole plan with a later unknown step kind", () => {
  assert.throws(() => validatePcPlan({ steps: [open, { ...focus, kind: "click" }] }, session, allowlist),
    /Step 2 has an unknown kind/);
});

test("rejects an app outside the allowlist for every step kind", () => {
  for (const step of [open, focus, fill]) {
    assert.throws(() => validatePcPlan({ steps: [{ ...step, app: "Notes" }] }, session, allowlist), /allowlist/);
  }
  assert.throws(() => validatePcPlan({ steps: [open] }, session, parseComputerAllowlist(null)), /allowlist/);
});

test("rejects extra fields in the plan or step", () => {
  assert.throws(() => validatePcPlan({ steps: [open], ownerSession: session }, session, allowlist), /Plan has an unexpected field/);
  assert.throws(() => validatePcPlan({ steps: [{ ...focus, text: "Hello" }] }, session, allowlist), /Step 1 has an unexpected field/);
  assert.throws(() => validatePcPlan({ steps: [{ ...fill, submit: true }] }, session, allowlist), /Step 1 has an unexpected field/);
});

test("rejects each missing required field", () => {
  assert.throws(() => validatePcPlan({}, session, allowlist), /missing steps/);
  for (const key of Object.keys(fill)) {
    const step = Object.fromEntries(Object.entries(fill).filter(([field]) => field !== key));
    assert.throws(() => validatePcPlan({ steps: [step] }, session, allowlist), new RegExp(`missing ${key}`));
  }
});

test("rejects malformed records and lists without calling getters", () => {
  const get = () => assert.fail("A proposal getter should never run");
  const getterStep = Object.defineProperty({ ...open }, "target", { get });
  const getterList = Object.defineProperty([open], "0", { get });
  const sparseList = new Array(1);
  for (const input of [null, [], Object.create({ steps: [open] })]) {
    assert.throws(() => validatePcPlan(input, session, allowlist), /object/);
  }
  for (const steps of [sparseList, getterList, Object.assign([open], { extra: true })]) {
    assert.throws(() => validatePcPlan({ steps }, session, allowlist), /list with no gaps or extra fields/);
  }
  assert.throws(() => validatePcPlan({ steps: [getterStep] }, session, allowlist), /JSON fields/);
  assert.throws(() => validatePcPlan({ steps: [{ ...open, target: 1 }] }, session, allowlist), /target must be a single line/);
  assert.throws(() => validatePcPlan({ steps: [{ ...open, expectedVisible: " " }] }, session, allowlist), /expected result/);
});

test("accepts six steps and rejects plans outside the 1 to 6 range", () => {
  assert.equal(validatePcPlan({ steps: Array.from({ length: 6 }, () => open) }, session, allowlist).steps.length, 6);
  for (const steps of [[], Array.from({ length: 7 }, () => open)]) {
    assert.throws(() => validatePcPlan({ steps }, session, allowlist), /1 to 6 steps/);
  }
});

test("rejects over-long text and non-string text", () => {
  for (const text of ["x".repeat(2_001), "", 42]) {
    assert.throws(() => validatePcPlan({ steps: [{ ...fill, text }] }, session, allowlist), /1 to 2000 characters/);
  }
});

test("rejects invisible format characters and direction changes in typed text", () => {
  for (const character of ["\u00AD", "\u061C", "\u200B", "\u202E", "\u2067", "\uFEFF", "\u{E0061}"]) {
    const text = `Before${character}after`;
    assert.throws(() => validatePcPlan({ steps: [{ ...fill, text }] }, session, allowlist), /format characters/);
  }
});

test("preserves joiners and non-joiners in Hindi and Bengali text", () => {
  const text = "क्\u200Dष\nর্\u200Cয";
  const step = validatePcPlan({ steps: [{ ...fill, text }] }, session, allowlist).steps[0];
  assert.deepEqual(step, { ...fill, text });
});

test("rejects Hindi and Bengali targets for credentials and payments", () => {
  for (const target of ["नया पासवर्ड", "ओ\u200Bटीपी", "सत्यापन कोड", "पिन", "भुगतान राशि", "कार्ड नंबर",
    "নতুন পাসওয়ার্ড", "ও-টি-পি", "যাচাই কোড", "পিন", "পরিশোধের পরিমাণ", "কার্ড নম্বর"]) {
    assert.throws(() => validatePcPlan({ steps: [{ ...fill, target }] }, session, allowlist), /payment field/, target);
  }
  for (const target of ["दैनिक नोट", "পিনাকের নোট"]) {
    assert.doesNotThrow(() => validatePcPlan({ steps: [{ ...fill, target }] }, session, allowlist));
  }
});

test("rejects targets that look like passwords, one-time codes, or payment fields", () => {
  for (const target of ["New Password", "Pass_word", "ＰＡＳＳＷＯＲＤ", "bankPIN", "OTPInput", "one-time code",
    "verificationCode", "SMS code", "Authenticator code", "CreditCardNumber", "CVV", "Card expiry",
    "Expiration date", "Billing address", "Payment amount"]) {
    assert.throws(() => validatePcPlan({ steps: [{ ...fill, target }] }, session, allowlist),
      /password, one-time code, or payment field/, target);
  }
});

test("freezes the plan, array, and copied steps independently of the proposal", () => {
  const step = { ...fill };
  const proposal = { steps: [step] };
  const plan = validatePcPlan(proposal, session, allowlist, createdAt);
  assert.ok(Object.isFrozen(plan));
  assert.ok(Object.isFrozen(plan.steps));
  assert.ok(Object.isFrozen(plan.steps[0]));
  step.text = "Replaced";
  proposal.steps.pop();
  assert.deepEqual(plan.steps, [fill]);
});

test("binds each edit and step order to a fresh id and digest", () => {
  const original = validatePcPlan({ steps: [fill, open] }, session, allowlist, createdAt);
  for (const steps of [
    [{ ...fill, app: "writer" }, open],
    [{ ...fill, target: "Another note" }, open],
    [{ ...fill, text: "Hello " }, open],
    [{ ...fill, expectedVisible: "The note is visible." }, open],
    [fill, { ...open, kind: "focus_app" }],
    [open, fill],
    [fill],
  ]) {
    const edited = validatePcPlan({ steps }, session, allowlist, createdAt);
    assert.notEqual(edited.id, original.id);
    assert.notEqual(edited.digest, original.digest);
    const { digest, ...payload } = edited;
    assert.equal(digestPermissionInput(payload), digest);
    assert.notEqual(digestPermissionInput({ ...payload, id: original.id }), original.digest);
  }
});

test("expires at exactly two minutes on a fake clock", (context) => {
  context.mock.timers.enable({ apis: ["Date"], now: createdAt });
  const plan = validatePcPlan({ steps: [open] }, session, allowlist);
  context.mock.timers.tick(119_999);
  assert.doesNotThrow(() => assertPcPlanCurrent(plan, session));
  context.mock.timers.tick(1);
  assert.throws(() => assertPcPlanCurrent(plan, session), /expired/);
});

test("rejects another session while a plan is current", () => {
  const plan = validatePcPlan({ steps: [open] }, session, allowlist, createdAt);
  assert.throws(() => assertPcPlanCurrent(plan, "other-session", createdAt), /different owner session/);
  assert.throws(() => validatePcPlan({ steps: [open] }, "", allowlist, createdAt), /requires an owner session/);
});

test("previews the entire accepted text with original whitespace and newlines", () => {
  const text = `  ${"x".repeat(1_993)}\r\n界  `;
  assert.equal(text.length, 2_000);
  const plan = validatePcPlan({ steps: [open, focus, { ...fill, text }] }, session, allowlist, createdAt);
  assert.deepEqual(pcPlanPreviewLines(plan), [
    `Plan ${plan.id}`, `Created ${plan.createdAt}`, `Expires ${plan.expiresAt}`,
    "1. Open app (notes)", `Target: ${open.target}`, `Expected: ${open.expectedVisible}`,
    "2. Bring app to the front (notes)", `Target: ${focus.target}`, `Expected: ${focus.expectedVisible}`,
    "3. Fill one empty text field (notes)", `Target: ${fill.target}`, `Expected: ${fill.expectedVisible}`,
    "Exact text:", text,
  ]);
});

test("accepts only the six bounded browser step shapes and binds their host, label and text to the preview", () => {
  const host = "music.example.com";
  const steps = [
    { kind: "browser_open", url: `https://${host}/` },
    { kind: "browser_snapshot", host },
    { kind: "browser_click", host, ref: "@e1", label: "Play" },
    { kind: "browser_type", host, ref: "@e2", label: "Search", text: "A song" },
    { kind: "browser_press", host, key: "Escape" },
    { kind: "browser_scroll", host, direction: "down", pixels: 300 },
  ];
  const plan = validatePcPlan({ steps }, session, allowlist);
  assert.deepEqual(plan.steps, steps);
  assert.deepEqual(pcPlanPreviewLines(plan).slice(3), [
    "1. Open in Bakshi's browser", `https://${host}/`, `2. Snapshot browser (${host})`,
    `3. Click browser (${host})`, "Label: Play", "Ref: @e1", `4. Type in browser (${host})`,
    "Label: Search", "Ref: @e2", "Exact text:", "A song", `5. Press Escape (${host})`, `6. Scroll down 300 pixels (${host})`,
  ]);
  for (const step of [
    { ...steps[0], url: "http://music.example.com" },
    { ...steps[1], host: "https://music.example.com/secret" },
    { ...steps[2], ref: "button.submit" },
    { ...steps[2], label: "" },
    { ...steps[2], command: "eval" },
    { ...steps[3], text: "--session" },
    { ...steps[3], text: "hello\n" },
    { ...steps[4], key: "Enter" },
    { ...steps[4], key: "Control+v" },
    { ...steps[5], pixels: 2_001 },
    { ...steps[5], direction: "left" },
  ]) assert.throws(() => validatePcPlan({ steps: [step] }, session, allowlist));
});
