# Bakshi Personal AI OS

> **Beta tester?** Start with [docs/BETA.md](docs/BETA.md): install, what's tested, what to try, how to report.

Bakshi is a local-first personal AI orchestration layer. One core coordinates focused skills, permission-gated tools, a transparent Markdown Vault, and several interaction methods. The restored yellow/orange animated structure is Bakshi's face; voice, hand gestures, and clap activation are inputs to the same system rather than separate assistants.

This repository is an incremental foundation, not a claim that every integration is already connected. The browser HUD, face, gestures, skills, Vault, local speech pipeline, speaker enrollment, and a per-user activation host are present. The host shares one local microphone stream between clap detection and Silero/Whisper wake-word recognition. The daily release supports opt-in launch at Windows sign-in for your account; native Windows unlock is not supported.

## Current capabilities

- Restored Three.js/WebGL yellow/orange Bakshi face inside a dark, tab-free HUD
- Central face states for `idle`, `listening`, `transcribing`, `thinking`, `working`, `speaking`, `gesture_active`, `authenticating`, `error`, and `offline`
- Local browser hand tracking with the original gesture vocabulary
- A typed interaction event bus shared by face, gesture, voice, clap, authentication, and HUD modules
- Natural-language routing to `inbox`, `metrics`, `trends`, `plan`, `vault`, or the local clock
- A composed morning workflow for requests such as `Good morning`
- Human-readable responses plus structured skill results
- Configurable conversational brain: `gemini`, `openai`, `anthropic`, `openrouter`, `openai-compatible`, `local`, or `disabled`, with temporary follow-up context, multilingual text, and email/WhatsApp drafts (not sending)
- Shared voice/text transcript, local dictation, copy controls, and clear-chat control
- Private local Markdown Vault and permission-gated external tools
- GitHub repository metrics with optional token authentication
- Approval-gated, read-only outline of this BAKSHI checkout: this tool lists structure, not file contents, and does not run commands
- Approval-gated, read-only inspection tools for visible Windows application names and Android ADB connection counts; these tools do not read window contents, reveal device IDs, click controls, pair devices, or install apps
- Local faster-whisper STT, Silero VAD, Kokoro TTS, bounded voice follow-ups, and speaker verification. Installing the optional multilingual Kokoro v1.0 model enables a choice of 12 English voices and Hindi voices for replies in Devanagari
- Timers and repeating reminders, with upcoming reminders in the **Today** panel
- Voice settings you can change by saying or typing “Speak faster” or “Change your voice to Onyx”
- On-demand screenshot, window text, click/type, and clipboard actions; each requires approval in the separate white Windows Yes/No box
- **Features** panel to control those four capabilities and a **Test checklist** to record local beta checks
- A composed `BakshiActivationHost` for local wake word, two-clap activation by default, WTS session state, warm-HUD activation, and on-demand voice
- A safe speaker/challenge/liveness authentication test that always stops before Windows unlock

## Live checkout (this machine)

