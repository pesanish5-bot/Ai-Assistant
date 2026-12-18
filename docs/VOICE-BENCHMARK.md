# Voice benchmark: record once, measure every change

Step V0 of [VOICE-CONVERSATION-PLAN.md](VOICE-CONVERSATION-PLAN.md). About 20
minutes of the owner's voice, replayed through Bakshi's own end-of-turn and
hearing code before and after each voice change.

## Privacy

- Clips stay in `D:\bakshi\data\voice-tests\` on this PC. The recorder
  refuses any folder inside the repository, and git ignores `*.wav`.
- The replay prints numbers only. `--show-text` also shows what was heard, on
  your screen only.

## 1. Record (owner, ~20 minutes)

Switch Bakshi's voice off first (Quiet Mode), so it doesn't answer the
lines. Then:

```powershell
cd D:\bakshi\Ai-Assistant
D:\bakshi\python-env\python.exe -m voice.record_clips D:\bakshi\data\voice-tests\baseline
```

- Each of the 70 lines in [voice-benchmark-lines.tsv](voice-benchmark-lines.tsv)
  is shown in turn: 20 English, 20 Bengali, 20 mixed and 10 Hindi.
- Press Enter, say the line, press Enter again.
- Where a line shows **…**, pause for 1–2 seconds as if thinking, then
  finish. These clips test whether Bakshi cuts in too early.
- `s` skips a line, `r` records it again, `q` stops. Run the command again
  later to carry on: lines already recorded are skipped.
- `--only bn-` records just the Bengali lines (`en-`, `mx-`, `hi-` work the
  same way).
- Speak as you normally would to Bakshi: your usual mic, your usual room.

## 2. Replay (Claude, or anyone)

```powershell
D:\bakshi\python-env\python.exe -m voice.replay D:\bakshi\data\voice-tests\baseline --stt small large-v3-turbo
```

Results are saved next to the clips (`results-<time>.json`). The V2 hold is
replayed too (`--hold-ms 2500`; `0` = off): every clip is also recognised up
to each pause, and the `hold_*` numbers show the result with the hold. The
JSON keeps that text, so other hold limits can be compared without
recognising again.

| Number | Meaning | Plan target |
| --- | --- | --- |
| `unfinished_premature_rate` | Share of "…" lines where Bakshi would have answered before you finished | ≤ 10% after V2 (T1) |
| `complete_premature_rate` | The same for normal lines (should be 0) | 0 |
| `endpoint_wait_s_median` | Silence Bakshi waits after a finished line | ≤ 0.6 s after V2 (T2) |
| `<model>_<lang>_cer` | Character error rate of what was heard, per language | Compare `small` and `large-v3-turbo` (T9) |
| `<model>_<lang>_ms_median` | Time to transcribe | turbo ≤ small + 0.3 s (T9) |

## 3. Live numbers

Every voice turn now writes one `turn_summary` line to
`D:\bakshi\data\runtime\voice-timings.log`:
- `answer_ms`: end of your speech to the first audio of the real answer
  (target T4: median ≤ 1.5 s);
- `filler_ms`: the same for a "let me think" line;
- `stt_ms`, `model_ms` and `tts_ms`: hearing, Gemini and voice times;
- `lang`, `end_silence_ms`, `after_barge_in` and the outcome.

The line holds no words and no audio.
