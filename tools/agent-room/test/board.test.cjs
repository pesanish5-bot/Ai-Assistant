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
  const workRoot = join(root, 'bakshi');
  const mainRepo = join(workRoot, 'Ai-Assistant');
  const forbidden = [mainRepo, join(workRoot, 'Bakshi-Release'), join(workRoot, 'data')];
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
    assert.match(brief, /Read docs\/STATUS\.md and AGENTS\.md/);
    assert.match(brief, /## T-001/);
    assert.match(brief, /tasks\/board\/reports\/T-001\.md/);
    const md = readFileSync(join(s.boardDir, 'board.md'), 'utf8');
    assert.match(md, /\| T-001 \| Codex \| Add a \\\| pipe-safe "doctor" hint \|.*\| queued \|/);
    const second = board.createTask({ ...s, agent: 'antigravity', description: 'Check the HUD' });
    assert.equal(second.task.id, 'T-002');
    assert.equal(second.task.agent, 'agy');
    const third = board.createTask({ ...s, agent: 'deepseek', description: 'Card D-11' });
    assert.equal(third.task.folder, join(s.workRoot, 'Bakshi-DeepSeek'));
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
    join(s.workRoot, 'Bakshi-Release'),
    join(s.workRoot, 'Bakshi-Release', 'sub'),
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
    for (const description of ['..\\..\\Ai-Assistant', '../Bakshi-Release', 'C:\\Windows', '   ../../data  ']) {
      for (const agent of ['codex', 'agy', 'claude', 'deepseek']) {
        const { task } = board.createTask({ ...s, agent, description });
        assert.ok(task.folder.startsWith(s.workRoot), task.folder);
        for (const banned of s.forbidden) assert.ok(!board.isInside(task.folder, banned), `${task.folder} inside ${banned}`);
      }
    }
    // Even if the DeepSeek clone were (wrongly) the main checkout, the task is refused.
    assert.throws(() => board.createTask({ ...s, agent: 'deepseek', description: 'x', forbidden: [...s.forbidden, join(s.workRoot, 'Bakshi-DeepSeek')] }), /Refusing/);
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
    assert.throws(() => workers.prepareFolder({ ...task, folder: join(s.workRoot, 'Bakshi-Release') }, { ...s, runGit }), /Refusing/);
    assert.equal(calls.length, 1);
    const ds = board.createTask({ ...s, agent: 'deepseek', description: 'Card' }).task;
    assert.throws(() => workers.prepareFolder(ds, { ...s, runGit }), /does not exist/);
  } finally { s.done(); }
});

