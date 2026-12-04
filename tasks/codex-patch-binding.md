# Codex task: let the brain use the patch tools, and show the diff in the HUD approval

Paste everything below the line into Codex. Start Codex in
`F:\ultron\codex-patch-binding`, not in the main folder.

---

You are working on BAKSHI (Next.js 16 + TypeScript on Node 24, Python voice
host). Your patch workflow (`core/integrations/patches.ts`,
`dev.patch.propose/apply/undo`, opt-in `BAKSHI_ENABLE_PATCH_TOOLS=1`) was
reviewed and merged — Claude only had to fix one Next `ProcessEnv` typing issue
(`NODE_ENV` is required there; type env objects as `Record<string, string |
undefined>` and cast at the call). Your docs correctly noted the tools are not
yet offered to the model and the approval shows only digests. This task closes
both gaps. Claude works on other files in the main checkout and reviews after.

## Where you work

- ONLY `F:\ultron\codex-patch-binding`, branch `codex/patch-binding` (already
  created). Never touch `F:\ultron\Ai-Assistant`, `F:\ultron\Ultron-Release` or
  write to `F:\ultron\data`. git: `git -c
  safe.directory=F:/ultron/codex-patch-binding ...`; no branch switching,
  rebase, stash, reset, merge or push; never delete the worktree.
- No installs or downloads. No node_modules here (exFAT): run tests with
  `node --test`; Claude runs `tsc`. Remember the ProcessEnv lesson above.

## Files you may change

- `core/brain.ts` — add brain bindings (see 1). Nothing unrelated.
- `core/permissions.ts` — only if needed to carry a bounded read-only preview
  on a confirmation challenge (see 2). Do not weaken any rule.
- `core/runtime.ts` — only to pass the enable flag / preview through.
- `app/api/bakshi/route.ts` and `app/api/conversation/route.ts` — only to
  include the preview in the existing `confirmation` object.
- `components/AssistantConsole.tsx` — only the approval card: render the
  preview with the new component. Keep every existing behaviour.
- new `components/hud/DiffView.tsx` and `components/hud/DiffView.module.css`
  (do NOT edit `components/hud/Hud.module.css`; Claude edits it).
- new/extended tests in `tests/` (new files preferred).
- `docs/CODING_WORKFLOW.md` (update).

## 1. Brain bindings (only when `BAKSHI_ENABLE_PATCH_TOOLS=1`)

Read how `BINDINGS` in `core/brain.ts` offer tools (`offered(message)`,
`schema(catalog)`, mapping to registry tool names). Add three bindings:
`propose_code_change` → `dev.patch.propose`, `apply_code_change` →
`dev.patch.apply`, `undo_code_change` → `dev.patch.undo`. Offer them only when
the patch tools are enabled AND the message is plausibly about changing code
(e.g. fix/change/edit/patch/refactor/rename + code/file/function/test/bug, or
an explicit apply/undo of a proposal id) — never for ordinary chat. Project
ids come from the allowlist catalog like `project_status`. The model must
propose first; apply takes only a `proposalId` it received; it can never
supply file contents to apply. Results stay marked untrusted.

## 2. Show the exact diff before approval

`dev.patch.apply` is `consequential_write`: the owner approves in the trusted
Windows dialog, and the HUD approval card currently shows only a text
description. Make the HUD card show the exact proposal diff:
- carry a bounded, read-only `preview` (the proposal's diff, ≤ 12,000 chars,
  plus project/file and changed-line count) with the pending confirmation,
  produced by the server from the stored proposal — never from model text;
- `DiffView` renders it as monospaced text with `+`/`-` lines coloured, a
  scrollable box (max-height ~16 lines), file name header, no HTML injection
  (render text nodes only; no `dangerouslySetInnerHTML`), accessible (a
  labelled region, readable by screen readers), works in the Ember look
  (amber/warm-dark; use colours from the existing CSS variables);
- the card states plainly "Approve in the Windows dialog after checking this
  diff"; nothing in the card can approve a consequential write by itself.

## Tests (write first, see them fail, then implement)

- bindings: offered only with the flag and a code-change message; absent for
  "what time is it", absent with the flag off; schemas list allowlisted
  project ids; apply/undo schemas accept only the id.
- a full propose → confirmation_required flow (temporary git repo + fake
  allowlist like `tests/patch-tools.test.ts`) returns a confirmation whose
  preview equals the proposal diff and is bounded; a model-supplied "diff" can
  never replace it.
- DiffView: a pure function that turns a diff into typed lines (header, hunk,
  add, remove, context) is unit-tested; escaping is guaranteed by rendering
  text only.
Run `node --test tests/*.test.ts` and report counts honestly.

## When you finish

Commit on `codex/patch-binding` with clear messages ending in a
`Co-Authored-By:` line for Codex. Do not push. Final message: commits, files,
test results, and what you were unsure about. If the instructions conflict
with the code, stop and explain. Never weaken an existing safeguard or test.
