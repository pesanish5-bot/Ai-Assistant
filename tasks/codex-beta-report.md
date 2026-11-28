# Codex task: beta usage report (numbers only)

Paste everything below the line into Codex. Start Codex in
`F:\ultron\codex-beta-report`, not in the main folder.

---

You are working on ULTRON (Next.js 16 + TypeScript on Node 24, Python voice
host, Windows 11). Before a private beta the plan (`tasks/plan.md`, "Proposed
acceptance targets") needs evidence from real daily use: at least 30 live
turns across 3 sessions, reply-time median <= 3 s and p95 <= 6 s, and every
approval decision accounted for. The owner should get that from one command.
Claude works on other files in the main checkout at the same time.

## Where you work

- ONLY `F:\ultron\codex-beta-report`, branch `codex/beta-report` (already
  created). Never touch `F:\ultron\Ai-Assistant`, `F:\ultron\Ultron-Release`,
  other worktrees, and never write to `F:\ultron\data` (read-only fixtures in
  tests only; the real command only reads). git: `git -c
  safe.directory=F:/ultron/codex-beta-report ...`; no branch switching,
  rebase, stash, reset, merge or push; never delete the worktree.
- No installs or downloads. No node_modules here (exFAT): run
  `node --test tests/*.test.ts`; Claude runs `tsc`.

## Files you may change

- new `core/betaReport.ts` (pure parsing/summary + one reader)
- new `scripts/beta-report.ts` (CLI: `node scripts/beta-report.ts [--days N]`)
- `package.json`: add ONE script `"ultron:beta-report": "node scripts/beta-report.ts"`
- new `tests/beta-report.test.ts`
- `docs/TESTING.md`: one short section

Do not edit anything else (in particular `core/brain.ts`, `core/runtime.ts`,
`core/integrations/**`, `components/**`, `voice/**`). Reuse
`core/voiceLatency.ts` (`parseVoiceTimings`) for the timing log instead of
writing a second parser, and `core/dataDir.ts` to find the data directory.

## Inputs (read-only, all under the data dir)

- `runtime/voice-timings.log` and `.1`–`.3`: lines like
  `2026-11-28 02:30:46,758 stage=speech_end_to_audio_write duration_ms=3072`
  (also `capture`, `transcription`, `stt_early_hit`, `stt_early_miss`, ...).
- `state/actions.log`: one JSON object per line with `timestamp`, `toolName`,
  `scope`, `risk`, `decision` (`approved|denied|expired|mismatch|rejected`),
  `method`. Ignore every other field; never print scope suffixes beyond the
  tool family if they could name a project (print `toolName` and `decision`
  counts only).

## Output

`summarizeBeta({ timings, actions, now, days })` → plain data, and
`formatBetaReport(summary)` → Markdown printed to stdout:

- period (from–to dates), number of active days (days with >= 1 voice turn)
  and "sessions" (groups of turns separated by > 30 min of silence);
- voice turns: count, median, p95 (nearest-rank), min/max of
  `speech_end_to_audio_write`; early-recognition hit rate; turns per day;
- the beta gate lines with ✅/❌: ">= 30 turns", ">= 3 sessions",
  "median <= 3.0 s", "p95 <= 6.0 s" — computed, never hard-coded;
- approvals: a table of `toolName` × decision counts, plus a ⚠️ line for any
  `rejected`/`mismatch` (they mean "Continue" was pressed without a trusted
  Yes).
No transcripts, file paths, project names or other text from the logs may
appear in the output. Missing files → a report that says "no data yet".
`--days N` (default 7, 1–90) limits the period. Exit code 0.

## Tests (write first, see them fail, then implement)

- fixtures written to a temp dir: a multi-day timing log with rotation (`.1`),
  an actions log with every decision kind, malformed lines, CRLF;
- percentiles for odd/even counts; session splitting at 30 min; day counting
  in local time; the gate lines flip correctly at the thresholds;
- privacy: output contains no scope suffix, path, or non-numeric log text
  (inject a fake transcript-like line and a scope `dev:patch:propose:secret`;
  assert neither appears);
- CLI: `--days` bounds; missing data dir → "no data yet", exit 0.
Run `node --test tests/*.test.ts` and report counts honestly.

## When you finish

Commit on `codex/beta-report` with clear messages ending in a
`Co-Authored-By:` line for Codex. Do not push. Final message: commits, files,
test results, and what you were unsure about. If the instructions conflict
with the code, stop and explain. Never weaken an existing safeguard or test.
