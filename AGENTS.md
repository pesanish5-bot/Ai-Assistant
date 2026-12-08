# Bakshi — notes for Codex and other coding agents

Bakshi is a personal AI assistant for Windows (Next.js 16 + TypeScript core on
Node 24, Python 3.12 voice host, PowerShell scripts, Gemini cloud model).

**Start here:** read [docs/STATUS.md](docs/STATUS.md) (one page), then your task
brief: `tasks/codex-<batch>.md` for Codex, `docs/agent-tasks.md` +
[docs/DEEPSEEK_RULES.md](docs/DEEPSEEK_RULES.md) for free-model helpers. Read only
the files your task names; don't explore the whole repo.

## Rules

1. Work only in the folder and branch your brief gives you
   (`D:\bakshi\codex-<task>` on `codex/<task>`, or `deepseek/<card>` in
   `D:\bakshi\Bakshi-DeepSeek`). Never work in `D:\bakshi\Ai-Assistant`,
   `D:\bakshi\Bakshi-Release` or `D:\bakshi\data`.
2. No branch switching outside your worktree, no rebase, stash, reset, merge
   or push.
3. No installs or downloads (npm, pip, models). Reading public docs is fine.
4. Never read, print or commit `.env.local`, keys or tokens.
5. Never weaken approvals, `core/localHttp.ts` auth, safeguards or tests.
6. One commit per task, message ending with a `Co-Authored-By:` line for
   your agent. Skip and explain anything that needs an owner decision.

## Checks

```powershell
node --test tests/*.test.ts
D:\bakshi\python-env\python.exe -m unittest discover -s voice/tests -t .
npm run test:launcher
```

Claude runs `tsc` on review when your worktree has no `node_modules`. Use
`git -c safe.directory=<your folder> ...` if git refuses the folder. Cast partial objects
in tests with `as unknown as T`.

## When you finish

Report: commits, files changed, test counts (honest, including failures), and
what you were unsure about. Keep it short; don't paste logs.
