import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import type { UiActionPermissionPreview } from "../permissions.ts";
import type { ToolDefinition } from "../tools.ts";
import { resolveAllowlistedApp, type AllowlistedApp, type ComputerAllowlist } from "./allowlist.ts";
import { powershellSingleQuoted } from "./computerActions.ts";
import { warmPowerShellRunner } from "./windowsHelper.ts";

/**
 * Computer use, step 3: ONE approved click or typed text in an allowlisted
 * app, through Windows UI Automation patterns (Invoke / Toggle / Select /
 * ExpandCollapse / Value). No synthesized mouse or keyboard input. The element
 * is found first (read-only) and shown to the owner; after a trusted approval
 * the same element is found again by its runtime id and checked unchanged.
 * Never password or disabled controls; typing only into an empty field.
 */

export type UiActionKind = "click" | "type";
export interface UiTarget { runtimeId: string; role: string; name: string; hwnd: string }
export interface UiActOutcome { done: "invoked" | "toggled" | "selected" | "expanded" | "collapsed" | "typed"; verified: boolean }

type Runner = (file: string, args: string[], options?: object) => Promise<{ stdout: string; stderr: string }>;

const runFile = promisify(execFile);
const RUNTIME_ID = /^-?\d{1,10}(?:\.-?\d{1,10}){0,15}$/;
const HWND = /^\d{1,20}$/;
const ROLE = /^[A-Za-z]{1,24}$/;
const MAX_NAME = 120;
const MAX_OUTPUT = 512 * 1024;
const CLICK_ROLES = ["Button", "MenuItem", "Hyperlink", "TabItem", "ListItem", "CheckBox", "RadioButton", "TreeItem", "SplitButton", "MenuBar"];
const TYPE_ROLES = ["Edit", "Document", "ComboBox"];
const ACTION_LIFETIME_MS = 2 * 60_000;
const MAX_ACTIONS = 4;
const ACTION_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

/** One-shot fallback; normal use goes through the shared warm helper. */
export async function oneShotRunner(file: string, args: string[], options?: object) {
  const result = await runFile(file, args, { encoding: "utf8", ...(options ?? {}) } as never);
  return { stdout: String(result.stdout), stderr: String(result.stderr) };
}

function powershell(script: string, run: Runner, timeout: number) {
  return run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], {
    windowsHide: true, timeout, maxBuffer: MAX_OUTPUT,
  });
}

const PREAMBLE = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes",
  "$P = [System.Windows.Automation.AutomationElement]",
];

/** Read-only: lists controls of the right kind whose name matches the target. */
export function uiFindScript(processName: string, target: string, action: UiActionKind, foregroundEmptyOnly = false): string {
  const roles = (action === "click" ? CLICK_ROLES : TYPE_ROLES).map((role) => `'${role}'`).join(", ");
  return [
    ...PREAMBLE,
    "Add-Type -Namespace BakshiAct -Name Native -MemberDefinition '[DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow(); [DllImport(\"user32.dll\")] public static extern bool IsWindowVisible(IntPtr hwnd);'",
    "$maxElements = 2000; $maxDepth = 15; $deadline = (Get-Date).AddSeconds(8)",
    `$want = (${powershellSingleQuoted(target)}).Trim().ToLowerInvariant()`,
    `$roles = @(${roles})`,
    // Only visible windows: hidden helper windows of the same process are never targets.
    `$procs = @(Get-Process -Name ${powershellSingleQuoted(processName)} -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and [BakshiAct.Native]::IsWindowVisible($_.MainWindowHandle) })`,
    "if (-not $procs.Count) { Write-Output '{\"error\":\"no_window\"}'; exit 0 }",
    "$fg = [BakshiAct.Native]::GetForegroundWindow()",
    "$pick = $procs | Where-Object { $_.MainWindowHandle -eq $fg } | Select-Object -First 1",
    foregroundEmptyOnly
      ? "if (-not $pick) { Write-Output '{\"error\":\"no_window\"}'; exit 0 }"
      : "if (-not $pick) { $pick = $procs[0] }",
    "$root = $P::FromHandle($pick.MainWindowHandle)",
    "$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker",
    "$queue = New-Object System.Collections.Queue; $queue.Enqueue(@($root, 0)); $seen = 0",
    "$exact = New-Object System.Collections.ArrayList; $partial = New-Object System.Collections.ArrayList",
    "while ($queue.Count -gt 0 -and $seen -lt $maxElements -and (Get-Date) -lt $deadline) {",
    "  $item = $queue.Dequeue(); $el = $item[0]; $depth = $item[1]; $seen++",
    "  try {",
    "    $password = $el.GetCurrentPropertyValue($P::IsPasswordProperty)",
    "    $role = ($el.Current.ControlType.ProgrammaticName -replace '^ControlType\\.', '')",
    "    if (-not $password -and $roles -contains $role -and $el.GetCurrentPropertyValue($P::IsEnabledProperty) -and -not $el.GetCurrentPropertyValue($P::IsOffscreenProperty)) {",
    "      $name = ([string]$el.Current.Name -replace '\\s+', ' ').Trim()",
    "      $low = $name.ToLowerInvariant()",
    "      $entry = @{ runtimeId = ($el.GetRuntimeId() -join '.'); role = $role; name = $name }",
    ...(foregroundEmptyOnly ? [
      "      if ($low -eq $want) {",
      "        $value = $null; $entry.eligible = $false",
      "        try {",
      "          $entry.eligible = $el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value) -and -not $value.Current.IsReadOnly -and ([string]$value.Current.Value -ceq '')",
      "        } catch { }",
      "      }",
    ] : []),
    "      if ($low -eq $want) { [void]$exact.Add($entry) } elseif ($want.Length -ge 2 -and $low.Contains($want) -and $partial.Count -lt 8) { [void]$partial.Add($entry) }",
    "    }",
    "    if ($depth -lt $maxDepth -and -not $password) {",
    "      $child = $walker.GetFirstChild($el)",
    "      while ($child -ne $null) { $queue.Enqueue(@($child, ($depth + 1))); $child = $walker.GetNextSibling($child) }",
    "    }",
    "  } catch { }",
    "}",
    ...(foregroundEmptyOnly ? [
      "if ($exact.Count -ne 1 -or -not $exact[0].eligible -or $queue.Count -gt 0) { Write-Output '{\"error\":\"unsafe_target\"}'; exit 0 }",
    ] : []),
    "Write-Output (ConvertTo-Json @{ window = [string][int64]$pick.MainWindowHandle; exact = @($exact); partial = @($partial) } -Depth 4 -Compress)",
  ].join("\n");
}

