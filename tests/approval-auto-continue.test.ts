import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { WRITE_RESOLVED_EVENT } from "../lib/hudEvents.ts";
import { brainFailureMessage } from "../core/brainFailure.ts";

const read = (file: string) => readFile(new URL(`../${file}`, import.meta.url), "utf8");

// Live 2026-11-28: after "Yes" in the Windows dialog the owner still had to press
// "Continue after approving"; pressing it first consumed the approval unsigned.
test("the HUD bridge forwards only the dialog outcome for a challenge id", async () => {
  const bridge = await read("components/NativeInteractionBridge.tsx");
  assert.equal(WRITE_RESOLVED_EVENT, "bakshi:write-resolved");
  assert.match(bridge, /case "permission\.write_resolved":/);
  assert.match(bridge, /new CustomEvent\(WRITE_RESOLVED_EVENT, \{\s*detail: \{ challengeId: event\.payload\.challenge_id, approved: event\.payload\.approved === true \}/);
});

test("a missing or expired approval gets a clear message, not a generic failure", async () => {
  const runtime = await read("core/runtime.ts");
  assert.equal((runtime.match(/error instanceof PermissionConfirmationError \? "approval_missing"/g) ?? []).length, 2, "text and stream replies");
  assert.match(brainFailureMessage("approval_missing", "gemini", ""), /did not send or change anything.*not answered with Yes/);
});

test("the console continues on Yes and cancels on No, only for its own pending write", async () => {
  const consoleSource = await read("components/AssistantConsole.tsx");
  assert.match(consoleSource, /window\.addEventListener\(WRITE_RESOLVED_EVENT/);
  assert.match(consoleSource, /current\.id !== detail\.challengeId \|\| current\.risk === "read"/, "read approvals and other challenges are ignored");
  assert.match(consoleSource, /handledApprovals\.current\.has\(detail\.challengeId\)/, "each challenge is acted on once");
  assert.match(consoleSource, /if \(detail\.approved\) void runRef\.current\(current\.message, current\.id\);\s*else void clearRef\.current\(true\);/);
  assert.match(consoleSource, /Share this screenshot\?/);
  assert.match(consoleSource, /Bakshi continues by itself/);
});
