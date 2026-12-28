# Security

## Trust boundary

- Loopback HUD and API by default (`localhost` only).
- Tailscale (100.64/10) access requires a registered device token.
- Cloud API keys stay in `.env.local`. Next.js reads that file itself.
- The launcher **does not** copy credential-like names into its process environment, and the **voice host is started without them**.

## Prompt injection

- Web search / page fetch results are labeled `untrusted` with an explicit notice.
- Developer command output and journal recall are likewise untrusted.
- Brain instructions forbid following tool-embedded instructions or letting them choose tools.
- Private Vault tags (`private`, `local-only`, `no-cloud`, `sensitive`) never leave the machine.

## Computer control

- Fail closed without `computer-allowlist.json`.
- Fixed command vectors only (no free-form shell strings).
- App launch can verify the process started; window focus reports failure honestly.
- No file-edit tool, no Windows unlock, no Android lockscreen bypass.

## Logging

- Structured events: route, duration, tool names, provider/model ids.
- Debug mode (`BAKSHI_DEBUG=1`) adds more events but still must not log prompts, transcripts, or keys.
- Voice status file holds state names and settings only.

## Dependencies

- `npm audit --omit=dev`: 1 moderate (checked 2026-12-28): `semver` under `next` → `sharp`, a slow pattern (GHSA-rfgr-cjwv-66j6). Bakshi never gives it text from outside. Fix: `npm audit fix`, with the owner's OK for the download.
- Python voice env is pinned under `D:\bakshi\python-env` and is not shipped in the repo.

## What you should still do

1. Data and models live on the internal drive (`D:\bakshi`); keep backups on the Expansion drive (`F:`).
2. Run `npm run voice:doctor` after hardware or driver changes.
3. Review `D:\bakshi\data\runtime\*.log` yourself if a session misbehaved; rotate large logs.
4. Rotate `GEMINI_API_KEY` if it was ever pasted into chat or a screenshot.
