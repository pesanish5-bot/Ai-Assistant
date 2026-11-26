# Changelog

Versions are git tags (`v0.1.0`). See [docs/RELEASES.md](docs/RELEASES.md).

## v0.1.1 — faster first words (2026-11-26)

- Ultron starts speaking at the first comma of a long opening sentence
  instead of after the whole sentence: 0.2–0.65 s sooner on this PC.

## v0.1.0 — first stable daily copy (2026-11-26)

- Ember HUD with live status rail: clock, running timer and next reminder,
  voice health, brain latency and tools.
- Voice: wake word, two claps, Alt+Space, follow-ups, Stop/Esc. Switching
  Voice off mid-conversation now ends it quietly instead of reporting a broken
  microphone.
- Text console with approvals, Vault, remembered permissions.
- Reminders and timers, memory, allowlisted app/media/project actions,
  read-only browser (when an allowlist is configured).
- `web.fetch` hardened (pinned DNS, size/time limits) but still switched off.
- App mode: desktop shortcut, own window and icon, production build,
  `update-ultron` for moving between versions.

Known limits: speech-end to first audio is ~4.7 s (target 3 s); the 10-turn
live voice gate is not yet passed; runs only on the owner's PC until the setup
script is finished; the desktop island needs Electron allowed in 360 Total
Security.
