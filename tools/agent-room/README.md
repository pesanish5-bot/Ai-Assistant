# Ultron Agent Room

One terminal where your AI helpers work together on Ultron:

- **Claude**: planner and reviewer
- **Codex**: builder
- **DeepSeek**: free helper through OpenCode, for small task cards
- **Antigravity** (`agy`): Google's agent

The agents don't chat with each other live, because that gets expensive.
They coordinate through files: briefs in an inbox, a board, reports and saved
discussions. Every agent works in its own folder and on its own branch.
Nothing is merged until Claude has reviewed it, the tests pass and you say yes.

It began as a copy of Codex's "Model Team Terminal". It uses plain Node.js and
needs no extra npm packages.

## Start it

From `F:\ultron\Ai-Assistant` (the development checkout):

```powershell
npm run agents:room
```

You can also double-click `tools\agent-room\Agent Room.cmd`.

At start-up it lists each agent as **ready** or **not installed — install
with …**. Type `/help` at any time.

## Commands

| Command | What it does |
| --- | --- |
| *(any question)* | **Discussion.** Every ready agent writes a short draft. Then each one reads the others' drafts and reviews them, and one agent writes the joint answer. This mode is text only: no tools, no file access. The whole discussion is saved to `tasks/board/discussions/YYYY-MM-DD-HHMM-<topic>.md`. Ctrl+C cancels. |
| `/task <agent> <what to do>` | **Work.** Writes a brief to `tasks/board/inbox/<agent>.md` and adds a row to `tasks/board/board.md`. It then asks whether to start the agent now. Nothing starts unless you type `yes`. Agents: `codex`, `deepseek`, `agy`, `claude` (Claude only gets the brief; it is the reviewer). |
| `/start <task-id>` | Starts a queued task (asks first). |
| `/board` | Shows the board. Tasks go **queued → working → review → done**. When an agent finishes and wrote its report, the task moves to *review*. |
| `/review <task-id>` | Claude (text only) reads the agent's report and the branch's changes compared with `production-pass`, then gives a verdict: MERGE, FIX FIRST or REJECT. The review is saved to `tasks/board/reports/<id>-review.md`. **Merging stays your call.** |
| `/done <task-id>` | Marks a task done after you merged it or dropped it. |
| `/status` | Shows which agents are ready or not installed (with the install command), the DeepSeek model, and the first lines of `docs/STATUS.md`. |
| `/idea <text>` | Turns an idea into a GitHub Issue labelled `idea`. It shows you the exact title and body first and posts only after you type `yes`. If the `idea` label doesn't exist yet, it asks again before creating it. |
| `/agents claude agy` | Chooses who joins discussions. `/agents all` picks everyone installed. |
| `/file <path>` | Shares a small text file (up to 12 KB) from the project with the next discussion. |
| `/dir <folder>` / `/clear` | Changes the project folder used by `/file` / forgets shared files and the last answer. |
| `/login claude` / `/login deepseek` | Signs in to Claude Code / connects a key in OpenCode. |
| `/model <provider/model>` | Sets the DeepSeek model, e.g. `/model opencode/deepseek-v4.1-flash-free` (the default) or `/model deepseek/deepseek-flash` (uses your own DeepSeek balance). |
| `/quit` | Exits. Agents you started keep working in the background. |

## Where agents work

| Agent | Folder | Branch |
| --- | --- | --- |
| Codex | `F:\ultron\codex-<id>-<topic>` (a new git worktree) | `codex/<id>-<topic>` |
| Antigravity | `F:\ultron\agy-<id>-<topic>` (a new git worktree) | `agy/<id>-<topic>` |
| DeepSeek | `F:\ultron\Ultron-DeepSeek` (its own clone) | `deepseek/<task-id>` |

The room **refuses** to start an agent in `F:\ultron\Ai-Assistant`,
`F:\ultron\Ultron-Release`, `F:\ultron\data`, `F:\ultron\models` or
`F:\ultron\python-env`. It also refuses any folder inside one of those or any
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

After installing, close and reopen the room. `/status` should then say
**ready**.

The flags the room passes to Codex and OpenCode come from Codex's original
terminal and from the public docs. They could not be tried here because
neither CLI is installed. If one of them reports an unknown flag after you
install it, tell Claude.

## Costs and limits

- **One discussion with all four agents is about 9 AI calls**: 4 drafts, 4
  peer reviews and 1 joint answer. With two agents it is 5 calls. Each call
  counts against that service's plan limits (Claude Pro, ChatGPT Plus, the
  Antigravity quota, or OpenCode's free model).
- A `/task` run is one long agent session. It can use a big part of a
  plan's limit, so start the big ones deliberately.
- A `/review` is one Claude call. The diff is cut to 60,000 characters.
- Claude's sign-in is checked once per room session, not before every
  question.
- Your questions, shared files and the other agents' answers are sent to
  every enabled service.

## Safety rules

- **Nothing starts, posts or creates without your `yes`**: starting an agent,
  posting an `/idea` issue, creating the `idea` label.
- Discussion mode is text only. Claude runs with no tools. Antigravity runs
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
- Reviews are advice. You merge, tag and ship (`npm run ultron:update`).

## Files

| File | What |
| --- | --- |
| `room.cjs` | The terminal and its commands |
| `discussion.cjs` | Draft → peer review → joint answer, and saving discussions |
| `board.cjs` | Board, inbox briefs, reports and work-folder safety |
| `workers.cjs` | Starting agents in their folders, and Claude reviews |
| `idea.cjs` | `/idea` → GitHub Issue through `gh` |
| `providers.cjs` | Finding each CLI and running it |
| `test/*.test.cjs` | Tests with fake agents, fake git and fake `gh`. They make no real AI calls. Run `npm run test:agents`. |
