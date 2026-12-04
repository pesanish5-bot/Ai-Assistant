'use strict';
// Each role runs on its own model; the owner can change it with /model; the wall shows it nicely.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtempSync, mkdirSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const team = require('../team.cjs');
const activity = require('../activity.cjs');
const workers = require('../workers.cjs');
const { discover } = require('../providers.cjs');
const { createRoom } = require('../room.cjs');

const providers = () => discover({ env: { PATH: 'C:\\fake' }, exists: () => true });
const all = new Set(['codex', 'claude', 'deepseek', 'agy']);

test('every role in profiles.json says which agent, lane and model it uses', () => {
  const lanes = Object.keys(activity.wallLanes);
  for (const role of team.definitions) {
    assert.ok(['claude', 'codex', 'agy', 'deepseek'].includes(role.provider), role.id);
    assert.ok(lanes.includes(role.lane), `${role.id} lane`);
    if (role.provider !== 'deepseek') assert.ok(role.model, `${role.id} has a model`);
    if (role.effort) assert.ok(team.efforts.includes(role.effort), `${role.id} effort`);
  }
  // Different jobs really get different models.
  assert.ok(new Set(team.definitions.filter(r => r.model).map(r => r.model)).size >= 5);
});

test('each CLI gets its own way of choosing model and effort', () => {
  const roles = team.teamProfiles(providers(), all, new Set(['deepseek-alternatives']));
  const byRole = id => roles.find(r => r.profileId === id);
  const planner = byRole('claude-planner');
  assert.deepEqual(planner.args.slice(0, 4), ['--model', 'sonnet', '--effort', 'medium']);
  assert.ok(planner.args.includes('--print'));
  const builder = byRole('codex-builder');
  assert.deepEqual(builder.args.slice(0, 5), ['exec', '-m', 'gpt-6.2-astra', '-c', 'model_reasoning_effort="high"']);
  assert.equal(builder.args.at(-1), '-');
  assert.deepEqual(byRole('agy-verifier').args.slice(0, 2), ['--model', 'gemini-4-hydrogen-high']);
  assert.equal(byRole('deepseek-alternatives').args.at(-1), 'opencode/deepseek-v4.1-flash-free');
  assert.equal(team.modelLabel(builder), 'gpt-6.2-astra · high');
  assert.equal(team.modelLabel(byRole('deepseek-alternatives')), 'opencode/deepseek-v4.1-flash-free');
  const worker = workers.workerCommand({ agent: 'codex', folder: 'F:\\ultron\\codex-x' }, builder, 'P');
  const at = worker.args.indexOf('exec');
  assert.deepEqual(worker.args.slice(at, at + 6), ['exec', '-m', 'gpt-6.2-astra', '-c', 'model_reasoning_effort="high"', '--sandbox']);
});

test('/model changes one role, is saved, shows in /roles, and can be reset', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agent-room-models-'));
  try {
    const repoRoot = join(root, 'bakshi', 'Ai-Assistant');
    mkdirSync(repoRoot, { recursive: true });
    const out = [];
    const room = createRoom({ repoRoot, mainRepo: repoRoot, workRoot: join(root, 'bakshi'), providers: providers(), codexUsage: null, ask: async () => 'x', print: t => out.push(String(t)) });
    await room.handle('/roles');
    assert.match(out.join('\n'), /claude-reviewer\s+opus · high\s+ready/);
    await room.handle('/model claude-reviewer sonnet low');
    assert.match(out.at(-1), /Claude Reviewer now uses sonnet · low/);
    const saved = JSON.parse(readFileSync(join(room.boardDir, 'models.json'), 'utf8'));
    assert.deepEqual(saved, { 'claude-reviewer': { model: 'sonnet', effort: 'low' } });
    const reviewer = team.teamProfiles(room.providers, all, new Set(), team.loadModelChoices(room.boardDir)).find(r => r.profileId === 'claude-reviewer');
    assert.deepEqual(reviewer.args.slice(0, 4), ['--model', 'sonnet', '--effort', 'low']);
    out.length = 0;
    await room.handle('/roles');
    assert.match(out.join('\n'), /claude-reviewer\s+sonnet · low \*/);
    await room.handle('/model claude-reviewer default');
    assert.match(out.at(-1), /back on its default model: opus · high/);
    assert.deepEqual(team.loadModelChoices(room.boardDir), {});
    await assert.rejects(room.handle('/model nobody opus'), /No role nobody/);
    await assert.rejects(room.handle('/model claude-planner "opus; rm"'), /Model names use/);
    await assert.rejects(room.handle('/model agy-verifier gemini-4-hydrogen-low high'), /no separate effort/);
    await room.handle('/model opencode/some-model');
    assert.equal(room.providers.find(p => p.id === 'deepseek').args.at(-1), 'opencode/some-model');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('panes wrap to their width and turn **bold**, `code`, headings and bullets into styling', () => {
  const s = { on: (c, t) => t, color: false };
  const plainLines = activity.renderMarkdown('## Plan\n- **Fix** the `tmux` pane titles so every lane is labelled clearly', 24, s);
  assert.equal(plainLines[0], 'Plan');
  assert.ok(plainLines.every(line => line.length <= 24), plainLines.join('|'));
  assert.match(plainLines[1], /^• Fix the tmux pane/);
  assert.match(plainLines[2], /^  /, 'bullet continuation is indented');
  assert.doesNotMatch(plainLines.join(''), /\*\*|`/);
  const colored = activity.renderMarkdown('**bold across a wrapped line** end', 12, { on: (c, t) => `\x1b[${c}m${t}\x1b[0m`, color: true });
  assert.match(colored[0], /\x1b\[1m/);
  assert.match(colored[1], /^\x1b\[1m/, 'bold carries over to the next line');
});

test('a wall lane shows its roles, their models, live timings and the answers', () => {
  const root = mkdtempSync(join(tmpdir(), 'agent-room-wall-'));
  try {
    const run = activity.startRun(root, 'Fix the voice start-up');
    run.append('role', { phase: 'Investigate', role: 'agy-windows', name: 'Antigravity Windows Tester', status: 'working', model: 'gemini-3.8-flash-medium', at: 1_000 });
    run.append('role', { phase: 'Investigate', role: 'agy-windows', name: 'Antigravity Windows Tester', status: 'done', model: 'gemini-3.8-flash-medium', at: 35_000, answer: '**Check** `wsl tmux -V` first.' });
    run.append('role', { phase: 'Review', role: 'agy-verifier', name: 'Antigravity Verifier', status: 'working', model: 'gemini-4-hydrogen-high', at: 40_000 });
    const lane = activity.snapshot(root, 'wall-verify', { width: 60, color: false, now: 52_000 });
    assert.match(lane, /^ANTIGRAVITY · VERIFY/);
    assert.match(lane, /Antigravity Windows Tester · gemini-3\.8-flash-medium/);
    assert.match(lane, /Antigravity Verifier · gemini-4-hydrogen-high/);
    assert.match(lane, /Task: Fix the voice start-up/);
    assert.match(lane, /✓ Antigravity Windows Tester · Investigate · 34s/);
    assert.match(lane, /Check wsl tmux -V first\./);
    assert.match(lane, /◐ Antigravity Verifier · Review · working 12s/);
    const empty = activity.snapshot(root, 'wall-plan', { width: 60 });
    assert.match(empty, /Claude Planner · sonnet · medium/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