Canonical project path: `D:\bakshi\Ai-Assistant`. Private data/models/Python live under `D:\bakshi\` (`data`, `models`, `python-env`, `cache`). Prefer `scripts/start-bakshi.ps1` over bare `npm run dev` so the voice host and event token are wired.

Docs for the production pass: [ARCHITECTURE](docs/ARCHITECTURE.md), [VOICE_PIPELINE](docs/VOICE_PIPELINE.md), [TOOLS](docs/TOOLS.md), [MEMORY](docs/MEMORY.md), [SECURITY](docs/SECURITY.md), [MODEL_PROVIDERS](docs/MODEL_PROVIDERS.md), [TROUBLESHOOTING](docs/TROUBLESHOOTING.md), [PRODUCTION_CHECKLIST](docs/PRODUCTION_CHECKLIST.md).

## Run the HUD locally

Requirements: a current Node.js release with TypeScript type-stripping support and npm.

```powershell
npm install
Copy-Item .env.example .env.local
# edit .env.local — never commit it
.\scripts\start-bakshi.ps1
```

Open [http://localhost:3000](http://localhost:3000). For HUD-only iteration you can still run `npm run dev`.

Configure only the services you actually use in `.env.local` (see `.env.example` for the full list). Minimum for a conversational brain:

```dotenv
BAKSHI_DATA_DIR=D:/bakshi/data
BAKSHI_VAULT_DIR=D:/bakshi/data/vault
BAKSHI_TIMEZONE=Asia/Kolkata
BAKSHI_LLM_PROVIDER=gemini
BAKSHI_LLM_MODEL=gemini-3.5-flash-lite
GEMINI_API_KEY=
BAKSHI_VOICE_MODEL_DIR=D:/bakshi/models
BAKSHI_VOICE_PYTHON=D:/bakshi/python-env/python.exe
BAKSHI_SPEAKER_NAME=
```

Blank `BAKSHI_TIMEZONE` uses the computer's local timezone. Set `BAKSHI_SPEAKER_NAME` privately before enrollment or locked-session authentication. The launcher loads non-credential settings from `.env.local`; cloud keys stay out of the voice host. Voice tuning keys (`BAKSHI_VOICE_*`) are also readable by `python -m voice.doctor` and related tools.

`GITHUB_TOKEN` is optional for public repositories. Keep `BAKSHI_LOCAL_EVENT_TOKEN` blank when using the provided launcher: it generates a fresh 32-byte token in memory for each run and passes it to both child processes. Never commit either token.

All `.env*` files except `.env.example`, the complete `.bakshi/` directory, the legacy repository-root `/vault/` directory, and in-repository voice caches are ignored. The default live Vault is `.bakshi/vault/`; Bakshi initializes its blank Markdown structure automatically on first use. Never place credentials, authentication data, or speaker profiles in the Vault.

## Conversational brain and writing

Set `GEMINI_API_KEY` privately in the ignored `.env.local` with `BAKSHI_LLM_PROVIDER=gemini` and restart both Bakshi processes. The default model is `gemini-3.5-flash-lite`, which responded to a local API probe on 2026-10-14 after the previous model repeatedly returned HTTP 503; provider availability can change. Another model can be selected with `BAKSHI_LLM_MODEL` when available. `OPENAI_API_KEY` still works when the provider is `openai`. Never paste a key into chat, a prompt, the Vault, or logs. Set `BAKSHI_LLM_PROVIDER=disabled` for local skills/dictation only.

Google Search in Gemini is off by default. Set `BAKSHI_GEMINI_SEARCH=on` to look up live facts.
Search runs separately from Bakshi's own tools. Bakshi skips it on private turns
and whenever the turn offers another tool.
Search can cost money beyond Google's free quota. See the [setup guide's cost warning](docs/SETUP.md#commands-in-order).

Try `Draft a polite email asking for the website content`, `Translate this into Bengali: ...`, then `Make that shorter`. General conversation and drafting use the cloud brain; deterministic local skill commands still go through the existing skills. `What time is it?` reads the computer clock in `BAKSHI_TIMEZONE` locally, without a cloud call. Voice and typing share the HUD transcript. Speech defaults to English (Michael), the optional multilingual Kokoro v1.0 download adds Hindi voices, and Bengali replies are text-only.

Say `Bakshi`, then `dictate: ...` or `write this down ...` to put recognized words in the HUD without calling the cloud model. Use COPY to paste the result elsewhere. This does not inject keystrokes into another application, save a note automatically, or send a message. STT errors still need review.

Working conversation is saved locally under the configured data directory (default `.bakshi/state/`, or Expansion `D:\bakshi\data\state\` when configured) and stays there until you press Clear (up to 3,000 messages), so a lesson can be read again days later. The cloud model gets only the newest part: at most 24 messages/32,000 characters, none older than 24 hours. Sessions other than the HUD's own are removed after 24 idle hours, when Bakshi next starts or saves; this is not a timed secure deletion guarantee. CLEAR removes the conversation, not saved Vault notes. Local dictation/skill outputs are not silently added to future cloud-model input. Gemini requests send only that conversation text and approved Vault excerpts. The OpenAI provider, when selected, uses the Responses API with `store:false`. See [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data).

Model-callable read tools are offered only when the request calls for saved context, project structure, visible app names, or Android connection status. Sharing requires a scope-specific approval; Vault notes tagged `private`, `local-only`, `no-cloud`, or `sensitive` are excluded even after approval. DENY cancels the pending tool without clearing the conversation. Choosing ALWAYS ALLOW remembers only that narrow read scope. Open ACCESS in the HUD to revoke it. Audio, camera frames, and authentication data never go through this provider.

Ask `Which apps are open on my desktop?` or `Is my Android phone connected for wireless debugging?` to request a narrow read. Approval is required before a result is shared with the conversational model. The Android check uses the official `adb devices` command when Platform Tools are installed in a known SDK location or `BAKSHI_ADB_PATH` points to an absolute `adb.exe`; ADB may start its local server. It returns counts only, never device serials or pairing codes. If ADB is absent, it reports that honestly. Pairing must be initiated and approved on the phone. Allowlisted Android actions (open package, media keys, battery status) are available only on an unlocked, ADB-authorized device.

Companion commands (local skills): `show companion profile`, `set tone warm`, `quiet mode on`, `import syllabus: arrays, recursion`, `start lesson`, `make study agreement DSA daily 18:00-22:00`, `check my agreements`, `i studied`.

Only fixed-choice tone, humor, and coaching settings are added to ordinary cloud conversations. Quiet hours and study commitments stay local. `start lesson` explicitly sends the current topic title (not the full syllabus or notes) to the configured conversational model to generate a lesson; without a model, Bakshi says teaching is unavailable and does not count an attempt. Study streaks count at most one check-in per local day and reset after a missed scheduled day.

There is no connected email/WhatsApp sending, general browser automation, unrestricted shell, or arbitrary phone unlock. Drafts and explanations are real capabilities; high-risk tools stay approval-gated or disabled. See [the next capability roadmap](docs/ROADMAP.md).

## Run the complete local host manually

After installing the Node and voice dependencies/models described below, start both local processes from PowerShell:

```powershell
$env:BAKSHI_SPEAKER_NAME = "Your Name"
.\scripts\start-bakshi.ps1
```

Stop any separately started Bakshi `npm run dev` process first; the full launcher owns its own Next server. If another project uses port 3000, pass `-Port 3010`. The launcher shares that address with the native HUD, event bridge, and voice core adapters through `BAKSHI_LOCAL_BASE_URL` and restores the previous environment value on exit.

The launcher starts two hidden process trees:

- **Next node server**: serves the loopback HUD and Bakshi APIs at `http://localhost:3000`.
- **Python `BakshiActivationHost`**: reads the selected 16 kHz microphone, detects qualifying clap impulses, endpoints possible wake phrases with local Silero VAD, recognizes a leading `Bakshi` with local faster-whisper, observes WTS lock state, brings the HUD forward, and creates heavier conversation/authentication components only when needed.

