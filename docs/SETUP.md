# Set up Bakshi on another Windows PC

Use a reviewed copy of this repository. These tools do not change the assistant,
register startup tasks, alter Windows security, or install Node/Python for you.
Do not run setup as Administrator. Stop Bakshi normally before using `-Apply`.

## Install first

- Windows 10/11; use an OS that still receives security updates.
- [Node.js 24](https://nodejs.org/en/download) and
  [Python 3.12 with the Windows launcher](https://www.python.org/downloads/windows/).
- A microphone and speaker, with microphone access allowed in Windows Settings.
- A local drive with **about 20 GB free recommended** for dependencies, caches
  and the small voice model. Larger models need more. This is planning headroom,
  not a measured installation size. The doctor warns below 10 GB per drive.

Open a normal PowerShell window in your Bakshi checkout. Replace the example
paths below with your own. Keep private data/models/Python outside the source
checkout. Never copy someone else's `.env.local`, Vault or biometric data.

## Commands, in order

1. Inspect the machine and preview setup. Neither command below writes files.
   Initial FAILs are expected on a fresh PC.

   ```powershell
   .\scripts\bakshi-doctor.ps1 -NoWriteProbe
   .\scripts\setup-bakshi.ps1 -DataRoot C:\BakshiData\data -PythonEnv C:\BakshiData\python-env
   ```

2. Read the plan. To authorize dependency installation and folder creation:

   ```powershell
   .\scripts\setup-bakshi.ps1 -DataRoot C:\BakshiData\data -PythonEnv C:\BakshiData\python-env -Apply
   ```

   No voice models are downloaded yet. Existing `.env.local` is never edited or
   overwritten. An existing non-venv folder is never replaced. If setup stops,
   earlier completed steps remain; it does not roll back or delete your files.

3. Open `.env.local` in your editor privately. Set these lines to your paths:

   ```dotenv
   BAKSHI_DATA_DIR=C:\BakshiData\data
   BAKSHI_VAULT_DIR=C:\BakshiData\data\vault
   BAKSHI_VOICE_PYTHON=C:\BakshiData\python-env\Scripts\python.exe
   BAKSHI_VOICE_MODEL_DIR=C:\BakshiData\models
   BAKSHI_VOICE_STT_MODEL=small
   BAKSHI_LLM_PROVIDER=gemini
   GEMINI_API_KEY=
   ```

   Fill the last line with your own key **in that local file only**. Never send
   it to chat or commit it. Keep `BAKSHI_LOCAL_EVENT_TOKEN` blank: the launcher
   creates its own temporary token. Other supported providers and settings are
   documented in `.env.example`. A key-presence check does not prove the key is
   valid, rotated, or has quota. This doctor never contacts a provider.

   Google Search grounding is off by default. Set `BAKSHI_GEMINI_SEARCH=on`
   to let Gemini use Google Search for live facts on turns without function
   tools. It uses the Gemini key you already configured and may cost money
   beyond Google's free quota. Check [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing)
   for your model before turning it on.

   The launcher and `scripts/voice-tool.ps1` both look for
   `python-env\Scripts\python.exe` beside the data folder when `BAKSHI_VOICE_PYTHON`
   is blank. Set the executable explicitly if you put the environment elsewhere.

4. Preview again, then explicitly authorize model downloads if needed:

   ```powershell
   .\scripts\setup-bakshi.ps1 -DataRoot C:\BakshiData\data -PythonEnv C:\BakshiData\python-env
   .\scripts\setup-bakshi.ps1 -DataRoot C:\BakshiData\data -PythonEnv C:\BakshiData\python-env -Apply -DownloadModels
   .\scripts\bakshi-doctor.ps1
   ```

   Downloads use the repository's existing faster-whisper and Silero/Kokoro
   downloaders (Hugging Face/GitHub). Dependencies use the configured npm/Python
   registries. `-DownloadModels` without `-Apply` does nothing. A final FAIL may
   require correcting settings or connecting hardware, not reinstalling.

   English Kokoro (Michael) is the default. For Hindi and 12 English voice
   choices, add `-MultiLangVoice` to the setup command with both
   `-Apply -DownloadModels`. Preview with just `-MultiLangVoice`: it names
   the optional 350 MB download and makes no changes. The archive is verified
   before extraction. Setup does not replace an existing model directory;
   if a partial bundle is already present, select a clean model directory
   before retrying.

5. When required checks pass, start the existing launcher:

   ```powershell
   .\scripts\start-bakshi.ps1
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
.\scripts\bakshi-doctor.ps1 -Json -NoWriteProbe
```

| Check | What to do when it fails |
| --- | --- |
| Windows / PowerShell / drive | Use a supported Windows PC, PowerShell 5.1+, and reconnect the selected local drive. UNC/mapped network paths are not supported. |
| Node | Install Node 24+, reopen PowerShell, retry. Setup never installs it. |
| Node packages | Stop Bakshi, then use setup `-Apply`. Exact pins are checked; semver ranges, transitive integrity and binary postinstalls are not. |
| Python / packages | Install Python 3.12 and create a new venv using setup. Correct `BAKSHI_VOICE_PYTHON`; pinned versions/imports must match. Never overwrite an existing unrelated environment. |
| Provider / key | Fill `.env.local` privately. Only presence is checked; never post the key. |
| STT / Silero / Kokoro assets | Correct the model path, then explicitly use `-Apply -DownloadModels`. Assets are inspected, not loaded; presence alone is not an integrity/quality guarantee. |
| Data | Connect the drive or create the folder via setup. Without `-NoWriteProbe`, doctor creates/deletes only its uniquely named `.bakshi-doctor-*.tmp` probe. |
| Microphone / speakers | Check Windows Sound settings and microphone privacy permissions; select/test devices in Bakshi separately. |
| Port 3000 | An unknown listener is not assumed to be Bakshi. Check Resource Monitor; stop only an application you recognize. Doctor/setup never kill it. |

The doctor makes no API/network calls, opens no audio streams, and strips
KEY/TOKEN/SECRET/PASSWORD-named variables from its probe children. It suppresses
raw native errors and redacts known secret values from returned text and JSON.
Device and antivirus names are shown locally: review them before sharing reports.

Every external command has a wait limit. If one times out, it **may continue
running**: no process is killed. Check Task Manager before retrying, particularly
an installation. Setup reports nonzero exits without printing potentially private
native output. Follow the displayed fix or rerun a reviewed command privately.

The Windows doctor checks the Kokoro bundle the voice host would select.
It reports OK for a complete multilingual v1.0 installation and warns when
using complete English-only v0.19 assets. If a partial v1.0 has both selection
files (the model and the English lexicon), it shadows v0.19: the doctor
reports FAIL and names the missing assets. Doctor never downloads a model.

## Real owner-install check — 2026-11-26

Run read-only against the owner's install (development checkout, shared data
folder) while Bakshi was running from the release copy:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/bakshi-doctor.ps1 -ProjectRoot D:\bakshi\Ai-Assistant -DataRoot D:\bakshi\data
```

Result (device names summarised; no credential values):

```text
[OK] windows, powershell, project-space (440 GB), data-space (440 GB)
[OK] env, provider (gemini), provider-key (GEMINI_API_KEY present)
[OK] node (v24.18.0), node-packages (Next.js 16.4.5, pins match)
[OK] python (3.12.13), python-packages (pins match)
[OK] microphones, speakers (several devices listed by name)
[OK] stt-model (small), silero, kokoro-model/voices/tokens/license/language
[OK] data-directory: writable; temporary probe removed.
[OK] port-3000: belongs to the fingerprint-verified running Bakshi server (started from D:\bakshi\Bakshi-Release).
[OK] gpu: NVIDIA GeForce RTX 3050 6GB Laptop GPU; CUDA inference not tested.
[WARN] tailscale: optional, not installed.
[WARN] antivirus: third-party products present; some block unsigned electron.exe.
Summary: 23 OK, 2 WARN, 0 FAIL. Exit 0.
```

Review fix (Claude): the first version reported port 3000 as an unverified
process because it accepted only a Bakshi started from the same folder and
compared start times as text (ConvertFrom-Json may already return a DateTime).
It now accepts any fingerprint-verified Bakshi sharing the data folder, compares
instants within one second like `stop-bakshi.ps1`, and names the folder.

## Optional: start Bakshi when you sign in

After installing the daily release, run `npm run bakshi:autostart` from the
Bakshi checkout or the release folder. This is a separate opt-in: setup,
updates, and opening Bakshi do not enable it. The Windows task launches the
release for this signed-in user without elevation or a console window. Keep
the release drive available at sign-in. Doctor reports the task's status,
not whether a past launch succeeded.

Run `npm run bakshi:autostart -- -Remove` to turn it off without stopping
Bakshi. A same-name task with an unexpected action or user is left unchanged.

## Remove the beta launch entries

From the checkout you started and linked (normally the release folder), run
`npm run bakshi:uninstall`. It invokes the existing verified stop command, then
removes the verified release sign-in task and this checkout's installer-created
desktop shortcut if their details match. If stop refuses, neither entry is
removed. The data folder, models,
`.env.local`, repository, and release copy are kept; there is no data purge.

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

1. `.gitignore` does not exclude the setup default `python-env/` if the default
   data folder is inside the checkout. **Prefer the external paths above.**
   Add that ignore rule before anyone stages a default in-repo venv.
2. `.env.example` defaults the Vault separately from a custom data folder. Set
   both paths manually as above; setup must not silently rewrite preferences.
3. Add these PowerShell checks to the existing CI/package scripts after review.
   No package manifest or pipeline was changed in this task.
4. Check dependency version ranges/transitive integrity and the optional Electron
   binary separately. Do not blanket-enable lifecycle scripts to hide a failure.
   Python requirements pin direct versions but are not a hashed transitive lock;
   a reproducible clean-machine installation remains a separate release gate.
5. Port ownership verification requires the launcher's PID/start/executable
   fingerprint for the same data folder. Manually started Next servers without
   that state report FAIL; any future adoption flow needs explicit trust.

Work is isolated on `codex/setup-doctor`. The main checkout, real data/models/
Python environment, existing files and running assistant were not modified.
No changes were pushed. Claude should review before merging or trying setup on
a fresh machine.
