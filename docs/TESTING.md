# Bakshi: first tester session

This Windows preview is for 2–3 invited testers, not a finished public product.
New tester? Read [BETA.md](BETA.md) first: current status, known issues and what to try.
For everyday commands and controls, see the [Bakshi user guide](USER_GUIDE.md).
It combines voice/text conversation, local time, timers, memory and narrowly
approved computer actions. Expect rough edges; report what actually happened.

## Before starting

Follow [SETUP.md](SETUP.md) in a reviewed checkout. Use your own provider key,
privately in `.env.local`, and your own local data/model/Python folders. Do not
copy the owner's keys, Vault or personal data. Run the doctor first, then:

```powershell
.\scripts\start-bakshi.ps1
```

Use a quiet room and the intended microphone/speaker. Turn **Voice On** in the
HUD and wait for readiness before speaking. If startup fails, don't disable
Windows security or blindly allow an executable—ask the owner for help.

### What happens to your data

- Wake detection, STT, Silero VAD and Kokoro TTS (English voices, plus Hindi
  voices with the multilingual Kokoro v1.0 model) run locally. Voice capture
  uses temporary local audio; normal conversation does not permanently archive
  recordings or send audio to the conversational model. Camera frames, if
  gestures are explicitly enabled, are processed locally.
- General conversation text and recent eligible context go to your selected AI
  provider. Fixed tone/coaching choices and approved tool/Vault context may also
  be shared. `start lesson` sends the selected topic title. Do not speak secrets.
  Provider retention is governed by that provider, not this local application.
- Conversation history persists locally in the configured data folder. Sessions
  become ineligible after 24 hours idle and are cleaned on later loading/saving;
  this is **not** automatic secure deletion while Bakshi is stopped. Clear Chat
  clears the current session, not saved Vault notes or all stored data.
- Cloud sharing of protected read-tool context requires its scope-specific
  approval. Use Access to review/revoke saved grants. Reject unexpected actions.
  There is no always-on screen monitoring. Screenshot, window text, click/type
  and clipboard each need **Yes** in the white Windows box every time before
  anything runs or is sent; switch them off in the HUD **Features** panel or
  with `=0` in `.env.local`. Web lookup, if used, shares a query/URL with the
  configured service/site. It is not an offline-only product.
- The report command below does not send or upload anything. You decide whether
  to share its ZIP after inspecting it.

## Ten-minute first session

1. Say **“Hey Bakshi, what time is it?”** Check that the HUD shows the words,
   the time matches your PC, and you hear the complete response.
2. Ask **“What can you help me with?”**, then ask **“Can you make that shorter?”**
   when it returns to listening. Note any lost follow-up or unrelated answer.
3. Ask **“Set a timer for twenty seconds.”** Wait silently. It should confirm
   and announce completion once. Record missing or repeated announcements.
4. While a longer answer plays, press **Esc** or click **Stop**. Speech should
   stop and recover normally. Try spoken interruption separately; do not assume
   barge-in works with every speaker/Bluetooth setup.
5. Turn **Quiet Mode On**. Say the wake word and clap twice: neither should
   activate Bakshi. Type a simple question; text should still work. Turn Quiet
   Mode Off using its HUD button or type `quiet mode off`, then test wake again.
6. From another application try **Alt+Space**, then speak a short question.
   Record shortcut conflicts or a HUD that fails to come forward.
7. Turn Voice Off and type a question. Text must still work. Leave Voice Off
   when finished unless you deliberately want continuous local listening.

For failures, note the step, approximate time, what you expected, what the HUD
actually showed and whether you heard audio. Don't include passwords/private
messages in your examples. A passed session is useful evidence, not a promise
of production reliability.

## Make a problem report

Run in the same checkout you tested (or use `-ProjectRoot` for that checkout):

```powershell
.\scripts\bakshi-report.ps1 -Preview
.\scripts\bakshi-report.ps1
```

Preview lists the exact fixed source list without creating directories, running
the doctor, capturing audio or writing a report. Export prints the archive path
and size. The default is `<data folder>\reports\bakshi-report-YYYYMMDD-HHMMSS.zip`;
a short suffix avoids overwriting an existing report. To choose another folder:

```powershell
.\scripts\bakshi-report.ps1 -OutputDirectory "$env:USERPROFILE\Desktop\BakshiReports"
```

The ZIP contains only doctor JSON; app/git/release/OS/PowerShell/Node/Python
version metadata; voice status, benchmark and activation-control JSON; Quiet
Mode state; and the last 400 lines of five specified runtime logs. Reads are
bounded to 2 MB per file. Missing/unreadable files are noted, and malformed JSON
is replaced with an omission note. `README.txt` lists included/excluded sections.

It excludes `.env.local`, conversation files, journal, grants, reminders, Vault,
models, audio, `processes.json` and every non-allowlisted file. Known credential
and speaker-name values, Bearer tokens, profile paths, Windows user/computer
names and emails are filtered **before** archive contents are written. No raw
logs are staged in another folder. A diagnostic timeout may leave its child
probe running; inspect Task Manager before retrying.

**Inspect every file before sharing.** Filtering is not guaranteed anonymity:
test phrases, application paths, other names or error details can remain. Send
only to the project owner using your agreed channel; the script never sends it.
Do not commit reports. Delete them when no longer needed. Keep reports in a
private, ordinary local folder, not a shared or linked directory.

