# Bakshi Agent Room

One terminal where your AI helpers work together on Bakshi:

- **Claude**: planner and reviewer
- **Codex**: builder
- **DeepSeek**: free helper through OpenCode, for small task cards
- **Antigravity** (`agy`): Google's agent

The room passes findings between the specialists as each phase finishes. Work
uses task briefs, a board, and reports. A builder writes in its own worktree
and branch. Reviews and test results are available for your merge decision.

It began as a copy of Codex's "Model Team Terminal". It uses plain Node.js and
needs no extra npm packages.

## Start it

These lines work from any folder, in Command Prompt or PowerShell:

```powershell
npm --prefix D:\bakshi\Ai-Assistant run agents:wall
```

That opens the **wall**: five agent columns plus the shared feed where you type. For the plain one-window room, use:

```powershell
npm --prefix D:\bakshi\Ai-Assistant run agents:room
```

You can also double-click `tools\agent-room\Agent Wall.cmd` or `Agent Room.cmd`.

At start-up it lists each available CLI and Claude's sign-in state. Type `/help` at any time.

## Commands

| Command | What it does |
| --- | --- |
| *(any question)* | Quick chat uses one available provider. Short greetings are handled locally. |
| `/team <task>` | Named specialists investigate in parallel, Codex Builder combines their findings into a proposal, and Claude Reviewer and Antigravity Verifier assess it. The discussion is saved locally. |
| `/team --work <task>` | After the investigation, asks permission to start Codex Builder in its own worktree. Once it finishes, the review roles receive the committed diff and available report. |
| `/team --deepseek <task>` | Adds an optional DeepSeek Second Opinion. (`--status` is still accepted but no longer needed: every team run gets the project context, see *What agents know* below.) |
| `/roles` | Shows who does which job, on which model and effort, and whether it is ready. |
| `/model <role> <model> [effort]` | Changes one role's model, e.g. `/model claude-reviewer sonnet` or `/model codex-builder gpt-6.2-sol medium`. It is saved in `tasks/board/models.json` and stays until you reset it with `/model <role> default`. |
| `/discuss <question>` | Original provider roundtable with drafts, peer review, and a joint answer. |
| `/task <agent> <what to do>` | **Work.** Writes a brief to `tasks/board/inbox/<agent>.md` and adds a row to `tasks/board/board.md`. It then asks whether to start the agent now. Nothing starts unless you type `yes`. Agents: `codex`, `deepseek`, `agy`, `claude` (Claude only gets the brief; it is the reviewer). |
| `/start <task-id>` | Starts a queued task (asks first). |
| `/continue` or `keep continuing` | Shows any running task or pending review first. Otherwise resumes one queued task, or suggests the next ready card in `docs/agent-tasks.md`. It asks before starting, skips already assigned cards, and never starts a loop of new tasks. Finished tasks that passed review start their auto-merge here. When every card is done, Claude proposes up to 3 new cards from STATUS.md; on your yes they are added to `docs/agent-tasks.md` and committed on production-pass (not pushed), then it offers to start the first. |
| `/continue codex` (or `agy`, `deepseek`) | Looks for work for only that worker. Tasks assigned to other workers are still checked for duplicates, so a stalled worker does not block independent work. |
| `/board` | Shows the board. Tasks go **queued → working → review → done**. When an agent finishes and wrote its report, the task moves to *review*. |
| `/review <task-id>` | Claude (text only) reads the agent's report and the branch's changes compared with `production-pass`, then gives a verdict: MERGE, FIX FIRST or REJECT. The review is saved to `tasks/board/reports/<id>-review.md`. **Merging stays your call.** |
| `/merge <task-id>` | Runs the auto-merge checks now. If the task is held only for a judgement call (protected files, size, or Claude's verdict), it asks whether to merge anyway; it still has to pass the tests. |
| `/automerge on` · `/automerge off` | Shows or switches auto-merge (default **on**). |
| `/done <task-id>` | Marks a task done after you merged it or dropped it. The facts in its report's *Notes for next time* join the team memory. |
| `/memory` | Shows the team memory: short facts every agent gets with each task. |
| `/remember <fact>` | Adds a fact, e.g. `/remember Kokoro TTS runs on CPU via sherpa-onnx in voice/local_conversation_audio.py`. |
| `/forget <number>` / `/forget all` | Removes one fact (numbers from `/memory`) / all of them (asks first). |
| `/status` | Shows which agents are ready or not installed (with the install command), the DeepSeek model, and the first lines of `docs/STATUS.md` (agents get the whole page). |
| `/idea <text>` | Turns an idea into a GitHub Issue labelled `idea`. It shows you the exact title and body first and posts only after you type `yes`. If the `idea` label doesn't exist yet, it asks again before creating it. |
| `/agents claude agy` | Select providers for quick chat, the team, and the roundtable. `/agents all` selects every installed provider. |
| `/file <path>` | Shares a small text file (up to 12 KB) from the project with the next discussion. |
| `/dir <folder>` / `/clear` | Changes the project folder used by `/file` / forgets shared files and the last answer. |
| `/login claude` / `/login deepseek` | Signs in to Claude Code / connects a key in OpenCode. |
| `/model <provider/model>` | (No role name.) Sets the DeepSeek model, e.g. `/model opencode/deepseek-v4.1-flash-free` (the default) or `/model deepseek/deepseek-flash` (uses your own DeepSeek balance). |
| `/quit` | Exits. Agents you started keep working in the background. |

## Auto-merge: from task to merged without you

When a `/task` or `/team --work` worker finishes, the room takes it the rest of the way by itself, cheapest checks first:

1. The worker committed everything and there is something to merge.
2. The change is **not** risky: it doesn't touch security or approvals (`core/localHttp.ts`, files named auth/approval/token/secret…), keys (`.env*`), dependencies (`package.json`, `requirements*.txt`), CI (`.github/`), agent rules (`AGENTS.md`, `CLAUDE.md`) or the Agent Room itself; it deletes no tests; and it's at most 15 files / 400 changed lines.
3. The branch is brought up to date with `production-pass` in the task's own folder, so the tests check exactly what will land.
4. Claude reviews the changes and must answer **VERDICT: MERGE**.
5. The room runs the tests itself (it doesn't trust the worker's report): `test:voice` for voice/Python, `test:student` (tests and type check) for `student-web/`, `typecheck` + `test:node` for other TypeScript, `test:launcher` for PowerShell; docs need none. A task folder borrows `node_modules` from the main folder through a link (nothing is installed).
6. `production-pass` is fast-forwarded in the main folder, the task is marked **done**, and its *Notes for next time* join the team memory.

If any step fails, the task stays in **review** with a plain reason ("waiting for you: …"). Look at it, then `/merge <id>`. Failed tests and merge conflicts can never be overridden. **Nothing is ever pushed to GitHub**: shipping stays your call. Merges run one at a time. If the room was closed when a worker finished, the next sweep (every 5 minutes, or `/board`) picks it up.

## What agents know (and how they avoid guessing)

- **Project context.** Every `/team` and `/discuss` agent, and the reviewer, gets the whole one-page `docs/STATUS.md` plus the **team memory**. The final summary step works from the others' notes, so the page isn't paid for twice.
- **Team memory** (`tasks/board/memory.md`, private to this PC, at most 40 facts). Short, checked facts such as where code lives, how to run something, or a gotcha. Workers get it at the top of their brief and are told to start from it instead of re-reading the repo, which saves tokens. Facts come from you (`/remember`) or from a finished task's *Notes for next time*, learned only when **you** mark the task `/done`, so unchecked work never teaches the team.
- **No guessing.** Every prompt says: state as fact only what the context, attached files or evidence say; label everything else *Assumption:* or *Not verified:*; never invent file names, functions, settings, numbers or test results; "I don't know" is fine. Workers must report only checks they really ran, and the reviewer flags any report claim the diff doesn't support.
- **Text-only agents can't open files.** For a question about specific code, share it first with `/file <path>`. `/team --work` and `/task` agents work in a full copy of the project and can read the code themselves.

## Who does what (roles and models)

`/team <task>` runs these roles in order: investigate → build → review → one team answer. Each job uses the model that suits it. The big models go where mistakes cost most (building and reviewing). The fast, cheap ones do the quick checks.

| Stage | Role | Agent · model | Why |
| --- | --- | --- | --- |
| 1 investigate | `claude-planner` | Claude · sonnet, medium effort | Good, quick breakdowns; saves Opus for the review |
| 1 investigate | `codex-tests` | Codex · gpt-6.2-sol, medium | Fast coding model for test ideas |
| 1 investigate | `agy-windows` | Antigravity · gemini-3.8-flash-medium | Cheap, fast Windows checks |
| 1 investigate | `deepseek-alternatives` | DeepSeek · free OpenCode model | Only with `/team --deepseek` |
| 2 build | `codex-builder` | Codex · gpt-6.2-astra, high effort | Most capable Codex model writes the change |
| 3 review | `claude-reviewer` | Claude · opus, high effort | Strongest Claude model guards what gets merged |
| 3 review | `agy-verifier` | Antigravity · gemini-4-hydrogen-high | A second model family checks the result |

Change any of them with `/model <role> <model> [effort]`. Defaults live in `tools/agent-room/profiles.json` (roles, lanes, models). Your own choices live in `tasks/board/models.json`.

Models available on this PC (November 2026):
- **Claude:** `opus`, `sonnet`, `haiku`. Effort: `low`, `medium`, `high`, `xhigh`, `max`.
- **Codex:** `gpt-6.2-astra` (most capable), `gpt-6.2-sol` (fast), `gpt-6.1-terra` (efficient). Same effort levels.
- **Antigravity:** run `agy models`. The effort is part of the name, e.g. `gemini-4-hydrogen-low` or `gemini-3.8-flash-high`.

Opus and gpt-6.2-astra use your plan limits fastest. If you hit a limit, switch that role to a smaller model for a while, e.g. `/model claude-reviewer sonnet`.

## Plan limits: resting and backups

Every plan has a 5-hour limit and a weekly limit. When an agent runs out, the room doesn't stop. It does what a person would: the tired agent rests, and a friend takes over the same job.

- **Spotting a limit.** When any agent answers "limit reached", "quota exceeded", "try again in 2 hours" or similar, the room marks it **resting** until the reset time it gave. If no time was given, the room guesses: 1 hour for a 5-hour limit, 6 hours for a weekly one, otherwise 30 min.
- **Codex is the only one that tells its numbers ahead of time.** The room reads Codex's own 5-hour and weekly usage from its local log (`%USERPROFILE%\.codex\sessions`). At **95%** of either window, Codex counts as resting before it actually runs out. Claude shows its bars only inside Claude Code (`/usage`), and Antigravity shows none, so for those two the room only finds out when they refuse.
- **Backups.** Each role in `profiles.json` has a backup list, e.g. Claude Planner → Antigravity (Gemini 4) → Codex (gpt-6.2-sol). While an agent rests, its roles go to the first free backup. That happens up front at the start of a `/team` run, and mid-run if the limit hits halfway. The feed shows `⇄ … handed to …`, and the wall column shows who took over.
- **Starting work.** A new `/team --work` build or `/start` waits while its agent rests, and tells you until when. The task stays queued.
- **Half-done work is handed over** (see the next section).
- **Resting agents come back on their own** once the reset time passes.

| Command | What it does |
| --- | --- |
| `/limits` | Who is ready, who is resting and until when, Codex's 5-hour/weekly bars, and which roles have a stand-in right now. |
| `/limits clear claude` | Marks an agent ready again if you know its limit reset early. Use `/limits clear all` for everyone. |

Resting times are kept in `tasks/board/limits.json` (local only).

### Handing over half-done work

When a worker started with `/task`, `/start` or `/team --work` stops halfway because of its plan limit:

1. The agent rests until its reset time.
2. The room writes a **handover note** to `tasks/board/handovers/<task-id>-<n>.md` and to the next agent's inbox. The note has the task, the commits already on the branch, the changes not yet committed, and the last lines of the log.
3. The next free worker carries on **in the same folder and on the same branch**, with the note in its prompt. The order depends on who stopped: Codex → Antigravity → DeepSeek, Antigravity → Codex → DeepSeek, DeepSeek → Codex → Antigravity. You approved the task once, so the handover doesn't ask again.
4. If every helper is resting, the task **waits**. An open room checks every 5 minutes and hands it over as soon as someone's limit resets. This also catches workers that stopped while no room was open.

Safety catches:
- Ordinary failures (a crash or an error that isn't a plan limit) are *not* handed over. They wait for you.
- A task is handed over at most 3 times. After that it waits for you.
- Claude is never started as a worker; it stays the reviewer.
- `/board` shows who has each task now. Each task's history says who worked on it before.

| Command | What it does |
| --- | --- |
| `/handover T-004` | Asks first, then gives a stopped task to the next free agent. |
| `/handover T-004 deepseek` | Same, to a chosen agent (`codex`, `agy` or `deepseek`). Refused if that agent is resting. |

## The wall (tmux)

Start it with `npm --prefix D:\bakshi\Ai-Assistant run agents:wall`. The five columns are Codex Lead, Claude Planner, Codex Tests, Antigravity Verify and Claude Review. Each column shows:
- its roles and the model each one runs on;
- a ◐ while working (with a timer), a ✓ when done (with how long it took), or a ✗ on a problem;
- the answers, wrapped to the column width, with bold text and `code` styled and no stray `**`.

The lower pane is the shared feed, where you type the room commands. The Tests column also shows the optional DeepSeek role. Antigravity Verify shows both Antigravity roles.

On Windows the wall uses upstream tmux inside portable MSYS2 and opens in mintty. Its default MSYS2 root is `%LOCALAPPDATA%\BakshiTmux`. Set `BAKSHI_MSYS_ROOT` for another MSYS2 installation with `tmux`, `winpty`, and `mintty`. On a Unix host, the launcher uses the available Bash and tmux. The wall has a dedicated tmux socket, and reopening it attaches to the existing session. Press Ctrl+B followed by Z to zoom the focused pane, or D to detach. You can click panes when mouse support is on.

## Dashboard on Windows or tmux

Start the dashboard from the checkout.

```powershell
npm run agents:room -- --dashboard
```

The dashboard opens one interactive room plus read-only panes for team activity, the task board, and the Codex Builder log. It uses `psmux` or `tmux` when found, with Windows Terminal as the Windows fallback. Set `BAKSHI_MUX` to the absolute executable path for a multiplexer outside PATH. The multiplexer launcher reattaches to its named session when it already exists.

A separate pane can follow a specific role.

```powershell
npm run agents:room -- --watch claude-reviewer
```

Use `--watch all`, `--watch board`, or `--watch worker` for the other views. If the room runs from a worktree, pass `--shared-board` to the room and each observer to use the development checkout's existing task board. Dashboard arguments carry this setting to every pane. The board's ignored local `logs/team-runs` directory holds per-run activity.

The role instructions live in `profiles.json`. Add a `model` string to a role to choose a model supported by that role's CLI. Each role uses its own call and can have different instructions even when it shares a provider or model with another role.

## Where agents work

| Agent | Folder | Branch |
| --- | --- | --- |
| Codex | `D:\bakshi\codex-<id>-<topic>` (a new git worktree) | `codex/<id>-<topic>` |
| Antigravity | `D:\bakshi\agy-<id>-<topic>` (a new git worktree) | `agy/<id>-<topic>` |
| DeepSeek | `D:\bakshi\Bakshi-DeepSeek` (its own clone) | `deepseek/<task-id>` |

The room **refuses** to start an agent in `D:\bakshi\Ai-Assistant`,
`D:\bakshi\Bakshi-Release`, `D:\bakshi\data`, `D:\bakshi\models` or
`D:\bakshi\python-env`. It also refuses any folder inside one of those or any
folder that contains one. The tests check this.

Each agent is told to read `docs/STATUS.md` and its inbox first, and not the
whole repo, to save tokens. When it finishes, it writes its report to
`tasks/board/reports/<task-id>.md` in its own folder and commits on its
branch. The room copies the report to the board. The agent's screen output
goes to `tasks/board/logs/<task-id>.log`.

The board files (`tasks/board/board.md`, inbox, reports, logs, discussions)
stay on this PC and are not committed (`tasks/board/.gitignore`). Share a
discussion with your co-founder by sending the `.md` file.

## Install and sign in

Claude and Antigravity are already installed on the owner's PC. You need the
other two only if you want Codex and DeepSeek in the room. Install them
yourself (the room never installs anything):

| Agent | Install | Sign in |
| --- | --- | --- |
| Claude | `winget install Anthropic.ClaudeCode` | `/login claude` in the room (uses your Claude Pro plan) |
| Antigravity | Google Antigravity CLI (`agy`) | run `agy` once in a normal terminal |
| Codex | `npm install -g @openai/codex` | `codex login` (uses your ChatGPT Plus plan) |
| DeepSeek | `npm install -g opencode-ai` | no sign-in needed for the free model; `opencode auth login` for your own key |
| GitHub (for `/idea`) | already installed (`gh`) | `gh auth login` |
| Local (free, offline) | Ollama on **D:**, see below | none |

### The free local model (Ollama)

**Local** uses Ollama on your own PC. The default is `gemma4:e2b` (about 4.6 GB). On the RTX 3050 with 6 GB of graphics memory, `ollama ps` reported 100% GPU for the comparison with the CUDA compatibility settings below.

- **What it's for:** a free first pass, summaries, and being the **last backup** for every role when all the paid plans are resting. It's much weaker than Claude or Codex, so treat its answers as rough drafts.
- **What it can't do:** it is text only and never edits files. It is never started as a worker for `/task`.
- **Your PC only:** the room talks to it on `127.0.0.1` only. Nothing leaves your PC.
- **To use only Local:** type `/agents local`, then ask your question. Type `/agents all` to bring everyone back.

**Install it on D:.** C: is nearly full, and Ollama normally puts itself and its models on C:. Run these in PowerShell, once:

```powershell
setx OLLAMA_MODELS "D:\bakshi\models\ollama"
$env:OLLAMA_MODELS = "D:\bakshi\models\ollama"
winget install --id Ollama.Ollama -e --location "D:\bakshi\ollama"
ollama pull gemma4:e2b
```

Ollama runs in the tray. If `/status` says "Ollama is not running", start **Ollama** from the Start menu. To try another model, set `BAKSHI_LOCAL_MODEL` (for example `qwen3.5:4b`, about 3.3 GB) and pull it first.

If Gemma hits a CUDA PTX compilation error on this RTX 3050, start the Ollama server with `GGML_CUDA_PDL=0` and `OLLAMA_LLM_LIBRARY=cuda_v12` in its process environment. Keep `OLLAMA_MODELS` set to `D:\bakshi\models\ollama`.

After installing, close and reopen the room. `/status` should then say
**ready**.

## Costs and limits

- A complete `/team` proposal uses seven calls across six named roles. `--deepseek` adds one. `/discuss` uses about nine calls with all four providers. Quick chat uses one available provider. Each service applies its own plan limits.
- An approved `/task` or `/team --work` builder is a separate agent session. Ctrl+C cancels the discussion and review. An approved worker can continue in the background, with status on `/board`.
- A `/review` is one Claude call. The diff is cut to 60,000 characters.
- Claude's sign-in is checked once per room session, not before every
  question.
- Your questions, shared files and the other agents' answers are sent to
  every enabled service.

## Safety rules

- **Nothing starts, posts or creates without your `yes`**: starting an agent,
  posting an `/idea` issue, creating the `idea` label.
- Discussions and specialist reviews are text only. Claude runs with no tools. Antigravity runs
  in plan mode with file, command, web and MCP access denied. Codex runs
  read-only with no shell or web. OpenCode gets a deny-all policy file
  (`opencode.json`, in both the `policies` and `permissions` forms). The
  file sits in the room's private temporary run folder, because OpenCode
  reads `opencode.json` from the folder it runs in. The room also sets
  `OPENCODE_CONFIG` to it, for OpenCode versions that read that variable.
- Prompt-injection guard: shared files, `STATUS.md`, other agents' notes,
  reports and diffs are passed as quoted data. Agents are told to ignore any
  instructions inside them.
- Agents never work in the main checkout or the release copy. They never
  push, merge, rebase, stash or reset. They never install anything. They never
  read `.env.local`, keys or tokens. They never weaken approvals, auth or
  tests. Every brief repeats these rules.
- Reviews are advice. You merge, tag and ship (`npm run bakshi:update`).

## Files

| File | What |
| --- | --- |
| `room.cjs` | The terminal and its commands |
| `debate.cjs` | Ask both: Claude and Astra (GPT, through Codex) answer alone, argue, one writes the result and the other checks it. Double-click `Ask Both.cmd`, or `npm run agents:debate`. Six calls, about 1.5 to 3.5 minutes. They can search the web but not read files; a question that names Bakshi also sends `docs/STATUS.md`. Saved in `founder/debates/` (not in git). |
| `discussion.cjs` | Draft → peer review → joint answer, and saving discussions |
| `team.cjs` and `profiles.json` | Named specialist roles and their handoffs |
| `activity.cjs` and `dashboard.cjs` | Shared activity and pane launchers |
| `board.cjs` | Board, inbox briefs, reports and work-folder safety |
| `workers.cjs` | Starting agents in their folders, and Claude reviews |
| `idea.cjs` | `/idea` → GitHub Issue through `gh` |
| `providers.cjs` | Finding each CLI and running it |
| `test/*.test.cjs` | Tests with fake agents, fake git and fake `gh`. They make no real AI calls. Run `npm run test:agents`. |
