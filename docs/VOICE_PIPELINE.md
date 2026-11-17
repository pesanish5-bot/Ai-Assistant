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
