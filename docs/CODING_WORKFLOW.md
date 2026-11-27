# Approved code patching (opt-in tool foundation)

This adds `dev.patch.propose`, `dev.patch.apply` and `dev.patch.undo` to the
existing ToolRegistry. It is not unrestricted file editing, a shell, or an
automatic “fix my app” feature. No tool is enabled by default.

## Enable after review

Privately set `ULTRON_ENABLE_PATCH_TOOLS=1` in `.env.local` and restart the
reviewed build. Other values, including `true`, do not enable it. Add the test
repository to `projects[]` in the existing computer allowlist. Configure a
private `ULTRON_DATA_DIR` **outside** the repository; an in-repo `.ultron`
folder is refused for patch backups. Do not move existing data automatically.

Start with a disposable approved test repository, not the running Ultron copy.
No settings, real projects, data or release files were changed during development.

## Workflow

1. A trusted caller invokes `dev.patch.propose` through ToolRegistry:

   ```json
   {"project":"sample","file":"core/example.ts","edits":[{"before":"const value = 1;","after":"const value = 2;"}]}
   ```

   The read permission applies to that approved project. Review the returned
   unified diff, with three context lines, its changed-line count (additions +
   removals), proposal ID and original SHA-256. Proposing writes no files.
   Proposals are immutable, memory-only, expire after 15 minutes and are capped
   at 20. They do not survive an application restart.
2. After reviewing the exact diff, invoke `dev.patch.apply` with only
   `{"proposalId":"the-returned-id"}`. The existing trusted Windows approval
   path shows the project/file, proposal ID and exact old/new SHA-256 values.
   Its short single-line summary fits the existing native prompt; the full
   diff is returned by propose, **not rendered inside that dialog**. Do not
   approve if your caller has not shown the full diff.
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
   Undo works after restart using the saved record.

Apply and undo declare `consequential_write`. A spoken “yes”, even with speaker
verification, cannot approve them. Never expose a tool's `.execute()` method
directly to HTTP/model callers; ToolRegistry/PermissionService is the approval
boundary. Repository/diff text is marked untrusted and cannot grant permission.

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
concurrent Ultron instances on the same project. Running approved tests executes
project code as your account; review unfamiliar code before granting that action.
Atomic replacement does not promise preservation of custom Windows ACLs or
alternate metadata; use ordinary test-source files and review that limitation
before enabling it on specially protected folders.

## Verification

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

## Suggested follow-ups

- The current conversation brain uses an explicit tool-schema/binding catalog.
  Merely registering these tools does not expose them to chat/voice. A separate
  scoped integration must offer patch schemas, show the exact diff, preserve
  proposal identity across confirmation and bind execution to ToolRegistry.
  This task intentionally changes neither `core/brain.ts` nor the HUD.
- Add a safe HUD diff viewer and deliberate voice phrasing. Keep consequential
  approval in the trusted native channel, not a browser-only or voice-only yes.
- Run the live flow on a disposable allowlisted project: show diff, approve,
  apply, run the real named tests, inspect actual output, approve undo. Then
  test deliberate later edits and an OS-supported junction/symlink refusal.
- Review backup retention, stronger OS protection/integrity for private undo
  storage, and crash/power-loss recovery before broader release. File digests
  detect stale/corrupt content, not an attacker who controls the data directory.
- Perform the normal complete typecheck/build after branch review with the
  existing dependency environment. No release, live configuration or unrelated
  architecture changes belong to this opt-in foundation task.
