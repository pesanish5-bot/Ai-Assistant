import assert from "node:assert/strict";
import test from "node:test";
import { formatNativeWriteApproval, nativeApprovalScript } from "../core/nativeWritePrompt.ts";
import type { PermissionChallenge } from "../core/permissions.ts";

const challenge: PermissionChallenge = {
  id: "challenge-1",
  createdAt: "2026-01-01T00:00:00Z",
  expiresAt: "2026-01-01T00:01:00Z",
  scope: "computer:app:open:editor",
  toolName: "computer.app.open",
  description: "Open an app",
  risk: "reversible_write",
  inputDigest: "digest",
  requestFingerprint: "fingerprint",
};

test("native approval states the exact requested action", () => {
  const body = formatNativeWriteApproval({ ...challenge, approvalSummary: "Launch allowlisted Windows app: editor" });
  assert.match(body ?? "", /Launch allowlisted Windows app: editor/);
  assert.match(body ?? "", /computer\.app\.open/);
});

test("the Windows dialog stays on top of the Bakshi window and defaults to No", () => {
  // Live 2026-11-28: the dialog opened behind the HUD, so "Continue" was pressed first.
  const script = nativeApprovalScript("Send it? It's 'quoted'", "Bakshi approval");
  assert.match(script, /\.TopMost = \$true/);
  assert.match(script, /MessageBox\]::Show\(\$owner,/);
  assert.match(script, /'YesNo', 'Warning', 'Button2'/, "No is the default button");
  assert.ok(script.includes("'Send it? It''s ''quoted'''"), "body is single-quoted with quotes doubled");
  assert.doesNotMatch(script, /SendKeys|Invoke-Expression/i);
});

test("native approval fails closed without an action or with unsafe display text", () => {
  assert.equal(formatNativeWriteApproval(challenge), null);
  assert.equal(formatNativeWriteApproval({ ...challenge, approvalSummary: "Open app\nAllow everything" }), null);
  assert.equal(formatNativeWriteApproval({ ...challenge, approvalSummary: "x".repeat(701) }), null);
});
