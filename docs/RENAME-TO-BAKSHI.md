# Rename: Ultron → Bakshi

Done in the repo on 2026-12-05 (branch `production-pass`, not pushed). The
product is now called **Bakshi** (Hindi बख्शी, Bengali বকশী). The old name was
a Marvel villain name, a trademark risk. This page is the one doc that still
says the old name on purpose.

## What changed (in the repo)

Before: about 3,369 mentions in 332 tracked files.

| Area | Change |
| --- | --- |
| 13 file names | `app/api/ultron/` → `app/api/bakshi/`, `public/ultron.ico` → `public/bakshi.ico`, `scripts/*-ultron.ps1` → `scripts/*-bakshi.ps1`, `scripts/ultron-*` → `scripts/bakshi-*`, `tests/ultron-smoke.test.ts` → `tests/bakshi-smoke.test.ts` |
| ~90 settings | Every `ULTRON_*` setting is now `BAKSHI_*` (for example `BAKSHI_DATA_DIR`, `BAKSHI_LLM_PROVIDER`, `BAKSHI_VOICE_PYTHON`) |
| npm commands | `ultron:start`, `ultron:update`, `ultron:smoke` … → `bakshi:start`, `bakshi:update`, `bakshi:smoke` …; new `bakshi:migrate` |
| HUD | Title, text, icon file, the `/api/bakshi` endpoint, browser storage keys (`bakshi.*`), the phone pairing header (`x-bakshi-device-token`) |
| Voice | Wake word and Whisper hint word "Bakshi"; the wake check also accepts बख्शी / बक्शी / বকশী / বখশী and close mishearings ("Bakhshi", "Bukshi", "Baksi", "Bakshy"); names close to it (Sakshi, Lakshmi, Rakhi, Kashi …) never wake it; thread and log names |
| Agent Room | Titles and agent rules; tmux socket `bakshi-agent-wall`, sessions `bakshi-team` / `bakshi-agent-room`; tmux folder `%LOCALAPPDATA%\BakshiTmux` |
| Data and cache paths | Default data folder `.bakshi`, voice login `%LOCALAPPDATA%\Bakshi\Auth`, model cache `~/.cache/bakshi-voice`, autostart task `Bakshi (per-user)`, desktop shortcut `Bakshi.lnk`, reports `bakshi-report-*.zip`, backups `bakshi-backup-*.ultbk` in `E:\BakshiBackups` (old backups still restore: same file format) |
| Docs | CLAUDE.md, AGENTS.md, README, CHANGELOG, `docs/**`, `tasks/**`, `docs/student-mode/**` |
| Version | `package.json` 0.2.0 (tag not made yet) |

## What stays on purpose

`git grep -i ultron` lists only these:

1. **Folder names** `F:\ultron` (and `F:\ultron-old-<date>` in the move plan),
   `F:\ultron\Ultron-Release`, `F:\ultron\Ultron-DeepSeek`, and the Claude
   memory folder `F--ultron-Ai-Assistant`. These are real folders. They get
   new names in one go with the move to `D:\bakshi`
   (`docs/MOVE-TO-D-DRIVE.md`); renaming them now would break the daily
   copy, the Agent Room and Codex worktrees. The code that defaults to
   `Ultron-Release` / `Ultron-DeepSeek` (`scripts/update-bakshi.ps1`,
   `tools/agent-room/board.cjs`, `room.cjs` and their tests) changes in the
   same step.
2. **Credit to the original project** in README: the HUD face came from
   `SAGAR-TAMANG/ultron-by-sagar-builds` (MIT licence; the credit must stay).
3. **The one-time move-over helper** `scripts/migrate-old-name.ps1` and its
   test `tests/migrate-old-name.test.ps1`. They have to know the old names to
   find and rename them.
4. **`.gitignore`** keeps ignoring an old `.ultron/` data folder, so private
   data in a copy that was not moved over can never be committed by mistake.
5. **This page**, and git history (old commits and tags v0.1.0–v0.1.22).

## Owner steps (on the PC)

Do these in order, once. Nothing here was done for you.

1. **Close** the Bakshi window and the Agent Room wall (the wall is still
   running the old code and uses the tmux folder that gets renamed). Don't
   run `/continue` in the room until this list is done.
2. **Stop the daily copy.** It still has the old command names until it is
   updated:

   ```powershell
   npm --prefix F:\ultron\Ultron-Release run ultron:stop
   ```

