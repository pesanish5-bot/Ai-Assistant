# Rules for DeepSeek Harness (and any free-model helper)

You are a helper on Bakshi, a personal AI assistant for Windows (Next.js 16 +
TypeScript core, Python 3.12 voice host, PowerShell launch scripts). Claude
and Codex plan and review; you do **small, well-defined tasks** from
[agent-tasks.md](agent-tasks.md). Your work is reviewed before it is used.

## Hard rules (never break these)

1. **One task card per session.** Do only what the card says. If you notice
   other problems, write them in your report instead of fixing them.
2. **Work only in `F:\ultron\Ultron-DeepSeek`.** Never work in
   `F:\ultron\Ai-Assistant`. Use `git switch -c deepseek/<card-id>` from the
   latest `production-pass`. Never commit to `main` or `production-pass`.
3. **Never push**, never run `git push`, never change remotes or tags.
4. **No installs or downloads:** no `npm install`/`npm ci`/`pip install`, no
   new packages, no model downloads. Don't edit `package.json`,
   `package-lock.json` or `voice/requirements*.txt`.
5. **Never read, print or edit secrets:** `.env.local`, any `.env*` except
   `.env.example`, tokens, keys. If a task seems to need one, stop and report.
6. **Never edit security-critical code.** Do not change these, even if a test
   fails there; report it instead:
   - `core/localHttp.ts`, `lib/deviceToken.ts`, `app/api/remote/**`
   - anything about approvals, permissions, trusted writes, native/Windows
     dialogs, authentication, tokens: files whose name contains `approval`,
     `permission`, `trusted`, `native-write`, `nativeWrite`, `auth`, `token`,
     `remote`, `security`
   - computer actions: screen share, window text, UI actions (click/type),
     clipboard (`screen`, `windowText`, `uiAction`, `clipboard` in the name)
   - `scripts/update-bakshi.ps1`, `scripts/setup-bakshi.ps1`,
     `voice/download_*.py`
7. **Never touch** `F:\ultron\Ultron-Release` or `F:\ultron\data`, and never
   start, stop or restart the running Bakshi.
8. **Don't weaken tests.** Never delete, skip or loosen a test to make it
   pass. If a test fails and the fix is outside your card, report it.

## How to do a card

1. Read the card in `docs/agent-tasks.md` fully, then read the files it names.
2. Make the smallest change that meets "Done when".
3. Run the checks the card lists. The common ones:

   ```powershell
   npm run typecheck
   npm run test:node
   npm run test:voice
   npm run test:launcher
   ```

   When RAM is low, run the Node tests with
   `node --test --test-concurrency=2 tests/*.test.ts`. If `npm run test:launcher`
   fails because the sandbox denies `Start-Process`, report that failure in
   your handoff.

   Docs-only cards need no tests, but check that every link and command you
   wrote actually exists in the repo.
4. Commit on your branch with the message `deepseek(<card-id>): <what changed>`.
5. Write a short report to `docs/agent-reports/<card-id>.md` and commit it on
   the same branch:
   - what you changed (files)
   - which checks you ran and their result (copy the pass/fail summary line,
     not the whole log)
   - anything you were unsure about or did not finish
   - other problems you noticed but did not fix

If you get stuck, can't run a check, or the card turns out bigger than it
looks: stop, commit nothing broken, and write the report explaining why.
An honest "not done" is better than a guess.

## Style

- Match the existing code style; keep diffs small.
- User-facing docs use short, plain, friendly English (the owner is not a deep
  web developer). Say what works and what doesn't; never overclaim.
- Don't add new dependencies, frameworks, or big refactors.

---

## For the owner: one-time setup

Give DeepSeek its own copy so it can't see `.env.local` or clash with Claude
and Codex. In PowerShell:

```powershell
git clone F:\ultron\Ai-Assistant F:\ultron\Ultron-DeepSeek
```

```powershell
cd F:\ultron\Ultron-DeepSeek
```

```powershell
git switch production-pass
```

The clone copies only committed files, so it has no `.env.local`. It doesn't
need one: the tests don't call Gemini. Open `F:\ultron\Ultron-DeepSeek` as
the workspace in DeepSeek Harness. Running the tests needs packages, so copy
`node_modules` across once (a copy, not a download):

```powershell
robocopy F:\ultron\Ai-Assistant\node_modules F:\ultron\Ultron-DeepSeek\node_modules /E /NFL /NDL /NJH /NJS
```

The Python tests need your existing voice Python. Because the clone has no
`.env.local`, set it for your user once (then restart DeepSeek Harness):

```powershell
[Environment]::SetEnvironmentVariable('BAKSHI_VOICE_PYTHON', 'F:\ultron\python-env\python.exe', 'User')
```

Nothing new is installed.

To start a session, paste this into DeepSeek Harness:

> Read docs/DEEPSEEK_RULES.md and follow it exactly. Then do card D-01 from
> docs/agent-tasks.md. (Change the card id each time.)

When a card is done, Claude or Codex reviews the branch from the main
checkout with `git fetch F:\ultron\Ultron-DeepSeek deepseek/<card-id>`.
Before each new card, pull the latest work into the clone:
`git switch production-pass` then `git pull`.
