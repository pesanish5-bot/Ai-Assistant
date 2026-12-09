'use strict';
// Work mode: task briefs (inbox), the board, reports, and safe work folders.
const { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, copyFileSync } = require('node:fs');
const { join, resolve, sep } = require('node:path');
const { spawnSync } = require('node:child_process');
const { slugify, plain } = require('./discussion.cjs');

const statuses = ['queued', 'working', 'review', 'done'];
const taskAgents = {
  codex: { name: 'Codex', canStart: true },
  deepseek: { name: 'DeepSeek', canStart: true },
  agy: { name: 'Antigravity', canStart: true },
  claude: { name: 'Claude', canStart: false },
};
const agentAliases = { antigravity: 'agy', opencode: 'deepseek' };

function normalizeAgent(id) {
  const lower = String(id ?? '').toLowerCase();
  return agentAliases[lower] ?? lower;
}

function paths(boardDir) {
  return {
    dir: boardDir,
    data: join(boardDir, 'tasks.json'),
    board: join(boardDir, 'board.md'),
    inbox: join(boardDir, 'inbox'),
    reports: join(boardDir, 'reports'),
    logs: join(boardDir, 'logs'),
    discussions: join(boardDir, 'discussions'),
  };
}

function loadTasks(boardDir) {
  const file = paths(boardDir).data;
  if (!existsSync(file)) return [];
  const data = JSON.parse(readFileSync(file, 'utf8'));
  return Array.isArray(data.tasks) ? data.tasks : [];
}

function cell(text) {
  return plain(text).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
}

function localTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso ?? '');
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function renderBoard(tasks) {
  const rows = tasks.map(t => `| ${cell(t.id)} | ${cell(taskAgents[t.agent]?.name ?? t.agent)} | ${cell(t.task.length > 70 ? `${t.task.slice(0, 69)}…` : t.task)} | \`${cell(t.folder)}\` · \`${cell(t.branch)}\` | ${cell(t.status)} | ${cell(localTime(t.updated))} | ${cell(t.note ?? '')} |`);
  return [
    '# Agent Room board',
    '',
    'Written by `tools/agent-room` (`npm run agents:room`). Change it with `/task`, `/start`, `/review` and `/done`, not by hand.',
    'Status: queued → working → review → done.',
    '',
    '| ID | Agent | Task | Folder · branch | Status | Updated | Note |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...(rows.length ? rows : ['| – | – | No tasks yet | – | – | – | – |']),
    '',
  ].join('\n');
}

function saveTasks(boardDir, tasks) {
  const p = paths(boardDir);
  mkdirSync(p.dir, { recursive: true });
  writeFileSync(p.data, `${JSON.stringify({ tasks }, null, 2)}\n`, 'utf8');
  writeFileSync(p.board, renderBoard(tasks), 'utf8');
}

function nextId(tasks) {
  const highest = tasks.reduce((max, t) => Math.max(max, Number(/^T-(\d+)$/.exec(t.id)?.[1] ?? 0)), 0);
  return `T-${String(highest + 1).padStart(3, '0')}`;
}

// ---- Folder safety: agents never work in the main checkout or the release copy ----

function comparable(folder) {
  const full = resolve(folder).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? full.toLowerCase() : full;
}

function isInside(child, parent) {
  const c = comparable(child), p = comparable(parent);
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep);
}

function assertSafeWorkFolder(folder, { workRoot, forbidden }) {
  if (!folder) throw new Error('No work folder.');
  if (!isInside(folder, workRoot) || comparable(folder) === comparable(workRoot)) {
    throw new Error(`Work folder ${folder} must be a folder inside ${workRoot}.`);
  }
  for (const banned of forbidden.filter(Boolean)) {
    if (isInside(folder, banned) || isInside(banned, folder)) {
      throw new Error(`Refusing to let an agent work in ${folder}: it is (or contains) ${banned}, which agents must never touch.`);
    }
  }
  return folder;
}

function planFolder({ agent, id, description, workRoot }) {
  const slug = `${id.toLowerCase().replace('-', '')}-${slugify(description, 'task').slice(0, 30).replace(/-+$/, '')}`;
  switch (agent) {
    case 'codex': return { folder: join(workRoot, `codex-${slug}`), branch: `codex/${slug}`, kind: 'worktree' };
    case 'agy': return { folder: join(workRoot, `agy-${slug}`), branch: `agy/${slug}`, kind: 'worktree' };
    case 'claude': return { folder: join(workRoot, `claude-${slug}`), branch: `claude/${slug}`, kind: 'worktree' };
    case 'deepseek': return { folder: join(workRoot, 'Bakshi-DeepSeek'), branch: `deepseek/${id.toLowerCase()}`, kind: 'clone' };
    default: throw new Error(`Unknown agent ${agent}. Use codex, deepseek, agy or claude.`);
  }
}

