'use strict';
// Team-run activity log (JSONL) and the read-only panes of the tmux wall.
const { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const board = require('./board.cjs');
const { plain, excerpt } = require('./discussion.cjs');
const profiles = require('./profiles.json');

const runDir = boardDir => join(board.paths(boardDir).logs, 'team-runs');

// Five lanes on the wall; which roles show in each comes from profiles.json ("lane").
const laneLooks = {
  'wall-lead': { title: 'Codex · Lead', color: 81 },
  'wall-plan': { title: 'Claude · Planner', color: 211 },
  'wall-tests': { title: 'Codex · Tests', color: 85 },
  'wall-verify': { title: 'Antigravity · Verify', color: 183 },
  'wall-review': { title: 'Claude · Review', color: 221 },
};
const wallLanes = Object.fromEntries(Object.entries(laneLooks).map(([id, look]) =>
  [id, { ...look, roles: profiles.filter(p => p.lane === id).map(p => p.id) }]));

// ---- Small terminal renderer: wrap to the pane width, light Markdown, colours ----

function makeStyle(color) {
  const on = (code, text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
  return { on, dim: t => on(2, t), bold: t => on(1, t), fg: (n, t) => on(`38;5;${n}`, t), color };
}

const visible = text => text.replace(/\*\*|`/g, '');

// Wraps one paragraph by words (Markdown markers don't count towards the width).
function wrapLine(text, width, indent = '') {
  const words = text.split(/ +/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (visible(candidate).length > width && line) {
      lines.push(line);
      line = indent + word;
    } else line = candidate;
    while (visible(line).length > width) { // one very long word
      lines.push(line.slice(0, width));
      line = indent + line.slice(width);
    }
  }
  lines.push(line);
  return lines;
}

// **bold** and `code` across wrapped lines; # headings; - bullets.
function renderMarkdown(text, width, s) {
  const out = [];
  for (const raw of plain(text).replace(/\r/g, '').split('\n')) {
    const heading = /^#{1,6}\s+(.*)$/.exec(raw);
    if (heading) { out.push(s.color ? s.on('1;4', visible(heading[1])) : visible(heading[1])); continue; }
    const bullet = /^(\s*)[-*]\s+(.*)$/.exec(raw);
    const numbered = /^(\s*)(\d+[.)])\s+(.*)$/.exec(raw);
    let prefix = '', body = raw, indent = '';
    if (bullet) { prefix = `${bullet[1]}• `; body = bullet[2]; indent = ' '.repeat(prefix.length); }
    else if (numbered) { prefix = `${numbered[1]}${numbered[2]} `; body = numbered[3]; indent = ' '.repeat(prefix.length); }
    const wrapped = wrapLine(prefix + body, Math.max(10, width), indent);
    out.push(...wrapped);
  }
  if (!s.color) return out.map(visible);
  let bold = false, code = false;
  return out.map(line => {
    const start = (bold ? '\x1b[1m' : '') + (code ? '\x1b[36m' : '');
    const body = line.replace(/\*\*|`/g, mark => {
      if (mark === '**') { bold = !bold; return bold ? '\x1b[1m' : '\x1b[22m'; }
      code = !code; return code ? '\x1b[36m' : '\x1b[39m';
    });
    return `${start}${body}\x1b[0m`;
  });
}

function seconds(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  return total < 60 ? `${total}s` : `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, '0')}s`;
}

const icons = { working: '◐', done: '✓', unavailable: '✗' };

