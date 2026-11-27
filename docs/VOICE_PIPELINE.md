# Voice pipeline

Local speech path on this Windows host:

```text
MIC → Silero VAD → wake ("Ultron") / clap → capture → faster-whisper STT
  → POST /api/ultron → LLM stream → Kokoro Michael TTS → SPEAKER
```

## States

The Python host keeps an explicit state machine (`voice/state.py`):

| State | Meaning |
| --- | --- |
| `idle` | Voice off or models not ready |
| `listening_for_wake_word` | Mic open for clap / "Ultron" |
| `listening` | Capturing an utterance |
| `processing` | STT + core request |
| `speaking` | TTS playing |
| `interrupted` | User talked over Ultron (or Stop) |
| `error` | Pipeline failure |

Status is mirrored to `<ULTRON_DATA_DIR>/runtime/voice-status.json` (state names and settings only — never transcripts).

## Settings

All voice knobs live in `VoiceSettings` (`voice/config.py`) and are documented in `.env.example`. Important ones:

- `ULTRON_VOICE_STT_MODEL` — default `small` (CUDA when available)
- `ULTRON_VOICE_STT_LANGUAGE` — `auto` or a code such as `en`
- `ULTRON_VOICE_BARGE_IN` — `auto` | `on` | `off`
- `ULTRON_VOICE_MIC_DEVICE` / `ULTRON_VOICE_SPEAKER_DEVICE` — indexes from the doctor
- `ULTRON_VOICE_EARLY_STT_MS` — default `300`, `0` = off (see below)

## Early recognition (v0.1.7)

Ultron waits 0.8 s of silence (`ULTRON_VOICE_END_SILENCE_MS`, or Wait in the
HUD) before it decides you have finished. A second Silero VAD with a 0.3 s
silence runs on the same audio inside `SileroVadMicrophoneCapture`; each time it
sees a likely end it writes a snapshot (`utterance.earlyN.wav`, same temporary
folder, deleted with it) and `EarlyTranscriber` recognises the newest one in the
background. When the normal wait ends, the snapshot's text is used only if its
span covers the final utterance (`snapshot_covers`, 0.12 s tolerance); if you
kept talking, the final audio is recognised as before. Timing lines show
`stt_early_hit` / `stt_early_miss`.

Measured 2026-11-27 (Kokoro speech fed in real time, real VAD + `small:cuda`):
12/12 hits including a 0.4–0.7 s mid-sentence pause and a trailing "No." after
0.7 s; same words as the normal transcript in all 12 (one comma differed). Wait
after the end of speech for the transcript: ~305 ms → ~107 ms mean. Live mic
audio takes longer to recognise (400–550 ms in the logs), so the live saving
should be larger; check `transcription` in `voice-timings.log`.

The Voice panel's **Reply time** row shows the last recorded speech-end → first
audio-write time and the median of the newest ten completed voice replies, not
the model's first-token time. It refreshes on mount, 250 ms after speaking ends
(the host logs completion after that event), and every 30 s as a fallback.
`GET /api/voice/latency` uses the same HTTP access
checks as voice tuning and returns only timing numbers, nulls and fixed
early-recognition labels, with `Cache-Control: no-store`. The reader takes at
most 64 KiB from `runtime/voice-timings.log` and, if needed, 64 KiB from `.1`,
ignores malformed/incomplete records, and keeps capture boundaries; timestamps
use the host's local timezone, matching Python logging. No raw log text, audio,
transcripts or paths are returned, and the readout changes no voice settings.

## Tools you can run

```powershell
npm run voice:doctor          # packages, models, GPU, devices (no mic/speaker use)
npm run voice:benchmark       # synthetic Kokoro→Whisper timings (no mic/speaker)
npm run voice:barge-in-check  # YOU run this; plays audio and listens
```

## Measured on this machine (2026-11-14)

Synthetic clean speech (floor for accuracy, real timings):

| Stage | Result |
| --- | --- |
| TTS Kokoro Michael | load ~4.9 s, first audio median ~882 ms, RTF ~0.29 |
| STT `small:cuda:5:en` | warm ~0.8 s, median ~201 ms, WER 0% on fixture |
| STT `small:cuda:1:en` | median ~169 ms |
| STT `large-v3-turbo:cuda` | median ~450–480 ms, WER 3.1% on fixture (misheard "pull"→"poll") |
| STT `small:cpu` | median ~1.7 s |
| STT `base` | unavailable — empty interrupted download on disk |

Default stays **`small` on CUDA**. Language `en` is faster than `auto` when you speak English; leave `auto` if you switch languages.

## Barge-in

Energy-based double-talk detection with a learned echo gain. No AEC. On Bluetooth Echo Dot the doctor warns that interruption is less reliable — run `voice:barge-in-check` yourself before trusting it. In `auto` mode, two consecutive false triggers disable barge-in for the session; Esc / STOP still work.

## Wake word

After starting the HUD, wait for the voice host to report `modelsReady: true`. A live Python process alone does not prove the models are ready. Warm-up retries after failure; Voice Off and Quiet Mode suppress activation. Use `python -m voice.doctor --all-models` to check unused caches too.

Per-turn timing marks go to `<data>/runtime/voice-timings.log` (512 KiB plus three backups). `speech_end_to_audio_write` ends at a completed audio-device write, not acoustic onset on Bluetooth. A preheard wake-and-command without an observed speech boundary cannot supply this metric. Do not combine marks from different turns. For a local technical-vocabulary check, run `python -m voice.evaluate_stt --live --technical --model small --device cuda` in the voice environment. A partial evaluation exits nonzero.

Current wake is local VAD + Whisper hotword bias toward "Ultron", not a dedicated keyword spotter. A dedicated KWS model is the next accuracy upgrade if false wakes become a problem.
