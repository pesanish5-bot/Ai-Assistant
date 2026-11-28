import assert from "node:assert/strict";
import test from "node:test";
import type { AllowlistedApp, ComputerAllowlist } from "../core/integrations/allowlist.ts";
import {
  createUiActionShare,
  parseUiActOutput,
  parseUiFindOutput,
  uiActScript,
  uiFindScript,
  type UiTarget,
} from "../core/integrations/uiAction.ts";

const app: AllowlistedApp = { id: "notepad", label: "Notepad", path: "C:\\Windows\\notepad.exe", processName: "notepad" };
const allowlist = { apps: [app], projects: [], androidPackages: [] } as unknown as ComputerAllowlist;
const target: UiTarget = { runtimeId: "42.7.3", role: "Button", name: "Bold", hwnd: "1234" };
const INPUT_SYNTHESIS = /SendKeys|mouse_event|keybd_event|SendInput|SetCursorPos|Invoke-Expression|EncodedCommand/i;

test("the find script is read-only, bounded and never matches password or disabled controls", () => {
  const script = uiFindScript("notepad", "Bold", "click");
  assert.ok(script.includes("Get-Process -Name 'notepad'"));
  assert.ok(uiFindScript("notepad", "it's $(x)", "click").includes("'it''s $(x)'"), "target is single-quoted");
  assert.match(script, /IsPasswordProperty/);
  assert.match(script, /IsEnabledProperty/);
  assert.match(script, /IsOffscreenProperty/);
  assert.match(script, /GetRuntimeId/);
  assert.match(script, /\$maxElements = 2000/);
  assert.doesNotMatch(script, /InvokePattern|TogglePattern|SetValue|\.Select\(\)|Expand\(\)/, "finding never acts");
  assert.doesNotMatch(script, INPUT_SYNTHESIS);
  assert.match(uiFindScript("notepad", "Search", "type"), /'Edit', 'Document', 'ComboBox'/);
});

test("the act script re-finds the same element by runtime id and checks it did not change", () => {
  const click = uiActScript("notepad", target, "click", "");
  assert.match(click, /RuntimeIdProperty/);
  assert.match(click, /FromHandle\(\[IntPtr\]1234\)/);
  assert.ok(click.includes("@(42, 7, 3)"));
  assert.match(click, /ProcessName -ne 'notepad'/, "the window must still belong to the allowlisted app");
  assert.match(click, /\$name -ne 'Bold' -or \$role -ne 'Button'/);
  assert.match(click, /InvokePattern/);
  assert.doesNotMatch(click, INPUT_SYNTHESIS);
  const type = uiActScript("notepad", { ...target, role: "Edit", name: "Find" }, "type", "it's \"x\"");
  assert.match(type, /ValuePattern/);
  assert.match(type, /not_empty/, "never overwrites existing text");
  assert.match(type, /IsReadOnly/);
  assert.ok(type.includes("'it''s \"x\"'"));
  assert.throws(() => uiActScript("notepad", { ...target, runtimeId: "1.2;rm" }, "click", ""), /target/i);
  assert.throws(() => uiActScript("notepad", { ...target, hwnd: "12 34" }, "click", ""), /target/i);
});

test("find output: one exact match wins; ambiguity and misses are explained", () => {
  const out = (exact: unknown[], partial: unknown[] = []) => JSON.stringify({ window: "1234", exact, partial });
  assert.deepEqual(parseUiFindOutput(out([{ runtimeId: "42.7.3", role: "Button", name: "Bold" }]), app, "Bold"), target);
  assert.deepEqual(parseUiFindOutput(out([], [{ runtimeId: "42.7.3", role: "Button", name: "Bold (Ctrl+B)" }]), app, "Bold"), { ...target, name: "Bold (Ctrl+B)" });
  assert.throws(() => parseUiFindOutput(out([{ runtimeId: "1.1", role: "Button", name: "Bold" }, { runtimeId: "1.2", role: "Button", name: "Bold" }]), app, "Bold"), /2 controls named "Bold" in Notepad/);
  assert.throws(() => parseUiFindOutput(out([], [{ runtimeId: "1.1", role: "Button", name: "Save" }, { runtimeId: "1.2", role: "Button", name: "Save as" }]), app, "Sav"), /Could not find "Sav" in Notepad\. Similar: Save, Save as/);
  assert.throws(() => parseUiFindOutput(out([]), app, "Run"), /Could not find "Run" in Notepad\./);
  assert.throws(() => parseUiFindOutput(JSON.stringify({ error: "no_window" }), app, "Run"), /Notepad has no open window/);
  for (const bad of ["nope", out([{ runtimeId: "1;2", role: "Button", name: "x" }]), out([{ runtimeId: "1.2", role: "Bad Role", name: "x" }]), JSON.stringify({ window: "x", exact: [], partial: [] })]) {
    assert.throws(() => parseUiFindOutput(bad, app, "x"), /Could not (read|find)/);
  }
});