// Board tasks started with /continue or /start (not /team): who works now, with a
// live timer and the last lines of its log, and what finished in the last 30 minutes.
const recentMs = 30 * 60_000;
function boardTaskLines(boardDir, { width, s, now, alive = board.isAlive }) {
  const time = value => Date.parse(value ?? '') || undefined;
  const tasks = board.loadTasks(boardDir);
  const working = tasks.filter(task => task.status === 'working');
  const finished = tasks.filter(task => task.status !== 'working' && task.finished && now - time(task.finished) < recentMs);
  if (!working.length && !finished.length) return [];
  const name = task => task.agentName ?? board.taskAgents[task.agent]?.name ?? task.agent;
  const lines = [s.bold('BOARD TASKS')];
  for (const task of working) {
    const since = time(task.started ?? task.updated);
    // Started by an earlier room (e.g. before the wall restarted): that room can't
    // move it on, so say it stopped instead of showing "working" forever.
    if (task.pid && !alive(task.pid)) {
      lines.push('', `${s.on('1;32', '■')} ${s.bold(`${task.id} · ${name(task)}`)} ${s.dim('· stopped')}`,
        ...wrapLine(`type /continue or /board to see its result`, width));
      continue;
    }
    lines.push('', `${s.on('1;33', '◐')} ${s.bold(`${task.id} · ${name(task)}`)} ${s.dim(`· working${since ? ` ${seconds(now - since)}` : ''}`)}`,
      ...wrapLine(s.dim(plain(task.task.split(/\r?\n/, 1)[0]).slice(0, 160)), width));
    const log = readTail(join(board.paths(boardDir).logs, `${task.id}.log`), 1500).trim().split('\n').filter(l => l.trim()).slice(-8);
    lines.push(...(log.length ? log.flatMap(l => wrapLine(l, width)) : [s.dim('(no output yet)')]));
  }
  for (const task of finished) {
    const ready = task.status === 'review' || task.status === 'done';
    const next = task.status === 'review' && !task.autoState && !task.reviewed ? `report ready — type /review ${task.id}` : (task.note ?? task.status);
    lines.push('', `${s.on(ready ? '1;32' : '1;31', ready ? '✓' : '✗')} ${s.bold(`${task.id} · ${name(task)}`)} ${s.dim(`· finished ${seconds(now - time(task.finished))} ago`)}`,
      ...wrapLine(plain(next), width));
  }
  lines.push(s.dim('─'.repeat(Math.max(10, width))));
  return lines;
}

