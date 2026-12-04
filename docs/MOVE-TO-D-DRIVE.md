# Plan: move Ultron from F: to D:

Written by Claude, 2026-12-05. Not started. The owner says when.

## Why

F: is a USB hard drive (Seagate Expansion) formatted exFAT. It logged 231
disk errors in November, was left "dirty" by the crashes on 30 Nov and 4 Dec,
and is slow with many small files. D: is the laptop's internal NVMe drive,
formatted NTFS: faster, and it survives sudden shutdowns much better. After
the clean-up D: has about 183 GB free. Ultron needs about 21 GB.

Afterwards F: becomes the backup drive.

## What moves

All of `F:\ultron` → `D:\ultron`, same layout:
`Ai-Assistant`, `Ultron-Release`, `Ultron-DeepSeek`, `data`, `models` (10.7 GB),
`python-env` (2.5 GB, a standalone Python, safe to move), `ollama` (3.3 GB),
`cache`, `checkpoints`, `logs`, and the Codex worktrees still in use.

Also moved off F: while we're at it: Windows TEMP/TMP (now `F:\EA-Temp\pesan`)
→ `D:\Temp`.

## What points at F: today (found 2026-12-05)

| Thing | Fix |
| --- | --- |
| 41 git worktrees (37 `codex-*` on F:, 2 in `C:\Users\pesan\.codex\worktrees`, 1 Claude, `Ultron-Release`) | Remove the 36 merged `codex-*` worktrees first (branches stay). `git worktree repair` the rest after the copy |
| `Ultron-DeepSeek` clones from `F:/ultron/Ai-Assistant` | `git remote set-url origin D:/ultron/Ai-Assistant` |
| User env `OLLAMA_MODELS=F:\ultron\models\ollama`, `F:\ultron\ollama` in PATH | Point both at D: |
| User env `TEMP`/`TMP` = `F:\EA-Temp\pesan` | `D:\Temp` |
| Desktop shortcut `Ultron.lnk` → `F:\ultron\Ultron-Release\scripts\open-ultron.ps1` | Re-run `scripts\install-shortcut.ps1 -Root D:\ultron\Ultron-Release` |
| `.env.local` (data, vault, models, python paths, probably) | **Owner** replaces `F:/ultron` with `D:/ultron` (agents never open this file) |
| Text in CLAUDE.md, AGENTS.md, README, docs, `tools/agent-room/board.cjs` (agent rules), `providers.cjs` (Ollama path), a few tests, `.env.example` | One commit replacing `F:\ultron` with `D:\ultron`. Old task briefs and reports stay as history |
| Claude memory folder `C:\Users\pesan\.claude\projects\F--ultron-Ai-Assistant` | Copy `memory\` to `D--ultron-Ai-Assistant\memory\` |
| Codex trusted-project settings (`~\.codex\config.toml`), if they list F: paths | Add the D: paths |
| Open Claude/Codex sessions and the Agent Room wall working in F: | Close them; open new ones in `D:\ultron\Ai-Assistant` |

Ultron's own code finds its files relative to its folder, so it needs no
code changes beyond the lines above.

## Steps

**Before (owner, about 30 minutes):**
1. Run `chkdsk F: /f` in an admin PowerShell, with everything that uses F:
   closed, so the copy reads from a repaired drive.
2. Close Ultron, the Agent Room, Ollama, editors and Claude/Codex sessions
   that work in F:.

**The move (Claude, in a new session started in `D:\`, about 1 hour, mostly copying):**
1. Fresh backup to `D:\ultron-backup-<date>` and Google Drive (code bundle,
   board, data), like the one from 2026-12-05.
2. Remove the 36 merged `codex-*` worktrees (`git worktree remove`; branches
   are kept). Keep `codex-t001` (not merged).
3. Copy with robocopy (`/E /COPY:DAT /DCOPY:T /XJ /R:2 /W:2 /MT:8`, with a log).
   Check the file counts match and `git fsck` passes in `D:\ultron\Ai-Assistant`.
4. Rename `F:\ultron` to `F:\ultron-old-<date>`, so anything still pointing at
   F: fails loudly instead of quietly using the old copy.
5. Apply the fixes in the table (worktree repair, DeepSeek remote, env vars,
   TEMP, shortcut, memory copy, path text commit).
6. Owner edits `.env.local`.

**Check (Claude runs the tests, owner does the live test):**
- `npm run typecheck`, `npm run test:node`, `npm run test:voice`,
  `npm run test:launcher` (outside the sandbox), `npm run test:agents`.
  Report pass/fail counts.
- `git` works without `-c safe.directory=*` (NTFS has proper owners).
- Owner: open Ultron from the desktop shortcut, talk to it (voice), open the
  Agent Room wall, run `/continue`.

**After one week with no problems:** delete `F:\ultron-old-<date>`. F: then
holds weekly backups (code bundle + data), with a copy on Google Drive.

## If something goes wrong

Rename `F:\ultron-old-<date>` back to `F:\ultron` and set the env vars and
shortcut back. Nothing on F: is changed by the copy, so the old setup still
works.