// The short rules every work prompt starts with (token saving, item 8).
function workPreamble() {
  return 'Read docs/STATUS.md and AGENTS.md in your assigned checkout. Use the task brief below; do not look for the room inbox inside this checkout. '
    + 'Start from the team memory below instead of re-exploring; do not read the whole repo; open only the files this task needs. '
    + 'Report only what you actually did and checked, with real pass/fail counts; never claim something works without checking it, and never invent files, functions or numbers.';
}

function renderBrief(task, base) {
  return [
    `## ${task.id} — ${task.task.split(/\r?\n/)[0].slice(0, 80)}`,
    '',
    `- Agent: ${taskAgents[task.agent]?.name ?? task.agent}`,
    `- Work folder: ${task.folder} (only here)`,
    `- Branch: ${task.branch} (prepared by the room from ${base})`,
    `- Created: ${task.created}`,
    '',
    '### Task',
    '',
    task.task,
    '',
    '### When you finish',
    '',
    `1. Run the checks your change needs (see AGENTS.md); report pass/fail counts, not logs.`,
    `2. Write your report to tasks/board/reports/${task.id}.md in your work folder: what changed (files), checks and results, what you were unsure about, and a "## Notes for next time" section: up to 5 short facts you checked about the code that would save the next agent time (where things live, how to run something, gotchas).`,
    '3. Commit the code on your branch with a Co-Authored-By line for your agent. Keep the report in the local board folder. A report-only task has nothing to commit; that is fine. If git refuses (for example "Permission denied" on index.lock), leave the changes in place and say so in the report: the room commits them on your branch.',
    '4. Write the report and commit messages in plain English (the owner reads them), whatever language the task text or the code comments use.',
    '',
    '### Rules',
    '',
    '- Never push, tag, merge, rebase, stash or reset; never switch branches outside your folder.',
    '- Never work in D:\\bakshi\\Ai-Assistant or D:\\bakshi\\Bakshi-Release; never touch D:\\bakshi\\data.',
    '- No installs or downloads. Never read .env.local, keys or tokens.',
    '- Never weaken approvals, core/localHttp.ts auth, safeguards or tests.',
    '',
  ].join('\n');
}

function workPrompt(task, base) {
  return `${workPreamble()}\n\n${renderBrief(task, base)}`;
}

function createTask({ boardDir, agent, description, workRoot, forbidden, base = 'production-pass', now = new Date() }) {
  agent = normalizeAgent(agent);
  if (!taskAgents[agent]) throw new Error('Use /task codex|deepseek|agy|claude <description>.');
  const text = String(description ?? '').trim();
  if (!text) throw new Error('Describe the task after the agent name.');
  if (text.length > 4000) throw new Error('Keep the task description under 4,000 characters.');
  const tasks = loadTasks(boardDir);
  const id = nextId(tasks);
  const plan = planFolder({ agent, id, description: text, workRoot });
  assertSafeWorkFolder(plan.folder, { workRoot, forbidden });
  const when = now.toISOString();
  const task = { id, agent, task: text, folder: plan.folder, branch: plan.branch, kind: plan.kind, base, status: 'queued', created: when, updated: when, note: '' };
  const p = paths(boardDir);
  mkdirSync(p.inbox, { recursive: true });
  const inbox = join(p.inbox, `${agent}.md`);
  if (!existsSync(inbox)) writeFileSync(inbox, `# Inbox — ${taskAgents[agent].name}\n\n${workPreamble()}\nNewest brief is at the bottom. Do only the task id you were given.\n\n`, 'utf8');
  appendFileSync(inbox, `${renderBrief(task, base)}\n`, 'utf8');
  saveTasks(boardDir, [...tasks, task]);
  return { task, inbox };
}

function updateTask(boardDir, id, changes, now = new Date()) {
  const tasks = loadTasks(boardDir);
  const task = tasks.find(t => t.id.toLowerCase() === String(id).toLowerCase());
  if (!task) throw new Error(`No task ${id}. Type /board to see the tasks.`);
  if (changes.status && !statuses.includes(changes.status)) throw new Error(`Status must be one of ${statuses.join(', ')}.`);
  Object.assign(task, changes, { updated: now.toISOString() });
  saveTasks(boardDir, tasks);
  return task;
}

