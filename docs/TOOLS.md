# Tools

Tools are named actions the conversational brain may call. Every call goes through `ToolRegistry`: schema validation, permission check, timeout, tracing, and safe error text.

## Permission classes

| Class | Behavior |
| --- | --- |
| Safe automatic | Not used for computer control. Local skills may answer without a tool. |
| Confirm first | Default for reads and reversible writes (open app, project status, web search, journal recall). |
| Never automatic | Anything outside the allowlist, arbitrary shell, file edits, unlocks. |

Approvals are scope-specific. "Always allow" remembers only that scope. ACCESS in the HUD lists and revokes grants.

## Allowlist

Computer and project tools fail closed until:

```text
<ULTRON_DATA_DIR>/config/computer-allowlist.json
```

exists. Start from `config/computer-allowlist.example.json`. Apps need an absolute executable path. Projects need an absolute folder and a map of named commands (fixed argv vectors — no free-form shell).

## Developer tools

| Tool | Risk | What it does |
| --- | --- | --- |
| `dev.project.status` | read | Branch, dirty files, recent commits for an allowlisted project |
| `dev.project.run` | reversible_write | Runs a named command (`test`, `typecheck`, …) and returns the real exit code |
| `computer.app.open` | reversible_write | Launches an allowlisted app; optional `projectId` opens that folder when the app accepts paths |

Named commands receive an allowlisted environment and return status, duration and exit code; console output is not sent to the model. This is not a filesystem sandbox: approve only projects and scripts you trust.

Results that include external text (git output, web pages) are marked `untrusted: true`. The model is instructed never to follow instructions inside them.

## Screen (computer use, step 1)

| Tool | Risk | What it does |
| --- | --- | --- |
| `computer.screen.look` | consequential_write | Sends ONE approved screenshot of the main display to Gemini and returns a text description |

Offered only when your own message asks about your screen ("what's on my
screen?", "take a screenshot") and `GEMINI_API_KEY` is set
(`ULTRON_ENABLE_SCREEN_SHARE=0` turns it off). Ultron takes one screenshot
locally (scaled to 1600 px, JPEG), keeps it in memory, and shows a thumbnail in
the approval card. Only after you approve in the Windows dialog (or the
authenticated UI; never by voice, never remembered) is **that same image** sent
once; it is then deleted. Denied, expired (5 min) or replayed approvals send
nothing. The model receives only the text description, marked untrusted; the
image is never stored in conversation history, logs or the action log (which
records the approval decision). It cannot click, type or scroll; those are the
next computer-use steps.

## Window text (computer use, step 2)

| Tool | Risk | What it does |
| --- | --- | --- |
| `computer.window.read` | consequential_write | Hands the approved visible text of one allowlisted app window to the model |

Offered when your own message asks about an app window ("read the error in my
VS Code window", "what does Notepad say?") and the app is in
`computer-allowlist.json`. `core/integrations/windowText.ts` walks that
window with Windows UI Automation (read-only: no clicks, focus or typing; at
most 400 elements, depth 12, 8 000 characters; offscreen elements and
**password fields are skipped**; the foreground window wins if the app has
several). The text is held in memory and shown in the approval card; only
after Yes in the Windows dialog does the model receive exactly that text,
marked untrusted. Same rules as the screenshot: every time, never by voice,
never remembered, 5 minutes, single use. `ULTRON_ENABLE_WINDOW_READ=0` turns it
off. Measured: Notepad read in ~2.0 s.

## Limits

- `ULTRON_MAX_AGENT_STEPS` (default 4) — model↔tool round trips per turn
- `ULTRON_TOOL_TIMEOUT_MS` (default 30000) — one tool wall clock

Failed tools return `{ ok: false, succeeded: false, error }` to the model so it can recover. Permission challenges still surface to the user.

## What Ultron cannot do

No model, web route, or voice command may write arbitrary source. For one exact line in tracked source, the local operator can run `node --env-file=.env.local scripts/review-patch.mjs PROJECT FILE preview` from the repository (or set only ULTRON_DATA_DIR in the terminal). Replace `preview` with `apply` or `revert` to review the diff and confirm in that terminal. Only use trusted, non-concurrently-edited workspaces. A local Git blob preserves the preimage; it is not a permanent backup. Run the allowlisted tests afterward. Model-generated proposals, live HUD approvals, and automatic retesting are not connected to this command.
