'use strict';
// Step 2 of plan limits: when a worker stops at its limit halfway through a
// task, write down what is done and let the next free agent carry on in the
// same folder and branch (like handing your work to a friend before you sleep).
const { existsSync, mkdirSync, appendFileSync, writeFileSync, openSync, fstatSync, readSync, closeSync } = require('node:fs');
const { join } = require('node:path');
const board = require('./board.cjs');
const { plain, excerpt } = require('./discussion.cjs');

// Who can take over a worker's task, in order (Claude reviews; it is not started as a worker).
const workerBackups = { codex: ['agy', 'deepseek'], agy: ['codex', 'deepseek'], deepseek: ['codex', 'agy'] };
const maxHandovers = 3;

function tail(path, bytes = 3000) {
  try {
    const fd = openSync(path, 'r');
    try {
      const { size } = fstatSync(fd);
      const buffer = Buffer.alloc(Math.min(size, bytes));
      readSync(fd, buffer, 0, buffer.length, size - buffer.length);
      return plain(buffer.toString('utf8')).trim();
    } finally { closeSync(fd); }
  } catch { return ''; }
}

// What the stopped agent left behind in its folder.
function gather(task, { runGit, boardDir }) {
  const base = task.base ?? 'production-pass';
  const run = args => {
    const result = runGit(['-C', task.folder, ...args]);
    return result.code === 0 ? plain(result.out).trim() : '';
  };
  return {
    commits: run(['log', '--oneline', '--no-decorate', `${base}..HEAD`]),
    status: run(['status', '--short']),
    stat: run(['diff', '--stat', 'HEAD']),
    log: tail(join(board.paths(boardDir).logs, `${task.id}.log`)),
  };
}

function block(text, empty) {
  return text ? `\`\`\`text\n${excerpt(text, 2500)}\n\`\`\`` : `_${empty}_`;
}

function renderNote(task, { from, to, reason, info, n, when }) {
  return [
    `# Handover ${n} for ${task.id}`,
    '',
    `- When: ${when.toISOString()}`,
    `- From: ${board.taskAgents[from]?.name ?? from} — stopped: ${reason}`,
    `- To: ${board.taskAgents[to]?.name ?? to}`,
    `- Folder: ${task.folder} (same folder, carry on here)`,
    `- Branch: ${task.branch}`,
    '',
    '## The task',
    '',
    task.task,
    '',
    '## Already committed on this branch',
    '',
    block(info.commits, 'No commits yet.'),
    '',
    '## Changed but not committed yet (left in the folder for you)',
    '',
    block([info.status, info.stat].filter(Boolean).join('\n\n'), 'No uncommitted changes.'),
    '',
    '## Last lines of the previous agent’s log',
    '',
    block(info.log, 'No log.'),
    '',
    '## What to do',
    '',
    '1. Look at the commits and the uncommitted changes above first; keep the good work, fix what is half-done.',
    '2. Finish the task as the brief says. Do not start over unless the earlier work is wrong.',
    `3. Run the checks, then commit on ${task.branch} and write tasks/board/reports/${task.id}.md (say that you took over, and from whom).`,
    '',
  ].join('\n');
}

// Writes the note to the board and to the new agent's inbox; returns { file, text }.
function writeNote(boardDir, task, details) {
  const dir = join(board.paths(boardDir).dir, 'handovers');
  mkdirSync(dir, { recursive: true });
  const text = renderNote(task, details);
  const file = join(dir, `${task.id}-${details.n}.md`);
  writeFileSync(file, text, 'utf8');
  const inbox = join(board.paths(boardDir).inbox, `${details.to}.md`);
  mkdirSync(board.paths(boardDir).inbox, { recursive: true });
  if (!existsSync(inbox)) writeFileSync(inbox, `# Inbox — ${board.taskAgents[details.to]?.name ?? details.to}\n\n${board.workPreamble(details.to)}\n\n`, 'utf8');
  appendFileSync(inbox, `\n${text.replace(/^# /, '## ')}\n`, 'utf8');
  return { file, text };
}

// The next agent that can carry on: installed, signed in, not resting, not over the handover limit.
function pickNext(task, { isFree }) {
  const original = task.history?.[0]?.agent ?? task.agent;
  const order = [...(workerBackups[original] ?? []), original].filter(agent => agent !== task.agent);
  return order.find(agent => isFree(agent));
}

module.exports = { workerBackups, maxHandovers, gather, renderNote, writeNote, pickNext };
