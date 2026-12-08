# Plan: move Bakshi from F: to D:

Written by Claude, 2026-12-05; updated for the rename to Bakshi
(`docs/RENAME-TO-BAKSHI.md`).

## Done (2026-12-09)

Bakshi now runs from `D:\bakshi`. What was done:

- Backup bundle in `D:\bakshi-backup-2026-12-09\`; 55 merged `codex-*`
  worktrees removed (branches kept).
- Bulk copy, then a delta copy with everything closed. All 12 folders were
  copied with 0 failures (logs `robocopy-*.log` and `delta-summary.txt` in the
  backup folder). `git fsck --connectivity-only` passed, `git worktree prune`
  cleared the deleted worktrees, and git works on D: without `safe.directory`.
- `git worktree repair` for the Claude worktree, `codex-t001`,
  `Bakshi-Release` and the 2 worktrees in `C:\Users\pesan\.codex\worktrees`.
  (The release copy's internal git name is still `.git\worktrees\Ultron-Release`;
  it is only a label git keeps.)
- DeepSeek origin is now `D:/bakshi/Ai-Assistant`.
- Desktop shortcut `Bakshi.lnk` now opens `D:\bakshi\Bakshi-Release`.
- Claude memory was copied to `D--bakshi-Ai-Assistant\memory` and its notes were updated.
- One commit swapped the old paths in code defaults, docs and task briefs.
  `CHANGELOG.md` (released history) and `docs/RENAME-TO-BAKSHI.md` keep the old names.
- **The owner's own PowerShell** (the Claude app redirects registry and AppData writes, and its
  own folder watchers kept `F:\ultron\Ai-Assistant` locked) runs
  `D:\bakshi-backup-2026-12-09\finish-move.ps1` with Claude closed. It renames
  `F:\ultron` to `F:\ultron-old-2026-12-09`, points `OLLAMA_MODELS`, the Ollama
  PATH entry and the Ollama startup shortcut at D:, and sets TEMP/TMP to `D:\Temp`.
- **Owner:** in both `D:\bakshi\Ai-Assistant\.env.local` and
  `D:\bakshi\Bakshi-Release\.env.local`, replace `F:/ultron` with `D:/bakshi`.
- Not done: `chkdsk F: /f` (F: was in use; schedule it at a restart) and moving
  AppData\Roaming off F:.

The plan below is kept for reference.

## Why

F: is a USB hard drive (Seagate Expansion) formatted exFAT. It logged 231
disk errors in November, was left "dirty" by the crashes on 30 Nov and 4 Dec,
and is slow with many small files. D: is the laptop's internal NVMe drive,
formatted NTFS: faster, and it survives sudden shutdowns much better. After
the clean-up D: has about 183 GB free. Bakshi needs about 21 GB.

Afterwards F: becomes the backup drive.

## What moves

All of `F:\ultron` → `D:\bakshi`, same layout, with the last two old folder
names changed on the way (the rename's last step):
`Ai-Assistant`, `Ultron-Release` → `Bakshi-Release`,
`Ultron-DeepSeek` → `Bakshi-DeepSeek`, `data`, `models` (10.7 GB),
`python-env` (2.5 GB, a standalone Python, safe to move), `ollama` (3.3 GB),
`cache`, `checkpoints`, `logs`, and the Codex worktrees still in use.

Also moved off F: while we're at it: Windows TEMP/TMP (now `F:\EA-Temp\pesan`)
→ `D:\Temp`.

## What points at F: today (found 2026-12-05)

| Thing | Fix |
| --- | --- |
| 41 git worktrees (37 `codex-*` on F:, 2 in `C:\Users\pesan\.codex\worktrees`, 1 Claude, `Ultron-Release`) | Remove the 36 merged `codex-*` worktrees first (branches stay). `git worktree repair` the rest after the copy (the release copy lands as `D:\bakshi\Bakshi-Release`) |
| `Ultron-DeepSeek` clones from `F:/ultron/Ai-Assistant` | Lands as `D:\bakshi\Bakshi-DeepSeek`; `git remote set-url origin D:/bakshi/Ai-Assistant` |
| Code that defaults to the old folder names: `scripts/update-bakshi.ps1` (`Ultron-Release`), `scripts/migrate-old-name.ps1`, `tools/agent-room/board.cjs` and `room.cjs` (`Ultron-Release`, `Ultron-DeepSeek`), `tools/agent-room/test/board.test.cjs` | Same commit as the path text: `Bakshi-Release`, `Bakshi-DeepSeek`. Then `git grep -i ultron` lists only the items in `docs/RENAME-TO-BAKSHI.md` |
| User env `OLLAMA_MODELS=F:\ultron\models\ollama`, `F:\ultron\ollama` in PATH | Point both at D: |
| User env `TEMP`/`TMP` = `F:\EA-Temp\pesan` | `D:\Temp` |
| Desktop shortcut `Bakshi.lnk` → `F:\ultron\Ultron-Release\scripts\open-bakshi.ps1` | Re-run `scripts\install-shortcut.ps1 -Root D:\bakshi\Bakshi-Release` |
| `.env.local` (data, vault, models, python paths, probably) | **Owner** replaces `F:/ultron` with `D:/bakshi` (agents never open this file) |
| Text in CLAUDE.md, AGENTS.md, README, docs, `tools/agent-room/board.cjs` (agent rules), `providers.cjs` (Ollama path), a few tests, `.env.example` | One commit replacing `F:\ultron` with `D:\bakshi`, `Ultron-Release` with `Bakshi-Release` and `Ultron-DeepSeek` with `Bakshi-DeepSeek` everywhere, task briefs too (the owner asked for no old name anywhere) |
| Claude memory folder `C:\Users\pesan\.claude\projects\F--ultron-Ai-Assistant` | Copy `memory\` to `D--bakshi-Ai-Assistant\memory\` and replace the old name in the notes |
| Codex trusted-project settings (`~\.codex\config.toml`), if they list F: paths | Add the D: paths |
| Open Claude/Codex sessions and the Agent Room wall working in F: | Close them; open new ones in `D:\bakshi\Ai-Assistant` |

Bakshi's own code finds its files relative to its folder, so it needs no
code changes beyond the lines above.

## Steps

**Before (owner, about 30 minutes):**
1. Run `chkdsk F: /f` in an admin PowerShell, with everything that uses F:
   closed, so the copy reads from a repaired drive.
2. Close Bakshi, the Agent Room, Ollama, editors and Claude/Codex sessions
   that work in F:.

**The move (Claude, in a new session started in `D:\`, about 1 hour, mostly copying):**
1. Fresh backup to `D:\bakshi-backup-<date>` and Google Drive (code bundle,
   board, data), like the one from 2026-12-05.
2. Remove the 36 merged `codex-*` worktrees (`git worktree remove`; branches
   are kept). Keep `codex-t001` (not merged).
3. Copy with robocopy (`/E /COPY:DAT /DCOPY:T /XJ /R:2 /W:2 /MT:8`, with a log).
   Check the file counts match and `git fsck` passes in `D:\bakshi\Ai-Assistant`.
4. Rename `F:\ultron` to `F:\ultron-old-<date>`, so anything still pointing at
   F: fails loudly instead of quietly using the old copy. From here on no
   folder name says the old name.
5. Apply the fixes in the table (worktree repair, DeepSeek remote, env vars,
   TEMP, shortcut, memory copy, path text commit).
6. Owner edits `.env.local`.

**Check (Claude runs the tests, owner does the live test):**
- `npm run typecheck`, `npm run test:node`, `npm run test:voice`,
  `npm run test:launcher` (outside the sandbox), `npm run test:agents`.
  Report pass/fail counts.
- `git` works without `-c safe.directory=*` (NTFS has proper owners).
- Owner: open Bakshi from the desktop shortcut, talk to it (voice), open the
  Agent Room wall, run `/continue`.

**After one week with no problems:** delete `F:\ultron-old-<date>`. F: then
holds weekly backups (code bundle + data), with a copy on Google Drive.

## If something goes wrong

Rename `F:\ultron-old-<date>` back to `F:\ultron` and set the env vars and
shortcut back. Nothing on F: is changed by the copy, so the old setup still
works.