function wallSnapshot(boardDir, view, events, { width = 80, color = false, now = Date.now(), alive } = {}) {
  const lane = wallLanes[view];
  const s = makeStyle(color);
  const roles = events.filter(event => event.event === 'role' && lane.roles.includes(event.role));
  const started = new Map(roles.filter(e => e.status === 'working').map(e => [`${e.role}:${e.phase}`, e.at]));
  const latest = new Map(roles.map(event => [`${event.role}:${event.phase}`, event]));
  const task = plain(events.find(event => event.event === 'start')?.task ?? '');
  const finish = events.findLast(event => event.event === 'finish');
  const lines = [s.on(`1;38;5;${lane.color}`, lane.title.toUpperCase())];

  // Who works in this lane, and on which model (from the latest run, else profiles.json).
  for (const id of lane.roles) {
    const profile = profiles.find(p => p.id === id);
    const model = roles.findLast(e => e.role === id && e.model)?.model ?? (profile.model ? `${profile.model}${profile.effort ? ` · ${profile.effort}` : ''}` : 'default model');
    lines.push(s.dim(`${profile.name} · `) + s.fg(lane.color, model) + (profile.optional ? s.dim(' (--deepseek)') : ''));
  }
  if (task) lines.push(s.dim(wrapLine(`Task: ${task}`, width)[0]));
  lines.push(s.dim('─'.repeat(Math.max(10, width))));
  const boardLines = view === 'wall-lead' ? boardTaskLines(boardDir, { width, s, now, ...(alive ? { alive } : {}) }) : [];
  lines.push(...boardLines);

  if (!roles.length && !boardLines.length) lines.push('', s.dim(task ? 'Not needed in this run, or waiting…' : 'Waiting for /team or /continue in the shared feed.'));
  // A plan limit was hit mid-run and a backup took the job over.
  const names = { codex: 'Codex', claude: 'Claude', deepseek: 'DeepSeek', agy: 'Antigravity', local: 'Local' };
  for (const h of events.filter(e => e.event === 'handoff' && lane.roles.includes(e.role))) {
    const until = new Date(h.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    lines.push('', `${s.on('1;38;5;214', '⇄')} ${s.bold(`${names[h.from] ?? h.from} hit its limit`)} ${s.dim(`(resting until ${until})`)}`,
      ...wrapLine(`   ${plain(h.toName)} took over on ${plain(h.model)}`, width, '   '));
  }
  for (const event of latest.values()) {
    const since = started.get(`${event.role}:${event.phase}`);
    const timing = event.status === 'working' && since ? `working ${seconds(now - since)}`
      : event.status !== 'working' && since && event.at ? seconds(event.at - since) : event.status;
    const icon = icons[event.status] ?? '•';
    const iconColor = event.status === 'done' ? 32 : event.status === 'working' ? 33 : 31;
    const who = lane.roles.length > 1 ? `${event.name} · ` : '';
    lines.push('', `${s.on(`1;${iconColor}`, icon)} ${s.bold(`${who}${event.phase}`)} ${s.dim(`· ${timing}`)}`);
    const content = event.answer ?? event.error ?? '';
    if (content) lines.push(...renderMarkdown(excerpt(plain(content), 3000), width, s));
  }
  if (view === 'wall-lead') {
    const worker = events.findLast(event => event.event === 'worker');
    if (/^T-\d+$/.test(worker?.taskId ?? '')) {
      const log = readTail(join(board.paths(boardDir).logs, `${worker.taskId}.log`), 2000);
      if (log) lines.push('', s.bold(`${worker.taskId} · worker log`), ...log.split('\n').flatMap(l => wrapLine(l, width)));
    }
  }
  if (finish && roles.length) lines.push('', s.dim(plain(finish.status)));
  return lines.join('\n');
}

function startRun(boardDir, task) {
  const folder = runDir(boardDir);
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${Date.now()}-${randomUUID()}.jsonl`);
  const append = (event, detail) => appendFileSync(file, `${JSON.stringify({ event, at: Date.now(), ...detail })}\n`, 'utf8');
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

function snapshot(boardDir, view, options = {}) {
  const s = makeStyle(options.color);
  if (view === 'board') {
    const tasks = board.loadTasks(boardDir);
    const colors = { queued: 33, working: 36, review: 35, done: 32 };
    return `${s.bold('ULTRON TASK BOARD')}\n\n${tasks.slice(-15).map(task =>
      `${s.bold(task.id)}  ${s.on(colors[task.status] ?? 0, task.status.padEnd(8))}  ${task.agent.padEnd(8)}  ${plain(task.task.split(/\r?\n/, 1)[0]).slice(0, Math.max(20, (options.width ?? 110) - 32))}`,
    ).join('\n') || s.dim('No tasks yet.')}`;
  }
  const events = latestEvents(boardDir);
  if (Object.hasOwn(wallLanes, view)) return wallSnapshot(boardDir, view, events, options);
  if (view === 'worker') {
    const started = events.findLast(event => event.event === 'worker');
    if (!/^T-\d+$/.test(started?.taskId ?? '')) return 'ULTRON BUILDER LOG\n\nWaiting for an approved /team --work task.';
    const file = join(board.paths(boardDir).logs, `${started.taskId}.log`);
    return `ULTRON BUILDER LOG  ${started.taskId}\n\n${readTail(file) || 'Waiting for worker output.'}`;
  }
  if (!events.length) return 'ULTRON TEAM ACTIVITY\n\nWaiting for a /team request.';
  const title = plain(events.find(event => event.event === 'start')?.task);
  const roles = events.filter(event => event.event === 'role' && (view === 'all' || view === event.role));
  const lines = roles.map(event => {
    const label = plain(`${icons[event.status] ?? '•'} ${event.phase} · ${event.name} · ${event.status}${event.model ? ` · ${event.model}` : ''}`);
    const detail = plain(event.answer ?? event.error).trim();
    if (!detail) return label;
    return `${label}\n  ${view === 'all' ? excerpt(detail.split('\n', 1)[0], 125) : detail}`;
  });
  const finish = events.findLast(event => event.event === 'finish');
  return [`ULTRON TEAM ACTIVITY${view === 'all' ? '' : `  ${view}`}`, title, '', ...lines,
    finish ? `\n${plain(finish.status)}` : ''].join('\n');
}

// Redraws in place (no full-screen clear, so no flicker), every 750 ms and on resize.
async function watch(boardDir, view) {
  let previous;
  const tty = process.stdout.isTTY;
  function refresh() {
    const options = { width: Math.max(20, (process.stdout.columns || 80) - 1), color: tty && !process.env.NO_COLOR, now: Date.now() };
    let next;
    try { next = snapshot(boardDir, view, options); } catch (error) {
      if (error instanceof SyntaxError) return;
      next = `Could not read activity: ${plain(error.message)}`;
    }
    if (next === previous) return;
    previous = next;
    if (!tty) return console.log(next);
    const rows = process.stdout.rows || 50;
    const lines = next.split('\n');
    // Keep the newest lines visible when a lane is taller than the pane.
    const shown = lines.length > rows ? [...lines.slice(0, 3), '…', ...lines.slice(lines.length - (rows - 4))] : lines;
    process.stdout.write(`\x1b[?25l\x1b[H${shown.map(line => `${line}\x1b[K`).join('\n')}\x1b[J`);
  }
  refresh();
  if (!tty) return;
  process.stdout.on('resize', () => { previous = undefined; refresh(); });
  await new Promise(resolve => {
    const timer = setInterval(refresh, 750);
    process.once('SIGINT', () => { clearInterval(timer); process.stdout.write('\x1b[?25h'); resolve(); });
  });
}

module.exports = { startRun, latestEvents, snapshot, watch, wallLanes, renderMarkdown, wrapLine };
