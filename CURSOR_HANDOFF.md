# BAKSHI handoff for Cursor

**v0.1.21 (Claude Code, 2026-11-28).** Merged codex/batch-4 (core/features.ts: enabled = env-available AND not HUD-off, damaged file -> all off; Test checklist; voice/supervisor.py restarts the activation host max 3/10 min; guide). Node 0 fail, Python 332, launcher OK. Codex now: tasks/codex-batch-5.md in F:\ultron\codex-batch-5.

**v0.1.20 (Claude Code, 2026-11-28).** Merged codex/batch-3 (cancel announcement, recurring reminders, opt-in autostart scheduled task, What can I say? panel, verified Toggle/Select/ExpandCollapse clicks; review fix: tsc cast). Kokoro int8 measured 3x slower -> rejected (docs/VOICE_PIPELINE.md). Codex now: tasks/codex-batch-4.md in F:\ultron\codex-batch-4 (Features panel, Test checklist, voice host supervisor, guide). Untested live: everything since v0.1.15 (see CHANGELOG).

**v0.1.19 RUNNING (Claude Code, 2026-11-28).** `d532e81` Bengali replies speak BENGALI_NOTICE (no Bengali voice); `64a83ad` Hindi voice preload on a Devanagari question; `5e5c457` voice-settings skill (speak faster/slower, change voice, wait longer by voice; same voice-tuning.json as the HUD). Next idea needing owner OK: Kokoro int8 v1.0 (132 MB) to cut voice synthesis time.

**v0.1.18 RUNNING (Claude Code, 2026-11-28).** `eb7f67a` merged codex/tool-turn-speed (9 tasks; review fix `3812075`: tsc in tests/tool-working.test.ts). `eaa169c` owner bug: screen answer only written, never spoken -> the follow-up listening turn cancelled ApprovalFollower and held the voice lock; now awaiting_approval ends the session, only executed requests cancel, follower retries speak 30 s; HUD card + Windows box explain the two approvals. `64a83ad` (unreleased) Hindi voice preloads on a Devanagari question. Node 308/0/1, Python 321, launcher OK. Codex now: tasks/codex-batch-3.md in F:\ultron\codex-batch-3 (cancel announcement, recurring reminders, opt-in autostart, What can I say? panel, verified clicks). Claude reserved: vision.ts, orbScene.ts, local_conversation_audio.py. Untested live: spoken screen answer after Yes, new approval card text, Hindi voice choice, recent approvals, Codex's speed changes.

**v0.1.17 (Claude Code, 2026-11-28).** `14b6ef6` merged codex/clipboard-read (computer.clipboard.read, secret refusal, reply shown 60 s via ConversationMemory.showTemporaryReply and never saved/journaled, noProviderFallback for approved private content). Node 292/0/1. Codex now: tasks/codex-tool-turn-speed.md in F:\ultron\codex-tool-speed (working frame, local answers for simple confirmed actions, doctor checks Kokoro v1.0). Add to untested: clipboard question + deny.

**v0.1.16: Kokoro v1.0 (owner-approved download) (Claude Code, 2026-11-28).**
`cbfefeb`: F:\ultron\models\sherpa-onnx\kokoro-multi-lang-v1_0 (archive kept
in F:\ultron\models\_downloads\kokoro-v1_0). 12 English male voices by name,
Hindi auto for Devanagari (hm_omega, lazy instance), `।` boundaries, warm-up
word in prewarm. A 33 s first-generate outlier seen once on a cold start
(not reproduced: 1.0 s); that is why prewarm now synthesises. Add to the
untested list: new voices by ear, a Hindi reply.

**v0.1.13–v0.1.15 (Claude Code, 2026-11-28).** Owner's standing rule: keep
developing; remind to test once per batch (memory
keep-developing-batch-testing).
- `1d7ba86` orb spins while speaking (lib/faceState SPEAKING_SPIN,
  orbScene orbGroup.rotation.y, reduced-motion off; voice level from
  KokoroMichaelAdapter.on_speaker_meter) + warm PowerShell helper
  (core/integrations/windowsHelper.ts; find 2.1->0.09 s, click 1.1->0.04 s,
  screenshot ~2.5->~1.0 s warm; precompiled at runtime start).
- `8ef2d9b` merged codex/beta-report; `2643c7a` fix: `--env-file-if-exists`
  (read ./.bakshi otherwise) + rounding. Owner's numbers: 30 turns ✅,
  5 sessions ✅, median 3.67 s ❌, p95 7.21 s ❌.
- `47f0908` "One moment." filler after 2 s without answer text
  (BAKSHI_VOICE_FILLER_MS; own metric speech_end_to_filler).
- `af21ff9` stalled-stream first words (idle_ticks / IDLE_TICK, 0.25 s).
- `86a8690` ApprovalFollower speaks the answer after a Windows-dialog Yes.
- Codex now: tasks/codex-clipboard-read.md in F:\ultron\codex-clipboard
  (branch codex/clipboard-read). Claude stays out of core/brain.ts,
  permissions.ts, runtime.ts, config.ts, AssistantConsole.tsx until merged.
- UNTESTED LIVE (remind owner once): orb spin by eye; "One moment." on a
  tool turn; spoken answer after Yes; window read and click in Notepad;
  deny paths; beta report after a few more days.

**v0.1.12: computer use step 3, one approved click or typed text (Claude
Code, 2026-11-28 ~03:00).** `ed6a21e`: core/integrations/uiAction.ts
(find read-only by visible name -> preview -> trusted approval -> re-find by
UIA RuntimeId in the same hwnd, owner process + name/role unchanged ->
Invoke/Toggle/Select/ExpandCollapse or SetValue into an EMPTY field; no
synthesized input), `act_in_app` binding, HUD UiActionPreview. The three
computer-use tools now share `ConversationBrain.runPrepared` (one `prepared`
map keyed `tool|session`). Live on a throwaway WPF window (never the owner's
apps): find 2.1 s, click 1.1 s, type verified, second type refused. Note:
PowerShell WinForms controls report as Pane (useless for tests); WPF reports
Button/Edit. Not yet live in the owner's apps (VS Code is Electron: fewer
named controls). tsc clean; Node 270/0/1 skipped; Python OK; launcher OK.
- Owner has not yet tried read_app_window or act_in_app live.

**v0.1.11: computer use step 2, read an allowlisted app window (Claude Code,
2026-11-28 ~02:40).** `d8e5fa3`, built by Claude because Codex is out of
tokens (brief tasks/codex-window-text.md unused; worktree
F:\ultron\codex-window-text has no commits and can be removed, ask first).
`computer.window.read` (consequential, `computer:window:read:<app>`),
`read_app_window` binding (allowlisted app ids), WindowTextPermissionPreview +
HUD WindowTextPreview (plain <pre>), shorter spoken approval prompt. Live:
Notepad test file read in 2.0 s. v0.1.10 live retest by the owner: one
screenshot approved via the dialog (authenticated_ui); normal voice turns
2.6-3.0 s; a screenshot voice turn took 9.7 s (6.4 s core: tool call +
~2.5 s capture, then 2.4 s TTS of the old long prompt). Owner did not report
the outcome or test Deny / Voice ‹ › (voice-tuning.json never got ttsVoice).
- Incident: during the live Notepad check Claude force-closed Notepad, which
  had restored the owner's tabs (one "Modified"). Asked the owner to check it.
  Never force-close the owner's apps.
- Next: computer use step 3 (one approved click/type in an allowlisted app,
  bound to the exact UI element), faster screenshot capture (~2.5 s, mostly
  Add-Type compile), beta checks.

