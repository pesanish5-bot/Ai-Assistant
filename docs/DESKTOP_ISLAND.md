# Desktop island (Windows)

The approved `/design/island` shape is reused at `/island?overlay=1`, driven
by the existing local interaction/conversation streams. The main HUD and
the design preview are preserved. This is implemented but **desktop acceptance
is still blocked**, not a production-verified feature.

## Why Electron

Edge's shaped window remains the fallback, but cannot provide the per-pixel
alpha needed around the orb. The user approved pinned Electron **45.2.3** on
2026-11-22. Its package was installed with dependency scripts disabled; only
the inspected Electron installer was then run (bundled archive checksums).
Download cache: `D:\bakshi\cache\electron`. Runtime: the checkout's
`node_modules/electron/dist/electron.exe`. No startup entry was registered.

## Runtime

`build_adaptive_hud()` prefers `IslandMiniHudController` outside the active
full HUD. The voice host prewarms Electron behind its existing voice-on/model
gate. A private per-launch named pipe (host to island; stdin cannot be used
because a Windows GUI Electron main process sees it end at once) plus stdout
acknowledgements carry only `show`, `hide`, `quit`, IDs,
and an optional foreground-monitor point in physical pixels. Electron converts
the point to DIP and places a 520x220 window flush with that monitor's top.
No transcript, credentials, or approval authority crosses this pipe.

The overlay is frameless, transparent, non-focusable, taskbar-hidden,
shadowless and always-on-top. It uses `showInactive()`, never `focus()`.
Mouse clicks pass through except within bounded enabled action buttons
(Allow once / Continue / Deny / Stop). Keyboard approvals remain available in
the full HUD; a deliberately non-focusable overlay is not a keyboard dialog.

The sandboxed preload exposes **no page API**. It reports readiness and button
rectangles only. Main checks the exact main-frame sender and validates geometry.
Node integration is off; context isolation, sandbox and web security stay on.
Navigation/popups, downloads, permission requests and non-origin networking
are blocked. Existing HTTP permission checks and native write confirmation
remain authoritative. The overlay cannot approve a write through IPC.

The child receives a minimal Windows environment: no cloud keys, native event
token, `NODE_OPTIONS`, or `ELECTRON_RUN_AS_NODE`. Its private directories are
under `BAKSHI_DATA_DIR/island-electron`; its session partition is memory-only.
Host EOF/stop closes it. Startup (including a blocked Windows CreateProcess)
is bounded; unavailable Electron falls back to the previous Edge panel for
that host session. Hide timers cannot relaunch a dead process or outlive stop.

The live page mounts its renderer/event bridge on the client together. This
also avoids the observed old-SSR/new-client panel hydration mismatch in the
running development server without deleting/rebuilding `.next`. Inactive
layers are inert, and live content contains no preview controls/sample requests.

## Verification performed (2026-11-22)

- Node: 172 passed; includes URL/protocol, click-region, state mapping and
  mocked Electron lifecycle/IPC tests. These do not prove real Windows focus.
- Python: 248 passed; includes a real subprocess pipe round trip (Python
  relay, **not Electron**), EOF cleanup, missing/failed process fallback,
  bounded blocked creation, approval hold, obsolete timers and credential isolation.
- Launcher lifecycle tests passed. Typecheck passed. `npm audit`: 0 findings.
- Browser: live page rendered a canvas, transparent body, inert inactive
  layers, no preview controls; fresh tab had zero console errors/warnings.
  Approved preview listening/approval states were visually checked.
- Actual Electron launch and `--version` were attempted but Windows returned
  **Access is denied**. No native window acceptance result is claimed. The
  exact OS cause remains undetermined; unrelated Code Integrity entries are
  not evidence of the cause. No security setting was weakened.
- Existing :3000 server was not stopped/rebuilt. No live mic/speaker test or
  voice-host restart was performed. The old running voice process will not
  pick up the new Python controller until restarted.

## Resume acceptance

1. Resolve the Electron launch refusal with the user. Ask for the exact
   Windows message from a manual launch. Do **not** disable endpoint protection,
   use `--no-sandbox`, elevate the app, or silently move it to evade policy.
2. With the existing localhost:3000 server available, run `npm run test:island`.
   This opt-in test uses real Electron + the live page with **fixture SSE and
   intercepted actions**. It never changes live conversation or approvals or
   captures audio. It checks voice-state rendering, no-focus preferences,
   transparency, a read-approval request and show/hide. Screenshots go to a
   new `island-smoke-*` folder under the private data directory. The harness
   is syntax-checked, but its full runtime is **not yet verified** here.
3. Restart only the voice host when appropriate; leave the Next server alone.
   From Brave, wake Bakshi: verify active monitor/top placement at current DPI,
   no title bar/rectangle, no typing-focus loss and clicks through blank pixels.
4. Verify real listening mic motion, thinking, blue speaking, Stop, return to
   yellow, and hide after the reply. Verify cancellation/new wakes do not
   trigger an old hide timer. Do not substitute fixture screenshots for this.
5. Request a harmless read permission. Click Allow once and separately Deny;
   verify the actual result and that pending approval keeps the panel visible.
   Writes must still require the trusted Windows confirmation flow.
6. Verify a second monitor/scaling change if available, renderer/host exit,
   and Edge fallback with Electron unavailable. Record unavailable hardware
   rather than claiming it passed.

Official API references: [transparent/non-activating window](https://www.electronjs.org/docs/latest/api/browser-window),
[DIP conversion](https://www.electronjs.org/docs/latest/api/screen),
[security](https://www.electronjs.org/docs/latest/tutorial/security),
[private path initialization](https://www.electronjs.org/docs/latest/api/app#appsetpathname-path).
