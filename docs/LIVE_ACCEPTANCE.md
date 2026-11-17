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