The launcher creates a cryptographically random local event token in memory. Both children inherit it; it is not written to `.env.local`, logs, or `processes.json`, and the launcher's prior environment value is restored. Runtime state and logs are written only under the ignored `.bakshi/runtime/` directory:

```text
processes.json  # PID, executable, start time, and repository fingerprint; no token
server.out.log
server.err.log
activation.out.log
activation.err.log
```

Optional device selection, one-clap mode, and open-only mode:

```powershell
.\scripts\start-bakshi.ps1 -MicrophoneDevice 1 -OutputDevice 4
.\scripts\start-bakshi.ps1 -SpeakerName "Your Name"
.\scripts\start-bakshi.ps1 -ClapCount 1
.\scripts\start-bakshi.ps1 -OpenOnly
.\scripts\start-bakshi.ps1 -Port 3010
.\scripts\start-bakshi.ps1 -Production
```

The default requires two deliberate claps to reduce false activations from movies and room noise. `-ClapCount 1` restores the faster but more sensitive shortcut. The HUD's **BAKSHI VOICE ON/OFF** button pauses/resumes background wake-word and clap detection; OFF releases the microphone after any active turn, while text chat stays available. This setting is stored privately under `.bakshi/runtime/activation-control.json` and survives a restart. Open the HUD manually in your browser to turn voice back on. `-OpenOnly` opens/focuses without immediately recording a command. `-Production` serves `next start` instead of the development server; run `npm run build` first. Stop both process trees and remove the PID state file with:

```powershell
.\scripts\stop-bakshi.ps1
```

This launcher is manual only. It creates no Windows startup item, service, scheduled task, Registry entry, or Credential Provider. To disable it, run the stop script and do not run the start script again.

## Face, HUD, and controls

The yellow/orange procedural structure is always mounted as Bakshi's visual identity. Renderer, camera, or MediaPipe failures change status but do not remove the face. The HUD explicitly shows camera and gesture readiness.
While Bakshi listens, the face bounces with a coarse local microphone-level signal and shows **HEARING YOU**. Only a bounded 0–1 loudness value reaches the local HUD; no audio or words are sent for the animation. During spoken output, the whole structure transitions to blue and shows **BAKSHI SPEAKING**; it returns to amber afterward.

The recovered gesture vocabulary is intentionally unchanged:

- One pinched hand (thumb and index finger) plus movement spins the face.
- Two pinched hands spreading apart or closing together zoom the face.

