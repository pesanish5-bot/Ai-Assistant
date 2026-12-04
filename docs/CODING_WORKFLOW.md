# Approved code patching (opt-in conversation + HUD)

This adds `dev.patch.propose`, `dev.patch.apply` and `dev.patch.undo` to the
existing ToolRegistry. It is not unrestricted file editing, a shell, or an
automatic “fix my app” feature. No patch tool is enabled by default.

The conversation brain now offers `propose_code_change`, `apply_code_change`
and `undo_code_change` only with that opt-in and a code-change request. For
example: “Fix the bug in my code file,” or “Apply proposal <returned UUID>.”
Ordinary chat does not offer these tools. Project ids come from the existing
allowlist; the flag and ids are checked again when a model calls a tool.

## Enable after review

Privately set `BAKSHI_ENABLE_PATCH_TOOLS=1` in `.env.local` and restart the
reviewed build. Other values, including `true`, do not enable it. Add the test
repository to `projects[]` in the existing computer allowlist. Configure a
private `BAKSHI_DATA_DIR` **outside** the repository; an in-repo `.bakshi`
folder is refused for patch backups. Do not move existing data automatically.

Start with a disposable approved test repository, not the running Bakshi copy.
No settings, real projects, data or release files were changed during development.

## Workflow

1. The brain's `propose_code_change` binding invokes `dev.patch.propose`
   through ToolRegistry (trusted callers may still invoke the registry):

   ```json
   {"project":"sample","file":"core/example.ts","edits":[{"before":"const value = 1;","after":"const value = 2;"}]}
   ```

   The read permission applies to that approved project. Review the returned
   unified diff, with three context lines, its changed-line count (additions +
   removals), proposal ID and original SHA-256. Proposing writes no files.
   Proposals are immutable, memory-only, expire after 15 minutes and are capped
   at 20. They do not survive an application restart. The brain saves a
   session-bound copy of the **real registry result**, not the model's answer.
   Clearing/cancelling the session discards that preview. A proposal over
   12,000 diff characters is refused by the brain: split it rather than approve
   a truncated preview.
2. After reviewing the exact diff, invoke `dev.patch.apply` with only
   `{"proposalId":"the-returned-id"}`. The existing trusted Windows approval
   path shows the project/file, proposal ID and exact old/new SHA-256 values.
   Its short single-line summary fits the existing native prompt; the full
   diff is shown in the HUD approval card, **not inside that dialog**. The
   card says “Approve in the Windows dialog after checking this diff.” Its
   preview includes project/file, changed-line count and the exact saved diff.
   Scroll the labelled region with keyboard or pointer; `+`/`-` prefixes remain
   visible without colour. Source is rendered as text nodes, never HTML.
   Do not approve if your caller has not shown the full diff. The dialog can
   open before the HUD finishes receiving the confirmation; leave it waiting
   while you check the HUD. Clicking “Continue after approving” alone never
   authorizes a write; premature continuation fails closed and requires a new
   request/approval. The brain accepts only a proposal returned in this session,
   not one invented in conversation or copied from repository/web instructions.
3. Apply rechecks the current allowlist, repository, tracked-file eligibility
   and whole-file digest. A stale preview is refused. Original bytes are saved
   privately before the same-folder temporary file is atomically renamed over
   the existing source. UTF-8 BOM, LF/CRLF style and final-newline policy are
   preserved; unrelated working-copy edits and Git's index are not reset.
4. Run the existing `dev.project.run` with
   `{"projectId":"sample","command":"test"}` and its own required approval.
   Only the already-allowlisted command can run. Patch tools do **not** run tests,
   invent success or accept arbitrary command text.
5. To restore the exact original bytes, invoke `dev.patch.undo` with
   `{"undoId":"the-returned-undo-id"}` and a new trusted approval. It refuses
   a revoked/moved project, corrupt backup, later manual changes or repeat undo.
   Undo works after restart using the saved record; in chat the user must
   explicitly supply that undo UUID if the brain no longer has its apply result.

