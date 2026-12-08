# Bakshi companion capability matrix

Scope: this checkout as of the companion brief (responsive daily companion). Status labels:

- **Verified** — implemented and covered by automated checks in this checkout
- **Not live-verified** — code exists; microphone, speakers, phone, Tailscale, or credentials still need a human run
- **Partial** — some path exists, gaps remain
- **Missing** — not implemented for the companion vision
- **Disabled** — intentionally withheld pending hardening
- **Blocked** — waiting on credentials, hardware, or another dependency

## Voice and conversation

| Capability | Status | Notes |
|---|---|---|
| Wake / clap activation + follow-ups | Not live-verified | Host in `voice/run_background.py`; follow-up window exists |
| Local VAD → STT → core → Kokoro | Not live-verified | Default end-silence **1100 ms** (`BAKSHI_VOICE_END_SILENCE_MS`) |
| Gemini text streaming → NDJSON → sentence/clause TTS | Verified (unit) / Not live-verified (audible) | Streaming skipped when tools or confirmations are required |
| Privacy-safe turn latency marks | Verified | Marks/stages only; no transcripts or audio in logs |
| Coordinated STOP cancel (HUD/Esc/API) | Verified (unit) / Not live-verified | Stops further speakable units + TTS playback; mic barge-in not enabled |
| Mic barge-in during playback | Missing | Deferred until echo/self-trigger path is tested |
| Push-to-talk / quiet mode / device picker UI | Partial | Quiet-mode HUD switch exists; device picker UI remains missing; live activation check pending |
| Accent / WER live eval | Blocked | User must run private `python -m voice.evaluate_stt --live` |

## Memory and personality

| Capability | Status | Notes |
|---|---|---|
| Temporary conversation TTL (24h) | Verified | Expired sessions drop; **not** auto-archived to Vault |
| Explicit Vault `remember` / search | Partial | Skill commands and structured companion profile exist; memory editing UI remains missing |
| Editable companion profile (tone, humor, coaching) | Verified (unit) | Vault wiki `companion-profile`; only fixed-choice style settings enter ordinary cloud prompts; schedules and commitments stay local |
| Provenance, correction, deletion UX | Partial | Vault pages can be listed; dedicated memory UI missing |
| Cloud-sharing controls per memory | Partial | `cloudEligible` on conversation turns; profile-level policy missing |

## Teaching and coaching

| Capability | Status | Notes |
|---|---|---|
| Personal Teacher loop + syllabus import | Verified (unit) / Not live-verified | `import syllabus`, `start lesson`, `mark lesson done`, `check progress` |
| Learning progress store | Verified (unit) | Durable wiki `learning-progress` separate from chat TTL |
| Accountability agreements + deterministic eligibility | Verified (unit) / Not live-verified | Time-window eligibility; quiet mode / quiet hours respected; no screen reading |
| Quiet mode | Verified (unit) / Not live-verified | HUD toggle + commands; mutes wake/clap while Voice can stay configured |
| Foreground-app study signals | Missing | Do not start with screenshots/keyloggers |

## Tools, music, HUD, devices

| Capability | Status | Notes |
|---|---|---|
| Allowlisted app open / window focus | Not live-verified | Needs local allowlist file |
| Media search open (YouTube/Spotify URL templates) | Not live-verified | Opens search pages; **not** guaranteed playback |
| `web.search` | Blocked without Brave key | |
| `web.fetch`, `computer.media.analyze`, focused typing | Disabled | Pending network/target hardening |
| HUD SSE + listening/thinking/speaking states | Verified (code) | STOP + CANCELLED states added |
| Screenshot-sharing approval preview | HUD implemented / not live-verified | Shows only a bounded inline JPEG thumbnail with capture time, outgoing dimensions and a Gemini privacy warning. Only the screen-share consequential approval can show it; patch diffs retain their separate gate. The preview is never persisted or sent back by the HUD, and is dropped after resolution/cancellation. Sharing still requires trusted Windows/authenticated approval, never a voice yes or a browser-only Continue click; capture/upload are core responsibilities. |
| Tailscale remote + device tokens | Not live-verified | Docs in `docs/TAILSCALE_REMOTE.md` |
| ADB battery / allowlisted open / media keys | Not live-verified | Unlocked + authorized device only |
| Smart glasses / holography | Missing | Separate hardware milestones |