No select, dismiss, or system-authority gestures are implied. Camera frames are processed locally in the browser and are not sent to a cloud API. Browser camera permission is explicit; press `G` to disable or enable gesture tracking. The pinned MediaPipe WebAssembly runtime and hand-landmark model are vendored under `public/mediapipe/`, so gesture startup does not fetch executable code or a camera-processing model from a CDN. Checksums and the upstream Apache 2.0 notice are preserved there.

| Input | Action |
| --- | --- |
| Mouse drag | Spin the face |
| Mouse wheel or touch pinch | Zoom in or out |
| One-hand pinch and move | Spin the face |
| Two-hand pinch and spread/close | Zoom in or out |
| `G` | Toggle webcam gestures |
| `R` | Reset the face |
| `+` / `-` | Zoom in or out |

## Try the AI OS foundation

- `Good morning`
- `What needs my attention today?`
- `Give me the numbers`
- `What's changed since yesterday?`
- `Plan my day`
- `Add task Finish the Bakshi voice setup due tomorrow`
- `Done task Finish the Bakshi voice setup`
- `Add project Bakshi: Make the morning brief reflect real work`
- `Block project Bakshi: waiting on a calendar connection`
- `Project status`
- `Add inbox Review the college notice`
- `Remember that I prefer concise answers`
- `Capture raw this is an unprocessed research note`
- `What do you know about my projects?`

The first GitHub metrics request displays a read-permission prompt. Choose one-time permission or remember that exact scope. Consequential writes are never silently executed.

## Local voice, VAD, STT, and TTS

The local voice environment uses CPU-only Silero endpointing and Kokoro speech with `am_michael` (speaker ID `6`). Conversational faster-whisper uses CUDA float16 when the optional NVIDIA runtime is available, with a CPU int8 fallback; the standalone STT diagnostic uses CPU int8.

```powershell
conda create --name bakshi-voice --override-channels --channel conda-forge python=3.12 pip -y
conda activate bakshi-voice
python -m pip install -r voice/requirements-stage3.txt
python voice/stage2_stt_check.py --list-devices
python voice/stage2_stt_check.py --download-only
python voice/stage2_stt_check.py --seconds 10 --language en
python voice/download_stage3_models.py
python voice/stage3_vad_check.py
python voice/stage3_tts_check.py
```

Models default to `~/.cache/bakshi-voice/models`; override this with `BAKSHI_VOICE_MODEL_DIR`. Temporary STT and wake-candidate WAV files are deleted locally. VAD and TTS operate in memory unless an output file is explicitly requested. `voice/conversation.py` sends only ordinary transcribed conversational text to the loopback Bakshi API.

The running host's wake-word implementation is local but is not a dedicated low-power keyword model: the shared microphone stream is endpointed by Silero VAD, and at most one completed candidate at a time is transcribed asynchronously by faster-whisper. It emits only a coarse wake event when the transcript starts with `Bakshi`; candidates arriving while the worker is busy are dropped. Words spoken after `Bakshi` in that same utterance are handed to the core in memory, without a second recording; a wake word alone opens the HUD and starts a separate command capture.

