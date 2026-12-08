# Encrypted backups

Bakshi keeps running from the Expansion SSD (`D:\bakshi`). Backups go to another
drive — by default Google Drive for desktop at `E:\BakshiBackups` — so a lost or
failed SSD does not lose memory, settings or history.

Do **not** run Bakshi, its Python environment or models from Google Drive: it
streams files from the cloud, sync fights with live writes, and private memory
would sit unencrypted on a server.

## Make a backup

```powershell
npm run bakshi:backup
```

You type a password twice (hidden, 12+ characters). It is never stored. **If you
lose it, the backup cannot be opened** — keep it in a password manager.

What is included:

| Included | Excluded (re-create or re-download) |
| --- | --- |
| `D:\bakshi\data` (Vault, journal, state, config, reminders) | `models`, `python-env`, `cache`, `logs` |
| `D:\bakshi\checkpoints` | `.env.local` keys — rotate/re-enter them instead |
| Git history of every branch (bundle) | |

Each run writes `bakshi-backup-YYYYMMDD-HHMMSS.ultbk`, decrypts it once to verify
it, and keeps the newest 10 (older Bakshi backups go to Google Drive's trash).

Options: `--dry-run` (list only), `--dest D:\Somewhere`, `--keep 5`.
`BAKSHI_BACKUP_DEST` also sets the destination.

## Restore

```powershell
npm run bakshi:restore -- "E:\BakshiBackups\bakshi-backup-20261121-120000.ultbk"
```

It decrypts into a new `D:\bakshi\restore-<time>` folder (or `--into <empty
folder>`) and never changes live data. Stop Bakshi, review the folder, then copy
`data\` back yourself. Code: `git clone <restore>\bakshi-repo.bundle`.

## How it is protected

AES-256-GCM with a key from scrypt (N=2^17, r=8, p=1) and a random salt/IV per
backup; the header is authenticated, so a wrong password or any change to the
file is detected before restore extracts anything. Google sees only ciphertext
plus the file name, size and time. Tested by `tests/backup.test.ts`.