## External project dispositions (initial)

| Candidate | Disposition |
|---|---|
| Voicebox | Evaluate later as optional speech backend after baseline latency numbers exist; keep Kokoro until a measured win |
| peerd | Defer until companion foundation (A–D) works |
| Hermes Agent / OpenClaw / Rakazo | Do not replace the existing runtime; revisit only for a demonstrated gap |
| Meridian | Reference only; prefer Bakshi task events + git history |
| Grok Bot / Grovebots / Remiss / OpenCloud | Identity unresolved; no integration |
| Prompt leaks collections | Untrusted reference; never auto-load |
| LiveKit | Evaluate only if turn-taking/interrupt transport clearly beats the current host |

## Latency baseline (first live sample, 2026-11-09)

Two live turns from the host log (stage names only; no transcript content):

| Stage | Turn 1 (cold) | Turn 2 (warm) |
|---|---|---|
| end_silence_observed | 1054 ms | 1122 ms |
| transcription | 4413 ms | 527 ms |
| core_first_delta | 1534 ms | 995 ms |
| tts_first_audio | 1070 ms (2nd sentence 2277 ms) | 6252 ms |

Diagnosis and fixes applied:

- Cold STT: CUDA load ~2.0 s + first decode ~1.5 s → **Whisper prewarm at startup** (synthetic in-memory audio).
- TTS first audio: Bluetooth (Echo Dot) output stream reopened per sentence → **one reused speaker stream** per session, pre-opened during transcription.
- "Stops while I'm speaking": capture deadline (12 s / 8 s follow-up) counted from capture start, not from speech start → **timeout now bounds speech start only; up to 20 s utterance**.
- Silent session death on quiet/short audio → now says "I couldn't hear that clearly" and keeps the session.
- Wake misses ("Bakhshi"/"Bukshi") → fuzzy wake token (≤2 edits, similar length) + Whisper `hotwords="Bakshi"`; wake VAD silence 1.25 → 0.9 s.
- Mic level: quiet captures normalized before recognition; validation only rejects near-silence/clipping.

Hardware constraints measured on this PC: RTX 3050 6 GB (fine), 16 GB RAM with ~2 GB free during use. Bakshi private storage (models, vault/runtime, Python env, HF/torch caches) lives on Expansion `D:\bakshi\` so C: stays usable. `large-v3-turbo` is on `D:\bakshi\models` but fails to load under current RAM pressure; it is opt-in via `BAKSHI_VOICE_STT_MODEL=large-v3-turbo` after freeing memory. Kokoro runs on CPU (sherpa-onnx CPU wheel).

Re-measure after restart: expect transcription ~0.3–0.5 s warm, and TTS first audio bounded by Kokoro synthesis of the first clause rather than device open time.

Observed pipeline structure for a simple warm streamed turn:

1. Last speech → end-of-turn silence (default ~1100 ms, reported as `end_silence_observed`)
2. Capture close → STT (`transcription`)
3. Model request → first text delta (`mark_first_text_delta` when streaming)
4. First speakable phrase (`mark_first_speakable_phrase`; clause soft-limit 72)
5. First TTS audio (`tts_first_audio`)
6. Completion or `mark_cancellation`

Tune after measurement with `BAKSHI_VOICE_END_SILENCE_MS` (500–2000) and watch `bakshi.voice.stage` lines from the voice host.

## Next exact steps

1. Keep the uncommitted safety hardening; run checks; then continue companion slices.
2. Live: ten short conversations; record mark timings only (no transcripts in shared notes).
3. Slice B: syllabus import + one teaching loop.
4. Slice C: one accountability agreement with simulated time.
5. Slice D: restart continuity for preferences/commitments.
