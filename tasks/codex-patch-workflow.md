# Codex task: approved code-patch workflow (propose → approve → apply → undo → test)

Paste everything below the line into Codex. Start Codex in
`F:\ultron\codex-patch-workflow`, not in the main folder.

---

You are working on ULTRON, a local Windows voice assistant (Next.js 16 +
TypeScript on Node 24, Python 3.12 voice host). Your last two tasks (setup +
doctor, tester kit) were reviewed and merged — the tester kit needed no fixes.
This task builds the release plan's "one approved patch/test workflow": Ultron
may propose a small code change, the owner sees the exact diff, it is applied
only after a trusted approval, it can be undone, and the project's approved
tests can then be run. Claude Code is working on the voice pipeline in the
main checkout at the same time and will review your branch afterwards.

## Where you work

- ONLY the worktree `F:\ultron\codex-patch-workflow`, branch
  `codex/patch-workflow` (already created). Never touch `F:\ultron\Ai-Assistant`,
  `F:\ultron\Ultron-Release`, or write to `F:\ultron\data`.
- git: `git -c safe.directory=F:/ultron/codex-patch-workflow ...`. No branch
  switching, rebase, stash, reset, merge or push. Never delete the worktree.
- No installs or downloads. The worktree has no `node_modules` (exFAT drive),
  so run Node tests with `node --test` (they import only relative `.ts` files
  and Node built-ins); Claude runs `tsc` during review. Write type-clean code.

## Read first

`scripts/review-patch.mjs` (existing operator-only one-line patch preview —
reuse its safety rules and ideas: tracked regular files only, UTF-8, size
limit, linked-path refusal, git safe.directory, file digest re-check against
stale previews, exact reversibility), `core/integrations/developer.ts`
(`dev.project.status`, `dev.project.run`, process runner, redaction),
`core/integrations/allowlist.ts`, `config/computer-allowlist.example.json`,
`core/tools.ts`, `core/permissions.ts` (risk levels; `consequential_write`
requires the trusted Windows confirmation and can never be approved by
voice), `core/runtime.ts` (tool registration), `tests/` style for these.

## Files you may change

- new `core/integrations/patches.ts`
- new `tests/patch-tools.test.ts`
- new `docs/CODING_WORKFLOW.md`
- `core/runtime.ts`: ONLY to register the new tools, behind an opt-in setting
  `ULTRON_ENABLE_PATCH_TOOLS=1` (default off). Read it the way runtime reads
  other settings. Do not change anything else in runtime.ts.
- `core/config.ts` only if needed to read that one setting.

Not `voice/`, `app/`, `components/`, `scripts/`, `package.json`, existing tests,
or `review-patch.mjs` itself. Suggestions for other files go under
"Suggested follow-ups" in the doc.

## The tools

All operate only on a project from the computer allowlist (`projects[]`, by id).

1. `dev.patch.propose` — risk `read`.
   Input `{ project, file, edits: [{ before, after }] }`, at most 8 edits in one
   file. Each `before` must match exactly once in the current file (whole lines,
   ≤ 40 lines each, printable text). `after` may be empty (delete lines).
   Eligible files: tracked, regular (no symlink/junction), UTF-8, ≤ 256 KB,
   under `app/ components/ core/ lib/ voice/ tests/ interaction/` with
   extension `.ts .tsx .py .css .md`. Never `package*.json`, `.env*`, lockfiles,
   `scripts/`, `config/`, `electron/`, dotfiles, or anything git-ignored.
   Result: a proposal id, a unified diff (with 3 lines of context), changed line
   count, and the file's current SHA-256. Proposals are kept in memory for
   15 minutes, at most 20.
2. `dev.patch.apply` — risk `consequential_write` (so the owner must approve
   in the trusted Windows dialog; voice can never approve it).
   Input `{ proposalId }`. Re-read the file and refuse if its digest changed
   since the proposal ("stale"). Write atomically (temp file in the same
   folder, then rename), preserve the file's existing line endings and
   encoding, and save an undo record: the original bytes plus metadata under
   `<data dir>/patches/<proposalId>/` (data dir from config, never the repo).
   Result: applied, new digest, undo id.
3. `dev.patch.undo` — risk `consequential_write`.
   Input `{ undoId }`. Restore the original bytes only if the file still has
   exactly the post-apply digest; otherwise refuse and explain (someone edited
   it since). Atomic write. Mark the record as undone; a second undo refuses.

Testing after a patch reuses the existing `dev.project.run` with the
allowlisted command — do not add a new way to run commands.

Never: create, delete or rename files; touch anything outside the project
root; follow links; run git commands that change state (status/ls-files/
rev-parse reads only); include file contents outside the diff in results;
log file contents. Tool outputs are data for the model, marked like the
other tools.

## Tests (write first, see them fail, then implement)

`tests/patch-tools.test.ts`, using temporary git repositories created in the
test (init, add, commit with `-c user.name/-c user.email`) and a fake allowlist:
- propose → apply → file changed, digest returned, undo record in a temp data
  dir; undo → original bytes exactly (also for CRLF files);
- `before` that matches 0 or 2+ times is refused; more than 8 edits refused;
- ineligible files refused: untracked, ignored, `package.json`, `.env.local`,
  `scripts/x.ps1`, a path with `..`, an absolute path, a junction/symlink
  (skip that case if the OS refuses to create one), a binary/non-UTF-8 file,
  a file over 256 KB;
- stale proposal: file edited between propose and apply → refused, untouched;
- undo after a later manual edit → refused, file untouched; double undo refused;
- expired proposal (inject a clock) refused;
- the tools' declared risks are `read`, `consequential_write`,
  `consequential_write`, and with a real `PermissionService` an apply without
  a trusted confirmation throws the permission-required error and changes
  nothing;
- runtime registers the tools only when `ULTRON_ENABLE_PATCH_TOOLS=1`.

Run: `node --test tests/patch-tools.test.ts` and the full
`node --test tests/*.test.ts`. Report the counts honestly (some existing tests
may need `node_modules`; list any that fail only for that reason).

## `docs/CODING_WORKFLOW.md`

Short: what the workflow allows and refuses, how to enable it, the approval
flow (propose → diff shown → Windows approval → apply → run tests → undo if
needed), where undo records live, and "Suggested follow-ups" (e.g. HUD diff
view, voice phrasing).

## When you finish

Commit on `codex/patch-workflow` with clear messages ending in a
`Co-Authored-By:` line for Codex. Do not push. Final message: commits, files,
test results, and what you were unsure about. If these instructions conflict
with the code, stop and explain. Never weaken an existing safeguard or test.