/** Re-finds the element by runtime id in the same window, checks it, then performs one pattern action. */
export function uiActScript(processName: string, target: UiTarget, action: UiActionKind, text: string, foregroundOnly = false): string {
  if (!RUNTIME_ID.test(target.runtimeId) || !HWND.test(target.hwnd) || !ROLE.test(target.role)) {
    throw new Error("Invalid UI target.");
  }
  const ids = target.runtimeId.split(".").join(", ");
  const perform = action === "click"
    ? [
      "$pattern = $null",
      "$verified = $false",
      // One line: an `elseif` starting a new line is a parse error in some hosts.
      "if ($el.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { $pattern.Invoke(); $done = 'invoked' }"
        // Readbacks are best effort: they must not retry an action or turn a
        // completed action into an execution error if its provider disappears.
        + " elseif ($el.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$pattern)) {"
        + " $before = $null; try { $before = $pattern.Current.ToggleState } catch { }"
        + " $pattern.Toggle(); $done = 'toggled';"
        + " try { $after = $pattern.Current.ToggleState; $verified = ($null -ne $before -and $null -ne $after -and $before -ne $after) } catch { } }"
        + " elseif ($el.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)) {"
        + " $pattern.Select(); $done = 'selected';"
        + " try { $verified = ($pattern.Current.IsSelected -eq $true) } catch { } }"
        + " elseif ($el.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$pattern)) {"
        + " $before = $pattern.Current.ExpandCollapseState;"
        + " if ($before -eq 'Expanded') { $pattern.Collapse(); $done = 'collapsed' } else { $pattern.Expand(); $done = 'expanded' }"
        + " try { $after = $pattern.Current.ExpandCollapseState; $verified = ($null -ne $before -and $null -ne $after -and $before -ne $after) } catch { } }"
        + " else { Write-Output '{\"error\":\"not_clickable\"}'; exit 0 }",
    ]
    : [
      "$pattern = $null",
      "if (-not $el.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) { Write-Output '{\"error\":\"read_only\"}'; exit 0 }",
      "if ($pattern.Current.IsReadOnly) { Write-Output '{\"error\":\"read_only\"}'; exit 0 }",
      "if ([string]$pattern.Current.Value) { Write-Output '{\"error\":\"not_empty\"}'; exit 0 }",
      `$text = ${powershellSingleQuoted(text)}`,
      ...(foregroundOnly ? [
        "if ([BakshiAct.Native]::GetForegroundWindow() -ne [IntPtr]" + target.hwnd + " -or $el.GetCurrentPropertyValue($P::IsOffscreenProperty)) { Write-Output '{\"error\":\"no_window\"}'; exit 0 }",
      ] : []),
      "$pattern.SetValue($text); $done = 'typed'",
      "$verified = ([string]$pattern.Current.Value) -ceq $text",
    ];
  return [
    ...PREAMBLE,
    ...(foregroundOnly ? [
      "Add-Type -Namespace BakshiAct -Name Native -MemberDefinition '[DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow();'",
    ] : []),
    "try { $root = $P::FromHandle([IntPtr]" + target.hwnd + ") } catch { Write-Output '{\"error\":\"no_window\"}'; exit 0 }",
    "$owner = Get-Process -Id $root.Current.ProcessId -ErrorAction SilentlyContinue",
    `if (-not $owner -or $owner.ProcessName -ne ${powershellSingleQuoted(processName)}) { Write-Output '{"error":"no_window"}'; exit 0 }`,
    `$cond = New-Object System.Windows.Automation.PropertyCondition($P::RuntimeIdProperty, [int[]]@(${ids}))`,
    "$el = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)",
    "if (-not $el) { Write-Output '{\"error\":\"gone\"}'; exit 0 }",
    "$name = ([string]$el.Current.Name -replace '\\s+', ' ').Trim()",
    "$role = ($el.Current.ControlType.ProgrammaticName -replace '^ControlType\\.', '')",
    `if ($name -ne ${powershellSingleQuoted(target.name)} -or $role -ne ${powershellSingleQuoted(target.role)}) { Write-Output '{"error":"changed"}'; exit 0 }`,
    "if ($el.GetCurrentPropertyValue($P::IsPasswordProperty)) { Write-Output '{\"error\":\"password\"}'; exit 0 }",
    "if (-not $el.GetCurrentPropertyValue($P::IsEnabledProperty)) { Write-Output '{\"error\":\"disabled\"}'; exit 0 }",
    ...perform,
    "Write-Output (ConvertTo-Json @{ done = $done; verified = [bool]$verified } -Compress)",
  ].join("\n");
}