Conversation mode is on by default. After a reply, Bakshi listens for up to 10 seconds for your next utterance without another wake word. After six seconds of speech, Bakshi may say a soft “mm-hmm” during a brief pause. Set `BAKSHI_VOICE_CONVERSATION_MODE=0` in `.env.local` to return to up to three follow-up turns. The `BAKSHI_VOICE_FOLLOW_UP_TURNS` setting accepts 0–5, with `0` disabling follow-ups entirely. Set `BAKSHI_VOICE_BACKCHANNEL_MS=0` to turn off the listening sounds. Restart Bakshi after changing these settings. See the [voice settings](voice/config.py#L148-L152).

Only transcribed conversational text follows the selected cloud-model path; temporary audio remains local. Wake detection is suppressed while TTS is active and is rejected while Windows is locked. Kokoro playback begins with generated sentence chunks, but barge-in and streamed model output are not implemented. Safe stage-duration lines in the ignored activation log show capture, transcription, core, and TTS/playback timings without audio or transcripts.

## Speaker enrollment and authentication boundary

Download the pinned local WeSpeaker CAM++ model, then enroll from five prompted recordings:

```powershell
conda activate bakshi-voice
python -m voice.download_speaker_model
python -m voice.interactive_enrollment --name "Your Name"
```

For existing recordings, use at least three varied samples:

```powershell
python -m voice.enroll_speaker --name "Your Name" `
  --sample sample-1.wav --sample sample-2.wav --sample sample-3.wav
```

Enrollment stores an averaged speaker embedding, not the raw recordings, under `%LOCALAPPDATA%\Bakshi\Auth\speaker-profiles\` using current-user Windows DPAPI. Protected security events are stored separately under `%LOCALAPPDATA%\Bakshi\Auth\`. Neither belongs in the Vault.

After enrollment, exercise the complete local identity/challenge prototype without unlocking Windows:

```powershell
python -m voice.authenticate_speaker --name "Your Name"
```

Optional device IDs are accepted as `--microphone-device N` and `--output-device N`. This command explicitly simulates the locked authentication flow for testing only. It never calls a Windows unlock API.

The locked-session authentication flow is a fail-closed prototype: speaker match, a changing five-word challenge sampled from 128 distinct local tokens, local audio-quality liveness heuristic, and protected throttling can be tested, but success always stops before OS unlock. The larger challenge materially raises resistance to pre-recording/splicing; it does not make the heuristic liveness check production-grade or certified anti-spoofing. A normal app cannot authorize Windows' secure desktop. Completing that feature would require a separately reviewed, installed, and signed native [Windows Credential Provider](https://learn.microsoft.com/en-us/windows/win32/secauthn/winlogon-and-credential-providers) or another Microsoft-supported sign-in mechanism. Bakshi never stores, injects, or simulates entry of a Windows password.

## Double-clap and background activation status

The local detector uses timing plus energy and spectral characteristics, has a cooldown, and is gated during and immediately after TTS to reduce self-triggering. The Windows modules distinguish locked, unlocked, and unknown sessions through WTS notifications and can request a warm Edge app-mode HUD through supported window APIs without simulated input.

The manual host is composed and runnable through `scripts/start-bakshi.ps1`. It remains an ordinary signed-in-user process, not an installed always-on Windows feature. There is no service, scheduled task, startup registration, or Credential Provider in this repository.

Before any future startup registration, Bakshi must show the user:

1. the exact process or executable that will start;
2. its microphone and activation responsibilities;
3. expected resource use;
4. the startup mechanism; and
5. the exact disable/removal procedure.

Registration may proceed only after explicit approval.

## Markdown Vault

The live Vault defaults to `.bakshi/vault/`, outside Git's tracked content:

- `.bakshi/vault/raw/` preserves original captures before synthesis.
- `.bakshi/vault/wiki/` stores one canonical page per durable topic.
- `.bakshi/vault/outputs/` stores dated, non-overwriting plans, briefs, metrics, and trend reports.
- `.bakshi/vault/INDEX.md` is regenerated from page summaries.
- `.bakshi/vault/CHANGELOG.md` receives append-only meaningful change entries.
- `.bakshi/vault/AGENTS.md` contains the rules future coding agents must follow.

No personal Vault page or example identity is required in the repository. On the first Vault read or write, Bakshi creates the directories and blank control files automatically. An earlier local `vault/` directory remains ignored and untouched; to keep using those files in place, set `BAKSHI_VAULT_DIR=vault` only in `.env.local`. Keep either location private, back it up separately, and never add secrets or authentication material.

## Quality checks

The default suites are hardware-free and use mocks for cameras, microphones, Windows APIs, launcher boundaries, wake-word behavior, and authentication. Use the runner output for current test counts rather than treating a documented count as fixed.

```powershell
npm run typecheck
npm test
npm run test:launcher
npm run build
```

`npm test` runs both the Node/TypeScript suite and the Python voice suite through the reviewed `bakshi-voice` environment. `npm run verify:windows` is the complete local release gate: typecheck, both suites, launcher lifecycle tests, and production build.

Manual microphone, camera, speaker, and Windows foreground tests must be run deliberately on the target PC; the automated test commands do not enroll startup persistence or unlock Windows.

## Architecture and detailed setup

- [Personal AI OS Architecture](docs/ARCHITECTURE.md)
- [Voice and Windows interaction development](voice/README.md)
- [Third-party voice model notices](voice/THIRD_PARTY_MODELS.md)

## Interface lineage and license

Bakshi started as a fork of an open-source assistant. The yellow/orange face and original pinch controls were adapted from [SAGAR-TAMANG/ultron-by-sagar-builds](https://github.com/SAGAR-TAMANG/ultron-by-sagar-builds). That origin remains documented, and the original copyright and MIT license notice remain in [LICENSE](LICENSE). Third-party software and model licenses remain separate and must also be followed.
