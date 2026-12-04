import assert from "node:assert/strict";
import test from "node:test";
import type { AllowlistedApp } from "../core/integrations/allowlist.ts";
import {
  formatWindowText,
  parseWindowTextOutput,
  readWindowText,
  windowTextScript,
  WINDOW_TEXT_NOTICE,
} from "../core/integrations/windowText.ts";

const app: AllowlistedApp = { id: "vscode", label: "Visual Studio Code", path: "C:\\Code\\Code.exe", processName: "Code" };
const good = JSON.stringify({
  title: "index.ts - Bakshi - Visual Studio Code",
  elements: [
    { role: "TitleBar", text: "index.ts - Bakshi" },
    { role: "Text", text: "Error: Cannot find module 'x'\u0007" },
    { role: "Button", text: "Run" },
  ],
  truncated: false,
});

test("the script is read-only, bounded, quotes the process name and skips password fields", () => {
  const script = windowTextScript("Code");
  assert.ok(script.includes("Get-Process -Name 'Code'"));
  assert.ok(windowTextScript("a'b$(x)").includes("'a''b$(x)'"), "single-quoted with quotes doubled");
  assert.match(script, /UIAutomationClient/);
  assert.match(script, /ControlViewWalker/);
  assert.match(script, /IsPasswordProperty/);
  assert.match(script, /\$maxElements = 400/);
  assert.match(script, /\$maxDepth = 12/);
  assert.match(script, /\$maxChars = 8000/);
  assert.match(script, /IsOffscreenProperty/);
  assert.doesNotMatch(script, /InvokePattern|SetFocus|SendKeys|mouse_event|keybd_event|Invoke-Expression|EncodedCommand|SelectionItemPattern|TogglePattern/i);
});

test("parser keeps only the expected shape, cleans text and enforces caps", () => {
  const snapshot = parseWindowTextOutput(good, app);
  assert.equal(snapshot.appId, "vscode");
  assert.equal(snapshot.windowTitle, "index.ts - Bakshi - Visual Studio Code");
  assert.equal(snapshot.elements[1].text, "Error: Cannot find module 'x'", "control characters stripped");
  assert.equal(snapshot.truncated, false);

  const many = JSON.stringify({ title: "t", truncated: false, elements: Array.from({ length: 450 }, (_, i) => ({ role: "Text", text: `line ${i} ` + "x".repeat(600) })) });
  const capped = parseWindowTextOutput(many, app);
  assert.ok(capped.elements.length <= 400);
  assert.ok(capped.elements.every((element) => element.text.length <= 500));
  assert.ok(capped.characters <= 8000);
  assert.equal(capped.truncated, true);

  for (const bad of [
    "not json",
    JSON.stringify({ title: "t", elements: [], truncated: false, extra: 1 }),
    JSON.stringify({ title: 5, elements: [], truncated: false }),
    JSON.stringify({ title: "t", elements: [{ role: "Bad Role!", text: "x" }], truncated: false }),
    JSON.stringify({ title: "t", elements: [{ role: "Text", text: 7 }], truncated: false }),
    JSON.stringify({ title: "t", elements: "nope", truncated: false }),
    "x".repeat(2 * 1024 * 1024),
  ]) {
    assert.throws(() => parseWindowTextOutput(bad, app), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, "Could not read Visual Studio Code's window text.");
      return true;
    });
  }
  assert.throws(() => parseWindowTextOutput(JSON.stringify({ error: "no_window" }), app), /Visual Studio Code has no open window\./);
});

test("reader runs the script with a timeout and maps failures to friendly errors", async () => {
  const calls: Array<{ file: string; args: string[]; options?: object }> = [];
  const snapshot = await readWindowText(app, async (file, args, options) => {
    calls.push({ file, args, options });
    return { stdout: good, stderr: "" };
  });
  assert.equal(snapshot.elements.length, 3);
  assert.equal(calls[0].file, "powershell.exe");
  assert.ok(calls[0].args.includes("-NonInteractive") && calls[0].args.includes("-NoProfile"));
  assert.equal((calls[0].options as { timeout?: number }).timeout, 12_000);
  await assert.rejects(readWindowText(app, async () => { throw Object.assign(new Error("killed"), { killed: true }); }), /Could not read Visual Studio Code's window text/);
});

test("format gives the exact text a preview shows and approval would send", () => {
  const snapshot = parseWindowTextOutput(good, app);
  assert.equal(formatWindowText(snapshot), [
    "Visual Studio Code — index.ts - Bakshi - Visual Studio Code",
    "TitleBar: index.ts - Bakshi",
    "Text: Error: Cannot find module 'x'",
    "Button: Run",
  ].join("\n"));
  assert.match(formatWindowText({ ...snapshot, truncated: true }), /\n\(truncated\)$/);
  assert.match(WINDOW_TEXT_NOTICE, /^UNTRUSTED_WINDOW_TEXT:/);
});
