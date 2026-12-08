# Codex tasks, batch 2 (six commits, in order, same branch)

Paste everything below the line into Codex. Keep working in
`D:\bakshi\codex-tool-speed` on branch `codex/tool-turn-speed`, on top of the
three commits you just made. Claude will review the whole branch later.

---

You are working on BAKSHI (Next.js 16 + TypeScript on Node 24, Python 3.12
voice host, Windows 11). Continue on `codex/tool-turn-speed` in
`D:\bakshi\codex-tool-speed` (same rules as before: never touch
`D:\bakshi\Ai-Assistant`, `D:\bakshi\Bakshi-Release`, other worktrees or
`D:\bakshi\data`; `git -c safe.directory=D:/bakshi/codex-tool-speed ...`; no
branch switching, rebase, stash, reset, merge or push; no installs or
downloads; Node tests with `node --test tests/*.test.ts`, Python with
`D:\bakshi\python-env\python.exe -m unittest discover -s voice/tests -t .`;
Claude runs `tsc`; type env objects as `Record<string, string | undefined>`).
Do the tasks below in order, **one commit each**, tests first. If a task turns
out to conflict with the code or to need a decision from the owner, skip it,
say why in your final message, and continue with the next. Never weaken an
existing safeguard, test or approval rule.

## Task 4 — beta report: split tool turns, filler and plain turns

`core/betaReport.ts` (`npm run bakshi:beta-report`): add, from the same
numbers-only logs, (a) `speech_end_to_filler` count/median when present, and
(b) separate median/p95 for turns that had a filler versus turns without,
so the owner sees whether the slow tail is tool turns. Keep the existing
output and gates; append a short "## Slow turns" section. Tests with fixtures;
the privacy test must still pass.

## Task 5 — keep the HUD and Python voice lists in sync

`core/voiceTuning.ts` `TTS_VOICES` (ids) must equal the keys of
`KOKORO_V1_VOICES` in `voice/tuning.py`, and the first four must equal
`KOKORO_VOICES`. Add a Node test that reads `voice/tuning.py` as text and
parses those two dict literals (no Python needed) and compares them, so a
future edit to one side fails the tests.

## Task 6 — choose the Hindi voice in the HUD

Replies written in Devanagari use the Hindi voice `hm_omega` (speaker 33,
`HINDI_SPEAKER_ID` in `voice/local_conversation_audio.py`). Kokoro v1.0 also
has `hm_psi` (34), `hf_alpha` (31), `hf_beta` (32). Add a second tuning value
`ttsHindiVoice` ("omega" default, "psi", "alpha", "beta") end to end, exactly
like `ttsVoice`: `core/voiceTuning.ts` (validate, store, null = default),
`app/api/voice/tuning/route.ts` (strict keys, effective value, options),
`voice/tuning.py` (`tts_hindi_voice`), the adapter's `_engine_for` (read per
unit through a provider like `speaker_provider`), the builder in
`voice/conversation.py`, and a "Hindi voice ‹ ›" stepper in the Voice panel of
`components/HudStatusPanels.tsx` under "Voice" (reuse `Stepper` with
`glyphs={["‹", "›"]}`). Tests in both languages, same style as the existing
voice-choice tests.

## Task 7 — "Recent approvals" in the HUD (read-only)

A small panel row (or collapsible list) in `components/HudStatusPanels.tsx`
showing the last 10 approval decisions from `<dataDir>/state/actions.log`:
time, a friendly tool name ("Screenshot", "Window text", "Click/type",
"Clipboard", "Open app", "Patch", ...; unknown → "Other") and the decision
(Approved / Denied / Expired / Not confirmed for rejected+mismatch). New
`GET /api/permissions/recent` with `authorizeRuntimeRequest`, `no-store`,
reading at most the last 64 KB, returning only those fields (never scope
suffixes, inputDigest, fingerprints or challenge ids). Refresh on mount and
when `bakshi:write-resolved` fires (`WRITE_RESOLVED_EVENT` in
`lib/hudEvents.ts`), no polling faster than 30 s. Tests: parser, route auth,
privacy (scope suffix and digests never appear), HUD source checks.

## Task 8 — uninstall script for the beta (second PC)

New `scripts/uninstall-bakshi.ps1` + `npm run bakshi:uninstall`: stops Bakshi
(reuse `scripts/stop-bakshi.ps1`), removes only what Bakshi's own scripts
created (the desktop shortcut from `scripts/install-shortcut.ps1`, and nothing
else), prints what it removed, and **never deletes the data folder, models,
`.env.local`, the repository or the release copy**. An optional `-PurgeData`
switch may only print the exact data path and the manual command to delete it
— it must not delete anything itself. Tests in `tests/setup-scripts.test.ps1`
style with a fake environment (run via `npm run test:launcher`); update
`docs/SETUP.md`.

## Task 9 — plain-language user guide for testers

New `docs/USER_GUIDE.md` (no code changes): what Bakshi can do today and how
to ask, written for a non-developer — voice (wake word, claps, Alt+Space,
Stop/Esc, Quiet Mode, Voice switch, Wait/Speed/Voice/Hindi voice, Reply time),
reminders/timers, apps and projects (allowlist), screenshot / window text /
click-type / clipboard (each: what is shown, the Windows dialog, what is never
saved, how to turn it off), the beta report, update/rollback
(`bakshi:update -- -Version vX`), the problem report (`bakshi:report`), and
what Bakshi deliberately cannot do. Base every statement on the code and
`CHANGELOG.md`; do not promise anything that is not implemented. Link it from
`docs/TESTING.md`.

## When you finish

Six more commits on `codex/tool-turn-speed`, messages ending in a
`Co-Authored-By:` line for Codex. Do not push. Final message: all commits on
the branch (tasks 1–9), files, Node and Python test counts (honest), anything
skipped and why, and what you were unsure about.
