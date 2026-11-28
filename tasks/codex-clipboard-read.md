# Codex task: read the clipboard with a preview and approval

Paste everything below the line into Codex. Start Codex in
`F:\ultron\codex-clipboard`, not in the main folder.

---

You are working on ULTRON (Next.js 16 + TypeScript on Node 24, Windows 11).
Computer use already has three approved tools that share one safe pattern in
`core/brain.ts` (`runPrepared`): prepare locally → show an exact preview on a
trusted approval challenge → act/send once after Yes in the Windows dialog.
Read these first: `core/integrations/windowText.ts` (`createWindowTextShare`),
`ConversationBrain.runWindowRead` / `runPrepared`, `core/permissions.ts`
(`WindowTextPermissionPreview`), `components/hud/WindowTextPreview.tsx`,
`tests/window-read-binding.test.ts`.

Build the same thing for the **clipboard**: "what's on my clipboard?",
"explain the text I copied", "summarise what I copied".

## Where you work

- ONLY `F:\ultron\codex-clipboard`, branch `codex/clipboard-read` (already
  created). Never touch `F:\ultron\Ai-Assistant`, `F:\ultron\Ultron-Release`,
  other worktrees or `F:\ultron\data`. git: `git -c
  safe.directory=F:/ultron/codex-clipboard ...`; no branch switching, rebase,
  stash, reset, merge or push; never delete the worktree.
- No installs or downloads. No node_modules here (exFAT): run
  `node --test tests/*.test.ts`; Claude runs `tsc`.
- **Never read the owner's real clipboard** in tests or by hand. Use fakes.

## Files you may change

- new `core/integrations/clipboard.ts`
- `core/permissions.ts` (add `ClipboardPermissionPreview` to `PermissionPreview`)
- `core/brain.ts` (a `read_clipboard` binding + `runClipboardRead` via `runPrepared`, an instruction sentence)
- `core/config.ts` (`clipboardReadEnabled`, `ULTRON_ENABLE_CLIPBOARD_READ=0` turns it off; on when the brain is not disabled)
- `core/runtime.ts` (register; catalog flag `clipboardRead`)
- new `components/hud/ClipboardPreview.tsx` + `components/hud/clipboardPreviewCheck.ts`
  (names must differ by more than letter case — Windows treats `X.tsx` and `x.ts` as one file)
- `components/AssistantConsole.tsx` (one gated branch + heading "Share your clipboard text?")
- new `tests/clipboard-read.test.ts`
- `docs/TOOLS.md` (one short section), `.env.example` (one commented line)

Do not edit `voice/**`, `lib/**`, `core/integrations/vision.ts` /
`windowText.ts` / `uiAction.ts` / `windowsHelper.ts` (Claude works on speed
there), and do not change the behaviour of the existing three tools.

## What to build

- Reader: `Get-Clipboard -Raw` (text only; if the clipboard holds no text,
  say so) through `warmPowerShellRunner` from
  `core/integrations/windowsHelper.ts` (inject a runner for tests). Strip NUL
  and control characters except `\n` and `\t`, normalise CRLF, cap at 8 000
  characters (`truncated`). Never log or echo the text anywhere but the
  preview and, after approval, the model.
- Do not read at all if the clipboard looks like a secret: 20+ character
  strings with no spaces that look like keys/tokens (e.g. `sk-…`, `AIza…`,
  `ghp_…`, JWT `xxx.yyy.zzz`), or text containing `password`/`passwd`/
  `secret`/`api_key`/`BEGIN PRIVATE KEY`. Return a refusal ("Your clipboard
  looks like a password or key, so Ultron did not read it.") — the preview
  must not show it either.
- `createClipboardShare({ read, now })` → `prepare(sessionId)` →
  `{ readId, preview: { kind: "clipboard_text", text, truncated, capturedAt } }`;
  tool `computer.clipboard.read`, risk `consequential_write`, scope
  `computer:clipboard:read`, approval summary "Send the text on your clipboard
  (N characters) to Ultron's cloud AI model. Check it in the Ultron window.",
  5 minutes, 4 max, single use; result `{ text, truncated, untrusted: true,
  notice: "UNTRUSTED_CLIPBOARD: …" }`.
- Brain: `needsClipboardRead` (the user's own words: clipboard / "I copied" /
  "what I copied"), `read_clipboard` with **no model arguments** (schema `{}`
  is not allowed by `functionTool`; use one fixed enum property like
  `{ source: { enum: ["clipboard"] } }` as `inspect_ultron_workspace` does),
  `runClipboardRead` through `runPrepared` (match `"clipboard"`).
- The existing unregistered `createClipboardReadTool` in `vision.ts` stays
  untouched and unregistered.

## Tests (write first, see them fail, then implement)

Mirror `tests/window-read-binding.test.ts`: offered only for the user's own
clipboard request; read once, previewed, sent only after Windows-dialog
approval, never remembered, replay refused; deny / voice / unapproved send
nothing; secrets are refused before any preview (several key shapes and
words), non-text clipboard handled, control characters stripped, 8 000 cap;
HUD check rejects bad previews and renders plain text (no
`dangerouslySetInnerHTML`); the console branch is gated on
`computer:clipboard:read` + `consequential_write`; config on/off.
Run `node --test tests/*.test.ts` and report counts honestly.

## When you finish

Commit on `codex/clipboard-read` with clear messages ending in a
`Co-Authored-By:` line for Codex. Do not push. Final message: commits, files,
test results, and what you were unsure about. If the instructions conflict
with the code, stop and explain. Never weaken an existing safeguard or test.
