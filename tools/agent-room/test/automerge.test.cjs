'use strict';
// Auto-merge: finished work lands on production-pass by itself only when every check
// passes; anything risky waits for the owner with a reason. It never pushes.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const automerge = require('../automerge.cjs');
const board = require('../board.cjs');
const memory = require('../memory.cjs');
const { createRoom } = require('../room.cjs');
const { discover } = require('../providers.cjs');

test('protected files, deleted tests and big changes are held; docs need no tests', () => {
  const clean = automerge.inspectChanges({ nameStatus: 'M\tvoice/local_conversation_audio.py\nA\tvoice/tests/test_x.py', numstat: '5\t2\tvoice/local_conversation_audio.py\n20\t0\tvoice/tests/test_x.py' });
  assert.deepEqual(clean.holds, []);
  assert.equal(clean.lines, 27);
  for (const [path, why] of [['core/localHttp.ts', /auth/], ['core/approvals.ts', /security or approvals/], ['.env.local', /keys/], ['package.json', /dependencies/],
    ['.github/workflows/ci.yml', /CI/], ['tools/agent-room/room.cjs', /Agent Room/], ['AGENTS.md', /agent rules/]]) {
    assert.match(automerge.inspectChanges({ nameStatus: `M\t${path}`, numstat: `1\t1\t${path}` }).holds.join(), why, path);
  }
  assert.match(automerge.inspectChanges({ nameStatus: 'D\ttests/router.test.ts', numstat: '0\t40\ttests/router.test.ts' }).holds.join(), /deletes tests/);
  assert.match(automerge.inspectChanges({ nameStatus: 'M\ta.ts', numstat: '300\t200\ta.ts' }).holds.join(), /500 changed lines/);
  const many = Array.from({ length: 16 }, (_, i) => `M\tsrc/f${i}.ts`).join('\n');
  assert.match(automerge.inspectChanges({ nameStatus: many, numstat: '' }).holds.join(), /16 files/);

  assert.deepEqual(automerge.testsFor(['docs/STATUS.md', 'README.md']), []);
  assert.deepEqual(automerge.testsFor(['voice/a.py']), ['test:voice']);
  assert.deepEqual(automerge.testsFor(['student-web/lib/photo.ts', 'student-web/README.md']), ['test:student']);
  assert.deepEqual(automerge.testsFor(['scripts/start-bakshi.ps1', 'core/router.ts']), ['typecheck', 'test:node', 'test:launcher']);
  assert.equal(automerge.verdictOf('Fine.\n**VERDICT: MERGE**'), 'MERGE');
  assert.equal(automerge.verdictOf('VERDICT: FIX FIRST'), 'FIX FIRST');
  assert.equal(automerge.verdictOf('no verdict'), undefined);
  assert.equal(automerge.verdictOf('Earlier review said "VERDICT: MERGE".\nNow:\nVERDICT: FIX FIRST'), 'CONFLICTING');
  assert.equal(automerge.verdictOf('VERDICT: MERGE\n...\n**VERDICT: MERGE**'), 'MERGE');
  assert.match(automerge.inspectChanges({ nameStatus: 'R100\ttests/router.test.ts\tlib/router-notes.ts', numstat: '0\t0\tlib/router-notes.ts' }).holds.join(), /deletes tests \(tests\/router\.test\.ts\)/);
  assert.match(automerge.inspectChanges({ nameStatus: 'R100\tcore/localHttp.ts\tcore/other.ts', numstat: '0\t0\tcore/other.ts' }).holds.join(), /localHttp/);
});

// A fake git that answers the auto-merge questions; `state` changes the answers.
function fakeGit(state, calls) {
  return args => {
    calls.push(args.join(' '));
    const has = word => args.includes(word);
    if (has('status')) return { code: 0, out: state.dirty ? ' M a.py' : '', err: '' };
    if (has('rev-list')) return { code: 0, out: String(state.ahead ?? 1), err: '' };
    if (has('--name-status')) return { code: 0, out: state.nameStatus ?? 'M\tvoice/a.py', err: '' };
    if (has('--numstat')) return { code: 0, out: state.numstat ?? '3\t1\tvoice/a.py', err: '' };
    if (has('merge-base')) return { code: state.behind ? 1 : 0, out: '', err: '' };
    if (has('--abort')) return { code: 0, out: '', err: '' };
    if (has('merge') && has('--no-edit')) return { code: state.conflict ? 1 : 0, out: '', err: 'CONFLICT' };
    if (has('--show-current')) return { code: 0, out: state.mainBranch ?? 'production-pass', err: '' };
    if (has('--ff-only')) return { code: state.ffFails ? 1 : 0, out: '', err: '' };
    if (has('rev-parse')) return { code: 0, out: 'abc1234', err: '' };
    return { code: 0, out: '', err: '' };
  };
}

