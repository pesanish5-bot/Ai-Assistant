# Voice pipeline

Local speech path on this Windows host:

```text
MIC → Silero VAD → wake ("Bakshi") / clap → capture → faster-whisper STT
  → POST /api/bakshi → LLM stream → Kokoro Michael TTS → SPEAKER
```

## States

The Python host keeps an explicit state machine (`voice/state.py`):

| State | Meaning |
| --- | --- |
| `idle` | Voice off or models not ready |
| `listening_for_wake_word` | Mic open for clap / "Bakshi" |
| `listening` | Capturing an utterance |
| `processing` | STT + core request |
| `speaking` | TTS playing |
| `interrupted` | User talked over Bakshi (or Stop) |
| `error` | Pipeline failure |

Status is mirrored to `<BAKSHI_DATA_DIR>/runtime/voice-status.json` (state names and settings only — never transcripts).

## Settings

All voice knobs live in `VoiceSettings` (`voice/config.py`) and are documented in `.env.example`. Important ones:

- `BAKSHI_VOICE_STT_MODEL` — default `small` (CUDA when available)
- `BAKSHI_VOICE_STT_LANGUAGE` — `auto` or a code such as `en`
- `BAKSHI_VOICE_STT_LANGUAGES` — default `en,hi,bn` (`auto` = any): with no forced
  language, conversation turns pick only among these (V4, `LanguageRoutedStt`)
- `BAKSHI_VOICE_STT_INDIC_MODEL` — default `large-v3-turbo` (`off`): Hindi and
  Bengali turns use this model, on the GPU only; the wake word stays on the main model
- `BAKSHI_VOICE_STT_BENGALI_MODEL` — default `OmiKhan/bangla-asr-whisper-medium-ct2`
  (`off`): a Bengali-only Whisper (Apache-2.0, 1.5 GB in `D:\bakshi\models`, never
  downloaded by Bakshi) takes any turn where Bengali scores at least 20% of the
  top language, so Bengali taken for English or Hindi is still caught. GPU only;
  missing or failing → Bengali goes to the model above
- `BAKSHI_VOICE_BENGALI_VOICE_PACK` — `auto` (default: Piper `vits-piper-bn_BD-google-medium`
  when present, else Mimic 3), `piper` or `mimic3`. English words inside a Bengali
  sentence are spoken by the English voice; clock times become Bengali words (V5)
- `BAKSHI_VOICE_BARGE_IN` — `auto` | `on` | `off`
- `BAKSHI_VOICE_MIC_DEVICE` / `BAKSHI_VOICE_SPEAKER_DEVICE` — indexes from the doctor
- `BAKSHI_VOICE_EARLY_STT_MS` — default `300`, `0` = off (see below)
- `BAKSHI_VOICE_HOLD_MS` — default `2500`, `0` = off: hold for unfinished sentences (see below)

## Early recognition (v0.1.7)

Bakshi waits 0.8 s of silence (`BAKSHI_VOICE_END_SILENCE_MS`, or Wait in the
HUD) before it decides you have finished. A second Silero VAD with a 0.3 s
silence runs on the same audio inside `SileroVadMicrophoneCapture`; each time it
sees a likely end it writes a snapshot (`utterance.earlyN.wav`, same temporary
folder, deleted with it) and `EarlyTranscriber` recognises the newest one in the
background. When the normal wait ends, the snapshot's text is used only if its
span covers the final utterance (`snapshot_covers`, 0.12 s tolerance); if you
kept talking, the final audio is recognised as before. Timing lines show
`stt_early_hit` / `stt_early_miss`.

**Hold for unfinished sentences (V2).** When the normal wait ends, the capture
asks `voice/turn_end.py` about the early text. If it ends like an unfinished
thought ("and", "because", "मतलब", "মানে", a trailing comma or "…"), or the text
is not ready yet, Bakshi keeps listening, for at most `BAKSHI_VOICE_HOLD_MS` of
silence (hard limit). Late text that sounds finished answers at once. Speech
that resumes in the hold joins the same turn. Finished or unsure text that is
ready in time answers at the normal wait, as before.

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