**v0.1.10 RUNNING (Claude Code, 2026-11-28 ~02:10): fixes from the owner's
first screen test.** `b71f1be`: screenshot hides Bakshi's own Edge windows
(HUD/Island/Mini) and captures the foreground window's monitor (the approved
shot had shown the HUD); `windows_hud.py` activate uses SW_RESTORE only when
minimized (was un-maximizing the HUD on Alt+Space/wake); native dialog owned
by a topmost form, No default; HUD auto-continues on
`permission.write_resolved` (WRITE_RESOLVED_EVENT) / cancels on No; missing
approval -> "approval_missing" message; HUD reloads itself when
`/api/diagnostics` `version` changes (core/version.ts). Owner must press
Ctrl+R once (the open page predates the reload code). actions.log showed 2x
"rejected" (Continue before dialog Yes) and 1x approved.
- NOT yet re-checked live: screenshot of their work, dialog on top + auto
  continue, maximized HUD stays maximized, Voice ‹ › by ear.
- Voice Studio: not running at test time; page file still automatic (24 GB),
  so OmniVoice would hit os error 1455 again. Not integrated.

**v0.1.9 RUNNING (Claude Code, 2026-11-28 ~02:00): screen look with approval,
voice choice, reply time.** `f470a97` merged `codex/screen-preview` (HUD
ScreenPreview; review fix `ba0ba37`: `screenPreview.ts` -> `screenPreviewCheck.ts`,
case clash with `ScreenPreview.tsx` on Windows, TS1149). Release `ff14ea8`,
tag `v0.1.9`, `bakshi:update` done; tuning API lists the 4 voices; Voice
switch still OFF (user's). tsc clean, Node 243 pass / 1 skipped, Python
295/295, launcher tests pass.
- NOT yet live-checked: "what's on my screen?" (preview, Windows-dialog
  approve, and once deny), the Voice ‹ › row by ear.
- OmniVoice (Voice Studio) verdict: not for live voice. User's own runs: clip
  synthesis 2.5 / 6.0 / 7.6 s, then a failure "paging file too small" (os
  error 1455, 24 GB page file) loading the model; Kokoro first audio ~0.9 s.
  Voice Studio was closed at test time; not started by Claude.
- Codex now: `tasks/codex-window-text.md`, worktree
  `F:\ultron\codex-window-text`, branch `codex/window-text`: new
  `core/integrations/windowText.ts` (UI Automation reader, password fields
  skipped, 400 elements / 8000 chars) + tests + docs/WINDOW_TEXT.md. Claude
  wires it after merge: `computer.window.read` consequential, text preview in
  the approval card, Windows-dialog approval, like the screenshot.
- Merged worktrees removable (ask first): codex-patch-binding,
  codex-patch-workflow, codex-setup, codex-tester-kit, codex-web-fetch,
  codex-hud-latency, codex-screen-preview.

**Voice choice in the HUD (Claude Code, 2026-11-28, not released).** `1212c92`:
Voice row ‹ Michael › cycles Michael / Adam / George / Lewis (Kokoro sids
6/5/9/10; `TTS_VOICES` in core/voiceTuning.ts = `KOKORO_VOICES` in
voice/tuning.py), stored as `ttsVoice`, read per unit by `speaker_provider`.
Ships in v0.1.9 with the screenshot step after Codex's preview merge.
Voice Studio (user's install, D:\VoiceStudio, AGPL app, port 3900): has an
OpenAI-compatible `POST /v1/audio/speech` (streams PCM, `require_consumer`
auth). OmniVoice weights are downloaded but CC-BY-NC (non-commercial) and the
licence is not accepted in the app yet, so its engine does not load; 2.1 GB
free RAM, RTX 3050 6 GB (4 GB free). Not integrated; measure first-audio
latency through that endpoint before any "Voice Studio" engine in Bakshi.
`.claude/launch.json` (dev HUD on 3100) is local and untracked.

**Computer use step 1 (one approved screenshot) built, NOT released;
hud-latency merged (Claude Code, 2026-11-28).**
- `e19ffef` merged `codex/hud-latency` (Reply time row; fixes: docs conflict,
  tsc on a test). `6b4cd1a` `ScreenPermissionPreview` / `PermissionPreview`.
- `d440386` core: `needsScreenLook` + `look_at_screen` binding; brain
  `runScreenLook` takes ONE capture per request via `BrainScreenSource`,
  reuses it on the approved call, attaches the thumbnail as display-only
  preview, discards it on any other outcome. `core/integrations/vision.ts`
  `captureScreenJpeg` (DPI aware, <= 1600 px JPEG + 480 px thumb, temp files
  deleted), `createScreenShare` (in memory, 5 min, 4 max, single use),
  `geminiScreenDescriber`. Tool `computer.screen.look` is consequential_write
  (`computer:screen:share`): Windows dialog / authenticated UI only, never
  voice, never remembered. Config `screenShare` = Gemini key and
  `BAKSHI_ENABLE_SCREEN_SHARE` != 0. Real capture: 2560x1440 -> 1600x900,
  182 KB, ~2.6 s. tsc clean, Node 234/0/1 skipped, Python 293/293.
- Codex now: `tasks/codex-screen-preview.md`, worktree
  `F:\ultron\codex-screen-preview`, branch `codex/screen-preview` (HUD
  ScreenPreview in the approval card). Do not edit
  `components/AssistantConsole.tsx` or `components/hud/ScreenPreview*` /
  `screenPreview.ts` here until merged. Release v0.1.9 only after that merge,
  then the user's live check: ask "what's on my screen?", check the preview,
  approve in the Windows dialog, and once deny.
- Next steps of computer use: read an allowlisted app window's UI text (UI
  Automation, read-only), then one approved click/type in an allowlisted app.

**v0.1.8: shorter first spoken phrase (Claude Code, 2026-11-28 ~00:10).**
Running from the release copy (tag `v0.1.8`, `21c1e45`). `46d7af3`
`iter_speakable_units` (`voice/speech_text.py`): first unit <= 32 chars
(sentence, else first clause >= 12 chars, else a word cut preferring a space
before `_BREAK_BEFORE` words, never between `_is_number` words, never before an
incomplete word); later units <= max(32, 2 x previous) until 72, then whole
sentences; cuts only once the buffer is past the limit (streamed == one chunk).
Measured Kokoro on CPU: ~0.6 s fixed + ~16 ms/char, 8 threads fastest (12/16
slower). Old vs new splitter, real Kokoro, 8 answers, same run: median first
audio 1530 -> 905 ms (1576 -> 1212 ms at 60% CPU), gaps 1554 -> 579 ms. Python
293/293. NOT yet heard live: listen for choppy first phrases; rollback
`npm run bakshi:update -- -Version v0.1.7`. Voice switch is OFF (user turned it
off at 23:44 after the live check; untouched). Next ideas: Kokoro int8 or GPU
(needs a download/install: ask first), Context slice, beta checks.

**Live check of v0.1.7 PASSED (2026-11-27 23:41–23:44).** See
docs/LIVE_ACCEPTANCE.md: user reports no cut-offs (also closes the 0.8 s pause
test); 7/7 `stt_early_hit`, transcript wait 0 ms; speech end -> first audio
median 3.4 s (n=7, 2.7-4.9 s). Remaining biggest part: Kokoro first audio on
CPU (median 1.37 s). Codex has NOT started `codex/hud-latency` yet (no
commits); the brief still has to be pasted.

**v0.1.7: early speech recognition; patch binding merged; Codex next on the
HUD reply-time readout (Claude Code, 2026-11-27 ~20:30).**
- `0dc72e1` early recognition: `SileroVadMicrophoneCapture` runs a second
  Silero VAD (0.3 s silence, `BAKSHI_VOICE_EARLY_STT_MS`, 0 = off) and writes
  `utterance.earlyN.wav` snapshots; `voice/early_transcript.py`
  `EarlyTranscriber` (one worker, newest snapshot only) recognises them while
  the 0.8 s wait runs. Used only if `snapshot_covers` the final VAD segment
  (0.12 s tolerance), else the final audio is recognised as before. Timing
  markers `stt_early_hit` / `stt_early_miss`. Measured (real VAD + small:cuda,
  Kokoro speech fed in real time, incl. 0.4-0.7 s pauses and a trailing "No."):
  12/12 hits, same words, transcript wait ~305 -> ~107 ms. NOT yet live: check
  `transcription` and `stt_early_*` lines in `voice-timings.log` after real
  turns. Python 287/287.
- `ff84f93` merged `codex/patch-binding` (Codex `bef5673`, `61e3e6d`,
  `a7808a9`): brain bindings `propose/apply/undo_code_change` (only with
  `BAKSHI_ENABLE_PATCH_TOOLS=1` and a code-change message; apply only a
  proposalId this server stored for the session), preview attached to the
  apply challenge from the stored proposal, HUD `DiffView` in the approval
  card. Review: preview is not persisted (conversation store saves messages
  only; native prompt copies fixed fields). Fix `e9ee45e`: tsc on a test case
  list; test-fixture git timeout 10 -> 60 s (the earlier one-off failure was a
  fixture `git init` killed at 10 s). Node 216 pass / 1 skipped, tsc clean,
  test:launcher passes. DiffView NOT seen rendered (needs the flag and a real
  proposal).
- Codex next: brief `tasks/codex-hud-latency.md`, worktree
  `F:\ultron\codex-hud-latency`, branch `codex/hud-latency`: read-only
  `GET /api/voice/latency` + "Reply time" row in the Voice panel. Do not edit
  `components/HudStatusPanels.tsx`, `core/voiceLatency.ts` or
  `app/api/voice/latency/**` in the main checkout until merged. Worktrees
  `codex-patch-binding`, `codex-patch-workflow`, `codex-setup`,
  `codex-tester-kit`, `codex-web-fetch` are merged and can be removed.
- Pending from the user: pause test of the 0.8 s wait (HUD Wait), now also
  listening for any cut-off from early recognition.

**Patch workflow merged (Claude Code, 2026-11-27 night).** `829ce1f` merges
`codex/patch-workflow` (core/integrations/patches.ts, tests, docs/CODING_WORKFLOW.md);
`838555f` fixes Next ProcessEnv typing. Tools register only with
`BAKSHI_ENABLE_PATCH_TOOLS=1` and are NOT yet bound for the model. Node 204/0/1
skipped (junction test needs admin); one unexplained single failure seen once
under load, not reproduced in 3 more runs. Codex next: `codex/patch-binding`
in `F:\ultron\codex-patch-binding` (brief `tasks/codex-patch-binding.md`):
brain bindings + HUD DiffView. Do not edit core/brain.ts,
components/AssistantConsole.tsx, app/api/bakshi|conversation routes,
core/permissions.ts in the main checkout until that is merged.

**v0.1.5–v0.1.6 (Claude Code, 2026-11-27 evening).** Running: v0.1.6 release.
- `ccd7e9b` v0.1.5: live voice tuning. HUD Voice panel Wait/Speed steppers ->
  POST /api/voice/tuning (core/voiceTuning.ts, quiet-mode trust rule) ->
  `state/voice-tuning.json` -> voice/tuning.py `VoiceTuningFile` (mtime cache)
  read per capture (Silero min_silence) and per unit (Kokoro speed).
- `601dd61`: no_wake log lines carry `nearest_edits=N words=K` (numbers only;
  `WakeWordParser.nearest_edits`). Matcher NOT loosened (no miss data yet).
- `cefbd4e` v0.1.6: reminders/timers ring in Quiet Mode (poller gated by
  `voice_enabled()`, not `listen_enabled()`).
- Codex: `codex/patch-workflow` has `5c4797d` (patch tools) and is still
  writing docs/CODING_WORKFLOW.md. Review when the user says it is done.
- Pending from the user: pause test of the 0.8 s end-of-speech wait (can now
  be tuned in the HUD).

**Voice gate PASSED; v0.1.3 Quiet fix; v0.1.4 faster turn end; tester kit
merged; Codex on patch workflow (Claude Code, 2026-11-27).**
- Live gate 11-27 (docs/LIVE_ACCEPTANCE.md): all 10 steps OK on user report,
  median speech-end -> first audio 3.6 s (n=8), 0 false rejections, Stop x3.
- `f93b1d3` (v0.1.3): Quiet Mode pauses only passive listening. In
  run_background.py `voice_enabled()` (switch + models) gates hotkey, manual
  activation (`manual_enabled` on BackgroundClapAgent/ActivationDispatcher),
  conversation and warm-up; `listen_enabled()` (+ not quiet) gates wake/claps/
  reminders. User confirmed Alt+Space works in Quiet.
- `c5ac684` (v0.1.4): `end_silence_ms` default 1100 -> 800 (saves ~0.3 s per
  turn). NOT yet checked live for mid-sentence cut-offs; fallback
  `BAKSHI_VOICE_END_SILENCE_MS=1000`. Ruled out by measurement: Gemini thinking
  config (default fastest; `thinkingBudget=0` -> HTTP 400 on
  gemini-3.5-flash-lite), connection warm-up (~0.1 s), profile load (2-11 ms).
- Merged `codex/tester-kit` (`8e625fa`): portable `Resolve-BakshiVoicePython`
  in start-bakshi.ps1 (no F: literal), `npm run bakshi:report` (redacted zip;
  verified on the real install: no key or key fragment, names, paths, email,
  transcripts), docs/TESTING.md.
- Codex now on `codex/patch-workflow` in `F:\ultron\codex-patch-workflow`
  (brief `tasks/codex-patch-workflow.md`): dev.patch.propose/apply/undo,
  opt-in `BAKSHI_ENABLE_PATCH_TOOLS=1`. Do not edit core/runtime.ts or
  core/integrations/patches.ts in the main checkout until merged.
- Workflow rule (user): always brief Codex first, check/review its work before
  each improvement.

**v0.1.2: gapless speech, setup/doctor merged, Codex on the tester kit
(Claude Code, 2026-11-26 evening).**
- `KokoroMichaelAdapter.speak_units()` / `_play_units_with_lookahead`: a worker
  synthesises unit N+1 (and pulls the model stream) while unit N plays; the
  calling thread plays, runs `on_unit_start(index)` (conversation re-checks
  allowed/cancel there), drops queued audio on stop, keeps the speaker open.
  Conversation prefers it when the TTS has `speak_units`, else the old loop.
  Measured (real Kokoro, realtime silent fake speaker, 4 sentences): silence
  between sentences 4.0 s -> 0.14 s. NOT yet heard live: check for crackles.
- Voice off while SPEAKING is now ConversationStoppedError too
  (`_raise_if_stopped`), closing the gap left by `87268a5`.
- Merged `codex/setup-doctor` (`bf5f96b`) with review fix `5549338` (doctor
  port check accepts the release copy; instant comparison). `npm run
  bakshi:doctor` -> 0 FAIL on this PC. Setup tests in `test:launcher`.
- Codex now works on `codex/tester-kit` in `F:\ultron\codex-tester-kit`
  (brief `tasks/codex-tester-kit.md`): portable Python discovery in
  start-bakshi/voice-tool, `scripts/bakshi-report.ps1` redacted problem zip,
  `docs/TESTING.md`. Do not edit those files in the main checkout until merged.
- Merged worktrees `F:\ultron\codex-web-fetch` and `F:\ultron\codex-setup`
  can be removed (branches stay).

**App mode, versions, faster first audio (Claude Code, 2026-11-26).**
- **Two folders now.** `F:\ultron\Ai-Assistant` = development (`next dev`).
  `F:\ultron\Ultron-Release` = stable daily copy, a detached worktree at a
  version tag, production build. Only `npm run bakshi:update [-- -Version vX]`
  changes it (copies matching node_modules, copies `.env.local`, builds,
  restarts from it). Never edit the release folder. See
  [docs/RELEASES.md](docs/RELEASES.md), [CHANGELOG.md](CHANGELOG.md).
- Bakshi is now RUNNING FROM THE RELEASE COPY (processes.json project_root).
  To stop it use `F:\ultron\Ultron-Release\scripts\stop-bakshi.ps1`. For UI
  work in development, run `next dev` on another port (e.g. 3100) from the
  dev checkout; only one voice host may run.
- Desktop shortcut "Bakshi" -> release `scripts/open-bakshi.ps1` (starts if
  needed, opens an Edge `--app` window). New icon `public/bakshi.ico`,
  `app/icon.png`. Tags: `v0.1.0` (62da519).
- `87268a5` voice off / Quiet / lock mid-conversation = quiet stop
  (ConversationStoppedError), no more "microphone unavailable".
- `465ff4f` first reply phrase released at its first clause: measured first
  audio 1698->1100, 1436->1241, 1256->612 ms on this PC (real Kokoro).
- Codex is working in worktree `F:\ultron\codex-setup` (branch
  `codex/setup-doctor`, brief `tasks/codex-setup-doctor.md`): new files only
  (`scripts/bakshi-doctor.ps1`, `scripts/setup-bakshi.ps1`,
  `tests/setup-scripts.test.ps1`, `docs/SETUP.md`). Review before merging.
- Still pending from the user: the 10-turn live voice gate (script in
  docs/LIVE_ACCEPTANCE.md history; recorder script in Claude's scratchpad).
- Latency left to try (needs the live gate to judge): end-of-speech wait
  1.1 s (`BAKSHI_VOICE_END_SILENCE_MS`, 800-900 may cut slow speakers off);
  gap between sentences (next unit synthesised only after the previous one).

**Codex web.fetch hardening reviewed and merged (Claude Code, 2026-11-25).**
Merge `218f743` of `codex/web-fetch-hardening` (Codex `c5fcd94`, `8886e0e`,
`5aab1f7`; review fixes `b0ba2e4`, `dd3942e`). See
[docs/WEB_FETCH_HARDENING.md](docs/WEB_FETCH_HARDENING.md). Review found and
fixed: the HTML/title regexes were quadratic on hostile pages (~7 s event-loop
freeze per 200 KB fetch) -> linear indexOf scanners + regression test; request
`error` listener `once` -> `on`; tests lacked `logger`; `autoSelectFamily` not in
this Node's types (dropped; pinned lookup covers both lookup forms). Now Node
191/191, Python 249/249, tsc clean. `web.fetch` is still NOT registered;
enabling it is the user's decision. The worktree `F:\ultron\codex-web-fetch`
is merged and can be removed.

**Codex runs in parallel; Electron cause found; reload loop fixed (Claude
Code, 2026-11-25 ~21:30).**
- **Codex task:** harden `web.fetch` (DNS pinning, all DNS answers, streamed
  size cap, full IPv4/IPv6 blocklist, 443 only, overall deadline, charset,
  entities). Brief: `tasks/codex-web-fetch-hardening.md`. Codex works ONLY in
  worktree `F:\ultron\codex-web-fetch`, branch `codex/web-fetch-hardening`,
  touching `core/integrations/web.ts`, `tests/web-tools.test.ts`,
  `docs/WEB_FETCH_HARDENING.md`. Do not edit those files in the main checkout
  until Claude has reviewed and merged that branch. The worktree has no
  node_modules (F: is exFAT, so no junctions); the reviewer runs typecheck
  after merging. `web.fetch` stays unregistered either way.
- **Electron "Access is denied":** not Defender (off), not Code Integrity, the
  binary is intact. Active AV is **360 Total Security** (McAfee also
  installed); it is the likely blocker of the unsigned `electron.exe`. The user
  decides whether to trust it in 360. Do not work around it.
- **HUD reload loop** (page reloaded every ~4 s on every route) came from a
  stale Turbopack cache after the drive dropped out. Fixed by stopping Bakshi
  and moving `.next/dev` to `.next/dev.stale-20261125` (safe to delete). The
  Today panel timer/next reminder was then checked visually with a faked
  `/api/reminders` response in the browser only (no real timer created).

**Unattended polish while the user is away (Claude Code, 2026-11-22 ~14:30).**
The F: drive dropped out mid-session; it came back intact and Bakshi was
restarted via `scripts/start-bakshi.ps1` (voice switch left OFF). Commits, all
local, none pushed:
- `533f7ed` Today panel shows a running timer (counts down each second) and
  the next reminder/alarm ("18:30, call home" / "Tomorrow 07:05, ..."). New
  read-only `GET /api/reminders` (normal HUD auth; returns only id, kind,
  text, fireAt for the next 5; no delivery leases). Formatting in
  `lib/reminderFormat.ts` with tests.
- `e94dab1` `app/globals.css` cut from 803 to ~25 lines (reset + body only);
  nothing used the old classes. All pages still 200.
- `b42a3dd` a11y: one hidden live line announces state changes instead of
  the whole stage (the thinking timer was re-announcing every 0.2 s); typing
  dots aria-hidden with sr-only text; hidden camera panel aria-hidden;
  `color-scheme: dark`.
- Node 176/176, typecheck ok. Not seen in a rendering browser: the in-app
  browser pane was hidden and reloaded the page every ~5 s (every route, not
  this code; stopped when the pane closed). Re-check visually when the pane is
  visible.
- **Electron now fails with "Access is denied" on every launch** (earlier it
  was intermittent). The desktop island uses Electron, so the live island
  test may fail until this clears — likely endpoint protection after the
  drive reconnect. Do not work around it; ask the user.

**Main HUD is now "Ember" (Claude Code, 2026-11-22 ~10:45).** User chose look
A. `/` uses `components/hud/Hud.module.css` (Ember tokens from the design
preview, preview bar and Iron/Midnight removed, plus live-only pieces: cards,
notices, camera panel, hints, Stop). Fonts via next/font in `app/page.tsx`
(`<main className={s.shell}>`).
- `AssistantOrb.tsx`: see-through orb (`transparentBackground`), haze/vignette/
  scanlines, state line under the orb (Ready with voice-on/off/quiet hint,
  Listening + meter, Thinking + elapsed, Speaking + Esc/Stop, Waiting for you,
  Can't hear you on `activation.rejected` mic errors, renderer error), one dock
  (voice switch, Quiet, Gestures, zoom/reset), key hints, camera panel. Quiet
  toggle, Stop and the Esc handler MOVED here from HudStatusPanels.
- `HudStatusPanels.tsx`: right rail Today (clock, date, last wake), Voice (Mic
  incl. "Paused, voice is off", Hearing, Speaking, Interrupt), Brain (Model,
  First word, Last tools, Connection, setup warnings). Sentence-case values,
  colour-coded tones. Removed placeholder Schedule/Context rows.
- `AssistantConsole.tsx`: same logic; new markup (header status dot, Vault/
  Access/Clear, bubbles, copy on hover, typing dots, cards, approval card for
  read vs write, composer). Sends `bakshi:approval` window event
  (`lib/hudEvents.ts`) so the stage shows "Waiting for you". Grants load
  timeout 2 s -> 5 s (first dev compile exceeded 2 s).
- Not available live, so NOT shown: focus countdown and next reminder (no
  listing API yet) — follow-up. Old `.hud-*`/`.assistant-console` rules in
  `app/globals.css` are now unused (safe to delete later).
- Checked live on :3000 at 1536x864, 1100x700, 375x812 (no horizontal
  scroll); approval line via the window event; Access card; voice-off label.
  Not exercised: a real voice turn, real approval, gestures/camera.
  Node 173/173, typecheck ok.

**HUD preview now has three looks (Claude Code, 2026-11-22 ~10:30).** User
asked to see the refined HUD again plus two alternatives. `/design/hud` has a
"Look" switcher in the preview bar: **A Ember** (refined current HUD),
**B Iron** (Bakshi's comic colours: gunmetal/brushed-chrome panels, silver
type, red core; orb recoloured with CSS `hue-rotate(-30deg) saturate(1.3)`),
**C Midnight** (night-blue sky, amber orb takes the full stage, conversation
as a floating card at the bottom, controls and compact Today/Voice chips in a
top strip; Brain panel hidden there). Colours are now tokens
(`--accent-rgb`, `--glow-rgb`, `--haze-*`, `--bg-*`, `--orb-filter`, ...) in
`components/design/RefinedHud.module.css`; the preview orb uses
`transparentBackground: true` (no blend trick), so it floats on any sky.
Checked all three at 1536x864. No user verdict yet; main HUD unchanged.
Earlier today: Bakshi restarted with the island code (voice switch still OFF
by the user's choice, so the island has not prewarmed or been voice-tested).

**Desktop island UNBLOCKED (Claude Code, 2026-11-22 ~02:30, commit 224d27f).**
Codex's "Access is denied" was Codex's sandbox plus an intermittent Windows
refusal of the first launch of the 250 MB electron.exe (a retry works; likely
antivirus scanning). Electron 45.2.3 runs here.
- Real bug found and fixed: a Windows GUI-subsystem Electron main process sees
  **stdin end ~19 ms after start**, so `overlay.cjs` quit before its page
  loaded (`ERR_FAILED (-2)`, `{"event":"failed"}`), even when launched from
  Python with `stdin=PIPE`. Commands now use a private per-launch named pipe:
  the host makes `\\.\pipe\bakshi-island-<32 hex>` (`new_pipe_name()`) and
  passes it in `BAKSHI_ISLAND_PIPE`; the overlay validates it
  (`policy.pipeName`), listens, prints `{"event":"listening"}`, accepts exactly
  ONE client (others destroyed), and quits on disconnect or if nobody connects
  within 30 s. Python opens the pipe after "listening" and writes JSON lines;
  closing it is the lifecycle signal. stdout acks unchanged; stdin=DEVNULL.
- Verified for real: Python `ElectronOverlayClient` -> real Electron -> live
  :3000 page: prewarm 12 s (first page compile), show ~0.5 s, hide, re-show,
  clean exit on close. `npm run test:island` PASSES on real Electron (sandbox,
  transparency, listening/thinking/speaking, approval click, no focus,
  show/hide) and now fails unless it sees ISLAND_SMOKE_PASS. Live `/island`
  loads Chakra Petch + IBM Plex Mono (was falling back to Courier New).
- Tests: Node 173/173, Python 249/249 (new: pipe-name policy, one-client
  refusal, Python <-> node relay over a real named pipe). Typecheck ok.
- NOT done yet: restart the user's voice host so it uses the island, then the
  real voice check with the user (wake, mic motion, reply, Stop, approval,
  hide, focus). Edge fallback still in place.

**Earlier: unblock and verify the real desktop island (Codex, 2026-11-22).**

Implementation is checkpointed locally on `production-pass`, but **not yet
desktop-verified**. User approved Electron 45.2.3 ("yes"); installed pinned
with scripts disabled, then ran only its inspected checksum-verified installer.
Download cache is on F:. No startup persistence, push, server restart, voice
switch change, or `.next` rebuild was performed.

- `electron/{overlay,preload,policy}.cjs`: transparent 520x220 top-centre
  window, physical-to-DIP monitor selection, showInactive/non-focusable,
  sandbox/context isolation, no Node renderer access, no exposed preload API,
  local-origin-only network, no navigation/downloads/permissions. Only bounded
  action button areas catch the mouse; stdin commands have validation/size limits.
- `/island?overlay=1`: approved `IslandPreview` shape/springs with real
  MiniPanel voice/conversation/approval data, Stop, no sample desktop/controls.
  Main HUD and `/design/island` preserved. Client-mounted renderer+bridge fixes
  the old-SSR/new-client hydration mismatch observed in the running dev server.
- `voice/desktop_overlay.py`, `mini_hud.py`, `run_background.py`: warm child,
  minimal environment (no cloud/native-event credentials), acknowledged pipe,
  bounded Windows process creation/readiness, host-stop/EOF cleanup, no late
  timer resurrection, approval linger, Edge fallback retained.
- Checks actually run: `npm test` passed (171 Node at that point, 248 Python,
  launcher lifecycle); subsequent `npm run test:node` **172/172 passed** after
  adding the Electron lifecycle regression. Typecheck passed. `npm audit`
  and `npm audit --omit=dev`: **0 findings**. New tests were first run failing.
- Browser verified: transparent body, real canvas, no fake controls, inert
  inactive layers, clean fresh-tab console; approved preview states preserved.
- **BLOCKER:** both Electron app launch and `--version` returned Windows
  "Access is denied". Exact cause not confirmed. No protection was disabled.
  User has been asked to try the executable manually and report the OS message.
  The old :3000 Next dev process is still serving; the old running voice host
  has NOT been restarted to load the new controller.
- **Still pending:** actual Electron alpha, focus/click-through, active-monitor
  DPI, mouse approvals/Stop, real voice colour/mic motion, hide/re-wake and
  cleanup. Automated mocks/browser previews are NOT proof of these.
- Opt-in `npm run test:island` harness added (real page, isolated fixture SSE,
  actions intercepted, no live mic/state changes); syntax checked, **runtime
  blocked/unverified**, not part of `npm test`. See `docs/DESKTOP_ISLAND.md`
  for exact acceptance checklist and trust boundaries.
- Local checkpoints: `ea55897` window/security; `ce5ff00` live page; `8ee840e`
  voice integration/fallback; `ead1588` initialization/hydration regression.
  Do not repeat the installation or rewrite these. Do not rebuild `.next`
  while :3000 runs; never push. Resolve the launch refusal first, then run the
  opt-in smoke test, then restart voice only and do the real desktop check.

**HUD refinement preview (Claude Code, 2026-11-21, late):** the user rejected
the three redesign directions (Studio / Companion / Mission control) as "AI
slop" and said they LIKE the current HUD and only want it improved. So: one
refinement of the current HUD, as a preview page with sample data, at
`http://localhost:3000/design/hud` (the user's :3000 server is `next dev`, so
new routes appear without a rebuild; a second `next dev` refuses to start).
Files: `app/design/hud/page.tsx` (hidden in production unless
`BAKSHI_DESIGN_PREVIEW=1`), `components/design/RefinedHudPreview.tsx`,
`components/design/RefinedHud.module.css`. Main HUD untouched.
- Kept: molten orb centre stage, warm black, amber glow, chamfered panels,
  console left / instruments right, scanlines.
- Changed: readable type (IBM Plex Mono 12–13.5 px for data/chat, Chakra Petch
  for wordmark, state word, panel titles; nothing below 11 px vs 8 px now);
  a state line under the orb (Ready / Listening + live transcript / Thinking +
  elapsed / Speaking + caption + Esc / Waiting for you / Can't hear you + fix);
  one bottom dock (voice switch, Quiet, Gestures, zoom); right rail cut to
  Today (clock, live focus countdown, next reminder), Voice, Brain with
  colour-coded health (green ok, orange warn, red error); placeholder rows
  (Teacher/Coach/Outlook/Profile/Location) removed; duplicate BAKSHI title
  removed; chat bubbles distinguish you vs Bakshi, copy on hover; approval card
  in the console; warm ember haze behind the orb (canvas uses screen blend).
- Preview-only switcher at the top (keys 1–6) shows every state.
- Checked at 1536x864, 1100x700 and 375x812 in the browser pane; typecheck
  passes. Waiting for the user's verdict before wiring it to live data
  (AssistantConsole / HudStatusPanels / AssistantOrb) and replacing `/`.
- More user-level skills installed (outside the repo, `%USERPROFILE%\.claude\skills`,
  each with SOURCE.txt and pinned commit; Markdown only, read before install):
  apple-design, improve-animations, review-animations (emilkowalski/skills
  64eb3de; review-animations runs only via `/review-animations`),
  vercel-composition-patterns (vercel-labs/agent-skills). Skipped `impeccable`
  (downloads and runs a binary; Socket/Snyk WARN).
- User's reference video (`F:\WhatsApp Video 2026-11-21 at 11.05.37 PM.mp4`,
  MacBook): a dark orb drops out of the top-centre notch and hangs below it
  while listening, then the notch grows into a black rounded panel flush with
  the top edge (waveform + time), then tucks back. Wanted for Bakshi's
  drop-down: a black "island" flush with the top of the screen that Bakshi's
  orb drops out of. Plan: browser preview at `/design/island` first, then the
  transparent overlay (Step 2 above) for the real desktop version.
- Island preview BUILT: `http://localhost:3000/design/island`
  (`app/design/island/page.tsx`, `components/design/IslandPreview.tsx`,
  `components/design/Island.module.css`, `lib/spring.ts` + `tests/spring.test.ts`).
  Black island flush with the top edge with concave "shoulders" like a notch;
  shape is a clip-path inset driven by interruptible springs (Apple damping/
  response: grow 0.82/0.42, tuck 1/0.32; orb drop 0.68/0.5, dock 1/0.34).
  States: hidden, listening (island 212x36 with waveform, real orb 88 px
  hanging below, bobbing with mic level), thinking (orb docks inside the
  island), reply (468x132 panel: orb left, name + waveform + time, caption),
  approval (468x158 with Allow once / Deny). "Play a whole turn" (P) runs the
  sequence; light/dark desktop toggle. Reduced motion = snap + crossfade.
  Checked: every state on dark and light desktops (screenshots); springs by
  unit test. Motion feel not yet seen by the user. Next after approval: the
  transparent overlay window (Electron, Step 2) to put this on the real desktop.
- User verdict (2026-11-22): island preview "good", direction accepted, but
  expects more changes later. Refined HUD preview: no verdict yet. Neither is
  wired into the live app.

**Latest implementation — 2026-11-21 (Claude Code, implementer this slice):**
The user handed implementation to Claude Code; Codex is paused. Only one
assistant edits at a time.
- Fixed the capture-thread shutdown ownership finding. `PerUserActivationHost.run`
  now joins the `BakshiClapDetector` thread *before* closing the microphone or
  resetting the detector; if the join times out it logs
  `capture_join_timeout=true` and leaves closing to the capture thread's own
  `finally`. A failing `service.stop()` no longer skips the remaining cleanup.
  Files: `voice/background_agent.py`, `voice/tests/test_background_runtime.py`
  (new `test_shutdown_closes_microphone_only_on_capture_thread_after_read`:
  failed before the fix, passes after).
- Checks run: `npm test` exit 0 (Node suite, 215 Python voice tests, launcher
  lifecycle). Typecheck/build not rerun (Python-only change). No live mic,
  speaker, HUD or host restart in this slice; the running host does not include
  this change until restarted. Not committed.
- Still open: reminder STOP semantics (user decision: dismiss vs retry later);
  live 10-turn voice gate (needs the user); hotkey-thread exception hardening
  (unverified lead).
- Next planned: hold-to-talk and a non-focus-stealing mini "drop-down" HUD panel
  (user-approved direction 2026-11-21), after the live voice gate.

**Later the same day (Claude Code), all committed locally, not pushed:**
- `28bf827` encrypted backup/restore: `npm run bakshi:backup` / `bakshi:restore`
  ([docs/BACKUP.md](docs/BACKUP.md)); default destination `E:\BakshiBackups`
  (Google Drive for desktop). The user has not made a first real backup yet
  (needs their password).
- `a372230` Alt+Space thread survives callback errors; status clears on exit.
- Read-only browser `browser.read` / brain tool `read_web_page` on top of
  agent-browser 0.41.2 (pinned; npm install scripts NOT approved — the Windows
  binary ships in the package). Deny-by-default action policy, domain allowlist
  from `<data>/config/browser-allowlist.json`, single-use session, untrusted
  output. [docs/BROWSER_READ.md](docs/BROWSER_READ.md). Live check: example.com
  and a Wikipedia article read in ~26–29 s each; off-site URL refused; no
  leftover processes. No allowlist file has been created in the user's data
  dir, so the tool is not yet offered in their running Bakshi.
- Checks: `npm test` (160 Node, 216 Python, launcher) exit 0; typecheck and
  production build pass.
- User actions pending: update Google Chrome (157 lacked 204 CVE fixes in 158);
  first backup; STOP-on-reminder decision; live 10-turn voice gate; restart the
  host to load today's fixes.
- Next for an implementer: speed up browser reads (reuse one contained session
  per conversation), then the non-focus-stealing mini panel and hold-to-talk.

**Siri-style drop-down panel (Claude Code, 2026-11-21):**
- `voice/mini_hud.py`: `AdaptiveHudController` uses the full HUD only when it is
  already the active, non-minimised window; otherwise it shows a small
  always-on-top Edge app window (`/mini`, title `Bakshi Mini [Local]`) at the
  top-centre of the monitor you are working on, with `SW_SHOWNOACTIVATE`,
  `SWP_NOACTIVATE` and `WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW` — it never takes
  keyboard focus. It hides 4 s after the turn unless re-activated, is prewarmed
  hidden after `models_ready`, and falls back to the full HUD if Edge/the panel
  fails. `BAKSHI_HUD_MODE=full` restores the old behaviour.
- Web: `app/mini/page.tsx`, `components/MiniPanel.tsx` (small orb face, status,
  last heard text, reply, STOP via `/api/voice/interrupt`, "approval needed"
  notice), styles appended to `app/globals.css`.
- Live check on the user's desktop (server started temporarily, then stopped):
  foreground window unchanged, panel visible at [548,12,440,168], no-activate,
  tool-window and topmost flags set, shown in ~0.3 s after a 1.9 s prewarm,
  hidden after the turn. Not yet tried with a real voice turn.
- Checks: 160 Node + 225 Python tests pass; typecheck and production build pass.
  `npm run test:launcher` now fails in this environment because Windows denies
  `Start-Process powershell.exe` (cmd.exe/node.exe start fine; the same test
  passed earlier today). Unrelated to these changes; recheck on the user's own
  terminal.
- Approvals in the panel (follow-up commit): read approvals show ALLOW ONCE /
  ALWAYS / DENY; write approvals show the Windows-dialog hint with CONTINUE /
  DENY. They use exactly the full HUD's requests (`POST /api/bakshi` with
  `confirmationId`, `PATCH /api/conversation`), so a panel click never gains
  more authority than a HUD click and writes still need the trusted channel.
  While `/api/conversation` reports an unexpired pending confirmation the panel
  is not auto-hidden (rechecks every 2 s, at most 5 min; any error = hide).
  Approving from the panel yields a text reply, not speech (same as the HUD).
  Layout verified at 440x168; live confirmation flow not exercised (would need a
  real cloud model call). Face is now a circular orb.
- Known gaps: reminders do not use the panel yet.

**Wake word / clap reliability (Claude Code, 2026-11-21):** user live test:
Alt+Space instant, but "Hey Bakshi" and claps often need 5–6 tries.
Code-proven causes and changes (not yet live-verified):
- Wake phrase matcher (`voice/conversation.py`): wake word may follow up to 3
  greeting/hesitation words ("Hello Bakshi", "Uh, hey Bakshi"); split
  recognition ("Hey Bak Shi") joins; look-alikes ("Baxi", "Buxi",
  "Buckshee") count only right after a greeting. Still rejected: "Baxi
  boilers", "Sakshi come here", "I told my friend about Bakshi", "Bakshi's project".
  Hindi/Bengali spellings (बख्शी, বকশী) wake it too.
  Mid-conversation "Hello Bakshi" passes through as a message.
- `voice/wake_word.py`: quiet clips boosted up to +20 dB (hiss below -50 dBFS
  untouched); a candidate arriving while another is being transcribed is
  queued (newest only) instead of dropped; wake VAD threshold 0.5 -> 0.4;
  default `BAKSHI_VOICE_WAKE_SILENCE_MS` 900 -> 600.
- Diagnostics in `activation.out.log`: one `bakshi.voice.wake attempt=...
  clip_ms peak_dbfs gain_db stt_ms` line per candidate (no words unless
  `BAKSHI_VOICE_WAKE_DEBUG=1`), and `bakshi.voice.clap impulse=accepted|rejected
  failed=<checks> peak rms crest ...` at most once a second for loud impulses.
- Clap thresholds deliberately unchanged: a measured laptop clap had crest
  7.18 vs max 7.5 and keyboard 8.0, so tune from the new clap lines, not guesses.
- "Ember Lens" panel redesign (Claude Code, later 2026-11-21): real-window
  captures showed Edge's red title bar covering the old panel and content cut
  off. Now: the host is per-monitor DPI aware (`enable_per_monitor_dpi`; the
  user's display is 125 %/120 DPI and coordinates were being virtualised),
  the window is enlarged and clipped with a rounded `SetWindowRgn` to exactly
  the panel (Edge chrome measured: page 30.4 DIP down, 7.2 DIP in; panel drawn
  4 DIP inside the page; override `BAKSHI_MINI_TITLEBAR_DIP`). Panel is a fixed
  480x136 CSS box in `components/MiniPanel.module.css` (old `.mini-*` rules
  removed from `app/globals.css`); smoked-amber glass, orb in a lens, and
  `components/MoltenSeam.tsx` (canvas line: ripples with mic level while
  listening, bead while thinking, pulses while speaking, honours reduced
  motion). Live capture: no title bar, rounded, focus unchanged. Listening/
  speaking animation not yet seen with real voice. Skills installed for the
  user (outside repo): frontend-design, vercel-react-best-practices,
  web-design-guidelines in `%USERPROFILE%\.claude\skills` (reviewed, text only).
- Superseded by the floating-orb drop-down (user asked for "no box, just the
  orb"): the window is cut with `set_orb_shape` to a circle (centre 150,110,
  r 100 CSS px) plus a caption bubble (10,226)-(290,290) r 18, matching
  `components/MiniPanel.module.css`. The orb is the HUD scene rendered at
  520 px and CSS-scaled to 220 px (smaller renders melt into a solid ball);
  `createOrbScene(..., { voiceDrivenMotion: true })` keeps it still when idle
  or silent and rotates it with the mic level while listening. Bubble shows
  "Start speaking" / "I'm listening" / Thinking / the reply / Stop / approval.
  LWA_COLORKEY transparency was tried and does NOT work on Edge (GPU-rendered);
  an earlier note claiming it worked was a misread of the invisible border.
  `MoltenSeam.tsx` removed. Live capture: orb floats on the desktop with no
  box, focus unchanged. Not yet seen during a real voice turn.
- User still sees "a box" (dark circle + dark bubble). Edge windows cannot be
  per-pixel transparent, so the agreed direction is a truly transparent overlay.
  Step 1 DONE: `/mini?overlay=1` renders with no background: `createOrbScene(
  ..., { transparentBackground: true })` adds a final pass where alpha follows
  brightness (smoothstep 0.06–0.5, premultiplied), page/body backgrounds are
  cleared from code, the caption has no bubble and a dark-edged glow. Verified
  in the browser pane over light and dark backdrops (no square/halo).
  Step 2 TODO: tiny Electron overlay (`electron/overlay.cjs`, pinned version
  >= 2 weeks old): BrowserWindow { transparent, frame:false, focusable:false,
  skipTaskbar, alwaysOnTop 'screen-saver', hasShadow:false, show:false,
  sandbox + contextIsolation }, loadURL(local_base_url + '/mini?overlay=1'),
  showInactive() top-centre of the cursor's display, click-through via
  setIgnoreMouseEvents(true,{forward:true}) toggled by a preload API when the
  pointer is over bubble buttons. Control from the Python host over stdin JSON
  lines ({"cmd":"show"}/{"cmd":"hide"}), spawned once at prewarm.
  Step 3 TODO: `voice/mini_hud.py` uses the overlay when available, falling
  back to the shaped Edge window. Note: never rebuild `.next` while the user's
  Bakshi server runs on :3000 (it 404s their assets); test on another port.
- Next: user repeats "Hey Bakshi" x10 and claps x10, shares those log lines;
  then tune. Larger option: a dedicated streaming keyword spotter (sherpa-onnx
  KWS) instead of Whisper-per-clip for ~instant wake.
- Speed-up (follow-up commit): the panel's hwnd is remembered and re-validated
  by title (`IsWindow` + exact title), and "is the full HUD active?" inspects
  only the foreground window. Live: show time 302 ms -> ~6 ms, same window,
  focus still unchanged. Tests cover stale/reused handles.

**Latest implementation — 2026-11-21:** Claude Code is open on the canonical F:
checkout in the session **BAKSHI checkout code review**, using Opus 5.5 Medium.
The user approved workspace trust. Claude completed a read-only review; Codex
remains the implementation owner. Review details and next task:
[Claude collaboration checkpoint](docs/CLAUDE_REVIEW_2026-11-21.md).
Codex reproduced and fixed the status-event/wake microphone-pause race with a
regression. Baseline: 150 Node / 213 Python, launcher and typecheck passed.
After the Python-only fix: 214 Python passed. Live hardware and host restart are
pending; do not claim the running process already includes this change.
Next: reproduce the capture-thread shutdown/cleanup finding before changing it.
Only one assistant edits at a time. There is no automatic quota-switching service.

**2026-11-21 continuation:** read [the release plan](tasks/plan.md) and
[next-session checklist](tasks/todo.md) first. The immediate target is a small
November Windows preview, not full mobile/holographic production. Reinspect Git
and run current checks; planning/research has not verified new functionality.
The [six-video comparison](docs/SIX_VIDEO_COMPARISON.md) is reference, not a request
to copy competitor code or replace this architecture. Update this top section
with actual implementation results and the next unfinished task each session.

Latest continuation: see **Current continuation — 2026-11-19** below and
[the Alt+Space/reminders handoff](docs/PTT_REMINDERS.md). Older status counts below
are historical, not current verification.

Read this before continuing development. It describes the **current local checkout**, not just the published GitHub branch. Do not clone over it, reset it, discard uncommitted files, or assume the README proves a feature works. Reinspect the code and run tests before making a claim.

## Open this exact checkout

**Canonical live path:** `F:\ultron\Ai-Assistant` (Expansion SSD). Private data: `F:\ultron\data`, models `F:\ultron\models`, Python `F:\ultron\python-env`.

The older Codex mirror at `C:\Users\pesan\Documents\Codex\2026-08-10\https-github-com-sagar-tamang-ultron\work\bakshi-by-sagar-builds` may still open in Cursor as a workspace root — prefer editing and running from `F:\ultron\Ai-Assistant`.

Git remote: `https://github.com/pesanish5-bot/Ai-Assistant.git`. Active engineering branch: `production-pass` (do not force-push).

Never copy `.env.local`, `.bakshi/`, cached voice models, credentials, raw audio, or speaker profiles into a public commit or a handoff prompt. **User action required:** rotate the Gemini API key in Google AI Studio (it appeared in past chat sessions) and confirm the previously exposed OpenAI key is revoked. Update `.env.local` locally only. Do not print key values. This handoff contains no credentials.

## Progress (2026-11-09 companion brief)

Capability matrix: `docs/COMPANION_CAPABILITY.md`. Companion slices B–D are implemented in code (profile, teacher, coach, quiet mode) with unit tests; live mic verification of slice A remains the user gate.

This checkout also contains **uncommitted safety hardening** (inspect `git diff` before continuing):

- Expired 24-hour conversations disappear from local conversation state; they are **not** silently archived into the Vault.
- A static `BAKSHI_SPEAKER_SESSION_VERIFIED` environment value no longer authorizes voice writes. Live session-bound speaker verification is not installed, so voice write approval fails closed.
- Native Windows write approval shows the exact action; a missing/unsafe summary is denied.
- `computer.text.type`, `web.fetch`, and `computer.media.analyze` are not registered or offered by the production brain.
- Live hardware behavior, key rotation, and remote mobile access remain unverified.

### Companion slice A (in progress) — responsive conversation

- Privacy-safe turn latency marks (`mark_*`, `end_silence_observed`, stage durations) without transcripts/audio.
- Earlier speakable units (clause soft-limit 72) for streamed TTS onset.
- Coordinated cancel: `POST /api/voice/interrupt`, HUD STOP + Esc, runtime stamp under `.bakshi/runtime/voice-interrupt.json`; cancels further TTS units and stops Kokoro playback. Cancelled text is not treated as a full spoken reply.
- Mic barge-in is implemented (`voice/barge_in.py`, `BAKSHI_VOICE_BARGE_IN=auto`) with echo guards and auto-disable after false triggers. Synthetic tests pass; **real Echo Dot path is unvalidated** — user must run `npm run voice:barge-in-check`.
- Live-log diagnosis (see `docs/COMPANION_CAPABILITY.md` latency section): STT prewarm, reused Bluetooth speaker stream, speech-start-only capture timeout (20 s utterance budget), unclear-audio recovery, fuzzy wake word + hotwords, quiet-mic normalization.
- All Bakshi private storage now lives on the Expansion SSD (`F:\ultron\`): models, vault/runtime data, Hugging Face/torch cache, and the `bakshi-voice` Python env. `.env.local` points `BAKSHI_DATA_DIR`, `BAKSHI_VAULT_DIR`, `BAKSHI_VOICE_MODEL_DIR`, `BAKSHI_VOICE_PYTHON`, `HF_HOME`, and `TORCH_HOME` there. Keep Expansion attached. `large-v3-turbo` is present under `F:\ultron\models` but **not** default (RAM pressure).
- **2026-11-10 live log check:** a turn captured speech before `stt_warmup` finished (~13.5 s), then HUD `HTTPError` and no completion stages — first listen was racing model warmup. Fix: wake/clap stay muted until `models_ready` after STT-then-TTS prewarm.
- **Still needed:** restart the host, wait for `models_ready` in the log, then re-check latency + audible cancel. C: drive was ~0.17 GB free — free more disk before heavy CUDA use.

### 2026-11-09 intermittent wake/response investigation

- The user reported two consecutive successful live wake → transcript → spoken replies after a restart, but another activation logged `voice_pipeline_unavailable` immediately after STT. Do **not** call intermittent voice reliability solved from the two successes.
- First-turn capture timeout or transcription failure now speaks a short retry message; a silent follow-up timeout still exits quietly. STT failures report exception **types only** through `bakshi.voice.stage`, never audio or transcript content. The next live failure should be classified from these diagnostics.
- `LocalBakshiHttpAdapter` read timeout is now 35 seconds rather than 90; this bounds a stalled local model connection but does not yet provide true cancellation during a blocked HTTP read.
- Next.js build workers are capped at 2 in `next.config.ts`: the 14-worker build ran out of memory while voice was active; the 2-worker production build passed.
- Verification: 92 Node tests, 142 Python voice tests, launcher tests, typecheck, and 2-worker production build passed (the Python changes after the build were covered by the 142 voice tests).
- The HUD/activation host was restarted on `http://localhost:3000`; the user-controlled Voice switch was observed **Off** afterward. Do not silently turn it On. Obtain a live repeat with Voice On and inspect the new failure-type logs before tuning VAD or replacing STT.

## Earlier implementation history (2026-11-08)

### Phase 0 — Protect existing work — DONE
Secrets scan clean; unpublished work committed in six chunks; CI workflow; pushed.

### Phase 1 — Voice latency streaming — DONE (code; live mic eval still needs user)
Gemini SSE streaming → NDJSON `/api/bakshi` → sentence-chunked Kokoro. Capture capped at 12s. Mic-loss HUD event.
**Unverified on hardware:** audible first-audio speedup, 30–50 phrase WER. Run `python -m voice.evaluate_stt --live` privately when ready.

### Phase 2 — Activation route gap — DONE
`POST /api/activation` requires Bearer event token **or** same-origin HUD; publishes `activation.changed`.

### Phase 3 — Internet access — DONE (needs Brave API key from user)
`web.search` remains available with a Brave key. `web.fetch` is temporarily disabled in production pending network hardening.

### Phase 4 — Trusted confirmation channel — DONE (code; native dialog + live voice stamp need user)
Writes need launcher Bearer stamp or native MessageBox; voice yes only for reversible + speaker verified; `.bakshi/state/actions.log`.

### Phase 5 — Computer use (PC action tools) — DONE (code; hardware needs user)
- Allowlisted `computer.app.open`, `computer.window.focus` (edit `.bakshi/config/computer-allowlist.json`; example in `config/computer-allowlist.example.json`).
- `computer.media.play` — YouTube/Spotify search URL templates only.
- `computer.media.analyze` — currently disabled in production pending network hardening.
- `computer.text.type` — currently disabled in production pending reliable target binding.
- Brain honesty + `needs*` gates + runTool re-checks. No unrestricted shell.

### Phase 6 — Tailscale mobile remote — DONE (code; Tailscale install needs user)
- `scripts/start-bakshi.ps1 -Tailscale` binds Next to Tailscale IPv4 only (never `0.0.0.0`).
- Hashed device tokens (`.bakshi/state/device-tokens.json`); minted once at Tailscale start.
- `authorizeRuntimeRequest` + separate remote rate limits; mobile layout + device-token unlock gate.
- Docs: `docs/TAILSCALE_REMOTE.md`. Device token can stamp **reversible** writes; consequential stays PC-only.

### Phase 7 — ADB phone actions — DONE (code; pairing + unlocked phone need user)
- `android.battery.status` (read).
- `android.app.open` (allowlisted packages via `adb monkey`).
- `android.media.key` (play/pause, volume up/down).
- Tool copy states: unlocked + ADB-authorized only. **No unlock, credential entry, or auto-messaging.**

### Phase 8 — Polish — DONE (code)
- Hindi/Bengali router phrases + Unicode normalize; `needs*` multilingual hints.
- Conversation TTL raised to **24h**; expired sessions are removed without automatic Vault archiving.
- HUD polling replaced by `/api/hud-stream` SSE (conversation + interaction).
- Morning-brief Vault writes skip identical same-day content.

## Verification (this session)
- Re-run `tsc --noEmit` and Node/voice tests after companion slice edits.
- Live mic timings: not collected yet.

## Still for the user (hands required)
1. Rotate Gemini / confirm old OpenAI revoked
2. Add `BRAVE_SEARCH_API_KEY` if live web answers are wanted
3. Copy `config/computer-allowlist.example.json` → `.bakshi/config/computer-allowlist.json` and edit paths
4. Install Tailscale on PC + phone; start with `-Tailscale`; paste the printed device token on the phone
5. Voice write approval needs a real, live session-bound speaker verifier; do **not** use a static environment flag.
6. ADB: set `BAKSHI_ADB_PATH`, authorize one unlocked device; never expect lockscreen bypass
7. Live mic WER / MessageBox / phone monkey checks on hardware. Focused-window typing is disabled pending target binding.
8. Ten short live conversations; note `bakshi.voice.stage` mark timings only (no transcripts in shared notes). Try STOP / Esc while Bakshi is speaking.

## Architecture reality
- No general shell, GUI click-automation beyond focus/type/SendKeys, email send, or phone unlock.
- Loopback UI alone cannot unlock writes; launcher token, device token (reversible only), or native dialog required.
- Web/media results are untrusted data.
- Streaming is skipped when tools are offered for a turn.
- Media “play” opens allowlisted search URLs; it does not guarantee in-app playback.

## Next exact task
1. User: finish verifying slice A on hardware (latency marks + cancel + WER).
2. User: try companion commands live — profile, one lesson, one agreement, quiet mode.
3. Rotate exposed API keys; add Brave key / allowlist / Tailscale only if those features are wanted.

## Current continuation — 2026-11-19

Active checkout: `F:\ultron\Ai-Assistant`, branch `production-pass`.
Cursor stabilization was already committed as `fe1310c` (not pending).
Before continuation, all 11 pending files were copied to
`F:\ultron\checkpoints\ux-resume-20261119-011159`. No reset or push was performed.

Alt+Space tap-to-talk and local reminders are now connected to the existing voice
host. See [PTT_REMINDERS.md](docs/PTT_REMINDERS.md) for commands, limitations,
automated results and the pending real-device checklist. Preserve the existing
voice/quiet switches; do not switch the microphone on without the user's action.

The original pending calendar wiring caused a TypeScript error. Calendar and
screen/clipboard draft registrations were removed from the active runtime while
their files and optional calendar config remain preserved. Do not enable them
just because the files exist: those next-stage features need separate review.
OpenWakeWord and audio profile drafts also remain unconnected.