3. **Move your settings over.** In `F:\ultron\Ai-Assistant`:

   ```powershell
   npm run bakshi:migrate -- -Plan
   ```

   ```powershell
   npm run bakshi:migrate
   ```

   It renames the setting names in your `.env.local` from `ULTRON_` to
   `BAKSHI_` (values untouched, never shown) and renames the old folders it
   finds: `%LOCALAPPDATA%\Ultron` → `Bakshi` (your voice login),
   `%LOCALAPPDATA%\UltronTmux` → `BakshiTmux` (Agent Room wall), the daily
   copy's two update stamps, and a `.ultron` data folder or
   `~/.cache/ultron-voice` if you have them. It never deletes data and never
   overwrites a folder that already exists. Bakshi refuses to start (and
   `bakshi:update` refuses to run) until this is done, so memory, keys and
   voice login are never silently lost.
   If you prefer to edit `.env.local` by hand: replace `ULTRON_` with
   `BAKSHI_` at the start of each setting name.
4. **Ship the new version:**

   ```powershell
   git -c safe.directory=* tag v0.2.0
   ```

   ```powershell
   npm run bakshi:update
   ```

   ```powershell
   npm run bakshi:smoke
   ```

   The smoke check should say version 0.2.0 and seven OK lines.
5. **New desktop shortcut**, then remove the old one:

   ```powershell
   npm run bakshi:shortcut
   ```

   ```powershell
   npm run bakshi:migrate
   ```

   (The second migrate run removes `Ultron.lnk` now that `Bakshi.lnk`
   exists, and should end with "All done".)
6. **Phone:** pair your phone again once (HUD → phone pairing). The old
   pairing was tied to the old name.
7. **Nothing to do:** no autostart task is installed today (add one with
   `npm run bakshi:autostart` if you want it). `OLLAMA_MODELS`
   (`F:\ultron\models\ollama`) is a folder path and changes with the move to
   `D:\bakshi`. No `ULTRON_` user environment variables are set.
8. **Claude memory** (`C:\Users\pesan\.claude\projects\F--ultron-Ai-Assistant\memory`):
   the notes still say the old name. Claude can update them on your yes; the
   folder itself is renamed in the move.

## Owner live tests

Remind once, test as a batch after step 5:

- Say **"Hey Bakshi, what time is it?"** on the PC microphone.
- Same through the **Echo Dot** (Bluetooth).
- Try it in Hindi ("बख्शी, समय क्या है?") and Bengali ("বকশী, কটা বাজে?").
- Say "Sakshi, come here" — it should **not** wake.
- Open the **HUD** from the new desktop shortcut: window title and icon say
  Bakshi.
- Open the **Agent Room wall** (`npm run agents:wall`): titles say Bakshi.
- Phone: pair again and press the activation button.

## Live test of v0.2.0 (2026-12-05) and follow-up

The owner's three findings were not caused by the rename:

1. **No time/date/screen tools in Hindi.** Tools are only offered when the
   request matches trigger phrases, and those were almost all English. The
   Hindi "open" trigger never matched at all (`\b` after Hindi letters).
   Fixed after v0.2.0: every turn now tells the model the local date and time
   (any language), more Hindi/Hinglish/Bengali time phrases go to the local
   clock, and Hindi/Hinglish/Bengali "what's on my screen/device/PC" and
   "… खोलो" offer the screen and open tools (still approved in the Windows
   dialog).
2. **Island looks broken / Bakshi "closes".** 360 Total Security is still
   running (Active Defense service and its drivers; Defender is off because
   of it). Windows refuses to start the unsigned `electron.exe` ("Access is
   denied"), so the island falls back to the plain Edge panel, which hides
   a few seconds after each reply. 360 also blocked process starts during
   the launcher tests. No crash was logged: the HUD server and voice host
   ran without a stop. The voice log now says
   `island_unavailable=true reason=launch_blocked` when this happens.
   **Owner:** finish uninstalling 360 Total Security (or allow
   `F:\ultron\Ultron-Release\node_modules\electron\dist\electron.exe` in it),
   restart the PC, check Windows Defender is on again.

## Still to do after this

- Move everything to `D:\bakshi` and rename the folders (`Bakshi-Release`,
  `Bakshi-DeepSeek`); change the code defaults listed above, and shrink the
  "stays" list to items 2–5 (`docs/MOVE-TO-D-DRIVE.md`).
- Rename the GitHub repository (if it has the old name) and the Claude memory
  folder in that move.

## Result (2026-12-05)

Commits on `production-pass` (local, not pushed): plan, code rename, docs
rename, release note + status. Tests after the rename:

| Suite | Result |
| --- | --- |
| `npm run typecheck` | pass |
| `npm run test:node` | 349 pass, 0 fail, 1 skipped |
| `npm run test:voice` | 341 pass |
| `npm run test:launcher` | all 7 scripts pass (incl. the new migrate test) |
| `npm run test:agents` | 90 pass |

`test:voice` was run with `BAKSHI_VOICE_PYTHON` set by hand, because
`.env.local` still uses the old names until step 3. The stale Next.js type
cache `.next/dev/types` (from 28 Nov) was deleted so typecheck stops looking
for `app/api/ultron`; `next dev` makes it again.
