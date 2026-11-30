'use strict';
// Ultron Agent Room — one terminal where Claude, Codex, DeepSeek and
// Antigravity discuss (text only) and take tasks through a file board.
// Started from Codex's Model Team Terminal; see README.md.
const { spawn } = require('node:child_process');
const { mkdtempSync, realpathSync, statSync, writeFileSync, existsSync, readFileSync, rmSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { createInterface } = require('node:readline');
const providersModule = require('./providers.cjs');
const discussion = require('./discussion.cjs');
const board = require('./board.cjs');
const workers = require('./workers.cjs');
const idea = require('./idea.cjs');

const { plain, excerpt, describeError } = discussion;
const colorEnabled = process.stdout.isTTY && !process.env.NO_COLOR;
const style = (code, text) => (colorEnabled ? `\x1b[${code}m${text}\x1b[0m` : text);
const ids = ['codex', 'claude', 'deepseek', 'agy'];

const help = `Discussion (text only, ~9 AI calls when all four agents answer):
  <question>                       Ask the team: drafts → peer review → joint answer.
                                   Saved to tasks/board/discussions/. Ctrl+C cancels.
  /agents codex claude deepseek agy  Choose who answers (or /agents all)
  /file <relative-path>            Share a small text file from the project folder
  /dir <folder>                    Change the project folder used by /file
  /clear                           Forget shared files and the last answer
Work (files on the board, agents in their own folders):
  /task <agent> <description>      Write a brief to tasks/board/inbox/<agent>.md and
                                   add it to the board; asks before starting the agent
  /start <task-id>                 Start a queued task (asks first)
  /board                           Show tasks/board/board.md
  /review <task-id>                Claude reviews the branch diff + the agent's report
  /done <task-id>                  Mark a task done after you merged or dropped it
Other:
  /status                          Agents ready / not installed, and docs/STATUS.md
  /idea <text>                     Post a GitHub Issue labelled "idea" (asks first)
  /login claude | deepseek         Sign in to Claude Code or OpenCode
  /model <provider/model>          DeepSeek model used through OpenCode
  /help, /quit`;

function readStatus(repoRoot, lines = 14) {
  const file = join(repoRoot, 'docs', 'STATUS.md');
  if (!existsSync(file)) return '';
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n').slice(0, lines).join('\n').trim();
}

function unquote(text) {
  return text.startsWith('"') && text.endsWith('"') ? text.slice(1, -1) : text;
}

// OpenCode reads opencode.json from the folder it runs in (and its parents),
// so the deny-all policy lives in the room's private run folder, which is the
// cwd of every discussion call. OPENCODE_CONFIG is set too (older releases).
function openCodePolicy() {
  const actions = ['read', 'edit', 'glob', 'grep', 'shell', 'subagent', 'skill', 'question', 'webfetch', 'websearch', 'generate_image', 'external_directory', 'execute'];
  return {
    policies: ['tool.use', 'mcp.use', 'skill.use', 'websearch.use'].map(action => ({ action, resource: '*', effect: 'deny' })),
    permissions: actions.map(action => ({ action, resource: '*', effect: 'deny' })),
  };
}

function createRoom(options) {
  const repoRoot = options.repoRoot;
  const boardDir = options.boardDir ?? join(repoRoot, 'tasks', 'board');
  const providers = options.providers ?? providersModule.discover();
  const ask = options.ask ?? discussion.createAsker();
  const print = options.print ?? (text => console.log(text));
  const confirm = options.confirm ?? (async () => false);
  const runGit = options.runGit ?? workers.git;
  const mainRepo = options.mainRepo ?? workers.findMainRepo(repoRoot, runGit);
  const workRoot = options.workRoot ?? dirname(mainRepo);
  const base = options.base ?? 'production-pass';
  const forbidden = [mainRepo, repoRoot, join(workRoot, 'Ultron-Release'), join(workRoot, 'data'), join(workRoot, 'models'), join(workRoot, 'python-env')];
  const runtime = options.runtime ?? repoRoot;
  const byId = id => providers.find(p => p.id === id);

  const state = { enabled: new Set(ids.filter(id => byId(id)?.command)), files: new Map(), previous: undefined, project: options.project ?? repoRoot, active: undefined };

  function agentLines() {
    return providers.map(p => providersModule.describeProvider(p, state.enabled.has(p.id)));
  }

  // Claude's sign-in is checked once and remembered (only a "no" is checked again).
  async function checkSignIns() {
    for (const p of providers.filter(p => p.needsAuthCheck && p.command && p.signedIn !== true)) {
      try { p.signedIn = await ask.checkSignIn?.(p, runtime) ?? p.signedIn; } catch { p.signedIn = undefined; }
    }
  }

  async function discuss(question) {
    if (question.length > 12_000) throw new Error('Keep questions under 12,000 characters or attach a file with /file.');
    const selected = providers.filter(p => state.enabled.has(p.id) && p.command);
    if (!selected.length) throw new Error('No agent is ready. Type /status to see what to install.');
    const controller = new AbortController();
    state.active = controller;
    const events = [];
    const files = [...state.files].map(([name, text]) => ({ name, text }));
    const when = options.now?.() ?? new Date();
    try {
      const result = await discussion.conductTurn({
        task: question, files, previous: state.previous, status: excerpt(readStatus(repoRoot, 40), 1500),
        selected, cwd: runtime, signal: controller.signal, invoke: ask,
        update(event) {
          events.push(event);
          const { phase, provider, status, answer, error } = event;
          const label = style(provider.color, provider.name);
          if (status === 'working') print(`${style(2, phase)} · ${label} …`);
          else if (status === 'unavailable') print(`${phase} · ${label} unavailable\n  ${error}\n`);
          else print(`\n${style(1, phase)} · ${label}\n${answer}\n`);
        },
      });
      const cancelled = controller.signal.aborted;
      if (cancelled) print('Discussion cancelled.');
      else if (result) state.previous = { task: excerpt(question, 1200), answer: excerpt(result.answer) };
      else print('No joint answer was produced. Any completed responses are above.');
      if (events.some(e => e.status === 'done') || !cancelled) {
        const file = discussion.saveDiscussion(board.paths(boardDir).discussions, { question, events, final: cancelled ? undefined : result, when, files, cancelled });
        print(style(2, `Saved ${file}`));
      }
      return result;
    } finally {
      state.active = undefined;
    }
  }

  async function start(task) {
    const provider = byId(task.agent);
    if (!board.taskAgents[task.agent]?.canStart) {
      print(`${board.taskAgents[task.agent]?.name ?? task.agent} is not started from the room. Give it the brief in ${board.paths(boardDir).inbox} yourself.`);
      return false;
    }
    if (!provider?.command) {
      print(`${provider?.name ?? task.agent} is not installed — install with: ${provider?.install}\nThe brief is saved; start it later with /start ${task.id}.`);
      return false;
    }
    if (task.status === 'working') throw new Error(`${task.id} is already working.`);
    board.assertSafeWorkFolder(task.folder, { workRoot, forbidden });
    const yes = await confirm(`Start ${provider.name} on ${task.id} now?\n  Folder: ${task.folder}\n  Branch: ${task.branch}\n  It works on its own in that folder and uses ${provider.name}'s plan limits.`);
    if (!yes) { print(`Not started. Start it later with /start ${task.id}.`); return false; }
    const how = workers.prepareFolder(task, { mainRepo, workRoot, forbidden, runGit });
    const { pid, logFile } = workers.startTask(task, provider, {
      boardDir, spawnFn: options.spawnFn,
      onExit(code) {
        try {
          board.updateTask(boardDir, task.id, { exitCode: code });
          board.refreshTasks(boardDir, { alive: () => false });
          const after = board.findTask(boardDir, task.id);
          print(`\n${task.id} (${provider.name}) finished: ${after.status}${after.note ? ` — ${after.note}` : ''}`);
        } catch (error) { print(describeError(error)); }
      },
    });
    board.updateTask(boardDir, task.id, { status: 'working', pid, note: `started (${how}); log: logs/${task.id}.log` });
    print(`${provider.name} is working on ${task.id} in ${task.folder}.\nLog: ${logFile}\nWhen it finishes the board moves it to "review"; then type /review ${task.id}.`);
    return true;
  }

  async function handle(input) {
    const line = String(input ?? '').trim();
    const [command, ...rest] = line.split(/\s+/u);
    const argument = unquote(line.slice(command.length).trim());
    switch (command.toLowerCase()) {
      case '': return;
      case '/quit': case '/exit': return 'quit';
      case '/help': print(help); return;
      case '/status': {
        await checkSignIns();
        print(agentLines().join('\n'));
        print(`DeepSeek model  ${plain(byId('deepseek')?.args.at(-1))}\nShared files    ${[...state.files.keys()].map(plain).join(', ') || 'none'}\nBoard           ${boardDir}`);
        const status = readStatus(repoRoot);
        print(status ? `\n${style(2, '── docs/STATUS.md (first lines) ──')}\n${status}\n` : '\n(docs/STATUS.md not found)');
        return;
      }
      case '/agents': {
        const requested = rest.map(board.normalizeAgent);
        if (requested[0] === 'all' && requested.length === 1) state.enabled = new Set(ids.filter(id => byId(id)?.command));
        else if (requested.length && requested.every(id => ids.includes(id))) state.enabled = new Set(requested);
        else throw new Error('Use /agents all or a list of codex, claude, deepseek, agy.');
        for (const id of state.enabled) if (!byId(id)?.command) print(`${byId(id).name} is not installed — install with: ${byId(id).install}`);
        print(`Enabled  ${ids.filter(id => state.enabled.has(id)).join(', ') || 'none'}`);
        return;
      }
      case '/dir': {
        if (!argument) throw new Error('Supply a folder after /dir.');
        const folder = realpathSync(resolve(state.project, argument));
        if (!statSync(folder).isDirectory()) throw new Error('Choose a folder.');
        state.project = folder;
        state.files.clear();
        state.previous = undefined;
        print(`Project  ${plain(folder)}\nShared context cleared.`);
        return;
      }
      case '/file': {
        const { name, text } = discussion.readContext(state.project, argument, state.files);
        state.files.set(name, text);
        print(`Attached ${plain(name)} for the next discussion. /clear removes shared context.`);
        return;
      }
      case '/clear': state.files.clear(); state.previous = undefined; print('Shared context cleared.'); return;
      case '/login':
        if (!options.login) throw new Error('Run /login in an interactive terminal.');
        await options.login(argument.toLowerCase());
        ask.forget?.(argument.toLowerCase());
        for (const p of providers) if (p.id === argument.toLowerCase()) delete p.signedIn;
        await checkSignIns();
        print(agentLines().join('\n'));
        return;
      case '/model': {
        if (!/^[\w.-]+\/[\w./#-]+$/u.test(argument)) throw new Error('Use /model <provider/model> for DeepSeek.');
        const deepseek = byId('deepseek');
        deepseek.args[deepseek.args.length - 1] = argument;
        print(`DeepSeek model  ${argument}`);
        return;
      }
      case '/task': {
        const [agent, ...words] = rest;
        const description = unquote(line.slice(command.length).trim().slice((agent ?? '').length).trim());
        if (!agent || !words.length) throw new Error('Use /task <codex|deepseek|agy|claude> <what to do>.');
        const { task, inbox } = board.createTask({ boardDir, agent, description, workRoot, forbidden, base, now: options.now?.() });
        print(`${task.id} queued for ${board.taskAgents[task.agent].name}.\n  Brief:  ${inbox}\n  Folder: ${task.folder}\n  Branch: ${task.branch}\n  Board:  ${board.paths(boardDir).board}`);
        await start(task);
        return;
      }
      case '/start': await start(board.findTask(boardDir, argument)); return;
      case '/board': {
        board.refreshTasks(boardDir);
        const file = board.paths(boardDir).board;
        if (!existsSync(file)) board.saveTasks(boardDir, []);
        print(readFileSync(file, 'utf8'));
        return;
      }
      case '/done': {
        const task = board.updateTask(boardDir, argument, { status: 'done', note: 'done' });
        print(`${task.id} marked done.`);
        return;
      }
      case '/review': {
        const claude = byId('claude');
        print(`${style(2, 'Review')} · Claude reading ${argument} …`);
        const controller = new AbortController();
        state.active = controller;
        try {
          const { answer, file } = await workers.reviewTask(argument, { boardDir, mainRepo, status: excerpt(readStatus(repoRoot, 40), 1500), claude, ask, runGit, cwd: runtime, signal: controller.signal });
          print(`\n${answer}\n\n${style(2, `Saved ${file}`)}`);
        } finally { state.active = undefined; }
        return;
      }
      case '/idea':
        await idea.postIdea(argument, { confirm, gh: options.gh ?? idea.createGh({ cwd: repoRoot }), print });
        return;
      default:
        if (line.startsWith('/')) throw new Error('Unknown command. Type /help.');
        await discuss(line);
    }
  }

  return { handle, state, providers, agentLines, checkSignIns, boardDir, forbidden, workRoot, mainRepo, cancel: () => state.active?.abort() };
}

async function main() {
  const repoRoot = realpathSync(resolve(__dirname, '..', '..'));
  if (process.argv.includes('--help')) return console.log(`Ultron Agent Room\nUsage: npm run agents:room\n\n${help}`);
  const runtime = mkdtempSync(join(tmpdir(), 'agent-room-'));
  const openCodeConfig = join(runtime, 'opencode.json');
  writeFileSync(openCodeConfig, JSON.stringify(openCodePolicy(), null, 2));
  const providers = providersModule.discover();
  const deepseek = providers.find(p => p.id === 'deepseek');
  deepseek.env = { OPENCODE_CONFIG: openCodeConfig };

  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY && process.stdout.isTTY), prompt: `${style(36, 'room')}> ` });
  const lines = rl[Symbol.asyncIterator]();
  const nextLine = async () => { const { value, done } = await lines.next(); return done ? undefined : value; };
  let room;

  async function confirm(question) {
    process.stdout.write(`${question}\nType yes to continue: `);
    const answer = await nextLine();
    return /^\s*(y|yes)\s*$/i.test(answer ?? '');
  }

  async function login(id) {
    if (!process.stdin.isTTY) throw new Error('Run /login in an interactive terminal.');
    const provider = providers.find(p => p.id === id);
    if (!provider || !['claude', 'deepseek'].includes(id)) throw new Error('Use /login claude or /login deepseek.');
    if (!provider.command) throw new Error(`${provider.name} is not installed — install with: ${provider.install}`);
    const args = id === 'claude' ? ['auth', 'login'] : ['auth', 'login', 'deepseek'];
    rl.pause();
    process.stdin.setRawMode?.(false);
    try {
      const child = spawn(provider.command, [...(provider.prefix ?? []), ...args], { cwd: runtime, stdio: 'inherit' });
      const exit = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
      if (exit !== 0) console.log('Sign-in did not finish.');
      else if (id === 'deepseek') console.log('Use /model deepseek/deepseek-flash for the direct DeepSeek provider.');
    } finally {
      if (!rl.closed) { process.stdin.setRawMode?.(true); rl.resume(); }
    }
  }

  room = createRoom({ repoRoot, providers, runtime, confirm, login });
  rl.on('SIGINT', () => {
    if (room.state.active) { console.log('\nCancelling…'); room.cancel(); }
    else rl.close();
  });

  await room.checkSignIns();
  console.log(`\n${style('1;36', 'ULTRON AGENT ROOM')}\nRepo     ${repoRoot}\nBoard    ${room.boardDir}\n\n${room.agentLines().join('\n')}\n
Ask a question and the ready agents draft, review each other, then give one joint answer
(text only, about 9 AI calls with four agents). /task hands work to one agent in its own folder.
Your questions, shared files and peer answers go to the enabled AI services. Type /help.\n`);
  try {
    for (;;) {
      if (!rl.closed) rl.prompt();
      const input = await nextLine();
      if (input === undefined) break;
      try {
        if (await room.handle(input) === 'quit') break;
      } catch (error) { console.log(describeError(error)); }
    }
  } finally {
    room.cancel();
    rl.close();
    rmSync(runtime, { recursive: true, force: true });
  }
}

if (require.main === module) main().catch(error => { console.error(describeError(error)); process.exitCode = 1; });
module.exports = { createRoom, openCodePolicy, readStatus, help };
