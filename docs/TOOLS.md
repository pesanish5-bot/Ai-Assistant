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

Results that include external text (git output, command stdout, web pages) are marked `untrusted: true`. The model is instructed never to follow instructions inside them.

## Limits

- `ULTRON_MAX_AGENT_STEPS` (default 4) — model↔tool round trips per turn
- `ULTRON_TOOL_TIMEOUT_MS` (default 30000) — one tool wall clock

Failed tools return `{ ok: false, succeeded: false, error }` to the model so it can recover. Permission challenges still surface to the user.

## What Ultron cannot do

There is no general file-edit tool, unrestricted shell, or "fix the obvious issue in the repo" writer. That is intentional. Ask Ultron to diagnose; apply edits yourself or through your editor.
