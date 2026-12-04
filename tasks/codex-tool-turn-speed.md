# Codex tasks: faster tool turns (three commits, in order)

Paste everything below the line into Codex. Start Codex in
`F:\ultron\codex-tool-speed`, not in the main folder.

---

You are working on BAKSHI (Next.js 16 + TypeScript on Node 24, Python 3.12
voice host, Windows 11). The beta report (`npm run bakshi:beta-report`) shows
the median reply 3.67 s and p95 7.21 s against targets 3.0 s / 6.0 s. The slow
tail is **tool turns** (open an app, screenshot, window read, click): the
brain makes a non-streamed model call to pick the tool, runs it, then a second
model call to phrase the answer, and the voice says nothing until the end
(a "One moment." filler now plays after 2 s, `voice/conversation.py`
`_first_unit_with_filler`). Do three tasks, one commit each, in this order.
Claude is low on time and will only review afterwards, so be careful and
explain anything unusual in your final message.

## Where you work

- ONLY `F:\ultron\codex-tool-speed`, branch `codex/tool-turn-speed` (already
  created). Never touch `F:\ultron\Ai-Assistant`, `F:\ultron\Ultron-Release`,
  other worktrees or `F:\ultron\data`. git: `git -c
  safe.directory=F:/ultron/codex-tool-speed ...`; no branch switching,
  rebase, stash, reset, merge or push; never delete the worktree.
- No installs or downloads. No node_modules here (exFAT): run
  `node --test tests/*.test.ts` and, for Python,
  `F:\ultron\python-env\python.exe -m unittest discover -s voice/tests -t .`.
  Claude runs `tsc`. Next's `ProcessEnv` requires `NODE_ENV`: type env objects
  as `Record<string, string | undefined>`.
- Never weaken a safeguard: approvals, allowlists, previews, untrusted-data
  notices and "never claim an unverified action" rules stay exactly as they are.

## Task 1 — "working" signal so the filler plays at once on tool turns

When the brain offers tools for a turn (see `ConversationBrain.toolsFor` /
`replyStream` in `core/brain.ts`), that turn is non-streamed and slow. Let the
voice know immediately:
- `replyStream` (or the runtime's stream path in `core/runtime.ts` /
  `app/api/bakshi/route.ts`, whichever is cleaner) emits one new NDJSON frame
  `{"type":"status","status":"working"}` before the slow call, only for voice
  stream requests where tools are offered. Existing frames (`delta`, `done`,
  `error`) and the HUD console's stream parser must keep working — the HUD
  must ignore the new frame (check `components/AssistantConsole.tsx`, which
  currently treats unknown frames as an error).
- `voice/adapters.py` `execute_stream` accepts the frame and calls an optional
  `on_working` callback (or records it) instead of raising "unknown stream
  frame".
- `voice/conversation.py`: when that signal arrives, speak the filler right
  away (still once per turn, still never after cancel, still timed as
  `filler_audio_write` / `speech_end_to_filler`, never counted as the answer).
  The 2 s fallback stays for turns without the signal.
- Tests in both languages: frame emitted only when tools are offered; HUD
  parser ignores it; voice speaks the filler on the signal before any answer
  text; no filler on fast plain turns; cancel still wins.

## Task 2 — skip the second model call for simple confirmed actions

For tools whose successful result already says everything (`computer.app.open`,
`computer.window.focus`, `computer.media.play`, `computer.ui.act`), the second
model call only rephrases "done". In `core/brain.ts`, after such a tool
returns a **verified/succeeded** result (check each tool's real result shape in
`core/integrations/computerActions.ts` and `uiAction.ts`), answer with a short
local sentence built only from fixed words and the allowlisted label
(e.g. "Opened Notepad.", "Clicked the button "Bold" in Notepad.") and do not
call the model again. Failed, unverified or partial results, and every other
tool (reads, screenshot, window text, clipboard, web, patches, projects), keep
the current path so the model can explain. Never put untrusted window/page
text into the local sentence beyond the element name the user approved.
Tests: one model call instead of two for each listed tool on success; two
calls on failure/unverified; reads unchanged; the reply never claims success
on a failed result.

## Task 3 — doctor checks the voice models Bakshi now prefers

`scripts/bakshi-doctor.ps1` (and its tests in `tests/setup-scripts.test.ps1`,
run by `npm run test:launcher`) should report: Kokoro v1.0
(`<model dir>/sherpa-onnx/kokoro-multi-lang-v1_0` with `model.onnx`,
`voices.bin`, `tokens.txt`, `lexicon-us-en.txt`, `espeak-ng-data`) as OK, or
as WARN "using the older English-only voice model" when only
`kokoro-en-v0_19` exists, or FAIL when neither exists. No downloads. Keep every
existing doctor check and its wording. Update `docs/SETUP.md` briefly.

## When you finish

Three commits on `codex/tool-turn-speed`, messages ending in a
`Co-Authored-By:` line for Codex. Do not push. Final message: commits, files,
Node and Python test counts (honest), the measured or expected effect, and
what you were unsure about. If the instructions conflict with the code, stop
and explain.
