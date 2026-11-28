# Codex tasks, batch 5 (four commits, in order)

Paste everything below the line into Codex. Start Codex in
`F:\ultron\codex-batch-5`, not in the main folder.

---

You are working on ULTRON (Next.js 16 + TypeScript on Node 24, Python 3.12
voice host, Windows 11). Batch 4 is merged. Work ONLY in
`F:\ultron\codex-batch-5` on branch `codex/batch-5` (already created from the
latest code). Same rules as before (never touch `F:\ultron\Ai-Assistant`,
`F:\ultron\Ultron-Release`, other worktrees or `F:\ultron\data`; `git -c
safe.directory=F:/ultron/codex-batch-5 ...`; no branch switching, rebase,
stash, reset, merge or push; **no installs or downloads — research tasks use
only reading public documentation pages, never downloading models**; Node
`node --test tests/*.test.ts`, Python
`F:\ultron\python-env\python.exe -m unittest discover -s voice/tests -t .`,
`npm run test:launcher`; Claude runs `tsc`; cast partial objects in tests with
`as unknown as T`). One commit per task. Skip and explain any task that needs
an owner decision. Never weaken a safeguard or test.

## Task 19 — research: a local Bengali voice (report only)

The owner speaks Bengali; Ultron's Kokoro voices cannot read Bengali, so it
currently says "I've written that in Bengali on screen". Write
`docs/BENGALI_TTS.md`: candidate local Bengali text-to-speech models usable
from `sherpa-onnx` 1.13.5 on Windows CPU (e.g. VITS/MMS, Piper, others you
find in the official k2-fsa sherpa-onnx model lists), for each: exact source
URL, download size, **licence (and whether it allows commercial use — the
owner may demo Ultron at a hackathon)**, quality notes, expected CPU speed,
and how it would plug into `voice/local_conversation_audio.py`
(`language_for` / `_engine_for`, like the Hindi engine). End with a ranked
recommendation and what the owner must approve (download size). No code, no
downloads.

## Task 20 — research: a real wake-word spotter (report only)

Wake detection today is VAD + Whisper hotword bias (`docs/VOICE_PIPELINE.md`,
"Wake word"). Write `docs/WAKE_WORD_KWS.md`: sherpa-onnx keyword spotting
(models, whether "Ultron" can be a custom keyword without training, size,
licence, CPU cost), how it would replace or pre-filter the current wake path
in `voice/` without breaking claps / Alt+Space / Quiet Mode, the false-wake
and miss metrics to compare (numbers already logged as `no_wake` lines), and
a staged rollout behind a setting. No code, no downloads.

## Task 21 — how long the voice takes to get ready

Add numbers-only start-up timing to the voice host: marks for "process
started", "speech recognition model loaded", "voice model loaded",
"warm-up done", "ready" (the existing `modelsReady`), written to
`<dataDir>/runtime/voice-timings.log` with fixed stage names like the
existing ones (e.g. `stage=startup_stt_load duration_ms=…`). Show "Voice ready
in X s" in the HUD Voice panel (from the status file, not the log) and add a
"## Start-up" line to `npm run ultron:beta-report`. Tests in both languages.

## Task 22 — `npm run ultron:smoke` after an update

New read-only `scripts/ultron-smoke.ts` (`npm run ultron:smoke`, loads
`.env.local` like `ultron:beta-report` does with `--env-file-if-exists`):
calls the running app on loopback — `/api/diagnostics` (version), `/api/voice/tuning`,
`/api/voice/latency`, `/api/features`, `/api/test-checklist`,
`/api/permissions/recent`, `/api/conversation?sessionId=local` (status only,
never print its content) — and prints one OK/FAIL line per check plus the
running version, exit code 0/1. Never writes, never prints message text,
tokens or paths. Mention it in `docs/RELEASES.md` as the step after
`ultron:update`. Tests with a fake fetch.

## When you finish

Four commits on `codex/batch-5`, messages ending in a `Co-Authored-By:` line
for Codex. Do not push. Final message: commits, files, test counts (honest),
the two research recommendations in two lines each, and what you were unsure
about.
