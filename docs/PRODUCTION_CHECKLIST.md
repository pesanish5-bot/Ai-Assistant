# Production checklist

Use before treating a build as "daily driver."

## Always

- [ ] Expansion drive attached; `npm run voice:doctor` shows 0 problems
- [ ] `.env.local` present, not committed; keys never pasted into chat
- [ ] `computer-allowlist.json` under the data dir with real VS Code / project paths
- [ ] `npm run typecheck` and `npm test` pass
- [ ] `scripts/start-bakshi.ps1` starts HUD + voice host; STOP and Esc interrupt speech
- [ ] Quiet mode and Voice switch behave as labeled

## Voice

- [ ] Wake word works in your room
- [ ] STT on CUDA (`voice:doctor` / HUD STT line)
- [ ] `voice:benchmark` numbers still sane after model changes
- [ ] `voice:barge-in-check` run once on your real speaker path

## Brain / tools

- [ ] Gemini answers a short text turn under ~2 s first token on a warm session
- [ ] Fallback configured if you need offline degraded mode
- [ ] Allowlisted `dev.project.status` / `dev.project.run` require approval and report real exit codes
- [ ] Web search (if keyed) marks results untrusted

## Security

- [ ] `npm audit --omit=dev` clean
- [ ] No Tailscale bind unless device tokens are issued
- [ ] Runtime logs rotated if large; no keys in HUD or status JSON

## After upgrades

- [ ] Re-run doctor + Node/Python tests
- [ ] Skim `docs/VOICE_PIPELINE.md` and `.env.example` for new settings