## Check beta usage targets

From the tested checkout, run `npm run bakshi:beta-report` or
`npm run bakshi:beta-report -- --days 14`. The default is seven local
calendar days including today (range: 1–90). If you configured a custom data
directory only in `.env.local`, set `$env:BAKSHI_DATA_DIR` to that same folder in
PowerShell before running; this command does not load the dotenv file.

The command reads the current and three rotated voice timing logs and the local
action log. It prints counts and first-audio-write latency to stdout without
copying logs, writing files, uploading anything, or showing transcripts, paths
or project names. It groups timed replies into sessions after gaps over 30
minutes. Missed wakes, failed or silent replies, audible playback, and live
approval safety still need separate checks; passing these numerical targets
does not certify beta readiness.

## Five feedback answers

1. Did it hear you correctly most of the time? (yes / sometimes / no)
2. Was it fast enough? (yes / a bit slow / too slow)
3. What broke or confused you?
4. What would you use it for every day?
5. Would you keep it installed? Why or why not?

## Known limits

See [CHANGELOG.md](../CHANGELOG.md). Its ~4.7-second speech-end-to-audio figure
is an earlier owner-machine observation, **not** a measurement on your PC. The
ten-turn live gate and a clean second-PC setup still need evidence. Wake/STT,
Bluetooth playback and interruption depend on hardware/noise. The 12 voices are
English; Hindi replies use a separate Hindi voice (no Bengali voice yet). The
desktop island requires a separately approved Electron download and can be
blocked by antivirus; the browser HUD is separate. General email/WhatsApp
sending, arbitrary computer control and arbitrary web fetching are not
supported promises.

## Maintainer verification — 2026-11-27

From the isolated tester-kit worktree, only a preview was run against the real
owner installation; **no real report ZIP or log content was copied**:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/bakshi-report.ps1 -ProjectRoot D:\bakshi\Ai-Assistant -Preview
```

```text
Preview only: no files written, no diagnostic processes started.
doctor.json: generated on export (read-only, no audio)
metadata.json: generated on export (versions and git identity)
README.txt: generated on export
.bakshi-release.json: not present (omitted)
runtime/voice-status.json: present
runtime/voice-benchmark.json: present
runtime/activation-control.json: present
runtime/activation.out.log: present; last 400 lines, bounded to 2 MB
runtime/activation.err.log: present; last 400 lines, bounded to 2 MB
runtime/server.out.log: present; last 400 lines, bounded to 2 MB
runtime/server.err.log: present; last 400 lines, bounded to 2 MB
runtime/voice-timings.log: present; last 400 lines, bounded to 2 MB
state/quiet-mode.json: present
Excluded: environment files, conversations, journal, permissions, reminders, Vault, models, audio, processes.json and all files outside the fixed list.
```

Automated checks use temporary fake data. Report tests: 80 assertions; setup
tests: 150 assertions; launcher/portable-discovery and release tests passed in
Windows PowerShell 5.1. No installs/downloads, voice recordings, model loading,
or application build ran in this task. Real friend-PC setup, voice and report
review remain pending after Claude's branch review.

## Verify PowerShell tests outside the sandbox

`tests/setup-scripts.test.ps1` and `tests/windows-helper.test.ts` need a real
PowerShell session. Agent sandboxes cannot run these tests.
If a reviewer reports **FIX FIRST** based on these files alone, check the
tests on the owner's PC.

## Rerun Node tests on a low-RAM PC

When RAM is low, `npm run test:node` can crash whole test files with
`VirtualAlloc failed` before they report results. Rerun the affected files
one at a time. This example reruns the router tests from the checkout.

```powershell
node --test --test-concurrency=1 tests/router.test.ts
```

### Node tests in Agent Room worktrees without `node_modules`

In an Agent Room worktree with no `node_modules`, `npm run test:node` reports
one failure from each of these files while resolving dependencies:

- `tests/hand-tracker-lifecycle.test.ts` imports `@mediapipe/tasks-vision` ([package.json:41](../package.json#L41)).
- `tests/overlay-window.test.ts` resolves `electron` during test setup ([package.json:53](../package.json#L53)).

These module resolution errors indicate missing packages in the worktree.

## Suggested follow-ups

- Claude can wire report tests/the report command into `package.json`; it was
  intentionally not changed here. The doctor has its own discovery logic: keep
  `BAKSHI_VOICE_PYTHON` explicit until a later scoped unification.
- Update stale README/CHANGELOG claims: setup is now implemented but clean-PC
  success remains unverified; README's “barge-in/streaming not implemented”
  sentence predates the newer implementation. Code existence is not live proof.
- Shared Python discovery is defined in `start-bakshi.ps1` and dot-sourced by
  `voice-tool.ps1` without launching anything. An invalid explicit Python path
  fails closed, rather than silently choosing another interpreter. Discovery
  checks existence only; the doctor checks Python/package versions.
- Redaction is a bounded best-effort export, not a DLP service. Review reports
  manually. Symlinks/junctions are refused, but checks do not defend against a
  malicious local process swapping filesystem paths mid-export.
- A separate patch can improve git metadata on a worktree whose common repo is
  untrusted by Git. This tool reports it unavailable instead of changing global
  safe-directory settings. No files outside this task's allowlist were changed.
