# Codex task: setup script + "doctor" so Bakshi can run on a second Windows PC

Paste everything below the line into Codex. Start Codex in
`F:\ultron\codex-setup`, not in the main folder.

---

You are working on BAKSHI, a local Windows voice assistant: a Next.js 16 +
TypeScript HUD/brain (Node 24) plus a Python 3.12 voice host (faster-whisper,
sherpa-onnx Silero VAD, Kokoro TTS). Today it only runs on its owner's PC
because paths, the Python env, models and keys were set up by hand. Your job:
make a fresh Windows PC able to get there, safely, with clear messages.
Another assistant (Claude Code) is editing the main checkout at the same time
and will review your branch afterwards. Follow these rules exactly.

## Where you work

- Work ONLY in the git worktree `F:\ultron\codex-setup` on branch
  `codex/setup-doctor`. It already exists; do not create another.
- Never touch `F:\ultron\Ai-Assistant` (main checkout, running Bakshi) or
  `F:\ultron\data`, `F:\ultron\models`, `F:\ultron\python-env` (the owner's
  real data, models and Python). You may READ them to learn what a working
  install looks like; never write, move or delete anything there.
- git: `git -c safe.directory=F:/ultron/codex-setup ...`. Never switch
  branches, rebase, stash, reset, merge or push. Never delete the worktree.
- Do not install, download or update anything yourself while working (no
  npm/pip install, no model downloads, no winget). The scripts you write may
  offer to do so for a future user, behind an explicit switch (see below).

## Files you may create or change

New files only:
- `scripts/bakshi-doctor.ps1`
- `scripts/setup-bakshi.ps1`
- `tests/setup-scripts.test.ps1`
- `docs/SETUP.md`

Do NOT edit any existing file (not `package.json`, `README.md`,
`start-bakshi.ps1`, `.env.example`, Python or TypeScript code). If you think an
existing file needs a change, write the exact suggestion in `docs/SETUP.md`
under "Suggested follow-ups" instead.

## Read first

`README.md` (setup sections), `.env.example`, `scripts/start-bakshi.ps1`,
`scripts/voice-tool.ps1`, `tests/launcher-scripts.test.ps1` (test style),
`voice/requirements-stage2.txt`, `voice/requirements-stage3.txt`,
`voice/download_stage3_models.py`, `voice/stage2_stt_check.py`,
`docs/TROUBLESHOOTING.md`. Match the existing PowerShell style (Windows
PowerShell 5.1 compatible: no `??`, `?.`, ternaries or `&&`).

## 1. `scripts/bakshi-doctor.ps1` (read-only)

Checks everything Bakshi needs and prints one line per check:
`[OK]`, `[WARN]` or `[FAIL]`, a short plain-English reason, and, for anything
not OK, the exact fix (a command or a sentence). Ends with a summary and exits
0 when there is no FAIL, 1 otherwise. `-Json` prints the same results as JSON
for other tools.

Parameters: `-ProjectRoot` (default: the repo the script lives in) and
`-DataRoot` (default from `.env.local` `BAKSHI_DATA_DIR`, else
`<ProjectRoot>\.bakshi`). Read settings from `.env.local` the way
`start-bakshi.ps1` does.

Checks, at least:
- Windows 10/11, PowerShell version; free disk space on the project and data
  drives (warn under 10 GB).
- Node.js present and major version ≥ 24; `node_modules` installed (look for
  `node_modules/next/package.json`) and matching `package.json` versions.
- Python: `BAKSHI_VOICE_PYTHON` (or a sensible default) exists, is 3.12.x, and
  can import faster_whisper, numpy, sounddevice, soundfile, sherpa_onnx at the
  versions pinned in `voice/requirements-stage3.txt` (run one short python
  `-c` check with a timeout; never import heavy models).
- Voice models present under `BAKSHI_VOICE_MODEL_DIR`: work out the exact
  expected files from the download/check scripts (faster-whisper model,
  `sherpa-onnx/silero_vad.onnx`, Kokoro files). Report what's missing.
