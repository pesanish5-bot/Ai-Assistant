'use strict';
// Plan limits: agents that hit their 5-hour/weekly limit rest, and a backup takes the job.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const limits = require('../limits.cjs');
const team = require('../team.cjs');
const board = require('../board.cjs');
const activity = require('../activity.cjs');
const { discover } = require('../providers.cjs');
const { createRoom } = require('../room.cjs');

const now = new Date(2026, 11, 1, 10, 0);
const providers = () => discover({ env: { PATH: 'C:\\fake' }, exists: () => true });
const all = new Set(['codex', 'claude', 'deepseek', 'agy']);
const temp = prefix => mkdtempSync(join(tmpdir(), prefix));

test('limit messages from each CLI are recognised, with their reset time', () => {
  const at = text => limits.detectLimit(text, now);
  assert.equal(at('5-hour limit reached ∙ resets 3:40pm').kind, '5-hour');
  assert.equal(at('5-hour limit reached ∙ resets 3:40pm').resetAt.getHours(), 15);
  const weekly = at("You've hit your weekly limit · resets Dec 4, 9am (Asia/Calcutta)");
  assert.equal(weekly.kind, 'weekly');
  assert.equal(weekly.resetAt.getDate(), 4);
  assert.equal(at('Claude AI usage limit reached|1796080000').resetAt.getTime(), 1796080000 * 1000);
  assert.equal(at("You've hit your usage limit. Upgrade to Pro or try again in 2 hours 13 minutes.").resetAt.getTime() - now.getTime(), (2 * 60 + 13) * 60_000);
  assert.equal(at('RESOURCE_EXHAUSTED: quota exceeded, reset after 1h20m').resetAt.getTime() - now.getTime(), 80 * 60_000);
  assert.equal(at('429 Too Many Requests').resetAt, undefined);
  for (const other of ['Sign in with /login claude.', 'CLI returned no answer (exit 1).', 'Timed out after 90s.']) assert.equal(at(other), undefined, other);
});