test("act output reports what happened, and refusals are explained", () => {
  assert.deepEqual(parseUiActOutput(JSON.stringify({ done: "invoked", verified: false }), app), { done: "invoked", verified: false });
  assert.deepEqual(parseUiActOutput(JSON.stringify({ done: "typed", verified: true }), app), { done: "typed", verified: true });
  const reasons: Record<string, RegExp> = {
    gone: /no longer there/, changed: /changed since you approved/, not_empty: /already has text/, read_only: /cannot be typed into/,
    password: /password/, disabled: /disabled/, not_clickable: /cannot be clicked/, no_window: /no open window/,
  };
  for (const [error, expected] of Object.entries(reasons)) assert.throws(() => parseUiActOutput(JSON.stringify({ error }), app), expected, error);
  assert.throws(() => parseUiActOutput("garbage", app), /Could not complete the action in Notepad/);
});

test("click receipts verify only observed Toggle, SelectionItem and ExpandCollapse effects", () => {
  const script = uiActScript("notepad", target, "click", "");
  assert.match(script, /\$verified = \$false\nif .*?InvokePattern.*?\$pattern\.Invoke\(\); \$done = 'invoked' \}/);
  assert.match(script, /TogglePattern.*?try \{ \$before = \$pattern\.Current\.ToggleState \} catch \{ \}.*?\$pattern\.Toggle\(\); \$done = 'toggled'.*?try \{ \$after = \$pattern\.Current\.ToggleState; \$verified = \(\$null -ne \$before -and \$null -ne \$after -and \$before -ne \$after\) \} catch \{ \}/);
  assert.match(script, /SelectionItemPattern.*?\$pattern\.Select\(\); \$done = 'selected'.*?try \{ \$verified = \(\$pattern\.Current\.IsSelected -eq \$true\) \} catch \{ \}/);
  assert.match(script, /ExpandCollapsePattern.*?\$before = \$pattern\.Current\.ExpandCollapseState.*?\$pattern\.Collapse\(\).*?\$pattern\.Expand\(\).*?try \{ \$after = \$pattern\.Current\.ExpandCollapseState; \$verified = \(\$null -ne \$before -and \$null -ne \$after -and \$before -ne \$after\) \} catch \{ \}/);
  for (const done of ["toggled", "selected", "expanded", "collapsed"] as const) {
    for (const verified of [true, false]) {
      assert.deepEqual(parseUiActOutput(JSON.stringify({ done, verified }), app), { done, verified });
    }
  }
  assert.deepEqual(parseUiActOutput('{"done":"invoked","verified":true}', app), { done: "invoked", verified: false });
  assert.throws(() => parseUiActOutput('{"done":"toggled","verified":"true"}', app), /Could not complete/);
});

test("prepare finds locally; approval acts once on exactly that element", async () => {
  let now = 1_000_000;
  const acted: Array<{ target: UiTarget; action: string; text: string }> = [];
  const share = createUiActionShare({
    loadAllowlist: async () => allowlist,
    find: async (_app, name) => ({ ...target, name }),
    act: async (_app, found, action, text) => { acted.push({ target: found, action, text }); return { done: "invoked", verified: false }; },
    now: () => now,
  });
  const prepared = await share.prepare("s", { appId: "notepad", action: "click", target: "Bold", text: "" });
  assert.deepEqual({ ...prepared.preview, capturedAt: "-" }, { kind: "ui_action", app: "Notepad", action: "click", role: "Button", name: "Bold", text: "", capturedAt: "-" });
  assert.deepEqual(acted, [], "nothing happens before approval");
  assert.equal(share.tool.risk, "consequential_write");
  const input = { actionId: prepared.actionId, appId: "notepad" };
  assert.equal(typeof share.tool.permissionScope === "function" ? share.tool.permissionScope(input) : share.tool.permissionScope, "computer:ui:click:notepad");
  assert.equal(share.tool.approvalSummary?.(input), 'Click the button "Bold" in Notepad, once.');
  const result = await share.tool.execute(input, {} as never);
  assert.deepEqual(result, { appId: "notepad", action: "click", element: 'button "Bold"', done: "invoked", verified: false });
  assert.equal(acted.length, 1);
  await assert.rejects(share.tool.execute(input, {} as never), /expired or was already used/);

  const typed = await share.prepare("s", { appId: "notepad", action: "type", target: "Find", text: "hello" });
  assert.equal(share.tool.approvalSummary?.({ actionId: typed.actionId, appId: "notepad" }), 'Type "hello" into the button "Find" in Notepad, once.');
  now += 2 * 60_000 + 1;
  await assert.rejects(share.tool.execute({ actionId: typed.actionId, appId: "notepad" }, {} as never), /expired/);
  assert.equal(acted.length, 1);
  await assert.rejects(share.prepare("s", { appId: "chrome", action: "click", target: "x", text: "" }), /allowlist/i);
});
