# Fish Live 3 — experimental integration

Status: foundation only, not yet connected to the HUD. Nothing is sent to Fish during automated tests. The existing Grok and local voice modes remain untouched.

## Owner setup

1. Open [Fish API Keys](https://fish.audio/app/developers/api-keys/) in the team with your purchased API credits. Create a **Scoped** key named Bakshi Voice; allow only `realtime:write` and `tokens:mint`. Set an optional provider-side USD cap (e.g. $2 for the first test), and an expiration if desired. Do not share the key in chats or browser screenshots.
2. Later, after the transport and UI are reviewed, privately configure `FISH_API_KEY` and `BAKSHI_FISH_DUPLEX=on` in the test backend's existing secret configuration. Never commit the key, expose it to the browser, or read it from another agent's workspace.

## Next slice (requires owner approval to add the codec dependency)

Fish Live 3 uses [binary MessagePack WebSocket](https://docs.fish.audio/api-reference/endpoint/websocket/duplex-api-converse), not the JSON protocol of Grok or Fish Realtime. The initial foundation includes a scoped one-use token helper (5-minute server-enforced session cap), final-turn filtering, and UTF-8 reply bounds. There is no HUD or active endpoint yet.

Add a reviewed, pinned MessagePack codec in this isolated worktree, then validate the documented ephemeral-token browser handshake. If Duplex disallows direct browser access, use the supported server relay, not a long-lived browser key. Reuse local HTTP authorization and same-origin checks for token minting, and guard mic use with explicit Start/Stop. Never send audio while idle or start a paid session automatically.

Only dispatch `turn.committed` events with `kind: turn` to the existing `/api/bakshi` runtime. Filter duplicate IDs, discard stale replies on interruption and keep the existing on-screen approval workflow (no voice approvals). Do not execute eager transcripts. Preserve existing safety and avoid forwarding private tool errors or sensitive action descriptions unnecessarily. Play incoming PCM with browser echo cancellation, pause local wake listening while the session is active, restore it on all exit paths, and track actual audio startup and interruption. Test using synthetic/non-sensitive data and no live recording until the owner opts in.

Reference: [Duplex API](https://docs.fish.audio/features/duplex-api), [ephemeral tokens](https://docs.fish.audio/developer-guide/getting-started/ephemeral-tokens), [key scopes](https://docs.fish.audio/developer-guide/getting-started/api-keys-and-scopes). Live 3 supports eight documented output languages; Hindi and Bengali need existing local fallback until verified otherwise.