function findTask(boardDir, id) {
  const task = loadTasks(boardDir).find(t => t.id.toLowerCase() === String(id ?? '').trim().toLowerCase());
  if (!task) throw new Error(`No task ${id || '(missing id)'}. Type /board to see the tasks.`);
  return task;
}

function reportFiles(boardDir, task) {
  return { board: join(paths(boardDir).reports, `${task.id}.md`), worker: join(task.folder, 'tasks', 'board', 'reports', `${task.id}.md`) };
}

// Copies the agent's report from its folder to the board; returns the board copy or undefined.
function collectReport(boardDir, task) {
  const files = reportFiles(boardDir, task);
  if (existsSync(files.worker)) {
    mkdirSync(paths(boardDir).reports, { recursive: true });
    copyFileSync(files.worker, files.board);
  }
  return existsSync(files.board) ? files.board : undefined;
}

function isAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

function git(args, { cwd } = {}) {
  const result = spawnSync('git', ['-c', 'safe.directory=*', ...args], { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 20_000_000 });
  return { code: result.status ?? 1, out: result.stdout ?? '', err: (result.stderr ?? '') + (result.error?.message ?? '') };
}

// A worker in a git worktree can't always commit: its sandbox may write only inside its folder,
// while the worktree's index lives in the main repo's .git (seen on NTFS, T-043). When it finished
// with a report, the room commits what it left on the task's own branch; review and the auto-merge
// checks still decide what lands. Returns undefined (nothing to do), { committed } or { error }.
function commitLeftovers(task, runGit = git) {
  if (task.kind !== 'worktree' || !task.branch || !existsSync(task.folder)) return undefined;
  const inFolder = (...args) => runGit(['-C', task.folder, ...args]);
  const status = inFolder('status', '--porcelain');
  if (status.code !== 0 || !status.out.trim()) return undefined;
  const branch = inFolder('branch', '--show-current');
  if (branch.code !== 0 || branch.out.trim() !== task.branch) return { error: `its folder is not on ${task.branch}` };
  if (inFolder('add', '-A').code !== 0) return { error: 'git add failed' };
  const agent = taskAgents[task.agent]?.name ?? task.agent;
  const title = `${task.id}: ${String(task.task).split(/\r?\n/)[0].slice(0, 60)}`;
  const commit = inFolder('commit', '-q', '-m', title, '-m', `${agent} finished this task but left the changes uncommitted (its sandbox may not write the git index), so the Agent Room committed them.`);
  if (commit.code !== 0) return { error: plain(commit.err).trim().split(/\r?\n/).at(-1) || 'git commit failed' };
  return { committed: true };
}

// Moves finished "working" tasks on: report found → review; no report → back to queued with a note.
// With a report, changes the worker left uncommitted are committed on its branch first.
function refreshTasks(boardDir, { alive = isAlive, now = new Date(), runGit = git } = {}) {
  const tasks = loadTasks(boardDir);
  let changed = false;
  for (const task of tasks) {
    if (task.status !== 'working' || alive(task.pid)) continue;
    const report = collectReport(boardDir, task);
    const leftovers = report ? commitLeftovers(task, runGit) : undefined;
    task.status = report ? 'review' : 'queued';
    task.note = !report ? `run ended without a report${task.exitCode != null ? ` (exit ${task.exitCode})` : ''}; see logs/${task.id}.log`
      : leftovers?.error ? `report ready, but its uncommitted changes could not be committed (${leftovers.error}) — /review ${task.id}`
      : leftovers?.committed ? `report ready; the room committed the changes the worker left — /review ${task.id}`
      : `report ready — /review ${task.id}`;
    task.updated = now.toISOString();
    task.finished = now.toISOString(); // the wall shows "finished 2m ago"
    delete task.pid;
    delete task.reviewed; // new work needs a new review
    changed = true;
  }
  if (changed) saveTasks(boardDir, tasks);
  return tasks;
}

module.exports = {
  statuses, taskAgents, normalizeAgent, paths, loadTasks, saveTasks, renderBoard, nextId,
  assertSafeWorkFolder, isInside, planFolder, workPreamble, renderBrief, workPrompt,
  createTask, updateTask, findTask, reportFiles, collectReport, refreshTasks, isAlive,
  git, commitLeftovers,
};
