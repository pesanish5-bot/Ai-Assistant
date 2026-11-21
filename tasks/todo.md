# Next-session checklist: Windows v1

All items are planned, not completed by creating this document. Keep existing
implementation and unrelated Cursor changes. See plan.md for release scope.

## 1. Verify and preserve baseline

- [ ] Inspect Git state, review overlapping work and preserve a local checkpoint
      without credentials or generated artifacts. No public push.
- [ ] Run Node, Python, launcher checks, type checking and production build; record
      actual commands/results and any blocked checks.

Dependencies: none. Likely artifacts: existing handoff and verification notes.
Scope: small reporting/checkpoint task; no architectural change.

## 2. Controlled live voice gate

- [ ] Run ten scripted turns; isolate wake activation from Alt+Space, include a
      follow-up, local time and a short reminder.
- [ ] Exercise Quiet On/Off and STOP/Esc; record wrong transcripts, stuck states,
      missing speech and actual stage timings. Do not save private audio by default.
- [ ] Inspect the correct hardware state and logged failure stages before choosing
      a fix. Keep historical and newly measured performance separate.

Dependencies: 1. Likely artifacts: docs/PTT_REMINDERS.md and existing voice metrics.
Verification: user microphone/speaker report plus diagnostic timings; no model call
or mock can substitute for audible playback verification.

## 3. One focused reliability fix

- [ ] Select one reproducible highest-impact failure from task 2.
- [ ] Add a failing regression, make a targeted fix and rerun relevant/full checks.
- [ ] Repeat the failed live scenario; retain a working checkpoint and summarize.

Dependencies: 2. Likely modules conditional on evidence: voice/run_background.py,
voice/background_runtime.py, voice/local_conversation_audio.py or corresponding
voice tests. Choose at most one subsystem; do not edit all listed files by default.

## Checkpoint: core loop

- [ ] Baseline checks are green or blockers explicitly recorded.
- [ ] Live loop, cancellation and quiet controls have evidence, not just code.
- [ ] If the gate fails, fix it; do not silently call it complete to begin task 4.

## 4. Stretch: one approved browser read workflow

- [ ] Specify one public-page reading task, dedicated profile, allowed destinations,
      timeout/cancellation and expected evidence. Reuse existing tool permissions.
- [ ] Add a focused integration test before implementation; implement only that
      bounded read action, not a general browser agent or account-writing feature.
- [ ] Verify observed page/result and rejection of unsafe destinations or injected
      instructions; no unapproved writes.

Dependencies: checkpoint. Likely new module core/integrations/browser.ts and
tests/browser-tools.test.ts, plus existing core/runtime.ts and core/brain.ts
only if connecting the action. Scope: medium; continue next session if needed.

## 5. Session handoff

- [ ] Save actual test/live results, changed files and exact next task for Cursor.
- [ ] Review diff and credentials exclusions; preserve only reviewed changes in a
      local checkpoint. Do not publish without authorization.

Dependencies: 3, and 4 if attempted. Likely artifacts: existing CURSOR_HANDOFF.md,
docs/PTT_REMINDERS.md. No new features during handoff.
