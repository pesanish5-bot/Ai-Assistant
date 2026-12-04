# Codex task: show real voice reply times in the HUD

Paste everything below the line into Codex AFTER it has finished
`codex/patch-binding`. Start Codex in `F:\ultron\codex-hud-latency`, not in
the main folder.

---

You are working on BAKSHI (Next.js 16 + TypeScript on Node 24, Python voice
host). The owner tunes the end-of-speech wait from the HUD Voice panel
("Wait after you stop"), but cannot see what the change does to reply time.
The voice host already measures it: every completed voice turn writes lines
like these to `<dataDir>/runtime/voice-timings.log` (rotating, 512 KB, plus
`.1`–`.3`):

```
2026-11-27 17:08:27,474 stage=speech_end_to_audio_write duration_ms=2863
2026-11-27 17:08:22,989 stage=transcription duration_ms=553
2026-11-27 17:08:22,990 stage=stt_early_hit duration_ms=0
```

Only fixed stage names and integers are in that file — no transcripts. This
task turns it into a small, read-only HUD readout. Claude works on other files
in the main checkout and reviews after.

## Where you work

- ONLY `F:\ultron\codex-hud-latency`, branch `codex/hud-latency` (already
  created from `production-pass`). Never touch `F:\ultron\Ai-Assistant`,
  `F:\ultron\Ultron-Release`, your old worktrees, or write to
  `F:\ultron\data`. git: `git -c safe.directory=F:/ultron/codex-hud-latency
  ...`; no branch switching, rebase, stash, reset, merge or push; never delete
  the worktree.
- No installs or downloads. No node_modules here (exFAT): run tests with
  `node --test tests/*.test.ts`; Claude runs `tsc`. Next's `ProcessEnv`
  requires `NODE_ENV`: type env objects as `Record<string, string |
  undefined>` and cast at the call.

## Files you may change

- new `core/voiceLatency.ts` — the parser (pure functions + one reader).
- new `app/api/voice/latency/route.ts` — `GET` only, same auth as
  `app/api/voice/tuning/route.ts` `GET` (`authorizeRuntimeRequest`).
- `components/HudStatusPanels.tsx` — one new row in the Voice panel (and the
  fetch for it). Keep every existing row and behaviour.
- new `tests/voice-latency.test.ts`.
- `docs/VOICE_PIPELINE.md` — one short paragraph.

Do not edit `voice/**`, `core/brain.ts`, `core/runtime.ts`,
`components/AssistantConsole.tsx` or `components/hud/Hud.module.css`.

## 1. Parser (`core/voiceLatency.ts`)

- `parseVoiceTimings(text: string): VoiceTurnTiming[]` — one entry per
  `speech_end_to_audio_write` line, oldest first: `{ at: number (epoch ms),
  replyMs: number, transcriptionMs: number | null, early: "hit" | "miss" |
  null }`, where `transcriptionMs` / `early` come from the nearest preceding
  `transcription` / `stt_early_*` line of the same turn (a turn starts at a
  `capture` line). Ignore malformed lines, unknown stages, negative or absurd
  values (> 120000 ms) and anything that is not `stage=<[a-z0-9_]+>
  duration_ms=<digits>`. Never return any other text from the file.
- `summarizeVoiceTimings(turns, limit = 10)` → `{ last: VoiceTurnTiming |
  null, medianReplyMs: number | null, count: number, earlyHits: number }`
  over the newest `limit` turns.
- `readVoiceLatency(dataDir)` reads at most the last 64 KB of
  `runtime/voice-timings.log` (and, if that holds fewer than 10 turns, the
  last 64 KB of `voice-timings.log.1`), never throws (missing file → empty
  summary), and returns the summary.

## 2. API (`GET /api/voice/latency`)

Returns `{ last, medianReplyMs, count, earlyHits }` (numbers / nulls only),
`Cache-Control: no-store`. Unauthorised → same response as the tuning route.

## 3. HUD row

In the Voice panel, under "Wait after you stop" / "Voice speed", a row
"Reply time": e.g. `2.9 s · median 3.2 s (10)`; tone ok ≤ 3.0 s median, warn
above, nothing coloured when there is no data ("No voice turns yet"). A
`title` hint: "From the end of your speech to Bakshi's first sound, last 10
voice turns". Refresh when a voice turn ends (the component already listens
to `voice.speaking` events — refetch when speaking goes inactive) and on
mount; no polling faster than every 30 s. Reuse the existing `Row` and
`formatSeconds` helpers.

## Tests (write first, see them fail, then implement)

- parser: the sample above plus a full turn copied from a real log shape;
  malformed / injected lines (`stage=<script> duration_ms=1`, a transcript-like
  line, huge numbers, CRLF line endings) are ignored; turns without a
  `speech_end_to_audio_write` line are not counted.
- summary: median for odd/even counts, `limit`, `earlyHits`.
- reader: missing file → empty summary; a > 64 KB file reads only the tail
  and starts parsing at the first complete line; rotation fallback.
- route: unauthorised request refused (follow the tuning route tests if any;
  otherwise test the exported handler with a fake request as other route
  tests in `tests/` do).
Run `node --test tests/*.test.ts` and report counts honestly.

## When you finish

Commit on `codex/hud-latency` with clear messages ending in a
`Co-Authored-By:` line for Codex. Do not push. Final message: commits, files,
test results, and what you were unsure about. If the instructions conflict
with the code, stop and explain. Never weaken an existing safeguard or test.
