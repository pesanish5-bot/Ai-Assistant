# Ultron status — where we are

Updated 2026-11-29. Keep this to one page; replace old lines instead of
adding history (history lives in CHANGELOG.md and git).

## Versions

- **Daily copy:** v0.1.21 in `F:\ultron\Ultron-Release`.
- **production-pass:** v0.1.21 + Codex batch 5 (start-up timing, `npm run
  ultron:smoke`, Bengali TTS and wake-word research) + tester/helper docs.
  Not tagged yet; next release would be v0.1.22.
- **GitHub:** `production-pass` and tags v0.1.0–v0.1.21 pushed. `main` on
  GitHub is still the old Nov 9 version.

## In progress

| Who | What | Where | State |
| --- | --- | --- | --- |
| Codex | Batch 6: Hindi model download option (23), clear "AI key missing/rejected" message (24), GitHub issue forms (25), doctor "next steps" (26) | `F:\ultron\codex-batch-6`, `tasks/codex-batch-6.md` | Briefed |
| DeepSeek | Cards D-01–D-07 done on `deepseek/D-0x` branches; D-08 needs tester feedback | branches in the main checkout | **Not reviewed yet** |
| Co-founder | First outside install from `docs/BETA.md`, reports as GitHub Issues | his PC | Starting |

## Next

1. Review and merge DeepSeek branches D-01…D-07 (diff only, run tests).
2. Review and merge Codex batch 6, then tag v0.1.22 and `ultron:update`.
3. Owner live test of the batch (voice ready time, smoke check, Hindi).

## Known gaps

- Reply time ~3.4–3.7 s median (target 3.0); biggest part is Kokoro on CPU.
- Setup downloads only the English voice model (fixed by batch 6 Task 23).
- Fresh-PC install never tested before the co-founder's run.
- CI (`.github/workflows/ci.yml`) uses Node 22; the app uses Node 24.
- DeepSeek worked in `F:\ultron\Ai-Assistant` instead of its own clone; it
  should use `F:\ultron\Ultron-DeepSeek`.

## Owner decisions waiting

- Bengali voice: approve a ~76 MB offline evaluation (`docs/BENGALI_TTS.md`)?
- Disk clean-up (~3 GB: unused Whisper large-v3-turbo, int8 Kokoro,
  `_downloads`, merged Codex worktrees)?
- Weekly Fable 5.2 API review with a monthly spend limit?
