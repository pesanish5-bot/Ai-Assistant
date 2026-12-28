# Bakshi — notes for Claude

Bakshi is a personal AI assistant for Windows: Next.js 16 + React 19 HUD and a
TypeScript core (Node 24), a Python 3.12 voice host (faster-whisper "small",
Silero VAD, Kokoro TTS via sherpa-onnx), PowerShell for Windows actions and
scripts, Gemini as the cloud model. Built by the owner and a co-founder, with
Claude (plan + review), Codex (build) and free-model helpers (small cards).

**Start here:** read [docs/STATUS.md](docs/STATUS.md) first. It is the one-page
"where we are". Do not re-read the whole repo or old docs to get context; open
only the files the task needs. Update STATUS.md at the end of each task.

## Folders

| Folder | What |
| --- | --- |
| `D:\bakshi\Ai-Assistant` | Development checkout, branch `production-pass` (main work branch) |
| `D:\bakshi\Bakshi-Release` | Daily copy pinned to a `vX.Y.Z` tag. Never edit; ship with a tag + `npm run bakshi:update` |
| `D:\bakshi\codex-<task>` | Codex worktrees, branch `codex/<task>`, brief in `tasks/codex-<task>.md` |
| `D:\bakshi\Bakshi-DeepSeek` | Clone for free-model helpers (`docs/DEEPSEEK_RULES.md`, `docs/agent-tasks.md`) |
| `D:\bakshi\data`, `D:\bakshi\models`, `D:\bakshi\python-env` | Private data, voice models, voice Python. Not in git |

## Rules

- Never push, tag-push, invite or deploy without the owner asking.
- Never read, print or commit `.env.local` or any key/token.
- No installs or downloads (npm, pip, models) without the owner's OK.
- Other agents share these folders: never switch branches, stash, reset or
  rebase in a folder you didn't create; commit only files you changed.
- Never weaken approvals, the loopback/Tailscale auth (`core/localHttp.ts`) or
  tests to make something pass.

## Commands

```powershell
npm run typecheck
npm run test:node        # ~840 tests, ~30 s
npm run test:voice       # ~490 Python tests, ~15 s
npm run test:launcher    # PowerShell script tests, ~20 s
```

Everything lives on `D:\bakshi` (internal NVMe, NTFS) since 2026-12-09; git needs no `safe.directory` there. The old copy waits as `F:\ultron-old-2026-12-09` until 2026-12-16. Run long commands (the test suites) in the background.

## Saving tokens

- One task per session; start a new session instead of continuing a long one.
- Report test results as pass/fail counts, never whole logs.
- Use helper agents for wide searches; keep the main context small.
- Review Codex/DeepSeek work from the diff (`git diff production-pass...<branch>`),
  not by re-reading files you already know.

## Working with the owner

The owner is not a deep web developer: plain, friendly language, honest about
what works and what doesn't. Batch live tests (remind once per batch). Ask
before anything that costs money, downloads, or leaves the PC.
