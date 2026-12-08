# Codex tasks, batch 4 (four commits, in order)

Paste everything below the line into Codex. Start Codex in
`D:\bakshi\codex-batch-4`, not in the main folder.

---

You are working on BAKSHI (Next.js 16 + TypeScript on Node 24, Python 3.12
voice host, Windows 11). Batch 3 is merged. Work ONLY in
`D:\bakshi\codex-batch-4` on branch `codex/batch-4` (already created from the
latest code). Same rules as before: never touch `D:\bakshi\Ai-Assistant`,
`D:\bakshi\Bakshi-Release`, other worktrees or `D:\bakshi\data`;
`git -c safe.directory=D:/bakshi/codex-batch-4 ...`; no branch switching,
rebase, stash, reset, merge or push; no installs or downloads; Node tests
`node --test tests/*.test.ts`, Python
`D:\bakshi\python-env\python.exe -m unittest discover -s voice/tests -t .`,
`npm run test:launcher` for scripts; Claude runs `tsc` (note: in tests, cast
partial objects with `as unknown as T`, two of your last tests failed `tsc`
on that). One commit per task, tests first. Skip and explain any task that
needs an owner decision. Never weaken a safeguard, approval rule or test.
Claude is working meanwhile in `voice/speech_text.py`,
`voice/local_conversation_audio.py`, `lib/orbScene.ts` and
`core/skills/voiceSettingsSkill.ts` — do not edit those.

## Task 15 — Features panel in the HUD (no file editing for the owner)

Today the computer-use features and voice extras are switched off only by
`.env.local` lines (`BAKSHI_ENABLE_SCREEN_SHARE`, `BAKSHI_ENABLE_WINDOW_READ`,
`BAKSHI_ENABLE_UI_ACTIONS`, `BAKSHI_ENABLE_CLIPBOARD_READ`) plus a restart.
Add `<dataDir>/state/features.json` with on/off overrides for exactly those
four, read at **call time** (not only at startup) by the brain's catalog /
tool offering, so a change applies to the next request. Rules: the env var
`=0` still wins (an owner who disabled a feature in `.env.local` cannot have
it re-enabled from the HUD); the HUD can always turn a feature **off**;
turning one **on** from the HUD uses the same trust rule as voice tuning
(same-origin HUD, local event token or device token). `GET/POST
/api/features` (strict keys, no-store). A "Features" section in
`components/HudStatusPanels.tsx` with four toggles and a one-line description
each. Every use still needs its Windows-dialog approval — say so in the panel.
Tests: env wins, off always allowed, on needs trust, applies without restart,
HUD source checks.

## Task 16 — Test checklist in the HUD

A collapsible "Test checklist" in the HUD listing the owner's live checks,
each with ✓ / ✗ / reset and an optional short note (max 200 chars):
orb spins while speaking; "One moment." on a slow turn; "open Notepad";
"what does Notepad say?" + Yes (answer spoken); "click Bold in Notepad" + Yes;
one No (hears "Okay, cancelled."); "what's on my screen?" + Yes (answer
spoken); a new voice via Voice ‹ › and by saying "change your voice to Onyx";
"speak faster" / "normal speed"; a Hindi question; a repeating reminder;
"what's on my clipboard?" with something harmless. Stored in
`<dataDir>/state/test-checklist.json` (ids, status, note, time — the list
itself is static in code). `GET/POST /api/test-checklist` (HUD trust rule for
writes). `npm run bakshi:beta-report` adds a "## Checklist" section with the
counts and the ids marked ✗ (notes are not printed). Tests.

## Task 17 — restart the voice host if it crashes

Check `scripts/start-bakshi.ps1`, the launcher state and the voice host
(`voice/run_background.py`). If nothing restarts a crashed voice host, add a
small supervised restart: when the activation host process exits
unexpectedly while Bakshi is running, restart it at most 3 times in 10
minutes with a short backoff, write numbers-only events to
`<dataDir>/runtime/voice-supervisor.log`, and stop (and show "Voice stopped
— run bakshi:start" in the HUD Voice panel via the existing status file)
after the limit. A deliberate stop (`stop-bakshi.ps1`, Voice switch off,
update) must never be fought. Tests in the launcher test style.

## Task 18 — keep the user guide current

Update `docs/USER_GUIDE.md` for: voice settings by voice ("speak faster",
"change your voice to Onyx", "wait longer", Hindi/Bengali phrases — see
`core/skills/voiceSettingsSkill.ts`), the Bengali notice, Hindi voice choice,
"Okay, cancelled." after No, repeating reminders, sign-in start, the help
panel, the Features panel and Test checklist from tasks 15–16, and the
two-approval explanation (the HUD card shows, the white Windows box
approves). Plain language, no promises beyond the code.

## When you finish

Four commits on `codex/batch-4`, messages ending in a `Co-Authored-By:` line
for Codex. Do not push. Final message: commits, files, Node / Python /
launcher test counts (honest), anything skipped and why, and what you were
unsure about.