async function merge(state = {}, extra = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'agent-room-am-'));
  const calls = [], tests = [];
  try {
    const result = await automerge.tryMerge({ id: 'T-007', agent: 'codex', kind: 'worktree', folder, branch: 'codex/t007-x' }, {
      mainRepo: 'F:/main', runGit: fakeGit(state, calls), logDir: join(folder, 'logs'),
      review: async () => state.review ?? 'Good.\nVERDICT: MERGE',
      runTests: async (dir, script) => { tests.push(script); return { code: state.failTest === script ? 1 : 0 }; },
      linkModules: () => {},
      ...extra,
    });
    return { result, calls, tests };
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

test('a Student Mode change links both package folders, so its type check can run', async () => {
  const linked = [];
  const { result } = await merge({ nameStatus: 'M\tstudent-web/lib/preview.ts\n' }, { linkModules: (folder, main) => linked.push([folder, main]) });
  assert.equal(result.merged, true);
  assert.deepEqual(linked.map(([, main]) => main), ['F:/main', join('F:/main', 'student-web')]);
  assert.equal(linked[1][0], join(linked[0][0], 'student-web'));
});

test('a clean, reviewed, tested change is fast-forwarded into production-pass and never pushed', async () => {
  const { result, calls, tests } = await merge();
  assert.deepEqual(result, { merged: true, sha: 'abc1234', tests: ['test:voice'] });
  assert.deepEqual(tests, ['test:voice']);
  assert.ok(calls.includes('-C F:/main merge --ff-only codex/t007-x'));
  assert.ok(!calls.some(c => /\bpush\b/.test(c)), 'never pushes');
});

test('voice tests are pointed at the voice Python, because a task folder has no .env.local', async () => {
  const seen = [];
  const { result } = await merge({}, { voicePython: 'D:/bakshi/python-env/python.exe', runTests: async (dir, script, opts) => { seen.push(opts.env.BAKSHI_VOICE_PYTHON); return { code: 0 }; } });
  assert.equal(result.merged, true);
  assert.deepEqual(seen, [process.env.BAKSHI_VOICE_PYTHON || 'D:/bakshi/python-env/python.exe']);
});

test('every failed check holds the task with a reason; only owner-judgement holds can be overridden', async () => {
  const cases = [
    [{ dirty: true }, /uncommitted changes/, false],
    [{ ahead: 0 }, /no committed changes/, false],
    [{ nameStatus: 'M\tcore/localHttp.ts', numstat: '1\t1\tcore/localHttp.ts' }, /auth/, true],
    [{ review: 'VERDICT: FIX FIRST' }, /verdict is FIX FIRST/, true],
    [{ failTest: 'test:voice' }, /npm run test:voice failed/, false],
    [{ behind: true, conflict: true }, /conflicts with the latest production-pass/, false],
    [{ mainBranch: 'some-other-branch' }, /not on production-pass/, false],
    [{ ffFails: true }, /production-pass moved/, false],
  ];
  for (const [state, reason, overridable] of cases) {
    const { result } = await merge(state);
    assert.equal(result.merged, false, String(reason));
    assert.match(result.reason, reason);
    assert.equal(result.overridable, overridable, String(reason));
  }
  const conflict = await merge({ behind: true, conflict: true });
  assert.ok(conflict.calls.some(c => c.endsWith('merge --abort')), 'a conflicting update is undone');
  const behind = await merge({ behind: true });
  assert.ok(behind.calls.some(c => c.endsWith('merge --no-edit production-pass')), 'brought up to date in the task folder');
  assert.equal(behind.result.merged, true);
  const reviewFirst = await merge({ review: 'VERDICT: REJECT' });
  assert.deepEqual(reviewFirst.tests, [], 'no test time spent on rejected work');
  const forced = await merge({ nameStatus: 'M\tcore/localHttp.ts', numstat: '1\t1\tcore/localHttp.ts' }, { force: true });
  assert.equal(forced.result.merged, true);
  assert.deepEqual(forced.tests, ['typecheck', 'test:node'], 'an override still runs the tests');
  assert.match((await merge({}, {})).result.sha, /abc1234/);
  const clone = await automerge.tryMerge({ id: 'T-8', agent: 'deepseek', kind: 'clone', folder: 'x', branch: 'b' }, { mainRepo: 'm', runGit: () => ({ code: 0, out: '' }) });
  assert.match(clone.reason, /own clone/);
});

function room({ answers = [], review = 'VERDICT: MERGE', testCode = 0 } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'agent-room-amroom-'));
  const workRoot = join(root, 'bakshi');
  const repoRoot = join(workRoot, 'Ai-Assistant');
  mkdirSync(join(repoRoot, 'docs'), { recursive: true });
  writeFileSync(join(repoRoot, 'docs', 'STATUS.md'), '# Status\n');
  const out = [], spawns = [], gitCalls = [], replies = [...answers];
  const state = {};
  const git = fakeGit(state, gitCalls);
  const r = createRoom({
    repoRoot, mainRepo: repoRoot, workRoot, runtime: root, codexUsage: null,
    providers: discover({ env: { PATH: 'C:\\fake' }, exists: () => true }).filter(p => p.id !== 'local'),
    print: text => out.push(String(text)),
    confirm: async () => replies.shift() ?? false,
    ask: async () => `Reviewed.\n${review}`,
    runGit: args => (args.includes('diff') && !args.includes('--name-status') && !args.includes('--numstat') ? { code: 0, out: 'diff --git a/voice/a.py b/voice/a.py\n+x', err: '' } : git(args)),
    runTests: async () => ({ code: testCode }),
    linkModules: () => {},
    spawnFn: () => {
      const child = new EventEmitter();
      child.pid = 4242;
      child.stdin = { on() {}, end(input) { child.input = input; } };
      child.unref = () => {};
      spawns.push(child);
      return child;
    },
    now: () => new Date(2026, 11, 1, 10, 0),
  });
  const boardDir = join(repoRoot, 'tasks', 'board');
  const finishWorker = async (task, report) => {
    mkdirSync(task.folder, { recursive: true });
    mkdirSync(board.paths(boardDir).reports, { recursive: true });
    writeFileSync(board.reportFiles(boardDir, task).board, report);
    spawns.at(-1).emit('exit', 0);
    for (let i = 0; i < 50 && !['done', 'held'].includes(board.findTask(boardDir, task.id).autoState === 'merged' ? 'done' : board.findTask(boardDir, task.id).autoState); i++) await new Promise(res => setTimeout(res, 5));
  };
  return { room: r, out, gitCalls, boardDir, finishWorker, spawns, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('in the room: a finished /task merges itself, is marked done and teaches the memory', async () => {
  const t = room({ answers: [true] });
  try {
    await t.room.handle('/task codex Cap Kokoro threads at 4');
    const task = board.loadTasks(t.boardDir)[0];
    assert.equal(task.auto, true);
    await t.finishWorker(task, '## Notes for next time\n- Kokoro thread default lives in default_tts_threads()\n');
    const after = board.findTask(t.boardDir, task.id);
    assert.equal(after.status, 'done');
    assert.match(after.note, /auto-merged into production-pass \(abc1234\); not pushed/);
    assert.match(t.out.join('\n'), /✓ T-001 merged into production-pass \(abc1234\) after test:voice passed\. Not pushed\. Team memory learned 1 fact/);
    assert.equal(memory.load(t.boardDir)[0].text, 'Kokoro thread default lives in default_tts_threads()');
    assert.ok(!t.gitCalls.some(c => /\bpush\b/.test(c)));
  } finally { t.done(); }
});

test('in the room: a held task waits with its reason; /merge can override after asking; /automerge off stops it', async () => {
  const t = room({ answers: [true, true], review: 'VERDICT: FIX FIRST' });
  try {
    await t.room.handle('/task codex Tidy the router');
    const task = board.loadTasks(t.boardDir)[0];
    await t.finishWorker(task, 'report');
    let after = board.findTask(t.boardDir, task.id);
    assert.equal(after.status, 'review');
    assert.match(after.note, /waiting for you: Claude's verdict is FIX FIRST/);
    assert.match(t.out.join('\n'), /⏸ T-001 waits for you/);
    await t.room.handle('/merge T-001'); // held again, owner says yes to the override
    after = board.findTask(t.boardDir, task.id);
    assert.equal(after.status, 'done');

    await t.room.handle('/automerge off');
    assert.match(t.out.at(-1), /Auto-merge is OFF/);
    await t.room.handle('/task codex Another one');
    assert.equal(board.loadTasks(t.boardDir)[1].auto, undefined);
    await t.room.handle('/automerge');
    assert.match(t.out.at(-1), /OFF/);
  } finally { t.done(); }
});

test('failed tests can never be overridden', async () => {
  const t = room({ answers: [true, true], testCode: 1 });
  try {
    await t.room.handle('/task codex Change voice');
    const task = board.loadTasks(t.boardDir)[0];
    await t.finishWorker(task, 'report');
    // The first failure goes back to the same worker once, with the failing check.
    const back = board.findTask(t.boardDir, task.id);
    assert.equal(back.fixRounds, 1);
    assert.equal(back.status, 'working');
    assert.ok(t.out.some(line => /T-001 failed the room's check \(npm run test:voice failed/.test(line)));
    assert.equal(t.spawns.length, 2);
    assert.match(t.spawns.at(-1).input, /THE ROOM SENT THIS TASK BACK TO YOU[\s\S]*npm run test:voice failed/);
    await t.finishWorker(task, 'report');
    assert.match(board.findTask(t.boardDir, task.id).note, /waiting for you: npm run test:voice failed/, 'only one fix round');
    assert.equal(t.spawns.length, 2);
    await t.room.handle('/merge T-001');
    assert.equal(board.findTask(t.boardDir, task.id).status, 'review', 'no override offered for failing tests');
  } finally { t.done(); }
});

test('node_modules: link when the drive allows it, copy on exFAT, clean up a failed copy', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agent-room-modules-'));
  try {
    const main = join(root, 'main');
    mkdirSync(join(main, 'node_modules'), { recursive: true });
    const folder = (name) => { const dir = join(root, name); mkdirSync(dir); return dir; };

    const linked = [];
    assert.equal(await automerge.linkNodeModules(folder('a'), main, { link: (...args) => linked.push(args), copy: () => assert.fail('no copy') }), 'linked');
    assert.equal(linked.length, 1);

    const exfat = () => { throw Object.assign(new Error('EPERM: operation not permitted, symlink'), { code: 'EPERM' }); };
    const copied = [];
    const b = folder('b');
    assert.equal(await automerge.linkNodeModules(b, main, { link: exfat, copy: async (from, to) => { copied.push([from, to]); mkdirSync(to); } }), 'copied');
    assert.deepEqual(copied, [[join(main, 'node_modules'), join(b, 'node_modules')]]);
    assert.equal(await automerge.linkNodeModules(b, main, { link: () => assert.fail('already there'), copy: () => assert.fail('already there') }), 'present');

    const c = folder('c');
    await assert.rejects(automerge.linkNodeModules(c, main, { link: exfat, copy: async (from, to) => { mkdirSync(to); writeFileSync(join(to, 'half'), ''); throw new Error('robocopy exit 8'); } }), /robocopy exit 8/);
    assert.equal(require('node:fs').existsSync(join(c, 'node_modules')), false, 'a half copy is removed so the next try starts clean');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('node_modules copy: a passing robocopy error gets a second, gentler pass before it fails', async () => {
  const runs = [];
  const fake = (...codes) => async args => { runs.push(args); return codes.shift(); };
  const win = { platform: 'win32' };

  await automerge.copyFolder('F:/main/node_modules', 'F:/wt/node_modules', { ...win, run: fake(1) });
  assert.equal(runs.length, 1, 'a clean first pass is enough');
  assert.ok(runs[0].includes('/MT:32'));

  runs.length = 0;
  await automerge.copyFolder('F:/main/node_modules', 'F:/wt/node_modules', { ...win, run: fake(9, 0) });
  assert.equal(runs.length, 2, 'exit 9 (some files failed) is retried');
  assert.ok(runs[1].includes('/MT:4') && runs[1].includes('/R:3'));
  assert.deepEqual(runs[1].slice(0, 3), ['F:/main/node_modules', 'F:/wt/node_modules', '/E']);

  runs.length = 0;
  await assert.rejects(automerge.copyFolder('a', 'b', { ...win, run: fake(9, 8) }), /robocopy exit 8 \(first pass 9\)/);
  assert.equal(runs.length, 2);
});