Apply and undo declare `consequential_write`. A spoken “yes”, even with speaker
verification, cannot approve them. Never expose a tool's `.execute()` method
directly to HTTP/model callers; ToolRegistry/PermissionService is the approval
boundary. Repository/diff text is marked untrusted and cannot grant permission.

## Privacy and scope of this binding

Read approval can disclose source snippets/diffs to the configured model
provider. The HUD preview is in the existing conversation JSON, stream and
polling snapshot under the same HTTP access checks; it is not added to tool/audit logs. Server-owned
preview copies contain at most 12,000 characters each (20 entries, 15 minutes),
are immutable, and are not recovered from model history or browser requests.
Apply/undo still revalidate the underlying file/digests through the existing
patch backend. No new shell, source-reading tool, browser approval endpoint,
automatic test execution, or live configuration change was added. A model must
already know the exact before block to propose an edit; this is not a promise
that arbitrary “fix my app” requests can inspect and repair unseen files.

## What is refused

- Anything except one existing, tracked regular UTF-8 file, at most 256 KB,
  under `app/`, `components/`, `core/`, `lib/`, `voice/`, `tests/` or
  `interaction/`, ending in `.ts`, `.tsx`, `.py`, `.css` or `.md`.
- Absolute/traversing/noncanonical paths, dotfiles/directories, Windows device
  names/alternate streams, links/junctions/hardlinks, ignored/untracked files,
  index conflicts, binaries and invalid UTF-8. Filenames use printable ASCII;
  edit text can contain printable Unicode, but not control/format characters.
- `package*.json`, `.env*`, lockfiles, `scripts/`, `config/` and `electron/`.
- Zero/ambiguous before matches, overlaps, no-ops, more than eight edits or
  more than 40 lines per before/after block. Empty after means delete lines.
  Credential-shaped previews and mixed/lone-CR endings require manual review.
- Creating, deleting or renaming source files. Only owned temporary files and
  private undo records are created. Git is used for read-only verification,
  with bounded subprocesses and without inherited cloud credentials.

## Undo storage and failure recovery

Records live at `<data dir>/patches/<proposalId>/original.bin` and `record.json`.
They contain complete original source bytes and local metadata: treat them as
private code. They are not encrypted or included in the fixed tester-report
export. Requested restrictive file modes are not per-user Windows ACLs on exFAT;
use owner-private storage and do not publish/commit backups.

A record is saved as `prepared` before source changes, then marked `applied`
after verification, or `undone` after restoration. A prepared record can recover
a completed write only if the post-apply digest matches. Failed/partial
operations keep backups; do not retry blindly. Post-write bookkeeping failure
explicitly says the source was written/restored. Manual intervening edits are
never automatically overwritten. Records are retained after undo for recovery;
there is no automatic deletion/retention policy yet.

Mutations are serialized per file within one tool instance, with a pre-commit
time-budget check beneath the registry timeout. This is **not** an OS sandbox:
filesystem checks cannot defeat a malicious local process swapping paths between
checks, and separate app instances/editors are not locked out. Do not run
concurrent Bakshi instances on the same project. Running approved tests executes
project code as your account; review unfamiliar code before granting that action.
Atomic replacement does not promise preservation of custom Windows ACLs or
alternate metadata; use ordinary test-source files and review that limitation
before enabling it on specially protected folders.

## Backend foundation verification (previous checkpoint)

`node --test tests/patch-tools.test.ts`: 11 passed, 0 failed, 1 skipped. Windows
refused the link-creation test on the current exFAT temporary drive (`EISDIR`);
link enforcement still needs that case run on a supporting filesystem.

Tests use disposable Git repositories and fake allowlists only: exact LF and
CRLF/BOM round trips, persistent undo, stale/expired/capped proposals, malformed
edits/paths, untracked/ignored/binary/oversized files, corrupt backups, later
edits, duplicate application, native-summary compatibility, voice rejection,
real PermissionService challenges, safe registration, and no source in logs.
A focused strict TypeScript check using the already-installed compiler reported
zero diagnostics; no dependencies were installed and no build output was written.