## Short first phrase (v0.1.8)

Kokoro runs on the CPU and synthesises a whole unit before its first sound:
~0.6 s fixed plus ~16 ms per character on this PC (8 threads is fastest; 12 and
16 are slower). `iter_speakable_units` (`voice/speech_text.py`) therefore caps
the first unit at 32 characters (sentence, else first clause, else a word cut
before a joining word such as "is"/"when", never between number words, never
in a word still arriving). Each next unit may be twice the previous one, so it
is synthesised while the previous one plays; from 72 characters on, units are
whole sentences again. Measured (real Kokoro, 8 answers, old vs new in the same
run): median first audio 1530 → 905 ms, total gaps 1554 → 579 ms.

## "One moment." on slow answers (v0.1.14)

Tool turns (open an app, screenshot, window read, a click) answered after 4–10 s
of silence. `_first_unit_with_filler` pulls the first speakable unit on a worker
thread; if none is ready after `BAKSHI_VOICE_FILLER_MS` (default 2000, 0 = off)
and the turn was not cancelled, Bakshi says `FILLER_TEXT` ("One moment.") and
shows "thinking" again. The filler's audio is marked `filler_audio_write` and
reported as `speech_end_to_filler`; `speech_end_to_audio_write` still measures
the real answer, so the beta report is not flattered by it.

## Answers after a Windows-dialog approval (v0.1.15)

A voice request that needs a trusted approval (screenshot, window text, click)
ends with "Check it on screen, then click Yes in the Windows dialog."; the HUD
then continues the request after Yes. `voice/approval_follower.py` watches
`GET /api/conversation?sessionId=local` (loopback, read-only, 1 s polls, up to
5 minutes) while that challenge is pending, then speaks the first new
assistant message once through `speak_notification` (between turns, same gates
as reminders). A new voice turn cancels it; a denial or expiry ends it
silently after 10 s. The streamed adapter remembers the challenge
(`take_last_pending`) because the stream path used to drop it.

## Kokoro v1.0 voices and Hindi (v0.1.16)

`kokoro_model_directory()` prefers `sherpa-onnx/kokoro-multi-lang-v1_0`
(downloaded 2026-11-28 from the official k2-fsa sherpa-onnx `tts-models`
release, 349 886 476 bytes, sha256 `60703707…e0f7a4`, Apache-2.0) and falls back
to `kokoro-en-v0_19`. English loads with `lexicon-us-en.txt` and `lang=en-us`.
The HUD stores a voice *name*; `KokoroMichaelAdapter.current_speaker()` maps it
per model (`KOKORO_V1_VOICES` / `KOKORO_VOICES`; unknown → Michael). Text with
Devanagari goes to a second, lazily loaded instance with `lang=hi` and
`hm_omega` (speaker 33); `।`/`॥` end sentences. Kokoro has no Bengali voice.
Measured on this PC: v1.0 short phrase ~1.0 s (same as v0.19), long sentence
2.7 s vs 3.1 s; Hindi load ~5.7 s on first use. `prewarm()` now also
synthesises one silent word so the first reply is warm.

## Kokoro int8 measured and rejected (2026-11-28)

`kokoro-int8-multi-lang-v1_0` (owner-approved download, 132 353 410 bytes,
sha256 `72c34723…800653`) is extracted next to the fp32 model but **not used**.
Same run, 8 threads, voice George: fp32 short 808 ms / first phrase 849 ms /
long 2163 ms; int8 2401 / 2692 / 6624 ms — about 3× slower on this CPU (its
int8 kernels are slow here). `kokoro_model_directory()` keeps choosing fp32.
The int8 folder (≈150 MB) can be deleted.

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

Current wake is local VAD + Whisper hotword bias toward "Bakshi", not a dedicated keyword spotter. A dedicated KWS model is the next accuracy upgrade if false wakes become a problem.
