# Rename: Ultron → Bakshi

Started 2026-12-05. The product is now called **Bakshi** (Hindi बख्शी,
Bengali বকশী). The old name was a Marvel villain name, a trademark risk.
This page is the one place that still says the old name on purpose.

## What changes (in the repo)

Before: about 3,369 mentions in 332 tracked files.

| Area | Change |
| --- | --- |
| 13 file names | `app/api/ultron/` → `app/api/bakshi/`, `public/ultron.ico` → `public/bakshi.ico`, `scripts/*-ultron.ps1` → `scripts/*-bakshi.ps1`, `scripts/ultron-*` → `scripts/bakshi-*`, `tests/ultron-smoke.test.ts` → `tests/bakshi-smoke.test.ts` |
| ~90 settings | Every `ULTRON_*` setting is now `BAKSHI_*` (for example `BAKSHI_DATA_DIR`, `BAKSHI_LLM_PROVIDER`, `BAKSHI_VOICE_PYTHON`) |
| npm commands | `ultron:start`, `ultron:update`, `ultron:smoke` … → `bakshi:start`, `bakshi:update`, `bakshi:smoke` … |
| HUD | Title, text, icon file, the `/api/bakshi` endpoint, browser storage keys (`bakshi.*`), the phone pairing header (`x-bakshi-device-token`) |
| Voice | Wake word and Whisper hint word "Bakshi"; the wake check also accepts बख्शी / बक्शी / বকশী / বখশী and close mishearings ("Bakshee", "Bukshi", "Baksi"); thread and log names |
| Agent Room | Titles and agent rules; tmux socket `bakshi-agent-wall`, sessions `bakshi-team` / `bakshi-agent-room`; tmux folder `%LOCALAPPDATA%\BakshiTmux` |
| Data and cache paths | Default data folder `.bakshi`, voice login `%LOCALAPPDATA%\Bakshi\Auth`, model cache `~/.cache/bakshi-voice`, autostart task `Bakshi (per-user)`, desktop shortcut `Bakshi.lnk`, reports `bakshi-report-*.zip`, backups `bakshi-backup-*.ultbk` |
| Docs | CLAUDE.md, AGENTS.md, README, CHANGELOG, `docs/**`, `tasks/**`, `docs/student-mode/**` |

## What stays on purpose

`git grep -i ultron` should list only these:

1. **Folder names** `F:\ultron`, `F:\ultron\Ultron-Release`,
   `F:\ultron\Ultron-DeepSeek` (and the Claude memory folder
   `F--ultron-Ai-Assistant`). These are real folders. They are renamed in one
   go with the move to `D:\bakshi` (`docs/MOVE-TO-D-DRIVE.md`), because moving
   them now would break the daily copy, the Agent Room and Codex worktrees.
   The code that defaults to `Ultron-Release` / `Ultron-DeepSeek` changes in
   the same step.
2. **Credit to the original project** in README and LICENSE: the HUD face came
   from `SAGAR-TAMANG/ultron-by-sagar-builds` (MIT licence; the credit must
   stay).
3. **The one-time move-over helper** `scripts/migrate-old-name.ps1` and its
   test. It has to know the old names to find and rename them.
4. **`.gitignore`** keeps ignoring an old `.ultron/` data folder, so private
   data in a not-yet-moved copy can never be committed by mistake.
5. **This page**, and git history (old commits and tags v0.1.0–v0.1.22).

## Owner steps (on the PC)

Do these in order, once, after the rename is merged. Nothing here is done for
you without your yes.

1. **Move your settings over.** In `F:\ultron\Ai-Assistant` run

   ```powershell
   npm run bakshi:migrate
   ```

   It renames the setting names in your `.env.local` from the old prefix to
   `BAKSHI_` (values untouched, never printed) and renames the old folders it
   finds: `%LOCALAPPDATA%\Ultron` → `Bakshi` (your voice login),
   `%LOCALAPPDATA%\UltronTmux` → `BakshiTmux` (Agent Room wall), a `.ultron`
   data folder → `.bakshi`, `~/.cache/ultron-voice` → `bakshi-voice`.
   Add `-Plan` to only see what it would do. Bakshi refuses to start until
   this is done, so your memory and keys are never silently lost.
2. **Ship the new version** (see "Release" below): tag, then
   `npm run bakshi:update`.
3. **New desktop shortcut:** `npm run bakshi:shortcut`, then delete the old
   `Ultron.lnk` from the desktop (the migrate step offers to do this).
4. **Phone:** pair your phone again once (HUD → phone pairing). The pairing
   code was tied to the old name.
5. **Autostart:** none is installed today. If you want it,
   `npm run bakshi:autostart`.
6. **Not changed now:** `OLLAMA_MODELS` (`F:\ultron\models\ollama`) is a
   folder path; it changes with the move to `D:\bakshi`.

## Owner live tests

Remind once, test as a batch:

- Say **"Hey Bakshi, what time is it?"** on the PC microphone.
- Same through the **Echo Dot** (Bluetooth).
- Try it in Hindi ("बख्शी, समय क्या है?").
- Open the **HUD** from the new desktop shortcut: title and icon say Bakshi.
- Open the **Agent Room wall** (`npm run agents:wall`): titles say Bakshi.
- Phone: pair again and press the activation button.

## Release

Release note: `docs/releases/v0.2.0.md`. The owner tags and ships:

```powershell
git -c safe.directory=* tag v0.2.0
```

```powershell
npm run bakshi:update
```

Never pushed by an agent.

## Still to do after this

- Move everything to `D:\bakshi` and rename the folders (`Bakshi-Release`,
  `Bakshi-DeepSeek`); update the code defaults and this page's "stays" list.
- Rename the GitHub repository and the Claude memory folder in that move.

## Progress

See "Result" at the bottom (filled in when the rename lands).
