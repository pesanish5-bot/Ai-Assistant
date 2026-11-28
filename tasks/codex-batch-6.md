# Codex tasks, batch 6 (four commits, in order)

Paste everything below the line into Codex. Start Codex in
`F:\ultron\codex-batch-6`, not in the main folder.

---

You are working on ULTRON (Next.js 16 + TypeScript on Node 24, Python 3.12
voice host, Windows 11). Batch 5 is merged (all tests passed: 331 Node, 335
Python, launcher suites). Work ONLY in `F:\ultron\codex-batch-6` on branch
`codex/batch-6` (already created from the latest code). Same rules as before
(never touch `F:\ultron\Ai-Assistant`, `F:\ultron\Ultron-Release`, other
worktrees, `F:\ultron\Ultron-DeepSeek` or `F:\ultron\data`; `git -c
safe.directory=F:/ultron/codex-batch-6 ...`; no branch switching, rebase,
stash, reset, merge or push; **no installs or downloads — you may read public
documentation and release-metadata pages, never download models**; Node
`node --test tests/*.test.ts`, Python
`F:\ultron\python-env\python.exe -m unittest discover -s voice/tests -t .`,
`npm run test:launcher`; Claude runs `tsc`; cast partial objects in tests with
`as unknown as T`). One commit per task. Skip and explain any task that needs
an owner decision. Never weaken a safeguard or test.

**Context:** the first outside tester (the owner's friend) is installing
Ultron on his own Windows PC from `docs/BETA.md`. This batch fixes what a
fresh-PC tester hits first. A separate free-model helper works from
`docs/agent-tasks.md`; **do not edit** `scripts/test-voice.ps1`,
`core/skills/voiceSettingsSkill.ts`, `tests/voice-settings-skill.test.ts`,
`docs/TESTING.md`, `tests/recurring-reminders.test.ts`, `docs/agent-tasks.md`,
`docs/DEEPSEEK_RULES.md` or any `docs/BETA_*.md`.

## Task 23 — setup can fetch the Hindi / 12-voice model (opt-in)

Today `voice/download_stage3_models.py` downloads only `kokoro-en-v0_19`
(English, voice Michael). The owner's PC uses `kokoro-multi-lang-v1_0`
(12 voices + Hindi; `voice/conversation.py` ~line 1243 prefers it when
present, and `scripts/ultron-doctor.ps1` ~line 310 already checks both).

- Add an opt-in choice to the downloader (e.g. `--kokoro multi-lang`) with a
  pinned URL for the official sherpa-onnx `tts-models` release asset
  `kokoro-multi-lang-v1_0.tar.bz2` and its SHA-256. Take the SHA-256 and size
  from the asset's `digest` field in the GitHub release metadata
  (`https://api.github.com/repos/k2-fsa/sherpa-onnx/releases/tags/tts-models`).
  **If no digest is published, stop this task and report** — never ship an
  unverified download. Verify extracted files the same way the v0.19 path
  does (`model.onnx`, `voices.bin`, plus `lexicon-us-en.txt`).
- `scripts/setup-ultron.ps1`: a new switch (e.g. `-MultiLangVoice`) that
  only works together with `-Apply -DownloadModels`; the preview names the
  download and its size. Default behaviour is unchanged.
- Doctor: one line saying "Hindi and extra voices: installed / not installed
  (add with setup `-Apply -DownloadModels -MultiLangVoice`, about N MB)".
- Docs: `docs/SETUP.md` step 4, and in `docs/BETA.md` replace only the
  "English voice only" known-issue bullet.
- Tests: stub the download (no network), check the pinned hash is used and
  that the switch without `-Apply -DownloadModels` does nothing.

## Task 24 — a clear message when the AI key is missing or rejected

A tester who forgets `GEMINI_API_KEY` in `.env.local` (or pastes a wrong
one) should not see a vague failure. Check what happens today
(`core/providers.ts` sends an empty key when none is set). Then:

- Before calling the provider, if the active provider's key is empty, answer
  with a fixed local message: "No AI key is set. Add GEMINI_API_KEY to
  .env.local and restart Ultron (see docs/SETUP.md step 3)." — in the HUD and,
  in a voice turn, spoken. No provider call is made.
- If the provider answers 400/401/403 for an auth reason, show "Your AI key
  was rejected. Check GEMINI_API_KEY in .env.local." Never print, log or
  echo the key or the provider's raw error body.
- `/api/diagnostics` exposes only `providerKeyPresent: boolean` (if it
  doesn't already), and the HUD status shows it.
- Tests with a fake fetch for: missing key (no fetch call), 401, 403, normal.

## Task 25 — GitHub issue forms for testers

Create `.github/ISSUE_TEMPLATE/` with `bug.yml`, `setup-problem.yml`,
`idea.yml` and `config.yml` (blank issues off). Fields follow the "How to
report" section of `docs/BETA.md`: Ultron version (`v0.1.x`), what you asked
or clicked, what you expected, what appeared, what you heard, Windows
version, GPU yes/no; setup form adds the failing doctor lines. Every form
has a short warning: never paste `.env.local`, keys or tokens, and open the
`ultron:report` ZIP and check it before attaching. Link the forms from
`docs/BETA.md` "How to report" (one line). No tests needed; validate the YAML
parses (e.g. with Node's built-in tools only, no new packages).

## Task 26 — doctor ends with a plain-English "what to do next"

On a fresh PC `scripts/ultron-doctor.ps1` prints many `[FAIL]`/`[WARN]`
lines. After the existing output, add a short "Next steps" summary: at most
5 numbered lines, in order of setup (Node → Python → packages → `.env.local`
→ models → microphone), each one plain sentence taken from the failing
checks' existing `fix` text, then "Then run: npm run ultron:start". When
everything passes, print one line: "All required checks passed. Start Ultron
with: npm run ultron:start". Keep the JSON output unchanged. Tests in the
existing doctor/setup PowerShell test style, with stubbed checks.

## When you finish

Four commits on `codex/batch-6`, messages ending in a `Co-Authored-By:` line
for Codex. Do not push. Final message: commits, files, test counts (honest),
the model download size and SHA-256 source for Task 23 (or why you stopped),
and what you were unsure about.