function cleanName(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
}

function parseJson(stdout: string): Record<string, unknown> | null {
  if (typeof stdout !== "string" || stdout.length > MAX_OUTPUT) return null;
  try {
    const value: unknown = JSON.parse(stdout.trim());
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function entries(value: unknown): Array<{ runtimeId: string; role: string; name: string }> | null {
  if (!Array.isArray(value)) return null;
  const out: Array<{ runtimeId: string; role: string; name: string }> = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") return null;
    const item = raw as Record<string, unknown>;
    if (typeof item.runtimeId !== "string" || !RUNTIME_ID.test(item.runtimeId)
      || typeof item.role !== "string" || !ROLE.test(item.role) || typeof item.name !== "string") return null;
    out.push({ runtimeId: item.runtimeId, role: item.role, name: cleanName(item.name) });
  }
  return out;
}

export function parseUiFindOutput(stdout: string, app: AllowlistedApp, target: string): UiTarget {
  const fail = () => new Error(`Could not read ${app.label}'s controls.`);
  const record = parseJson(stdout);
  if (!record) throw fail();
  if (record.error === "no_window") throw new Error(`${app.label} has no open window.`);
  const exact = entries(record.exact);
  const partial = entries(record.partial);
  if (!exact || !partial || typeof record.window !== "string" || !HWND.test(record.window)) throw fail();
  const shown = cleanName(target).slice(0, 80);
  if (exact.length > 1) throw new Error(`There are ${exact.length} controls named "${shown}" in ${app.label}; say which one.`);
  const match = exact[0] ?? (partial.length === 1 ? partial[0] : undefined);
  if (!match) {
    const similar = partial.map((item) => item.name).filter(Boolean).slice(0, 8);
    throw new Error(`Could not find "${shown}" in ${app.label}.${similar.length ? ` Similar: ${similar.join(", ")}` : ""}`);
  }
  return { ...match, hwnd: record.window };
}

const ACT_ERRORS: Record<string, string> = {
  gone: "is no longer there",
  changed: "changed since you approved it",
  not_empty: "already has text, and Bakshi will not overwrite it",
  read_only: "cannot be typed into",
  password: "is a password field",
  disabled: "is disabled",
  not_clickable: "cannot be clicked",
};

export function parseUiActOutput(stdout: string, app: AllowlistedApp): UiActOutcome {
  const record = parseJson(stdout);
  if (record && typeof record.error === "string") {
    if (record.error === "no_window") throw new Error(`${app.label} has no open window.`);
    const reason = ACT_ERRORS[record.error];
    if (reason) throw new Error(`Nothing was done: that control in ${app.label} ${reason}.`);
  }
  const done = record?.done;
  if (record && typeof done === "string" && ["invoked", "toggled", "selected", "expanded", "collapsed", "typed"].includes(done)
    && typeof record.verified === "boolean") {
    return { done: done as UiActOutcome["done"], verified: done !== "invoked" && record.verified };
  }
  throw new Error(`Could not complete the action in ${app.label}.`);
}

export async function findUiTarget(
  app: AllowlistedApp, target: string, action: UiActionKind, run: Runner = warmPowerShellRunner, foregroundEmptyOnly = false,
): Promise<UiTarget> {
  let stdout: string;
  try {
    ({ stdout } = await powershell(uiFindScript(app.processName, target, action, foregroundEmptyOnly), run, 12_000));
  } catch {
    throw new Error(`Could not read ${app.label}'s controls.`);
  }
  return parseUiFindOutput(stdout, app, target);
}

export async function performUiAction(
  app: AllowlistedApp, target: UiTarget, action: UiActionKind, text: string, run: Runner = warmPowerShellRunner, foregroundOnly = false,
): Promise<UiActOutcome> {
  let stdout: string;
  try {
    ({ stdout } = await powershell(uiActScript(app.processName, target, action, text, foregroundOnly), run, 10_000));
  } catch {
    throw new Error(`Could not complete the action in ${app.label}.`);
  }
  return parseUiActOutput(stdout, app);
}

export interface UiActionRequest { appId: string; action: UiActionKind; target: string; text: string }
export interface UiActionResult { appId: string; action: UiActionKind; element: string; done: UiActOutcome["done"]; verified: boolean }

interface StoredAction {
  sessionId: string;
  app: AllowlistedApp;
  action: UiActionKind;
  target: UiTarget;
  text: string;
  expiresAt: number;
}

export interface UiActionShare {
  /** Find the element locally (read-only); nothing is clicked or typed yet. */
  prepare(sessionId: string, request: UiActionRequest): Promise<{ actionId: string; preview: UiActionPermissionPreview }>;
  discard(actionId: string): void;
  tool: ToolDefinition<{ actionId: string; appId: string }, UiActionResult>;
}

function describe(target: UiTarget): string {
  return `${target.role.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()} "${target.name}"`;
}

export function createUiActionShare(options: {
  loadAllowlist: () => Promise<ComputerAllowlist>;
  find?: (app: AllowlistedApp, target: string, action: UiActionKind) => Promise<UiTarget>;
  act?: (app: AllowlistedApp, target: UiTarget, action: UiActionKind, text: string) => Promise<UiActOutcome>;
  now?: () => number;
}): UiActionShare {
  const now = options.now ?? Date.now;
  const find = options.find ?? ((app, target, action) => findUiTarget(app, target, action));
  const act = options.act ?? ((app, target, action, text) => performUiAction(app, target, action, text));
  const actions = new Map<string, StoredAction>();
  const sweep = () => { for (const [id, stored] of actions) if (stored.expiresAt <= now()) actions.delete(id); };
  const lookup = (input: { actionId?: unknown } | undefined) =>
    typeof input?.actionId === "string" && ACTION_ID.test(input.actionId) ? actions.get(input.actionId) : undefined;
  return {
    async prepare(sessionId, request) {
      const app = resolveAllowlistedApp(await options.loadAllowlist(), request.appId);
      const target = await find(app, request.target, request.action);
      sweep();
      for (const [id, stored] of actions) if (stored.sessionId === sessionId) actions.delete(id);
      while (actions.size >= MAX_ACTIONS) actions.delete(actions.keys().next().value!);
      const actionId = randomUUID();
      const text = request.action === "type" ? request.text : "";
      actions.set(actionId, { sessionId, app, action: request.action, target, text, expiresAt: now() + ACTION_LIFETIME_MS });
      return {
        actionId,
        preview: Object.freeze({
          kind: "ui_action" as const, app: app.label, action: request.action, role: target.role, name: target.name, text,
          capturedAt: new Date(now()).toISOString(),
        }),
      };
    },
    discard(actionId) {
      actions.delete(actionId);
    },
    tool: {
      name: "computer.ui.act",
      description: "Perform ONE approved click or typed text on the exact control Bakshi found in an allowlisted app.",
      risk: "consequential_write",
      permissionScope: (input) => {
        const stored = lookup(input);
        return stored ? `computer:ui:${stored.action}:${stored.app.id}` : "computer:ui:unknown";
      },
      approvalSummary: (input) => {
        const stored = lookup(input);
        if (!stored) return "An expired Bakshi action (nothing will happen).";
        return stored.action === "click"
          ? `Click the ${describe(stored.target)} in ${stored.app.label}, once.`
          : `Type "${stored.text.slice(0, 200)}" into the ${describe(stored.target)} in ${stored.app.label}, once.`;
      },
      timeoutMs: 20_000,
      async execute(input) {
        sweep();
        const stored = lookup(input);
        if (typeof input?.actionId === "string") actions.delete(input.actionId); // single use
        if (!stored || stored.app.id !== input.appId) throw new Error("This action expired or was already used. Ask again.");
        const outcome = await act(stored.app, stored.target, stored.action, stored.text);
        return { appId: stored.app.id, action: stored.action, element: describe(stored.target), ...outcome };
      },
    },
  };
}
