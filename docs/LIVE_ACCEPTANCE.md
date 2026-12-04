# Live check — November 27, 2026 (23:41–23:44), v0.1.7 (0.8 s wait + early recognition)

User talked with Bakshi (including pauses mid-sentence) and reported: heard
correctly, answered quickly, nothing cut off. From `voice-timings.log` (numbers
only):

- 7 answered turns, **7/7 `stt_early_hit`**: transcript wait after the 0.8 s
  silence 0 ms (0, 0, 0, 0, 0, 0, 10). Before early recognition: 394–1174 ms.
- Speech end → first audio (n=7): 2678, 3117, 3225, 3405, 3594, 3615, 4879 ms —
  **median 3.4 s** (3.6 s at 17:00 with the 1.1 s wait; 4.7 s on 11-25).
  Target median ≤ 3 s not yet met; max 4.9 s is inside the p95 ≤ 6 s goal.
- Where the 3.4 s goes now (medians): end of speech → transcript 0.88 s (the
  0.8 s wait itself), model first text 1.08 s, first text → first audio 1.31 s
  (Kokoro on CPU; `tts_first_audio` 0.88–2.48 s, median 1.37 s). The first
  spoken phrase is now the largest and most variable part.
- One turn ended after 0.29 s of silence (23:43:35) and still hit early text;
  user reported no cut-off.
- The 0.8 s pause test from v0.1.4 is covered by this check: no cut-offs.

# Live voice gate — November 27, 2026 (17:01–17:09), v0.1.2

User ran the 10-turn script on the release copy and reported: everything worked
(heard correctly, answered, timer, Stop/Esc, claps, follow-ups) **except Quiet
Mode**, where Alt+Space did nothing. Recorder (event types + timings only):

- 6 activations (5 wake word, 1 double clap), 17 listening windows incl.
  follow-ups, 12 spoken answers, 3 user Stops (`user_stop`), **0
  `activation.rejected`** (no false "can't hear you").
- Speech end → first audio (n=8): 2148, 2811, 2863, 3538, 3720, 3779, 4030,
  4188 ms — **median ≈ 3.6 s** (was 4.7 s, n=2, on 11-25). Target ≤ 3 s not yet met.
- Parts: end-of-speech + STT 0.5–1.8 s; transcription 0.39–0.61 s; model first
  token 1.0–1.6 s; TTS first audio 0.64–1.9 s.
- Quiet Mode (17:07:24–17:07:56, 17:08:41–17:08:56): no activity at all —
  Alt+Space blocked. **Fixed in v0.1.3 (`f93b1d3`)**; re-check step 9 live.
- No crackle report on the new gapless speech (user said everything else fine).

**Gate status: PASSED.** Steps 1–8 and 10 on v0.1.2 (user report); step 9
re-checked on v0.1.3: in Quiet Mode "Hey Bakshi" stays silent and Alt+Space
works (user confirmed 2026-11-27).

# Live voice gate attempt — November 25, 2026 (22:10–22:55)

Recorded from the HUD event stream (event types only, no transcripts) and
`voice-timings.log`. The user's own per-turn notes (heard correctly? audible?)
were not yet supplied when this was written, so correctness is NOT rated here.

## What happened

| Session | Activation | Turns answered | How it ended |
| --- | --- | --- | --- |
| 22:17–22:18 | wake word | 1 + follow-up captured | Voice switched off while thinking (first token took 12.5 s) → reported `voice_pipeline_unavailable` |
| 22:25–22:29 | (6 on/off toggles) then **two claps** | 1 | Voice switched off during the follow-up listen → reported `microphone_unavailable` |
| 22:48 | wake word | 2 (first stopped with **Stop/Esc**, `user_stop`) | Voice switched off while speaking → reported `voice_pipeline_unavailable` |

- 4 answers started; 1 deliberate Stop ended speech within the same second.
- **Bug found and fixed (`87268a5`)**: every session ended by turning Voice
  off, and each was reported as a microphone/pipeline failure (HUD: "Can't hear
  you"). Now an ordinary stop. Needs a live re-check after the host restarts.
- Speech end → first audio: **4,697 ms and 4,669 ms** (n=2; target median
  ≤ 3 s not met). Breakdown: end-of-speech + STT ~1.6–1.7 s; model first token
  1.4–1.9 s (one outlier 12.5 s); TTS first audio 1.0–2.3 s.
- Wake detection: 2 wake-word activations, 3 speech clips judged `no_wake`
  (0.5 s, 2.5 s, 6.4 s); one wake attempt's STT took 12.2 s. Whether the user
  said "Hey Bakshi" in the `no_wake` clips needs their notes.
- Claps: 1 accepted double clap; ~30 single impulses rejected
  (`too_smooth`/`too_tonal`), mostly speech/room sounds, as intended.
- Not reached: date, maths follow-up, timer, Quiet Mode test, memory question.

## Gate status

Not passed: fewer than 10 turns, no user ratings yet. Repeat after restarting
the voice host with `87268a5`.

# Dell / Echo Dot acceptance checkpoint — November 14–15, 2026

Branch: production-pass; base: b0aff64. Changes after that base are local.

## Evidence, not targets

- Before fix: activation process alive, Voice enabled, diagnostics stopped, no status file. Warm-up eligibility depended on its own completion event.
- After fix: real small/CUDA warm-up 17,448 ms; Kokoro model load 5,571 ms. The host reported listening for wake. User confirmed a wake and audible answer to the current-project question. No correctness rating or fresh WER was supplied.
- One completed live captured turn: estimated last-speech offset 2,857 ms, final transcript 4,557, first response text 5,915, completion 17,987. Thus speech end to final STT 1,700 ms; STT to first response text 1,358 ms. First synthesis-to-device-write interval 1,482 ms. No same-clock first-write mark in this sample. Do not add unrelated timers or treat device write as Bluetooth acoustic onset. Another wake/capture with no final transcript produced speech; do not count it as a successful conversation.
- Real text-only Gemini check: expected answer, 1,659 ms. Running configuration: gemini-3.5-flash-lite, no second provider. Loopback fixture tests exercise a genuine HTTP 503 and fallback response; not an installed fallback brain.
- Baseline 139 Node + 200 Python; updated 141 Node + 203 Python, launcher and build pass. npm production dependency audit reported zero known vulnerabilities, not a security certification.

## Next attended session

1. Check `/api/diagnostics`: modelsReady, active STT device, voice on, Quiet Mode off by choice. Use separate wake and question to obtain a measured speech boundary. Record ten turns and user-rated audibility. The rotating timing log contains numbers only. Report sample size alongside median/range; don't infer a population p95 from one turn.
2. Compare STOP/Esc and spoken interruption during a long reply. Use `npm run voice:barge-in-check` with each available output device, one at a time, while the normal host is stopped to avoid competing for audio. Do not count a synthesized playback attempt as proof the person heard it.
3. Mark intended wakes at close/desk distance, quiet/noisy, normal/soft voice. Keep an attended 30-minute negative-control window separate; without ground truth, activations cannot be classified as false.
4. Run the original six STT phrases and the eight technical phrases. For hardware comparisons use the same opt-in private WAVs outside git, or report that live repeats are different samples. Report failures alongside WER. No model change is justified yet.
5. Exercise real local approval for the IDE and project-test workflow. Test output remains private; only exit status/counts are shared. An operator patch preview is not an autonomous code fix. External search must not send private raw errors.

No blanket computer permission, new cloud credential, startup item or unattended microphone recording was added for this checkpoint.
