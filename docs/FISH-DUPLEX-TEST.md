# Fish Live 3 — experimental integration

Status: experimental HUD implementation on the isolated Fish worktree. The live provider handshake, audio playback and human conversation still require owner verification. Nothing is sent to Fish during automated tests. The daily release remains untouched.

## Owner setup

1. Open [Fish API Keys](https://fish.audio/app/developers/api-keys/) in the team with your purchased API credits. Create a **Scoped** key named Bakshi Voice; allow only `realtime:write` and `tokens:mint`. Set an optional provider-side USD cap (e.g. $2 for the first test), and an expiration if desired. Do not share the key in chats or browser screenshots.
2. Privately create or edit `.env.local` in this worktree. Set `FISH_API_KEY` to the new key and `GEMINI_API_KEY` to your existing brain's key (or configure another supported brain). Set `BAKSHI_FISH_DUPLEX=on`. Keep all credentials local and untracked. Never commit the key, expose it to the browser, or read it from another agent's workspace.
3. Run `powershell -NoProfile -File scripts/start-fish-preview.ps1` here, or add `-PromptKeys` to enter both keys in hidden terminal prompts instead of writing `.env.local`. The preview binds only to localhost port 3011, uses separate private state, and leaves the daily release on 3000 alone. Open `http://localhost:3011`. In the HUD status panels select **Start Fish voice**. If the daily copy is listening, switch its Voice Off first to avoid both microphones competing. Start with non-sensitive English phrases. Stop Fish explicitly when done; then close the preview terminal (Ctrl+C).

## Integration boundaries

Fish Live 3 uses [binary MessagePack WebSocket](https://docs.fish.audio/api-reference/endpoint/websocket/duplex-api-converse), not the JSON protocol of Grok or Fish Realtime. The opt-in local token endpoint mints a one-use token (5-minute server-enforced session cap), fixed origin and realtime-only scope. The HUD sends raw PCM frames using the pinned `@msgpack/msgpack` codec. The provider's ephemeral token browser handshake is based on documented scope/subprotocol support, but has not yet been live-tested for Duplex; if the handshake rejects it, switch to a supported backend relay rather than exposing the long-lived key.

The HUD requires a local same-origin click to start, stops capture on session close, and makes a browser-lock reservation to prevent overlapping Fish sessions in tabs. It closes after 90 seconds with no recognized activity or five minutes. Existing Grok panel remains the fallback when Fish is not configured. The preview uses an isolated state and Vault, and turns screen, clipboard, patch and PC-plan tools off. Audio and spoken responses leave the device for Fish; only test non-sensitive content.

Only `turn.committed` events with `kind: turn` reach the existing `/api/bakshi` runtime. Duplicate IDs and stale replies are filtered. Existing click-to-approve confirmation handling stays in place: no voice approval or eager speculative actions. Fish can generate brief acknowledgements independent of the brain. The initial brain response is nonstreaming; the first audible frame timer begins after committed transcript and records reply audio onset, not full mic-to-speaker latency. A real interruption and speaker echo test remain pending. When the provider is enabled only the Fish premium panel is mounted.

Reference: [Duplex API](https://docs.fish.audio/features/duplex-api), [ephemeral tokens](https://docs.fish.audio/developer-guide/getting-started/ephemeral-tokens), [key scopes](https://docs.fish.audio/developer-guide/getting-started/api-keys-and-scopes). Live 3 supports eight documented output languages; Hindi and Bengali need existing local fallback until verified otherwise.

## Verification

Typecheck and the isolated production build succeeded. All 533 Node tests passed using the already installed Electron binary; 13 targeted Fish/Grok tests passed. Isolated HTTP smoke with a synthetic key returned no-store availability, HTTP 403 for cross-origin/no-origin token requests and HTTP 200 for the HUD. No real key was accessed, no cloud call made, no credits spent. `npm audit --omit=dev` reported one moderate advisory in existing Next/sharp → semver (no new Fish codec advisory); do not force-update unrelated dependencies in this slice. The daily app and its credential files were not modified.
