# Claude collaboration checkpoint — 2026-11-21

## Session and ownership

The user authorized using their existing Claude subscription for Bakshi work and
manually approved workspace trust. Claude Code's local workspace is
`F:\ultron\Ai-Assistant`; its session is **BAKSHI checkout code review**, with
**Opus 5.5 Medium** selected. No plugin, account connection or API key was created.
Claude's existing Auto permission setting was not changed: the read-only task is
an instruction boundary, not an OS-enforced sandbox.

Claude was asked for a bounded source/test review, excluding credentials, private
data and logs, with no edits, command execution, installation or publication.
Its response reports read/search operations only. It made no implementation
changes. Source code intentionally reviewed through that account is not an
assertion that no project data leaves the device.

Codex remains the sole implementation owner. Before another assistant edits,
stop overlapping edits and re-read Git status plus the latest handoff. Both
accounts keep their own usage limits. This is not an automatic fallback service;
Codex cannot keep controlling Claude after its own execution is stopped by a cap.

## Findings and independent triage

1. **Wake pause released by a status event — reproduced and fixed.**
   `ActivationDispatcher` marked every mailbox event as received, including a
   rejection/status message. If an error message precedes an already queued wake,
   the host resumed background capture before dispatching that wake. The focused
   regression uses the real mailbox/dispatcher and a fake capture agent: it failed
   before the fix and passed afterward. Only recognized activation messages now
   set the flag that lets the host release the activation pause.
   Files: `voice/background_agent.py`, `voice/tests/test_background_runtime.py`.
   This proves the ordering bug, not a measured physical-device failure rate.

2. **Shutdown ownership — next reproduction task.** Claude identified that host
   cleanup closes the capture source and resets the detector before joining the
   audio thread, although normal ownership belongs to the capture thread. Source
   inspection confirms that ordering. Add a deterministic blocking-read regression
   and establish safe stop/join behavior before changing cleanup. Actual PortAudio
   hang/crash consequences have not been demonstrated on the user's hardware.

3. **STOP versus reminder dismissal — behavior/UX follow-up.** Current documented
   behavior retries interrupted reminders after at least 60 seconds. That can be
   surprising, but STOP currently cancels playback rather than the schedule.
   Decide and test explicit dismissed/cancelled delivery semantics; do not report
   interrupted audio as successfully played merely to suppress retries. This was
   not changed in this slice.

Claude also noted a possible stale hotkey status if an unexpected callback throws.
It did not establish that the configured callbacks actually throw. Treat as an
unverified hardening lead, not a reproduced outage.

## Actual verification

- `npm test`: 150 Node tests, 213 Python tests, launcher lifecycle checks passed
  before the change.
- `npm run typecheck`: passed.
- Focused Python queue-order regression: failed before, passed after.
- `npm run test:voice`: 214 Python tests passed after the fix.
- `git diff --check`: passed (line-ending warnings are not test failures).
- No production build rerun for this Python-only change; no live microphone,
  speaker or HUD test performed in this slice. No service restart or public push.

The next live run needs a controlled host restart before testing the fixed code.
Preserve Voice/Quiet settings and do not silently turn the microphone on.
Existing unrelated Cursor/user modifications remain untouched.

Local checkpoint: `4e2bb65` (`fix: keep wake microphone paused across status
events`) includes only the background-agent fix and its regression test. The
review notes, handoff and other existing modifications remain local/uncommitted.
