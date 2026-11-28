# Codex tasks, batch 3 (five commits, in order)

Paste everything below the line into Codex. Start Codex in
`F:\ultron\codex-batch-3`, not in the main folder.

---

You are working on ULTRON (Next.js 16 + TypeScript on Node 24, Python 3.12
voice host, Windows 11). Your previous nine tasks are merged into
`production-pass`. Work ONLY in `F:\ultron\codex-batch-3` on branch
`codex/batch-3` (already created from the latest code). Same rules as before:
never touch `F:\ultron\Ai-Assistant`, `F:\ultron\Ultron-Release`, other
worktrees or `F:\ultron\data`; `git -c safe.directory=F:/ultron/codex-batch-3
...`; no branch switching, rebase, stash, reset, merge or push; no installs or
downloads; Node tests `node --test tests/*.test.ts`, Python
`F:\ultron\python-env\python.exe -m unittest discover -s voice/tests -t .`,
launcher `npm run test:launcher` is fine to run; Claude runs `tsc`. One
commit per task, tests first. If a task needs an owner decision or conflicts
with the code, skip it, say why, continue. Never weaken a safeguard, approval
rule or test. Claude is working meanwhile in `core/integrations/vision.ts`,
`lib/orbScene.ts` and `voice/local_conversation_audio.py` — do not edit those.

## Task 10 — say "Cancelled." when the owner clicks No

`voice/approval_follower.py` (`ApprovalFollower._run`): when the pending
challenge disappears and no new assistant answer arrives within the settle
time, the owner most likely clicked No (or it expired). Speak a short
"Okay, cancelled." once through the same `speak` path (with the same busy
retry, `_speak_when_free`), unless following was cancelled by a new request.
Make it configurable off (`ApprovalFollower(..., announce_cancel=True)`).
Also update the spoken approval prompt in `voice/adapters.py`
(`"Check it on screen, then click Yes in the Windows dialog."`) to name the
box the owner sees: `"Check it on screen, then click Yes in the white Windows
box."`. Tests for both.

## Task 11 — recurring reminders

Check `core/skills/reminderSkill.ts`, the reminder store and the voice
`ReminderPoller`. If repeating reminders are not supported, add the common
cases with strict parsing: "every day at 8 am …", "every weekday at …",
"every Monday at …", "every N minutes/hours …" (N bounded, minimum 5
minutes). After a repeating reminder fires, the next occurrence is scheduled
from the schedule (not from "now"), across DST correctly using the configured
timezone. Listing shows the repeat; deleting/cancelling one stops it.
One-off reminders behave exactly as today. Tests with a fixed clock.

## Task 12 — opt-in "start Ultron when I sign in"

New `scripts/install-autostart.ps1` / `npm run ultron:autostart` (and
`-Remove`): registers a per-user Scheduled Task "Ultron (per-user)" at logon
for the current user only, running the release copy's
`scripts/open-ultron.ps1` hidden — no admin, no service, no credential
provider, no changes for other users. It refuses unless the release copy
exists. `scripts/uninstall-ultron.ps1` also removes that task (and only that
exact task name with that exact action). The doctor reports whether it is
on. Fake-environment tests in the existing PowerShell test style; update
`docs/SETUP.md` and `docs/USER_GUIDE.md`. The task is never created by any
other script automatically.

## Task 13 — "What can I say?" in the HUD

A small help button in the HUD (next to Vault/Access) that opens a panel
with example phrases grouped by area (talk, reminders/timers, apps and
projects, screen, window text, click/type, clipboard, voice settings, stop
and quiet), each with one line on what is shown/approved. Static content
taken from `docs/USER_GUIDE.md` — no API calls, no new permissions. Keyboard
accessible (Esc closes, focus returns), works in the narrow mini HUD too or is
hidden there. Source-check tests in the existing HUD test style.

## Task 14 — let verified clicks skip the second model call

`core/brain.ts` `confirmedActionReply` only answers locally for clicks when
the result is `verified: true`, but `performUiAction` in
`core/integrations/uiAction.ts` always reports `verified: false` for clicks.
Where UI Automation can confirm the effect cheaply and honestly — Toggle
(state actually changed), SelectionItem (`IsSelected` true afterwards),
ExpandCollapse (state changed) — return `verified: true`; Invoke stays
`verified: false` (an invoked button's effect cannot be checked generally).
Add this to `uiActScript` and its parser with tests. Do not change what is
clicked or the approval flow.

## When you finish

Five commits on `codex/batch-3`, messages ending in a `Co-Authored-By:` line
for Codex. Do not push. Final message: commits, files, Node / Python /
launcher test counts (honest), anything skipped and why, and what you were
unsure about.