test('resting lasts until the reset time (or a safe guess) and can be cleared', () => {
  const dir = temp('agent-room-rest-');
  try {
    const entry = limits.markResting(dir, 'claude', limits.detectLimit('5-hour limit reached ∙ resets 3:40pm', now), now);
    assert.equal(entry.guessed, false);
    assert.ok(limits.resting(dir, 'claude', { now, codexUsage: null }));
    assert.equal(limits.resting(dir, 'claude', { now: new Date(2026, 11, 1, 15, 41), codexUsage: null }), undefined);
    const guess = limits.markResting(dir, 'agy', limits.detectLimit('429 Too Many Requests', now), now);
    assert.equal(guess.guessed, true);
    assert.equal(new Date(guess.until) - now, 30 * 60_000);
    assert.match(limits.restingText(guess, now), /resting until .*\(in 30 min\), reset time guessed/);
    limits.clear(dir, 'agy');
    assert.equal(limits.resting(dir, 'agy', { now, codexUsage: null }), undefined);
    limits.clear(dir, 'all');
    assert.deepEqual(limits.load(dir), {});
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("Codex's own 5-hour and weekly numbers are read, and 95% counts as resting", () => {
  const home = temp('agent-room-codex-');
  try {
    const day = join(home, 'sessions', '2026', '12', '01');
    mkdirSync(day, { recursive: true });
    const reset5 = Math.floor(now.getTime() / 1000) + 3600;
    const resetWeek = reset5 + 5 * 86400;
    const line = rl => `{"type":"event_msg","payload":{"type":"token_count","rate_limits":${JSON.stringify(rl)}}}`;
    writeFileSync(join(day, 'rollout-a.jsonl'), [
      line({ limit_id: 'codex', primary: { used_percent: 10, window_minutes: 300, resets_at: reset5 }, secondary: { used_percent: 20, window_minutes: 10080, resets_at: resetWeek } }),
      line({ limit_id: 'codex', primary: { used_percent: 96.5, window_minutes: 300, resets_at: reset5 }, secondary: { used_percent: 40, window_minutes: 10080, resets_at: resetWeek }, credits: { has_credits: false } }),
    ].join('\n'));
    const usage = limits.readCodexUsage({ home, now });
    assert.deepEqual(usage.windows.map(w => [w.name, w.usedPercent]), [['5-hour', 96.5], ['weekly', 40]]);
    const rest = limits.resting(temp('agent-room-x-'), 'codex', { now, codexUsage: usage });
    assert.match(rest.reason, /97% of the 5-hour limit used/);
    assert.equal(new Date(rest.until).getTime(), reset5 * 1000);
    const old = limits.readCodexUsage({ home, now: new Date(reset5 * 1000 + 1000) });
    assert.equal(old.windows[0].usedPercent, 0, 'a window that already reset counts as empty');
    assert.equal(limits.readCodexUsage({ home: join(home, 'missing') }), undefined);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('a resting agent’s roles go to the first free backup', () => {
  const restingFor = id => (id === 'claude' ? { until: new Date(now.getTime() + 3_600_000).toISOString() } : undefined);
  const roles = team.teamProfiles(providers(), all, new Set(), {}, { restingFor });
  const planner = roles.find(r => r.profileId === 'claude-planner');
  assert.equal(planner.id, 'agy');
  assert.equal(planner.model, 'gemini-4-hydrogen-medium');
  assert.match(planner.name, /Claude Planner \(Antigravity standing in\)/);
  assert.equal(planner.standIn.for, 'claude');
  assert.match(planner.standIn.reason, /^resting until/);
  const reviewer = roles.find(r => r.profileId === 'claude-reviewer');
  assert.deepEqual([reviewer.id, reviewer.model, reviewer.effort], ['codex', 'gpt-6.2-astra', 'high']);
  assert.ok(!roles.some(r => r.id === 'claude'), 'Claude gets no job while resting');
  // Everyone resting: nobody to do the job, roles drop out instead of failing.
  assert.deepEqual(team.teamProfiles(providers(), all, new Set(), {}, { restingFor: () => ({ until: 'x' }) }), []);
  for (const role of team.definitions) {
    for (const b of role.backups) assert.notEqual(b.provider, role.provider, `${role.id} backup is a different agent`);
  }
});

function setup({ failures = {}, answers = [] } = {}) {
  const root = temp('agent-room-limits-');
  const workRoot = join(root, 'bakshi');
  const repoRoot = join(workRoot, 'Ai-Assistant');
  mkdirSync(join(repoRoot, 'docs'), { recursive: true });
  writeFileSync(join(repoRoot, 'docs', 'STATUS.md'), '# Status\n');
  const out = [], asked = [], spawns = [];
  const replies = [...answers];
  const room = createRoom({
    repoRoot, mainRepo: repoRoot, workRoot, providers: providers(), runtime: root, codexUsage: null,
    now: () => now,
    print: text => out.push(String(text)),
    confirm: async () => replies.shift() ?? false,
    ask: async (provider, prompt) => {
      asked.push({ name: provider.name, id: provider.id, prompt });
      if (failures[provider.id]) throw new Error(failures[provider.id]);
      return `${provider.name} answer`;
    },
    runGit: () => ({ code: 0, out: '', err: '' }),
    spawnFn: (command, args, opts) => {
      const child = new EventEmitter();
      child.pid = 777;
      child.stdin = { on() {}, end() {} };
      child.unref = () => {};
      spawns.push({ command, args, opts, child });
      return child;
    },
  });
  return { root, room, out, asked, spawns, boardDir: room.boardDir, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('when Claude hits its limit mid-run, it rests and a backup finishes the same job', async () => {
  const t = setup({ failures: { claude: '5-hour limit reached ∙ resets 3:40pm' } });
  try {
    await t.room.handle('/team Plan the voice start-up fix');
    const feed = t.out.join('\n');
    assert.match(feed, /Claude hit its plan limit — resting until/);
    assert.match(feed, /⇄ Claude Planner handed to Claude Planner \(Antigravity standing in\) \(gemini-4-hydrogen-medium\)/);
    assert.equal(t.asked.filter(a => a.id === 'claude').length, 1, 'Claude is asked once, then left to rest');
    assert.ok(t.asked.some(a => a.name === 'Claude Reviewer (Codex standing in)'), 'the reviewer role went to Codex up front');
    assert.ok(limits.load(t.boardDir).claude);
    assert.match(feed, /Team run finished|joint|answer/i);
    const lane = activity.snapshot(t.boardDir, 'wall-plan', { width: 70 });
    assert.match(lane, /⇄ Claude hit its limit/);
    assert.match(lane, /Antigravity standing in\) took over on\s+gemini-4-hydrogen-medium/);

    t.out.length = 0;
    await t.room.handle('/limits');
    const table = t.out.join('\n');
    assert.match(table, /Claude\s+resting until 3:40/);
    assert.match(table, /Claude Planner → Antigravity standing in on gemini-4-hydrogen-medium/);
    await t.room.handle('/roles');
    assert.match(t.out.at(-1), /claude-planner.*Antigravity stands in \(gemini-4-hydrogen-medium\); Claude resting until/);
    await t.room.handle('/limits clear claude');
    assert.equal(limits.load(t.boardDir).claude, undefined);
    await assert.rejects(t.room.handle('/limits clear bob'), /Use \/limits clear/);
  } finally { t.done(); }
});

test('quick chat skips a resting agent and tries the next one', async () => {
  const t = setup({ failures: { codex: "You've hit your usage limit. Try again in 45 minutes." } });
  try {
    await t.room.handle('What is a worktree?');
    assert.deepEqual(t.asked.map(a => a.id), ['codex', 'claude']);
    assert.match(t.out.join('\n'), /Claude answer/);
    t.asked.length = 0;
    await t.room.handle('And a branch?');
    assert.deepEqual(t.asked.map(a => a.id), ['claude'], 'Codex is resting, so it is not asked');
  } finally { t.done(); }
});

test('no new Codex build or worker starts while Codex is resting', async () => {
  const t = setup({ answers: [true, true] });
  try {
    limits.markResting(t.boardDir, 'codex', { kind: 'weekly', resetAt: new Date(now.getTime() + 86_400_000), reason: 'weekly limit' }, now);
    await assert.rejects(t.room.handle('/team --work Add a doctor hint'), /Codex can't build right now \(resting until/);
    await t.room.handle('/task codex Add a doctor hint');
    assert.equal(t.spawns.length, 0);
    assert.match(t.out.join('\n'), /Codex is resting until .*T-001 stays queued/);
    assert.equal(board.loadTasks(t.boardDir)[0].status, 'queued');
  } finally { t.done(); }
});

test('a worker stopped by its plan limit marks its agent resting and notes it on the board', async () => {
  const t = setup({ answers: [true] });
  try {
    await t.room.handle('/task agy Check the README links');
    assert.equal(t.spawns.length, 1);
    writeFileSync(join(t.boardDir, 'logs', 'T-001.log'), 'working...\nError: RESOURCE_EXHAUSTED quota exceeded, reset after 2h\n');
    t.spawns[0].child.emit('exit', 1);
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.match(t.out.join('\n'), /T-001: Antigravity hit its plan limit halfway — resting until/);
    assert.match(board.loadTasks(t.boardDir)[0].history[0].reason, /^plan limit, resting until/);
    assert.equal(new Date(limits.load(t.boardDir).agy.until).getTime() - now.getTime(), 2 * 3_600_000);
    assert.equal(JSON.parse(readFileSync(join(t.boardDir, 'limits.json'), 'utf8')).agy.kind, 'limit');
  } finally { t.done(); }
});
