'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const board = require('../board.cjs');
const workers = require('../workers.cjs');
const { discover } = require('../providers.cjs');

function sandbox() {
  const root = mkdtempSync(join(tmpdir(), 'agent-room-board-'));
  const workRoot = join(root, 'ultron');
  const mainRepo = join(workRoot, 'Ai-Assistant');
  const forbidden = [mainRepo, join(workRoot, 'Ultron-Release'), join(workRoot, 'data')];
  mkdirSync(mainRepo, { recursive: true });
  return { root, workRoot, mainRepo, forbidden, boardDir: join(mainRepo, 'tasks', 'board'), done: () => rmSync(root, { recursive: true, force: true }) };
}

test('/task writes the inbox brief, tasks.json and a board.md row', () => {
  const s = sandbox();
  try {
    const { task, inbox } = board.createTask({ ...s, agent: 'codex', description: 'Add a | pipe-safe "doctor" hint', now: new Date('2026-11-30T10:00:00Z') });
    assert.equal(task.id, 'T-001');
    assert.equal(task.status, 'queued');
    assert.equal(task.folder, join(s.workRoot, 'codex-t001-add-a-pipe-safe-doctor-hint'));
    assert.equal(task.branch, 'codex/t001-add-a-pipe-safe-doctor-hint');
    const brief = readFileSync(inbox, 'utf8');
    assert.match(brief, /^# Inbox — Codex/);
    assert.match(brief, /Read docs\/STATUS\.md and your inbox tasks\/board\/inbox\/codex\.md first/);
    assert.match(brief, /## T-001/);
    assert.match(brief, /tasks\/board\/reports\/T-001\.md/);
    const md = readFileSync(join(s.boardDir, 'board.md'), 'utf8');
    assert.match(md, /\| T-001 \| Codex \| Add a \\\| pipe-safe "doctor" hint \|.*\| queued \|/);
    const second = board.createTask({ ...s, agent: 'antigravity', description: 'Check the HUD' });
    assert.equal(second.task.id, 'T-002');
    assert.equal(second.task.agent, 'agy');
    const third = board.createTask({ ...s, agent: 'deepseek', description: 'Card D-11' });
    assert.equal(third.task.folder, join(s.workRoot, 'Ultron-DeepSeek'));
    assert.equal(third.task.branch, 'deepseek/t-003');
    assert.equal(board.loadTasks(s.boardDir).length, 3);
    assert.throws(() => board.createTask({ ...s, agent: 'gemini', description: 'x' }), /Use \/task/);
    assert.throws(() => board.createTask({ ...s, agent: 'codex', description: '  ' }), /Describe/);
  } finally { s.done(); }
});

test('work folders can never be the main checkout, the release copy, inside them, or contain them', () => {
  const s = sandbox();
  const opts = { workRoot: s.workRoot, forbidden: s.forbidden };
  for (const bad of [
    s.mainRepo,
    s.mainRepo.toUpperCase(),
    `${s.mainRepo}\\`,
    join(s.mainRepo, '.claude', 'worktrees', 'x'),
    join(s.workRoot, 'Ultron-Release'),
    join(s.workRoot, 'Ultron-Release', 'sub'),
    join(s.workRoot, 'data'),
    s.workRoot,
    s.root,
    join(s.root, 'elsewhere'),
    join(s.workRoot, 'codex-x', '..', 'Ai-Assistant'),
  ]) {
    if (process.platform !== 'win32' && bad === s.mainRepo.toUpperCase()) continue;
    assert.throws(() => board.assertSafeWorkFolder(bad, opts), /Refusing|must be a folder inside/, bad);
  }
  assert.equal(board.assertSafeWorkFolder(join(s.workRoot, 'codex-ok'), opts), join(s.workRoot, 'codex-ok'));
  s.done();
});

test('no description can make /task plan a folder in the main or release checkout', () => {
  const s = sandbox();
  try {
    for (const description of ['..\\..\\Ai-Assistant', '../Ultron-Release', 'C:\\Windows', '   ../../data  ']) {
      for (const agent of ['codex', 'agy', 'claude', 'deepseek']) {
        const { task } = board.createTask({ ...s, agent, description });
        assert.ok(task.folder.startsWith(s.workRoot), task.folder);
        for (const banned of s.forbidden) assert.ok(!board.isInside(task.folder, banned), `${task.folder} inside ${banned}`);
      }
    }
    // Even if the DeepSeek clone were (wrongly) the main checkout, the task is refused.
    assert.throws(() => board.createTask({ ...s, agent: 'deepseek', description: 'x', forbidden: [...s.forbidden, join(s.workRoot, 'Ultron-DeepSeek')] }), /Refusing/);
  } finally { s.done(); }
});

test('prepareFolder makes a worktree from production-pass in the agent folder only', () => {
  const s = sandbox();
  try {
    const { task } = board.createTask({ ...s, agent: 'codex', description: 'Fix it' });
    const calls = [];
    const runGit = args => { calls.push(args); return { code: 0, out: '', err: '' }; };
    assert.equal(workers.prepareFolder(task, { ...s, runGit }), 'new worktree');
    assert.deepEqual(calls[0], ['-C', s.mainRepo, 'worktree', 'add', '-b', task.branch, task.folder, 'production-pass']);
    assert.throws(() => workers.prepareFolder({ ...task, folder: s.mainRepo }, { ...s, runGit }), /Refusing/);
    assert.throws(() => workers.prepareFolder({ ...task, folder: join(s.workRoot, 'Ultron-Release') }, { ...s, runGit }), /Refusing/);
    assert.equal(calls.length, 1);
    const ds = board.createTask({ ...s, agent: 'deepseek', description: 'Card' }).task;
    assert.throws(() => workers.prepareFolder(ds, { ...s, runGit }), /does not exist/);
  } finally { s.done(); }
});

test('worker commands run each agent in its own folder with the brief as prompt', () => {
  const providers = discover({ env: { PATH: 'C:\\fake' }, exists: () => true });
  const byId = id => providers.find(p => p.id === id);
  const task = { id: 'T-001', agent: 'codex', folder: 'F:\\ultron\\codex-t001-x', branch: 'codex/t001-x', task: 'x' };
  const codex = workers.workerCommand(task, byId('codex'), 'PROMPT');
  assert.deepEqual(codex.args.slice(-7), ['exec', '--sandbox', 'workspace-write', '--skip-git-repo-check', '-C', task.folder, '-']);
  assert.equal(codex.input, 'PROMPT');
  const ds = workers.workerCommand({ ...task, agent: 'deepseek' }, byId('deepseek'), 'PROMPT');
  assert.deepEqual(ds.args.slice(-4), ['run', '--model', 'opencode/deepseek-v4.1-flash-free', 'PROMPT']);
  const agy = workers.workerCommand({ ...task, agent: 'agy' }, byId('agy'), 'PROMPT');
  assert.ok(agy.args.includes('accept-edits'));
  assert.equal(JSON.parse(agy.input).message.content, 'PROMPT');
  assert.throws(() => workers.workerCommand({ ...task, agent: 'claude' }, byId('claude'), 'PROMPT'), /not started from the room/);
});

test('finished tasks move to review when the agent wrote its report, else back to queued', () => {
  const s = sandbox();
  try {
    const a = board.createTask({ ...s, agent: 'codex', description: 'A' }).task;
    const b = board.createTask({ ...s, agent: 'agy', description: 'B' }).task;
    board.updateTask(s.boardDir, a.id, { status: 'working', pid: 111 });
    board.updateTask(s.boardDir, b.id, { status: 'working', pid: 222, exitCode: 3 });
    mkdirSync(join(a.folder, 'tasks', 'board', 'reports'), { recursive: true });
    writeFileSync(join(a.folder, 'tasks', 'board', 'reports', `${a.id}.md`), '# Report A\nAll 5 tests pass.');
    board.refreshTasks(s.boardDir, { alive: pid => pid === 999 });
    const tasks = board.loadTasks(s.boardDir);
    assert.equal(tasks[0].status, 'review');
    assert.match(tasks[0].note, /\/review T-001/);
    assert.equal(readFileSync(join(s.boardDir, 'reports', 'T-001.md'), 'utf8'), '# Report A\nAll 5 tests pass.');
    assert.equal(tasks[1].status, 'queued');
    assert.match(tasks[1].note, /without a report \(exit 3\)/);
    assert.ok(!existsSync(join(s.boardDir, 'reports', 'T-002.md')));
    assert.throws(() => board.updateTask(s.boardDir, 'T-001', { status: 'finished' }), /Status must be/);
    assert.equal(board.updateTask(s.boardDir, 't-001', { status: 'done' }).status, 'done');
  } finally { s.done(); }
});
