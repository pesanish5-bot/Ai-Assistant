# Set up Ultron on another Windows PC

Use a reviewed copy of this repository. These tools do not change the assistant,
register startup tasks, alter Windows security, or install Node/Python for you.
Do not run setup as Administrator. Stop Ultron normally before using `-Apply`.

## Install first

- Windows 10/11; use an OS that still receives security updates.
- [Node.js 24](https://nodejs.org/en/download) and
  [Python 3.12 with the Windows launcher](https://www.python.org/downloads/windows/).
- A microphone and speaker, with microphone access allowed in Windows Settings.
- A local drive with **about 20 GB free recommended** for dependencies, caches
  and the small voice model. Larger models need more. This is planning headroom,
  not a measured installation size. The doctor warns below 10 GB per drive.

Open a normal PowerShell window in your Ultron checkout. Replace the example
paths below with your own. Keep private data/models/Python outside the source
checkout. Never copy someone else's `.env.local`, Vault or biometric data.

## Commands, in order

1. Inspect the machine and preview setup. Neither command below writes files.
   Initial FAILs are expected on a fresh PC.

   ```powershell
   .\scripts\ultron-doctor.ps1 -NoWriteProbe
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env
   ```

2. Read the plan. To authorize dependency installation and folder creation:

   ```powershell
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env -Apply
   ```

   No voice models are downloaded yet. Existing `.env.local` is never edited or
   overwritten. An existing non-venv folder is never replaced. If setup stops,
   earlier completed steps remain; it does not roll back or delete your files.

3. Open `.env.local` in your editor privately. Set these lines to your paths:

   ```dotenv
   ULTRON_DATA_DIR=C:\UltronData\data
   ULTRON_VAULT_DIR=C:\UltronData\data\vault
   ULTRON_VOICE_PYTHON=C:\UltronData\python-env\Scripts\python.exe
   ULTRON_VOICE_MODEL_DIR=C:\UltronData\models
   ULTRON_VOICE_STT_MODEL=small
   ULTRON_LLM_PROVIDER=gemini
   GEMINI_API_KEY=
   ```

   Fill the last line with your own key **in that local file only**. Never send
   it to chat or commit it. Keep `ULTRON_LOCAL_EVENT_TOKEN` blank: the launcher
   creates its own temporary token. Other supported providers and settings are
   documented in `.env.example`. A key-presence check does not prove the key is
   valid, rotated, or has quota. This doctor never contacts a provider.

4. Preview again, then explicitly authorize model downloads if needed:

   ```powershell
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env
   .\scripts\setup-ultron.ps1 -DataRoot C:\UltronData\data -PythonEnv C:\UltronData\python-env -Apply -DownloadModels
   .\scripts\ultron-doctor.ps1
   ```

   Downloads use the repository's existing faster-whisper and Silero/Kokoro
   downloaders (Hugging Face/GitHub). Dependencies use the configured npm/Python
   registries. `-DownloadModels` without `-Apply` does nothing. A final FAIL may
   require correcting settings or connecting hardware, not reinstalling.

5. When required checks pass, start the existing launcher:

   ```powershell
   .\scripts\start-ultron.ps1
   ```

   Open the HUD, turn Voice On, and wait for model readiness. Check one spoken
   question, a follow-up, and stopping speech. Device names being visible does
   **not** prove permission, capture quality, audible playback, wake accuracy,
   CUDA inference, or conversational latency.

### Optional desktop island / Electron

Setup uses `npm ci --ignore-scripts --no-audit --no-fund` (or `npm install` if
there is no lockfile). Dependency lifecycle scripts stay disabled, including
Electron's executable download. Node packages can therefore pass while the
optional desktop island still lacks its binary. This is intentional.

Before downloading Electron 45.2.3, ask the owner, review its source/version and
the repository's desktop instructions, and obtain separate approval for that
postinstall step. These scripts never run it or change antivirus exclusions.
The browser HUD/voice host do not require enabling arbitrary dependency scripts.

## Reading the result

Each check has `name`, `status`, `message`, `fix`. `[FAIL]` needs attention;
`[WARN]` is optional or an explicitly unverified check. Exit code is 1 for any
FAIL, otherwise 0. For structured output:

```powershell
.\scripts\ultron-doctor.ps1 -Json -NoWriteProbe
```

| Check | What to do when it fails |
| --- | --- |
| Windows / PowerShell / drive | Use a supported Windows PC, PowerShell 5.1+, and reconnect the selected local drive. UNC/mapped network paths are not supported. |
| Node | Install Node 24+, reopen PowerShell, retry. Setup never installs it. |
| Node packages | Stop Ultron, then use setup `-Apply`. Exact pins are checked; semver ranges, transitive integrity and binary postinstalls are not. |
| Python / packages | Install Python 3.12 and create a new venv using setup. Correct `ULTRON_VOICE_PYTHON`; pinned versions/imports must match. Never overwrite an existing unrelated environment. |
| Provider / key | Fill `.env.local` privately. Only presence is checked; never post the key. |
| STT / Silero / Kokoro assets | Correct the model path, then explicitly use `-Apply -DownloadModels`. Assets are inspected, not loaded; presence alone is not an integrity/quality guarantee. |
| Data | Connect the drive or create the folder via setup. Without `-NoWriteProbe`, doctor creates/deletes only its uniquely named `.ultron-doctor-*.tmp` probe. |
| Microphone / speakers | Check Windows Sound settings and microphone privacy permissions; select/test devices in Ultron separately. |
| Port 3000 | An unknown listener is not assumed to be Ultron. Check Resource Monitor; stop only an application you recognize. Doctor/setup never kill it. |

The doctor makes no API/network calls, opens no audio streams, and strips
KEY/TOKEN/SECRET/PASSWORD-named variables from its probe children. It suppresses
raw native errors and redacts known secret values from returned text and JSON.
Device and antivirus names are shown locally: review them before sharing reports.

Every external command has a wait limit. If one times out, it **may continue
running**: no process is killed. Check Task Manager before retrying, particularly
an installation. Setup reports nonzero exits without printing potentially private
native output. Follow the displayed fix or rerun a reviewed command privately.

## Real owner-install check — 2026-11-26

Executed from the isolated setup worktree, using Windows PowerShell 5.1:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/ultron-doctor.ps1 -ProjectRoot F:\ultron\Ai-Assistant -DataRoot F:\ultron\data -NoWriteProbe
```

`-NoWriteProbe` was necessary because this task prohibited **all writes** to the
owner's actual folders. Writability remains unverified. No installation,
download, key validation, model loading, microphone recording or playback ran.
Actual report (no credential values):

```text
[OK] windows: Windows 10/11 kernel detected.
[OK] powershell: PowerShell 5 or newer.
[OK] project-space: 440.2 GB free.
[OK] data-space: 440.2 GB free.
[OK] env: .env.local present; values are not displayed.
[OK] provider: Provider gemini configured (not an API connectivity test).
[OK] provider-key: GEMINI_API_KEY present.
[OK] node: Node v24.18.0.
[OK] node-packages: Next.js 16.4.5 and exact dependency pins match package.json (ranges not evaluated).
[OK] python: Python 3.12.13.
[OK] python-packages: Required voice imports and pinned package versions match.
[OK] microphones: Microsoft Sound Mapper - Input; Microphone Array (2- Intel® Sma; Primary Sound Capture Driver; Microphone Array (2- Intel® Smart Sound Technology for Digital Microphones); Microphone Array 1 (); Microphone Array 2 (); Input (@System32\drivers\btha2dp.sys,#1;%1%0  ;(Echo Dot-34K)); PC Speaker (Realtek HD Audio 2nd output with SST); Stereo Mix (Realtek HD Audio Stereo input); PC Speaker (Realtek HD Audio output with SST); Microphone (Realtek HD Audio Mic input)
[OK] speakers: Microsoft Sound Mapper - Output; Speakers (Echo Dot-34K); Speakers (2- Realtek(R) Audio); LG ULTRAGEAR (NVIDIA High Defin; Primary Sound Driver; LG ULTRAGEAR (NVIDIA High Definition Audio); Output 1 (@System32\drivers\btha2dp.sys,#1;%1%0  ;(Echo Dot-34K)); Output 2 (@System32\drivers\btha2dp.sys,#1;%1%0  ;(Echo Dot-34K)); Headphones 1 (Realtek HD Audio 2nd output with SST); Headphones 2 (Realtek HD Audio 2nd output with SST); Speakers 1 (Realtek HD Audio output with SST); Speakers 2 (Realtek HD Audio output with SST); Headphones (); Output (NVIDIA High Definition Audio)
[OK] stt-model: Selected faster-whisper small assets present; not loaded or accuracy-tested.
[OK] silero: Expected asset present.
[OK] kokoro-model: Expected asset present.
[OK] kokoro-voices: Expected asset present.
[OK] kokoro-tokens: Expected asset present.
[OK] kokoro-license: Expected asset present.
[OK] kokoro-language: Expected asset present.
[WARN] data-directory: Data directory exists; writability intentionally not tested (no-write mode). Fix: Run doctor without -NoWriteProbe only when a temporary write/delete probe is permitted.
[FAIL] port-3000: Port 3000 occupied by an unverified process, or OS inspection unavailable. Fix: Inspect port 3000 in Windows Resource Monitor. Do not terminate unknown processes; resolve the conflict before starting Ultron.
[OK] gpu: NVIDIA GeForce RTX 3050 6GB Laptop GPU; CUDA inference not tested.
[WARN] tailscale: Optional Tailscale not installed. Fix: Skip for local-only use; install from https://tailscale.com/download only if remote access is wanted.
[WARN] antivirus: Third-party antivirus: McAfee; 360 Total Security. Some products block unsigned electron.exe. Fix: Review the exact executable and source yourself. If trusted, use your antivirus vendor instructions for a narrowly scoped allow rule; never disable protection.
Summary: 21 OK, 3 WARN, 1 FAIL. Exit 1.
```

A separate OS inspection confirmed an IPv6 localhost listener on port 3000,
but no launcher state existed at the supplied data directory. This is an
unverified running server, not proof that the assistant is broken. No process
was stopped. Tailscale is optional; antivirus presence is not proof of blocking.

## Verification and review notes

- `powershell -NoProfile -ExecutionPolicy Bypass -File tests/setup-scripts.test.ps1`:
  **150 assertions passed**. Installs/downloads were stubbed; harmless real child
  commands tested quoting, credential stripping and timeout handling.
- `powershell -NoProfile -ExecutionPolicy Bypass -File tests/launcher-scripts.test.ps1`:
  **Launcher lifecycle tests passed**.
- Source parsing ran in Windows PowerShell 5.1. No Node/Python application code
  changed. No application build was performed; no `.next` files were rebuilt.
- Fresh-PC dependency installation/model downloads and the complete live voice
  loop remain **unverified**. Have a tester exercise them after branch review.

## Suggested follow-ups

Existing files were intentionally not modified:

1. `scripts/start-ultron.ps1` still has an owner-specific
   `F:\ultron\python-env\python.exe` fallback; `scripts/voice-tool.ps1` also does
   not discover setup's default venv automatically. Unify discovery in a later
   reviewed change. For now set `ULTRON_VOICE_PYTHON` explicitly.
2. `.gitignore` does not exclude the setup default `python-env/` if the default
   data folder is inside the checkout. **Prefer the external paths above.**
   Add that ignore rule before anyone stages a default in-repo venv.
3. `.env.example` defaults the Vault separately from a custom data folder. Set
   both paths manually as above; setup must not silently rewrite preferences.
4. Add these PowerShell checks to the existing CI/package scripts after review.
   No package manifest or pipeline was changed in this task.
5. Check dependency version ranges/transitive integrity and the optional Electron
   binary separately. Do not blanket-enable lifecycle scripts to hide a failure.
   Python requirements pin direct versions but are not a hashed transitive lock;
   a reproducible clean-machine installation remains a separate release gate.
6. Port ownership verification deliberately requires the launcher's PID/start/
   executable fingerprint and matching project. Manually started Next servers
   without that state report FAIL; any future adoption flow needs explicit trust.

Work is isolated on `codex/setup-doctor`. The main checkout, real data/models/
Python environment, existing files and running assistant were not modified.
No changes were pushed. Claude should review before merging or trying setup on
a fresh machine.
