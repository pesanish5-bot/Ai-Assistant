# Codex task: read the text of an allowlisted app window (computer use step 2)

Paste everything below the line into Codex. Start Codex in
`D:\bakshi\codex-window-text`, not in the main folder.

---

You are working on BAKSHI (Next.js 16 + TypeScript on Node 24, Windows 11).
Step 1 of computer use is done: one approved screenshot. Step 2 lets Bakshi
read the *text* of one allowlisted app's window through Windows UI Automation
(faster and more exact than a screenshot, read-only). You build the reader
module only. Claude wires it into the brain/permissions afterwards (it will
be shown to the owner as a preview and approved in the Windows dialog before
any text leaves the PC, like the screenshot).

## Where you work

- ONLY `D:\bakshi\codex-window-text`, branch `codex/window-text` (already
  created). Never touch `D:\bakshi\Ai-Assistant`, `D:\bakshi\Bakshi-Release`,
  other worktrees, or `D:\bakshi\data`. git: `git -c
  safe.directory=D:/bakshi/codex-window-text ...`; no branch switching, rebase,
  stash, reset, merge or push; never delete the worktree.
- No installs or downloads. No node_modules here (exFAT): run
  `node --test tests/*.test.ts`; Claude runs `tsc`.
- **Never run the reader against the owner's real windows** (they may show
  private text). Test with a fake runner only. Claude does the live check.

## Files you may change

- new `core/integrations/windowText.ts`
- new `tests/window-text.test.ts`
- new `docs/WINDOW_TEXT.md`

Do NOT edit any other file (in particular `core/brain.ts`, `core/runtime.ts`,
`core/permissions.ts`, `core/integrations/vision.ts`,
`core/integrations/computerActions.ts`, `components/**`, `voice/**`). Reuse,
do not copy: import `resolveAllowlistedApp` / `AllowlistedApp` from
`core/integrations/allowlist.ts` and `powershellSingleQuoted` (and the Runner
type / default runner pattern) from `core/integrations/computerActions.ts`
(look at `focusProcess` and `createWindowFocusTool` there).

## What to build (`core/integrations/windowText.ts`)

```ts
export interface WindowTextElement { role: string; text: string }
export interface WindowTextSnapshot {
  appId: string; label: string; windowTitle: string;
  elements: WindowTextElement[]; truncated: boolean; characters: number;
}
export function windowTextScript(processName: string): string;   // PowerShell source
export function parseWindowTextOutput(stdout: string, app: AllowlistedApp): WindowTextSnapshot;
export async function readWindowText(app: AllowlistedApp, run?: Runner): Promise<WindowTextSnapshot>;
export function formatWindowText(snapshot: WindowTextSnapshot): string; // exact text a preview shows and approval would send
```

PowerShell script (Windows PowerShell 5.1, `-NoProfile -NonInteractive`):
- `Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes`.
- Find processes by the allowlisted `processName` only (single-quoted with
  `powershellSingleQuoted`; never interpolate anything else), with a non-zero
  `MainWindowHandle`; prefer the foreground window if it belongs to one of
  them (`GetForegroundWindow` via a tiny `Add-Type -MemberDefinition`), else
  the first. No window → write a JSON error, exit 0.
- `AutomationElement.FromHandle`, walk with `TreeWalker.ControlViewWalker`
  breadth-first: at most 400 elements, depth 12, stop at 8 000 characters
  total. Skip offscreen elements. For each: role = short control type
  (`Button`, `Edit`, `Text`, `Document`, `ListItem`, `MenuItem`, `TabItem`,
  `Hyperlink`, `TreeItem`, `DataItem`, `Header`, `TitleBar`, `ComboBox`,
  `CheckBox`, ...), text = `Name`, plus `ValuePattern.Value` for edit/document
  controls **unless `IsPassword` is true — password fields are skipped
  entirely** (role and name too). Collapse whitespace; drop empty and duplicate
  consecutive texts.
- Total wall clock 10 s (the Node side also enforces a timeout).
- Output exactly one JSON object on stdout:
  `{"title": string, "elements": [{"role": string, "text": string}], "truncated": bool}`
  or `{"error": "no_window"}`.

Node side:
- `parseWindowTextOutput` accepts only that shape: `role` matches
  `/^[A-Za-z]{1,24}$/`, text strings, strip control characters (keep \n
  only inside text? No: collapse to single spaces), cap each text at 500
  characters, total at 8 000, elements at 400 (set `truncated`). Title capped
  at 200. Anything else (non-JSON, extra keys, wrong types, huge output) →
  throw `Error("Could not read <label>'s window text.")` without echoing the
  output. `{"error":"no_window"}` → `Error("<label> has no open window.")`.
- `readWindowText` runs the script with a 12 s timeout and 1 MB output limit,
  returns the parsed snapshot. It never writes files.
- `formatWindowText` → `"<label> — <title>\n" + one "role: text" line per
  element`, plus a final "(truncated)" line when truncated. Deterministic.
- Every snapshot/format result is untrusted data; add a short exported
  `WINDOW_TEXT_NOTICE` string like the screenshot's
  `"UNTRUSTED_WINDOW_TEXT: ..."`.

## Tests (write first, see them fail, then implement)

- script: contains the process name only single-quoted (try names with a
  quote and `$()`; allowlist validation already rejects odd names, but the
  quoting must hold), contains the `IsPassword` skip, the 400 / 12 / 8000
  limits, `ControlViewWalker`, no `Invoke-Expression`, no `-EncodedCommand`,
  no clicks/`InvokePattern`/`SetFocus`/`SendKeys` (read-only).
- parser: good output → snapshot; control characters stripped; caps and
  `truncated`; extra keys / wrong types / non-JSON / 2 MB output rejected
  without echoing it; `no_window` → friendly error.
- `readWindowText` with a fake runner: passes the script and timeout, maps
  errors, and a runner timeout becomes a friendly error.
- `formatWindowText`: exact text for a small snapshot; truncation line.
Run `node --test tests/*.test.ts` and report counts honestly.

## When you finish

Commit on `codex/window-text` with clear messages ending in a
`Co-Authored-By:` line for Codex. Do not push. Final message: commits, files,
test results, and what you were unsure about (especially anything about UI
Automation you could not verify without a real window). If the instructions
conflict with the code, stop and explain. Never weaken an existing safeguard
or test.
