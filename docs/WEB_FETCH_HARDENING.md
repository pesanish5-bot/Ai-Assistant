# web.fetch hardening — review handoff

Implemented on `codex/web-fetch-hardening` in the existing isolated worktree.
Only `core/integrations/web.ts`, `tests/web-tools.test.ts` and this document
changed. No dependencies installed, main-checkout edits, merge, push, voice
restart or Next build. **Ready for review, not enabled or release-verified.**

## Changes against the ten gaps

1. **Rebinding:** `node:https.request` uses a custom socket lookup returning
   only the address already checked. No second DNS query, pooled/global agent
   or automatic redirect. Original URL hostname remains Host/TLS SNI and the
   certificate name; `rejectUnauthorized: true` is explicit.
2. **DNS:** default resolver uses `lookup(..., { all: true })`; any blocked or
   malformed answer rejects the whole set. Single-address injected resolvers
   remain compatible with existing callers. Literal addresses bypass DNS.
3. **Body:** streamed into at most 200,000 retained bytes, then closed without
   draining the remainder. `content-length` over 5,000,000 or malformed is
   rejected before pulling body chunks. Reaching the cap marks `truncated`
   conservatively, including an exactly-at-cap response. Existing 12,000-char
   visible-text limit also remains.
4. **Addresses:** Node `BlockList` handles the required reserved IPv4/IPv6
   ranges. Valid IPv6 compression and dotted tails are expanded before checking
   embedded IPv4 in mapped/compatible, well-known NAT64 and 6to4 addresses.
   Scoped literals and other non-global IPv6 targets are denied.
5. **Port:** only default HTTPS/443, rechecked on every redirect. This is a
   fetch-specific check, not a new port restriction on search result links.
6. **Redirects:** at most three, each revalidates scheme, credentials, address,
   port and the complete DNS set. Every response is closed, including rejected
   redirects; there is no cookie/credential forwarding.
7. **Deadline:** one 10-second abort budget covers DNS, connection/TLS,
   headers, all redirect hops and each body chunk. Errors report
   `Web fetch timed out.` Upstream transport/body diagnostics are not returned.
8. **Compression:** send `Accept-Encoding: identity`; reject any non-identity
   `content-encoding`. No decompressor, hence no decompression amplification.
9. **Charset:** UTF-8, latin1/ISO-8859-1 and Windows-1252 supported through
   non-fatal `TextDecoder`; unknown labels fall back to UTF-8.
10. **Extraction:** comments and script/style/noscript/template/svg/iframe
    contents removed; numeric decimal/hex entities decoded in title and text.
    Returned text is still explicitly untrusted, never executable markup.

Permission name/risk/scope, strict `{ url }` arguments, output fields,
`untrusted: true` and the UNTRUSTED notice remain. `web.search`'s fetcher and
execution path are unchanged; its shared IP-literal policy is stricter.

## Transport test contract

`createWebFetchTool(transport?, resolver?, { timeoutMs? }?)` replaces only the
old fetch injection seam. Transport receives `(url: URL, vettedAddress: string,
signal: AbortSignal)` and returns `{ status, headers: Headers,
body: AsyncIterable<Uint8Array>, close(): void }`. Production defaults use Node
built-ins only. Shorter test deadlines are accepted; budgets above 10 seconds
are rejected. Transport must honor abort and supply idempotent close.

Responses that arrive after timeout are closed. Iterator cleanup is not awaited
indefinitely; the native transport destroys both request and response. System
DNS work cannot be cancelled inside the OS, but its late result cannot start a
request after the deadline.

## Conservative policies and limits

- **Local-use NAT64 `64:ff9b:1::/48` is denied entirely.** Unlike the well-known
  `/96`, its deployed translation subprefix/IPv4 embedding cannot be inferred
  safely from the address alone. This intentionally rejects even a potentially
  public target in that local-use range rather than guessing. Well-known NAT64
  and 6to4 targets with public embedded IPv4 remain supported.
- The dependency-free HTML reader is lossy text extraction, not an HTML5 parser
  or sanitizer. It does not make hostile web instructions trustworthy. Existing
  permission enforcement and untrusted-data treatment are still necessary.
- Only one vetted address is attempted per hop. If it is unreachable, fetching
  fails rather than silently falling back to an unchecked destination.
- This does not harden other integrations' independent network transports, nor
  does it substitute for network-level egress controls.
- No real-network or live TLS-server tests were performed: tests intercept the
  native request boundary and verify pinning, Host, SNI, verification settings,
  identity encoding and cleanup without opening sockets.

## Actual verification (2026-11-25)

| Command | Before | After |
|---|---|---|
| `node --test tests/web-tools.test.ts` | 5 pass, 0 fail | **19 pass, 0 fail**, exit 0 |
| `node --test tests/*.test.ts` | 171 pass, 2 fail (173 total) | **185 pass, 2 fail (187 total)**, exit 1 |

The same two baseline failures remain: hand-tracker lifecycle cannot import
`@mediapipe/tasks-vision`, and overlay-window cannot resolve `electron`.
The worktree deliberately has no `node_modules`; installing dependencies or
changing those unrelated tests was forbidden. None were skipped or weakened.
Therefore the requested all-green full-suite criterion **is not satisfied**.
Claude must run the full suite and TypeScript check in its provisioned review
environment before accepting these commits. No TypeScript/build pass is claimed.
`git diff --check` passed. Regression tests were first observed failing for the
reserved-address/DNS and transport/body/timeout/extraction changes.

Review especially: native HTTPS lookup/TLS semantics, complete address policy
(including the conservative NAT64 decision), abort/late-result cleanup and the
transport's new injection signature. Typecheck the Node lookup callback and
native-boundary test doubles during review.

Not done on purpose: web.fetch is still not registered in production.
