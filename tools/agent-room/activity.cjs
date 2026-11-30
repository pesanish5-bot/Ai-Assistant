'use strict';
const { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const board = require('./board.cjs');
const { plain, excerpt } = require('./discussion.cjs');

const runDir = boardDir => join(board.paths(boardDir).logs, 'team-runs');
const wallLanes = {
  'wall-lead': { title: 'Codex · Lead', roles: ['codex-builder'], color: 81 },
  'wall-plan': { title: 'Claude · Planner', roles: ['claude-planner'], color: 211 },
  'wall-tests': { title: 'Codex · Tests', roles: ['codex-tests', 'deepseek-alternatives'], color: 85 },
  'wall-verify': { title: 'Antigravity · Verify', roles: ['agy-windows', 'agy-verifier'], color: 183 },
  'wall-review': { title: 'Claude · Review', roles: ['claude-reviewer'], color: 221 },
};

function wallSnapshot(boardDir, view, events) {
  const lane = wallLanes[view];
  const heading = process.stdout.isTTY ? '\x1b[1;38;5;' + lane.color + 'm' + lane.title + '\x1b[0m' : lane.title;
  const stages = events.filter(event => event.event === 'role' && lane.roles.includes(event.role));
  const latest = new Map(stages.map(event => [event.role + ':' + event.phase, event]));
  const lines = [heading, ''];
  for (const event of latest.values()) {
    lines.push(plain((lane.roles.length > 1 ? event.name + '\n' : '') + event.phase + ' · ' + event.status));
    const content = plain(event.answer ?? event.error ?? '');
    if (content) lines.push(excerpt(content, 2000));
    lines.push('');
  }
  if (!stages.length) lines.push('Waiting for /team in the shared feed.');
  if (view === 'wall-lead') {
    const worker = events.findLast(event => event.event === 'worker');
    if (/^T-\d+$/.test(worker?.taskId ?? '')) {
      const log = readTail(join(board.paths(boardDir).logs, worker.taskId + '.log'), 2000);
      if (log) lines.push(worker.taskId + ' · worker log', log);
    }
  }
  return lines.join('\n');
}

function startRun(boardDir, task) {
  const folder = runDir(boardDir);
  mkdirSync(folder, { recursive: true });
  const file = join(folder, Date.now() + '-' + randomUUID() + '.jsonl');
  const append = (event, detail) => appendFileSync(file, JSON.stringify({ event, ...detail }) + '\n', 'utf8');
  append('start', { task: excerpt(plain(task), 280) });
  return { file, append };
}

function latestEvents(boardDir) {
  const folder = runDir(boardDir);
  if (!existsSync(folder)) return [];
  const latest = readdirSync(folder).filter(name => /^\d{13}-[\da-f-]{36}\.jsonl$/.test(name)).sort().at(-1);
  if (!latest) return [];
  return readFileSync(join(folder, latest), 'utf8').trim().split('\n').flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

function readTail(file, limit = 6000) {
  let fd;
  try { fd = openSync(file, 'r'); } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
  try {
    const { size } = fstatSync(fd);
    const data = Buffer.alloc(Math.min(size, limit));
    const bytes = readSync(fd, data, 0, data.length, size - data.length);
    return plain(data.subarray(0, bytes).toString('utf8'));
  } finally { closeSync(fd); }
}

function snapshot(boardDir, view) {
  if (view === 'board') {
    const tasks = board.loadTasks(boardDir);
    return 'ULTRON TASK BOARD\n\n' + (tasks.slice(-15).map(task =>
      plain(task.id + '  ' + task.status.padEnd(8) + '  ' + task.agent + '  ' + task.task.split(/\r?\n/, 1)[0]).slice(0, 110)
    ).join('\n') || 'No tasks yet.');
  }
  const events = latestEvents(boardDir);
  if (Object.hasOwn(wallLanes, view)) return wallSnapshot(boardDir, view, events);
  if (view === 'worker') {
    const started = events.findLast(event => event.event === 'worker');
    if (!/^T-\d+$/.test(started?.taskId ?? '')) return 'ULTRON BUILDER LOG\n\nWaiting for an approved /team --work task.';
    const file = join(board.paths(boardDir).logs, started.taskId + '.log');
    return 'ULTRON BUILDER LOG  ' + started.taskId + '\n\n' + (readTail(file) || 'Waiting for worker output.');
  }
  if (!events.length) return 'ULTRON TEAM ACTIVITY\n\nWaiting for a /team request.';
  const title = plain(events.find(event => event.event === 'start')?.task);
  const roles = events.filter(event => event.event === 'role' && (view === 'all' || view === event.role));
  const lines = roles.map(event => {
    const label = plain(event.phase + ' · ' + event.name + ' · ' + event.status);
    const detail = plain(event.answer ?? event.error).trim();
    if (!detail) return label;
    return label + '\n  ' + (view === 'all' ? excerpt(detail.split('\n', 1)[0], 125) : detail);
  });
  const finish = events.findLast(event => event.event === 'finish');
  return ['ULTRON TEAM ACTIVITY' + (view === 'all' ? '' : '  ' + view), title, '', ...lines,
    finish ? '\n' + plain(finish.status) : ''].join('\n');
}

async function watch(boardDir, view) {
  let previous;
  function refresh() {
    let next;
    try { next = snapshot(boardDir, view); } catch (error) {
      if (error instanceof SyntaxError) return;
      next = 'Could not read activity: ' + plain(error.message);
    }
    if (next === previous) return;
    previous = next;
    if (process.stdout.isTTY) process.stdout.write('\x1b[2J\x1b[H');
    console.log(next);
  }
  refresh();
  if (!process.stdout.isTTY) return;
  await new Promise(resolve => {
    const timer = setInterval(refresh, 750);
    process.once('SIGINT', () => { clearInterval(timer); resolve(); });
  });
}

module.exports = { startRun, latestEvents, snapshot, watch, wallLanes };
