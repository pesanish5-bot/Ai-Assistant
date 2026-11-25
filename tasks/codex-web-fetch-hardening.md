# Codex task: harden `web.fetch` so it can be safely turned on later

Paste everything below the line into Codex.

---

You are working on ULTRON, a local Windows voice assistant (Next.js 16 +
TypeScript on Node 24, Python voice host). Another assistant (Claude Code) is
working in the main checkout at the same time and will review your branch
afterwards. Follow these rules exactly.

## Where you work

- Work ONLY in the git worktree `F:\ultron\codex-web-fetch` on branch
  `codex/web-fetch-hardening`. It already exists; do not create another.
- Never touch `F:\ultron\Ai-Assistant` (the main checkout, where Ultron is
  running and Claude is editing). Never switch branches, rebase, stash, reset,
  merge or push. Never delete the worktree.
- git needs: `git -c safe.directory=F:/ultron/codex-web-fetch ...`
- Do not install, download or update anything (no npm install, no npx, no new
  dependencies). Use only Node built-ins.
- This worktree has no `node_modules` (the drive can't hold links), so the
  TypeScript typecheck can't run here. Claude will run it during review. Write
  type-clean code anyway.

## Files you may change

- `core/integrations/web.ts`
- `tests/web-tools.test.ts`
- new file `docs/WEB_FETCH_HARDENING.md`

Nothing else. In particular, do NOT register `web.fetch` with the brain or
runtime, and do not edit `core/runtime.ts`, `core/brain.ts`,
`tests/runtime.test.ts` or `docs/COMPANION_CAPABILITY.md`. Turning the tool on
is the owner's decision, made later.

## Background

`createWebFetchTool()` in `core/integrations/web.ts` fetches a public https
page as plain text, behind an approval prompt. It is disabled in production
"pending network hardening". Read the whole file and `tests/web-tools.test.ts`
first. The current safeguards have these known gaps. Fix every one:

1. **DNS rebinding (time-of-check vs time-of-use).** It resolves the hostname,
   checks the IP, then calls `fetch`, which resolves the name again and may get a
   private IP. The connection must use the address that was checked. Preferred
   approach: make the request with `node:https` (`https.request`) and pass a
   custom `lookup` function that resolves with `{ all: true }`, rejects if ANY
   returned address is blocked, and hands the vetted address to the socket.
   Keep TLS verification on, with SNI and the Host header set to the original
   hostname. Never set `rejectUnauthorized: false`.
2. **Only the first DNS answer is checked** (`all: false`). Check all of them.
3. **The whole body is buffered before the size cap** (`arrayBuffer()`). Stream
   it and stop reading (destroy the request) once `MAX_BODY_BYTES` is reached.
   Mark the result `truncated`. Also reject early if `content-length` is huge
   (over 5 MB).
4. **Incomplete blocked-address list.** Also block:
   - IPv4: 0.0.0.0/8, 100.64.0.0/10 (already), 192.0.0.0/24, 192.0.2.0/24,
     198.18.0.0/15, 198.51.100.0/24, 203.0.113.0/24, 240.0.0.0/4,
     255.255.255.255.
   - IPv6: `::ffff:` mapped addresses in BOTH dotted and hex forms
     (`::ffff:7f00:1`), IPv4-compatible `::a.b.c.d`, NAT64 `64:ff9b::/96` and
     `64:ff9b:1::/48` (check the embedded IPv4), 6to4 `2002::/16` (check the
     embedded IPv4), Teredo `2001::/32`, documentation `2001:db8::/32`, discard
     `100::/64`, site-local `fec0::/10`, plus loopback, ULA, link-local and
     multicast (already there).
   - Parse addresses properly (expand `::`). Don't rely on string prefixes for
     IPv6. Use `net.BlockList` from `node:net` if it fits.
5. **Ports.** Allow only the default port (443). Reject any URL with an
   explicit non-443 port, including on redirects.
6. **Redirects.** Keep the limit of 3. Re-run every check (URL, port, DNS
   pinning) on every hop. A redirect to http:// or to a private host must fail
   with a clear message.
7. **Timeout.** Use a single overall deadline (10 s) covering DNS, connect,
   TLS, headers and body, not only the first byte. Abort cleanly with
   "Web fetch timed out."
8. **Decompression bombs.** Either send `Accept-Encoding: identity` and reject
   compressed responses, or decompress with a streaming size cap. Say which
   you chose in the doc.
9. **Charset.** Decode using the charset in `content-type` when it is utf-8,
   latin1/iso-8859-1 or windows-1252. Fall back to utf-8. Never throw on bad
   bytes (use `TextDecoder` with `fatal: false`).
10. **HTML stripping.** Also decode numeric entities (`&#8217;`, `&#x2019;`)
    and drop `<template>`, `<svg>` and `<iframe>` contents and HTML comments.
    Keep it dependency-free.

Keep the tool's public shape the same: name `web.fetch`, risk `read`, scope
`web:read:fetch`, the `{ url }` input checks, and `WebFetchOutput` with
`untrusted: true` and the UNTRUSTED notice. Keep the injectable test seams:
`createWebFetchTool` should still accept test doubles, so tests never touch the
real network. Replace the `fetch` parameter with a small injectable transport
(for example `(url, vettedAddress, signal) => Promise<{ status, headers,
body: AsyncIterable<Uint8Array> }>`) plus the resolver, and keep `web.search`
working exactly as before.

## Tests (write them first, watch them fail, then implement)

Add focused tests to `tests/web-tools.test.ts` for each gap above, for example:
- a resolver returning `["93.184.216.34", "127.0.0.1"]` is rejected;
- the transport receives the vetted IP, not a re-resolved one;
- `::ffff:7f00:1`, `64:ff9b::a00:1`, `2002:c0a8:0101::`, `::127.0.0.1` and
  `198.18.0.1` are blocked, while `2606:4700:4700::1111` and `1.1.1.1` are
  allowed;
- `https://example.com:8443/` and a redirect to it are rejected;
- a 10 MB streamed body stops near `MAX_BODY_BYTES` and returns
  `truncated: true` without reading the rest (count the chunks pulled);
- a stalled body hits the overall timeout (use short injectable timeouts in
  tests, not real 10 s waits);
- windows-1252 bytes decode correctly; numeric entities decode;
- every existing test still passes.

Run them with:

```
node --test tests/web-tools.test.ts
node --test tests/*.test.ts
```

Both must pass. Paste the final pass/fail counts into the doc.

## When you finish

1. Write `docs/WEB_FETCH_HARDENING.md`, short and plain:
   - what each gap was and how it is fixed now;
   - any gap you could NOT fully close and why;
   - the exact test commands and their results;
   - "Not done on purpose: web.fetch is still not registered in production."
2. Commit on `codex/web-fetch-hardening` with clear messages (one or a few
   commits). End each commit message with a `Co-Authored-By:` line for Codex.
   Do not push.
3. In your final message, list the commits, the files changed and anything
   you were unsure about, so Claude knows where to look hardest.

If something in these instructions conflicts with what you find in the code,
stop and explain instead of guessing. Never weaken an existing safeguard to
make a test pass.