test('worker commands run each agent in its own folder with the brief as prompt', () => {
  const providers = discover({ env: { PATH: 'C:\\fake' }, exists: () => true });
  const byId = id => providers.find(p => p.id === id);
  const task = { id: 'T-001', agent: 'codex', folder: 'D:\\bakshi\\codex-t001-x', branch: 'codex/t001-x', task: 'x' };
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

test('a stale DeepSeek checkout starts its assigned branch at the local production tip', () => {
  const s = sandbox();
  try {
    const { task } = board.createTask({ ...s, agent: 'deepseek', description: 'Update CI' });
    mkdirSync(task.folder);
    const commit = 'a'.repeat(40);
    const calls = [];
    const runGit = args => {
      calls.push(args);
      const cmd = args[2];
      if (cmd === 'rev-parse') return { code: 0, out: args.includes('--show-toplevel') ? task.folder : commit };
      if (cmd === 'branch') return { code: 0, out: 'deepseek/D-02' };
      if (cmd === 'show-ref') return { code: 1, out: '' };
      return { code: 0, out: '' };
    };
    assert.equal(workers.prepareFolder(task, { ...s, runGit }), 'ready clone');
    assert.deepEqual(calls.find(args => args[2] === 'fetch'),
      ['-C', task.folder, 'fetch', '--no-tags', '--no-recurse-submodules', '--', s.mainRepo, commit]);
    assert.deepEqual(calls.find(args => args[2] === 'switch'),
      ['-C', task.folder, 'switch', '-c', task.branch, commit]);
    assert.doesNotMatch(board.workPrompt(task), /read.*tasks\/board\/inbox|git switch -c/i);
  } finally { s.done(); }
});

test('reviews read a DeepSeek branch from its own clone, against the local production tip', () => {
  const s = sandbox();
  try {
    const { task } = board.createTask({ ...s, agent: 'deepseek', description: 'Update CI' });
    mkdirSync(task.folder);
    const commit = 'b'.repeat(40);
    for (const hasBase of [true, false]) {
      const calls = [];
      const runGit = args => {
        calls.push(args);
        if (args[2] === 'rev-parse') return { code: 0, out: commit };
        if (args[2] === 'cat-file') return { code: hasBase ? 0 : 1, out: '' };
        return { code: 0, out: '' };
      };
      assert.deepEqual(workers.diffSource(task, { ...s, runGit }), { repo: task.folder, range: `${commit}...${task.branch}` });
      assert.equal(calls.some(args => args[2] === 'fetch'), !hasBase);
      assert.ok(calls.every(args => !['switch', 'reset', 'checkout', 'merge'].includes(args[2])));
    }
    const failFetch = args => (args[2] === 'rev-parse' ? { code: 0, out: commit } : { code: 1, out: '' });
    assert.throws(() => workers.diffSource(task, { ...s, runGit: failFetch }), /Could not copy/);
    const codex = board.createTask({ ...s, agent: 'codex', description: 'Fix it' }).task;
    assert.deepEqual(workers.diffSource(codex, { ...s, runGit: () => assert.fail('no git for worktrees') }),
      { repo: s.mainRepo, range: `production-pass...${codex.branch}` });
  } finally { s.done(); }
});

test('a dirty checkout on the wrong branch is refused without switching or fetching', () => {
  const s = sandbox();
  try {
    const { task } = board.createTask({ ...s, agent: 'deepseek', description: 'Update CI' });
    mkdirSync(task.folder);
    const calls = [];
    const runGit = args => {
      calls.push(args);
      return { code: 0, out: args[2] === 'status' ? ' M other-work.ts' : args[2] === 'branch' ? 'deepseek/D-02' : task.folder };
    };
    assert.throws(() => workers.prepareFolder(task, { ...s, runGit }), /uncommitted changes/i);
    assert.ok(!calls.some(args => ['fetch', 'switch'].includes(args[2])));
  } finally { s.done(); }
});

test('DeepSeek preparation uses a newer local commit without changing the old branch', () => {
  const s = sandbox();
  const run = (...args) => {
    const out = workers.git(args);
    assert.equal(out.code, 0, out.err);
    return out.out.trim();
  };
  const commit = (folder, message) => run('-C', folder, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', message);
  try {
    run('-C', s.mainRepo, 'init', '-b', 'production-pass');
    commit(s.mainRepo, 'old baseline');
    const { task } = board.createTask({ ...s, agent: 'deepseek', description: 'Update CI' });
    run('clone', '--no-local', '--', s.mainRepo, task.folder);
    const old = run('-C', task.folder, 'rev-parse', 'HEAD');
    run('-C', task.folder, 'switch', '-c', 'deepseek/old');
    commit(s.mainRepo, 'new baseline');
    const tip = run('-C', s.mainRepo, 'rev-parse', 'HEAD');
    assert.notEqual(old, tip);

    assert.equal(workers.prepareFolder(task, s), 'ready clone');
    assert.equal(run('-C', task.folder, 'branch', '--show-current'), task.branch);
    assert.equal(run('-C', task.folder, 'rev-parse', 'HEAD'), tip);
    assert.equal(run('-C', task.folder, 'rev-parse', 'deepseek/old'), old);
  } finally { s.done(); }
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

test('a finished worker whose commit was blocked gets its changes committed on its own branch', () => {
  const s = sandbox();
  try {
    const make = description => {
      const { task } = board.createTask({ ...s, agent: 'codex', description });
      board.updateTask(s.boardDir, task.id, { status: 'working', pid: 111 });
      mkdirSync(task.folder, { recursive: true });
      return task;
    };
    const report = task => {
      mkdirSync(join(task.folder, 'tasks', 'board', 'reports'), { recursive: true });
      writeFileSync(join(task.folder, 'tasks', 'board', 'reports', `${task.id}.md`), '# Report');
    };
    const dirty = make('Dirty with report'); report(dirty);
    const wrong = make('On the wrong branch'); report(wrong);
    const clean = make('Clean with report'); report(clean);
    const unfinished = make('Dirty without report');
    const calls = [];
    const runGit = args => {
      calls.push(args);
      const folder = args[1];
      const task = [dirty, wrong, clean, unfinished].find(t => t.folder === folder);
      if (args[2] === 'status') return { code: 0, out: task === clean ? '' : ' M core/a.ts\n?? tests/a.test.ts\n', err: '' };
      if (args[2] === 'branch') return { code: 0, out: `${task === wrong ? 'production-pass' : task.branch}\n`, err: '' };
      return { code: 0, out: '', err: '' };
    };
    board.refreshTasks(s.boardDir, { alive: () => false, runGit });
    const tasks = board.loadTasks(s.boardDir);
    const commits = calls.filter(args => args[2] === 'commit');
    assert.equal(commits.length, 1);
    assert.equal(commits[0][1], dirty.folder);
    assert.match(commits[0][5], /^T-001: Dirty with report$/);
    assert.match(commits[0][7], /Codex finished this task but left the changes uncommitted/);
    assert.ok(calls.some(args => args[1] === dirty.folder && args[2] === 'add'));
    assert.match(tasks[0].note, /room committed the changes the worker left — \/review T-001/);
    assert.equal(tasks[1].status, 'review');
    assert.match(tasks[1].note, /could not be committed \(its folder is not on codex\/t002-/);
    assert.ok(!calls.some(args => args[1] === wrong.folder && args[2] === 'add'), 'never commits on another branch');
    assert.match(tasks[2].note, /^report ready — \/review T-003$/);
    assert.equal(tasks[3].status, 'queued');
    assert.ok(!calls.some(args => args[1] === unfinished.folder), 'half-done work without a report stays for /handover');
    // A failed commit is reported, not hidden.
    const failing = make('Commit refused'); report(failing);
    const refusing = args => args[2] === 'commit' ? { code: 128, out: '', err: "fatal: Unable to create 'index.lock': Permission denied\n" }
      : args[2] === 'branch' ? { code: 0, out: failing.branch, err: '' }
      : { code: 0, out: ' M x\n', err: '' };
    board.refreshTasks(s.boardDir, { alive: () => false, runGit: refusing });
    assert.match(board.findTask(s.boardDir, failing.id).note, /could not be committed \(fatal: Unable to create 'index\.lock': Permission denied\)/);
  } finally { s.done(); }
});