- `.env.local` exists; `BAKSHI_LLM_PROVIDER` set; the matching key variable
  is present and non-empty. **Never print, log or return any key value or
  its length**: only "present" / "missing". Treat any variable whose name
  contains KEY, TOKEN, SECRET or PASSWORD as secret.
- Data dir exists and is writable (create and delete a temp file inside it).
- Port 3000 free, or already used by a running Bakshi (say which).
- At least one microphone and one speaker visible (via a short python
  `sounddevice.query_devices()` call); names only.
- Optional, WARN only: NVIDIA GPU (nvidia-smi) for faster speech; Tailscale;
  third-party antivirus (read `root/SecurityCenter2 AntiVirusProduct` names)
  with a note that some (e.g. 360 Total Security) block the unsigned
  `electron.exe` used by the desktop island, and how to allow it.

Must be safe to run any time: no writes outside the temp-file check, no
network calls, no process kills, every external call has a timeout.

## 2. `scripts/setup-bakshi.ps1`

Default run is a **plan only**: runs the doctor, then prints the ordered steps
it WOULD take to fix each FAIL, and changes nothing. With `-Apply` it performs
only these steps, each after printing what it is about to do:
- `npm ci` (or `npm install` if no lockfile) in the project root;
- create a Python 3.12 venv at the chosen `-PythonEnv` path (default
  `<DataRoot>\..\python-env`) if missing, using an existing `py -3.12` /
  `python3.12`, then `pip install -r voice/requirements-stage3.txt`;
- copy `.env.example` to `.env.local` if missing (never overwrite an existing
  one) and tell the user which lines to fill in, without asking for or
  touching keys;
- create the data dir;
- download voice models by calling the repo's own existing download scripts,
  only with `-Apply -DownloadModels`.
It must never install Node or Python itself (tell the user the official
download page and the version needed instead), never touch the registry,
startup items, firewall, antivirus or services, never run as admin (refuse if
elevated, with a clear message), and be idempotent: running it twice is safe.
Finish by running the doctor again and printing the result.

## 3. Tests: `tests/setup-scripts.test.ps1`

Same style as `tests/launcher-scripts.test.ps1`. Use temporary fake project/
data folders, fake `.env.local` files and stub executables or injected
functions so tests never install, download, or touch the owner's real
folders. Cover at least:
- secrets are never printed: put `GEMINI_API_KEY=test-secret-value-123` in a
  fake `.env.local` and assert that string never appears in output or JSON;
- missing `.env.local`, missing provider key, wrong Node major, missing
  python, missing model file each produce FAIL with a fix line;
- a fully fake-healthy setup exits 0 with no FAIL;
- `-Json` output parses and has `name`, `status`, `message`, `fix` per check;
- `setup-bakshi.ps1` without `-Apply` changes nothing (compare folder
  listings before/after) and never overwrites an existing `.env.local`;
- refuses to run elevated (inject the elevation check).

Run with:
```
powershell -NoProfile -ExecutionPolicy Bypass -File tests/setup-scripts.test.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File tests/launcher-scripts.test.ps1
```
Both must pass. Also run the real doctor once, read-only, against the main
install so the owner sees a realistic report:
```
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/bakshi-doctor.ps1 -ProjectRoot F:\ultron\Ai-Assistant -DataRoot F:\ultron\data
```
Paste that output into `docs/SETUP.md` (it must contain no secret values).

## 4. `docs/SETUP.md`

Short and plain, for a non-expert tester: what to install first (Windows
10/11, Node 24, Python 3.12, about N GB free), the exact commands in order
(doctor, setup plan, setup -Apply, fill `.env.local`, doctor again, start),
what each FAIL means, the sample doctor output, and "Suggested follow-ups".

## When you finish

1. Commit on `codex/setup-doctor` with clear messages, each ending with a
   `Co-Authored-By:` line for Codex. Do not push.
2. Final message: the commits, the files, the test results, anything you were
   unsure about, so Claude knows where to look hardest.

If these instructions conflict with what you find in the code, stop and
explain instead of guessing. Never weaken a safeguard to make a test pass.
