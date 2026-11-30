'use strict';
// Step 2: a worker that stops at its plan limit hands its half-done task to the
// next free agent, in the same folder and branch, with a handover note.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const limits = require('../limits.cjs');
const board = require('../board.cjs');
const handover = require('../handover.cjs');
const { discover } = require('../providers.cjs');
const { createRoom } = require('../room.cjs');

const now = new Date(2026, 11, 1, 10, 0);
const settle = () => new Promise(resolve => setTimeout(resolve, 50));

function setup({ answers = [], installed = ['codex', 'claude', 'deepseek', 'agy'] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'agent-room-handover-'));
  const workRoot = join(root, 'ultron');
  const repoRoot = join(workRoot, 'Ai-Assistant');
  mkdirSync(join(repoRoot, 'docs'), { recursive: true });
  const providers = discover({ env: { PATH: 'C:\\fake' }, exists: () => true }).map(p => (installed.includes(p.id) ? p : { ...p, command: undefined }));
  const out = [], spawns = [], gitCalls = [], questions = [];
  const replies = [...answers];
  const room = createRoom({
    repoRoot, mainRepo: repoRoot, workRoot, providers, runtime: root, codexUsage: null, now: () => now,
    print: text => out.push(String(text)),
    confirm: async question => { questions.push(question); return replies.shift() ?? false; },
    ask: async () => 'ok',
    runGit: args => {
      gitCalls.push(args);
      if (args.includes('log')) return { code: 0, out: 'a1b2c3d add startup timing helper\n', err: '' };
      if (args.includes('status')) return { code: 0, out: ' M voice/host.py\n?? tests/startup.test.ts\n', err: '' };
      if (args.includes('--stat')) return { code: 0, out: ' voice/host.py | 12 ++++++----\n', err: '' };
      return { code: 0, out: '', err: '' };
    },
    spawnFn: (command, args, opts) => {
      const child = new EventEmitter();
      child.pid = 9000 + spawns.length;
      child.stdin = { on() {}, end(input) { child.input = input; } };
      child.unref = () => {};
      spawns.push({ command, args, opts, child });
      return child;
    },
  });
  const log = (id, text) => { mkdirSync(join(room.boardDir, 'logs'), { recursive: true }); writeFileSync(join(room.boardDir, 'logs', `${id}.log`), text); };
  return { root, room, out, spawns, gitCalls, questions, log, boardDir: room.boardDir, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('a worker stopped at its limit hands the task to the next agent in the same folder, with a note', async () => {
  const t = setup({ answers: [true] });
  try {
    await t.room.handle('/task codex Add start-up timing to the voice host');
    const folder = board.loadTasks(t.boardDir)[0].folder;
    t.log('T-001', 'editing voice/host.py\nERROR: You\'ve hit your usage limit. Try again in 3 hours.\n');
    t.spawns[0].child.emit('exit', 1);
    await settle();

    // Codex rests; Antigravity (first backup for Codex) carries on, no extra question.
    assert.equal(new Date(limits.load(t.boardDir).codex.until) - now, 3 * 3_600_000);
    assert.equal(t.spawns.length, 2);
    assert.equal(t.spawns[1].opts.cwd, folder, 'same folder');
    assert.ok(t.spawns[1].args.includes('accept-edits'), 'Antigravity runs as a worker');
    const prompt = JSON.parse(t.spawns[1].child.input).message.content;
    assert.match(prompt, /^Read docs\/STATUS\.md and your inbox tasks\/board\/inbox\/agy\.md first/);
    assert.match(prompt, /YOU ARE TAKING OVER this task from another agent that hit its plan limit/);
    assert.match(prompt, /a1b2c3d add startup timing helper/);
    assert.match(prompt, /M voice\/host\.py/);
    assert.match(prompt, /Try again in 3 hours/);
    assert.equal(t.questions.length, 1, 'the owner approved the task once; the handover does not ask again');

    const task = board.loadTasks(t.boardDir)[0];
    assert.equal(task.agent, 'agy');
    assert.equal(task.status, 'working');
    assert.equal(task.handovers, 1);
    assert.equal(task.history[0].agent, 'codex');
    assert.match(task.note, /handed over from Codex/);
    const note = readFileSync(join(t.boardDir, 'handovers', 'T-001-1.md'), 'utf8');
    for (const part of ['# Handover 1 for T-001', 'From: Codex — stopped: plan limit', 'To: Antigravity', '## Already committed on this branch', '## Changed but not committed yet', 'Do not start over']) assert.ok(note.includes(part), part);
    assert.match(readFileSync(join(t.boardDir, 'inbox', 'agy.md'), 'utf8'), /## Handover 1 for T-001/);
    assert.match(t.out.join('\n'), /⇄ T-001 handed from Codex to Antigravity — same folder/);
    assert.ok(t.gitCalls.some(args => args[0] === '-C' && args[1] === folder && args.includes('status')));
  } finally { t.done(); }
});

test('an ordinary failure (no plan limit) is not handed over', async () => {
  const t = setup({ answers: [true] });
  try {
    await t.room.handle('/task codex Fix a thing');
    t.log('T-001', 'TypeError: cannot read properties of undefined\n');
    t.spawns[0].child.emit('exit', 1);
    await settle();
    assert.equal(t.spawns.length, 1);
    assert.equal(board.loadTasks(t.boardDir)[0].agent, 'codex');
    assert.deepEqual(limits.load(t.boardDir), {});
  } finally { t.done(); }
});

test('with every helper resting the task waits, and the sweep resumes it when one is back', async () => {
  const t = setup({ answers: [true] });
  try {
    await t.room.handle('/task agy Check the README links');
    for (const agent of ['codex', 'deepseek']) limits.markResting(t.boardDir, agent, { kind: '5-hour', resetAt: new Date(now.getTime() + 3_600_000), reason: 'limit' }, now);
    t.log('T-001', 'RESOURCE_EXHAUSTED: quota exceeded, reset after 2h\n');
    t.spawns[0].child.emit('exit', 1);
    await settle();
    let task = board.loadTasks(t.boardDir)[0];
    assert.equal(task.status, 'queued');
    assert.equal(task.waiting, true);
    assert.match(task.note, /waiting: every helper is resting/);
    assert.equal(t.spawns.length, 1);

    limits.clear(t.boardDir, 'deepseek'); // DeepSeek's limit has reset
    await t.room.sweep();
    task = board.loadTasks(t.boardDir)[0];
    assert.equal(task.agent, 'deepseek');
    assert.equal(task.status, 'working');
    assert.equal(t.spawns.length, 2);
    assert.equal(t.spawns[1].args[t.spawns[1].args.indexOf('run') + 1], '--model');
  } finally { t.done(); }
});

test('the sweep also catches a worker that stopped while no room was open', async () => {
  const t = setup();
  try {
    const { task } = board.createTask({ boardDir: t.boardDir, agent: 'codex', description: 'Long job', workRoot: join(t.root, 'ultron'), forbidden: t.room.forbidden });
    board.updateTask(t.boardDir, task.id, { status: 'working', pid: 2 ** 22 + 12345 }); // a pid that is not running
    t.log(task.id, 'Claude AI usage limit reached|1796080000\n5-hour limit reached ∙ resets 3:40pm\n');
    await t.room.sweep();
    const after = board.loadTasks(t.boardDir)[0];
    assert.equal(after.agent, 'agy');
    assert.equal(after.status, 'working');
    assert.ok(limits.load(t.boardDir).codex);
    await t.room.sweep();
    assert.equal(t.spawns.length, 1, 'a second sweep does not hand it over again');
  } finally { t.done(); }
});

test('/handover asks first, can name the agent, and refuses a resting one', async () => {
  const t = setup({ answers: [false, true] });
  try {
    const { task } = board.createTask({ boardDir: t.boardDir, agent: 'codex', description: 'Half-done docs', workRoot: join(t.root, 'ultron'), forbidden: t.room.forbidden });
    await t.room.handle(`/handover ${task.id} deepseek`);
    assert.match(t.out.at(-1), /Not handed over/);
    assert.equal(t.spawns.length, 0);
    await t.room.handle(`/handover ${task.id} deepseek`);
    assert.equal(board.loadTasks(t.boardDir)[0].agent, 'deepseek');
    assert.equal(t.spawns.length, 1);
    await assert.rejects(t.room.handle(`/handover ${task.id} claude`), /Hand over to codex, agy or deepseek/);
    const u = setup({ answers: [true] });
    try {
      const other = board.createTask({ boardDir: u.boardDir, agent: 'codex', description: 'x', workRoot: join(u.root, 'ultron'), forbidden: u.room.forbidden }).task;
      limits.markResting(u.boardDir, 'agy', { kind: 'limit', reason: 'x' }, now);
      await assert.rejects(u.room.handle(`/handover ${other.id} agy`), /Antigravity can't take it now \(resting until/);
    } finally { u.done(); }
  } finally { t.done(); }
});

test('a task is handed over at most three times, then waits for the owner', async () => {
  const t = setup();
  try {
    const { task } = board.createTask({ boardDir: t.boardDir, agent: 'codex', description: 'Tough job', workRoot: join(t.root, 'ultron'), forbidden: t.room.forbidden });
    board.updateTask(t.boardDir, task.id, { handovers: handover.maxHandovers });
    assert.equal(await t.room.handOverTask(task.id, { reason: 'plan limit' }), false);
    assert.match(board.loadTasks(t.boardDir)[0].note, /handed over 3 times already; needs the owner/);
    assert.equal(t.spawns.length, 0);
  } finally { t.done(); }
});

test('the next agent is picked from the original agent’s backup list, skipping busy ones', () => {
  const free = set => agent => set.includes(agent);
  assert.equal(handover.pickNext({ agent: 'codex' }, { isFree: free(['agy', 'deepseek']) }), 'agy');
  assert.equal(handover.pickNext({ agent: 'codex' }, { isFree: free(['deepseek']) }), 'deepseek');
  assert.equal(handover.pickNext({ agent: 'agy', history: [{ agent: 'codex' }] }, { isFree: free(['codex', 'deepseek']) }), 'deepseek');
  assert.equal(handover.pickNext({ agent: 'deepseek', history: [{ agent: 'codex' }, { agent: 'agy' }] }, { isFree: free(['codex']) }), 'codex', 'back to the original once it has rested');
  assert.equal(handover.pickNext({ agent: 'codex' }, { isFree: free([]) }), undefined);
  assert.ok(!existsSync(join(tmpdir(), 'nothing-here')));
});
