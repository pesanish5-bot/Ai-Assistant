# Codex task: tester kit (portable launcher, problem report, tester guide)

Paste everything below the line into Codex. Start Codex in
`F:\ultron\codex-tester-kit`, not in the main folder.

---

You are working on ULTRON, a local Windows voice assistant (Next.js 16 +
TypeScript on Node 24, Python 3.12 voice host). Your previous task added
`scripts/ultron-doctor.ps1` and `scripts/setup-ultron.ps1`; Claude reviewed and
merged them. Thank you. This task gets Ultron ready for 2–3 friends to test it
on their own Windows PCs. Claude Code is editing the voice code in the main
checkout at the same time and will review your branch afterwards.

## Where you work

- ONLY the git worktree `F:\ultron\codex-tester-kit`, branch
  `codex/tester-kit`. It exists already; do not create another.
- Never touch `F:\ultron\Ai-Assistant` (main checkout), `F:\ultron\Ultron-Release`
  (the owner's running daily copy), or write to `F:\ultron\data`,
  `F:\ultron\models`, `F:\ultron\python-env`. You may READ `F:\ultron\data\runtime`
  to see real log formats; never copy real log content into the repo.
- git: `git -c safe.directory=F:/ultron/codex-tester-kit ...`. No branch
  switching, rebase, stash, reset, merge or push. Never delete the worktree.
- No installs or downloads. Windows PowerShell 5.1 compatible (no `??`, `?.`,
  ternaries, `&&` inside scripts). Match the style of the existing scripts.

## Files you may change

- `scripts/start-ultron.ps1` (only the voice-Python discovery, see 1)
- `scripts/voice-tool.ps1` (only voice-Python discovery)
- `tests/launcher-scripts.test.ps1` (add tests; keep every existing assertion)
- new `scripts/ultron-report.ps1`
- new `tests/report-scripts.test.ps1`
- new `docs/TESTING.md`

Nothing else: not `package.json` (Claude wires npm commands), not
`voice/`, `core/`, `app/`, `components/`, not the doctor/setup scripts. Put
suggestions for other files under "Suggested follow-ups" in `docs/TESTING.md`.

## 1. Portable voice-Python discovery

`start-ultron.ps1` still falls back to the owner's `F:\ultron\python-env\python.exe`,
and `voice-tool.ps1` does not find the venv that `setup-ultron.ps1` creates.
Make both use the same order, in one shared way that the tests can call:
1. `ULTRON_VOICE_PYTHON` (from `.env.local` / environment);
2. the setup default: `<parent of the data dir>\python-env\Scripts\python.exe`
   (data dir resolved exactly as the launcher already resolves it);
3. a conda-style `<parent of the data dir>\python-env\python.exe`
   (this keeps the owner's current install working without the F: literal);
4. `%USERPROFILE%\.conda\envs\ultron-voice\python.exe`;
5. `python.exe` on PATH last.
Remove the hard-coded `F:\ultron\...` literal. Error messages must say which
setting to change. Prove with tests (temporary folders, no real Python needed:
fake `python.exe` files are enough for discovery) that each step is chosen in
order and that the owner's layout (data `X:\ultron\data`, Python
`X:\ultron\python-env\python.exe`) still resolves.

## 2. `scripts/ultron-report.ps1` — problem report for testers

One command a tester runs after something goes wrong; it writes a zip they can
send the owner. Output: `<data dir>\reports\ultron-report-<yyyyMMdd-HHmmss>.zip`
and prints its path and size. `-OutputDirectory` overrides the folder. `-Preview`
lists exactly which files/sections would be included and changes nothing.

Include ONLY:
- doctor JSON (`scripts/ultron-doctor.ps1 -Json -NoWriteProbe`);
- app version (`package.json` version), git commit/tag if available,
  `.ultron-release.json` if present, Windows/PowerShell/Node/Python versions;
- from `<data>\runtime`: `voice-status.json`, `voice-benchmark.json`,
  `activation-control.json`, and the last 400 lines of `activation.out.log`,
  `activation.err.log`, `server.out.log`, `server.err.log`, `voice-timings.log`;
- `quiet-mode.json` from `<data>\state`.

NEVER include: `.env.local`, anything under `<data>\state` except
`quiet-mode.json` (conversations, journal, permissions, reminders are private),
the Vault, models, audio, `processes.json`, or any other file.

Redact before writing into the zip, in every included text:
- the value of every variable from `.env.local` and the process environment
  whose name matches `KEY|TOKEN|SECRET|PASSWORD|SPEAKER_NAME` -> `[redacted]`;
- `Bearer <anything>` -> `Bearer [redacted]`;
- the user's profile path (`C:\Users\<name>`, also with forward slashes and
  JSON-escaped backslashes) -> `%USERPROFILE%`;
- the Windows user name and computer name -> `[user]` / `[computer]`;
- e-mail addresses -> `[email]`.
Add `README.txt` inside the zip listing what is included, what was redacted
and what was deliberately left out. Never print any secret, even in errors.
Write the zip atomically (temp file, then move). Never upload or send anything.

## 3. Tests: `tests/report-scripts.test.ps1`

Temporary fake project/data folders only. Cover at least:
- a fake `.env.local` with `GEMINI_API_KEY=test-secret-abc123` and
  `ULTRON_SPEAKER_NAME=Test Person`: neither value appears anywhere in the zip;
- a log line containing `Bearer abc.def`, `C:\Users\someone\x`,
  `C:\\Users\\someone\\x`, `someone@example.com`, the current user and
  computer names: all redacted in the zip;
- files under `state\` other than `quiet-mode.json` (conversations.json,
  journal\*.jsonl, reminders.json) and `.env.local` are never in the zip;
- only the last 400 lines of a 1,000-line log are included;
- `-Preview` writes nothing (folder listing unchanged);
- missing optional files are reported as "not present", not errors.

Run:
```
powershell -NoProfile -ExecutionPolicy Bypass -File tests/report-scripts.test.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tests/launcher-scripts.test.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tests/setup-scripts.test.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tests/release-scripts.test.ps1
```
All must pass. Also run `scripts/ultron-report.ps1 -Preview` once against
`-ProjectRoot F:\ultron\Ai-Assistant` (read-only) and put its output in the doc.
Do not generate a real zip from the owner's data.

## 4. `docs/TESTING.md` — guide for friend testers

Plain and short:
- what Ultron is and what it does/doesn't do with their data (audio and
  transcripts stay local except the conversation text sent to the chosen AI
  provider; read README "privacy"-related sections and state only what the
  code does);
- setup via `docs/SETUP.md`, then a 10-minute first session: turn Voice on,
  "Hey Ultron, what time is it?", a follow-up, a timer, Stop/Esc, Quiet Mode,
  a typed question;
- how to send a problem report (the command above) and what it contains;
- the 5 feedback questions, numbered, each answerable in one line:
  1. Did it hear you correctly most of the time? (yes / sometimes / no)
  2. Was it fast enough? (yes / a bit slow / too slow)
  3. What broke or confused you?
  4. What would you use it for every day?
  5. Would you keep it installed? Why or why not?
- known limits (from `CHANGELOG.md`).

## When you finish

Commit on `codex/tester-kit` with clear messages ending in a `Co-Authored-By:`
line for Codex. Do not push. Final message: commits, files, test results, and
what you were unsure about so Claude knows where to look hardest. If the
instructions conflict with the code, stop and explain. Never weaken a
safeguard or an existing test to make something pass.