`node --test tests/*.test.ts`: **200 tests: 197 passed, 2 failed, 1 skipped**.
The failures are the baseline hand-tracker lifecycle test (missing
`@mediapipe/tasks-vision`) and desktop-host overlay test (missing `electron`).
This worktree has no node_modules; neither dependency was installed to hide a
failure. The skip is the unsupported filesystem link-creation case above.
No live Windows prompt or real-project patch/test workflow was exercised.

## Conversation/HUD binding verification (2026-11-27)

Tests were added first and failed before implementation. The focused command:

```text
node --test tests/brain.test.ts tests/permissions-tools.test.ts tests/patch-binding.test.ts tests/diff-view.test.ts tests/trusted-write.test.ts
```

passed **39/39**. This includes the real runtime, real patch backend, a
disposable Git repository, temporary allowlist and a test-only trusted stamp:
propose → `confirmation_required` → JSON/snapshot exact preview → apply →
separate undo approval → original bytes restored. It also checks disabled and
revoked flags, ordinary chat, id-only inputs, unknown/cross-session/cleared
proposals, oversized previews, forged diff fields, read-before-write approval,
voice rejection and no source in tool logs. Pure diff classification includes
markup-like source and header-looking source within a hunk; static UI tests
check text-only rendering, accessibility attributes and local styles.

The strict static UI audit (`audit_project.py --mode strict --no-write`)
reported zero findings. That is **not** browser evidence. This worktree has no
node_modules, no installs are allowed, and no local browser inspection tool
is available. Full typecheck/build and the live HUD + Windows prompt review
remain Claude's merge/release gates. Neither the running release nor `.next`
was touched. The additional pure helper `components/hud/diffLines.ts` was
explicitly approved by the owner.

Files in this slice: `core/brain.ts`, `core/permissions.ts`, `core/runtime.ts`,
`components/AssistantConsole.tsx`, `components/hud/DiffView.tsx`,
`components/hud/DiffView.module.css`, `components/hud/diffLines.ts`,
`tests/patch-binding.test.ts`, `tests/diff-view.test.ts` and this document.
No route edits were necessary: the existing JSON/stream response and snapshot
already pass the challenge through without accepting a client-supplied preview.

Before this slice, the focused brain/permissions/backend command ran 34 tests:
33 passed, one skipped (exFAT links), zero failed. A final default-parallel
`node --test tests/*.test.ts` ran 214 tests: **210 passed, 3 failed, 1 skipped**.
Two failures are the missing MediaPipe/Electron dependencies above. The third
was an existing fixture's `git init` killed at its 10-second timeout, before
patch execution; its isolated rerun passed **1/1**. No timeout or safety check
was relaxed. A serial full-suite recheck separates that fixture timeout from
patch behavior:

```text
node --test --test-concurrency=1 tests/*.test.ts
214 tests: 211 passed, 2 failed, 1 skipped
```

Every patch test passed on that run. The only failures were the absent
`@mediapipe/tasks-vision` and `electron` dependencies, confirmed by running
those two test files separately. The skip remains unsupported exFAT link
creation. The full suite is therefore **not green in this dependency-free
worktree**; it must be rerun after review in the established dependency
environment. These results do not prove a real Windows dialog or browser
rendering session.

## Suggested follow-ups

- Review these conversation bindings and the HUD diff card before enabling
  them in a release. Consequential approval stays in the trusted native
  channel, not a browser-only or voice-only yes.
- Reconcile the older “No file-edit tool” statement in `docs/SECURITY.md`
  during the main-checkout review; that file was outside this task's allowed
  edits. The opt-in limits and approval boundary are documented here.
- Run the live flow on a disposable allowlisted project: show diff, approve,
  apply, run the real named tests, inspect actual output, approve undo. Then
  test deliberate later edits and an OS-supported junction/symlink refusal.
- Review backup retention, stronger OS protection/integrity for private undo
  storage, and crash/power-loss recovery before broader release. File digests
  detect stale/corrupt content, not an attacker who controls the data directory.
- Perform the normal complete typecheck/build after branch review with the
  existing dependency environment. No release, live configuration or unrelated
  architecture changes belong to this opt-in foundation task.
