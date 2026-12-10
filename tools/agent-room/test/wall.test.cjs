'use strict';
// The tmux wall keeps running after its window closes. When the room's code changes,
// the next open must rebuild it instead of reattaching to the old room.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { codeVersion, wallOptions } = require('../tmux-wall.cjs');

test('the code fingerprint changes when room code changes, not for other files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-room-wall-'));
  try {
    writeFileSync(join(dir, 'room.cjs'), 'one');
    writeFileSync(join(dir, 'profiles.json'), '{}');
    const first = codeVersion(dir);
    assert.match(first, /^[0-9a-f]{12}$/);
    assert.equal(codeVersion(dir), first, 'same code, same fingerprint');
    writeFileSync(join(dir, 'README.md'), 'docs only');
    mkdirSync(join(dir, 'test'));
    writeFileSync(join(dir, 'test', 'x.test.cjs'), 'test');
    assert.equal(codeVersion(dir), first, 'docs and tests do not restart the wall');
    writeFileSync(join(dir, 'room.cjs'), 'two');
    assert.notEqual(codeVersion(dir), first);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the wall gets the fingerprint and rebuilds an open wall started from older code', () => {
  const { env } = wallOptions('F:/x/room.cjs', true, { LOCALAPPDATA: 'C:/L' }, 'abc123def456');
  assert.equal(env.BAKSHI_ROOM_VERSION, 'abc123def456');
  assert.equal(wallOptions('F:/x/room.cjs', true, {}).env.BAKSHI_ROOM_VERSION, codeVersion());
  // The wall keeps the owner's real home folder, so git finds their name and email.
  assert.equal(wallOptions('F:/x/room.cjs', true, { USERPROFILE: 'C:\\Users\\me' }, 'v').env.HOME, 'C:\\Users\\me');
  assert.equal(wallOptions('F:/x/room.cjs', true, { HOME: '/home/me', USERPROFILE: 'C:\\Users\\me' }, 'v').env.HOME, '/home/me');
  const script = readFileSync(join(__dirname, '..', 'tmux-wall.sh'), 'utf8');
  assert.match(script, /show-environment -t "=\$session" BAKSHI_ROOM_VERSION/);
  assert.match(script, /"\$\{version#BAKSHI_ROOM_VERSION=\}" != "\$\{BAKSHI_ROOM_VERSION:-\}"/);
  assert.match(script, /new-session [^\n]*-e "BAKSHI_ROOM_VERSION=\$\{BAKSHI_ROOM_VERSION:-\}"/);
});

test('the Lead pane shows board tasks: who is working (timer + log) and what just finished', () => {
  const board = require('../board.cjs');
  const activity = require('../activity.cjs');
  const root = mkdtempSync(join(tmpdir(), 'agent-room-wall-'));
  try {
    const boardDir = join(root, 'tasks', 'board');
    const workRoot = join(root, 'bakshi');
    const forbidden = [join(workRoot, 'Ai-Assistant')];
    const now = Date.parse('2026-12-04T10:10:00Z');
    const create = (agent, description) => board.createTask({ boardDir, workRoot, forbidden, agent, description }).task;
    const a = create('codex', 'Complete only D-12 — Fix tester docs');
    const b = create('deepseek', 'Update CI');
    const c = create('codex', 'Old task');
    board.updateTask(boardDir, a.id, { status: 'working', started: '2026-12-04T10:06:55Z', agentName: 'Codex' });
    mkdirSync(board.paths(boardDir).logs, { recursive: true });
    writeFileSync(join(board.paths(boardDir).logs, `${a.id}.log`), 'reading docs/BETA.md\nediting line 57\n');
    board.updateTask(boardDir, b.id, { status: 'review', finished: '2026-12-04T10:08:00Z' });
    board.updateTask(boardDir, c.id, { status: 'review', finished: '2026-12-04T08:00:00Z' });

    const pane = activity.snapshot(boardDir, 'wall-lead', { width: 60, now });
    assert.match(pane, /BOARD TASKS/);
    assert.match(pane, new RegExp(`◐ ${a.id} · Codex · working 3m 05s`));
    assert.match(pane, /editing line 57/);
    assert.match(pane, new RegExp(`✓ ${b.id} · DeepSeek · finished 2m 00s ago`));
    assert.match(pane, new RegExp(`type /review ${b.id}`));
    assert.doesNotMatch(pane, new RegExp(`${c.id} ·`), 'older than 30 minutes is left out');
    assert.doesNotMatch(pane, /Waiting for \/team/);
    assert.doesNotMatch(activity.snapshot(boardDir, 'wall-review', { width: 60, now }), /BOARD TASKS/, 'only the Lead pane');
    // A worker started by an earlier room (before the wall restarted) that has since exited.
    board.updateTask(boardDir, a.id, { pid: 424242 });
    const stopped = activity.snapshot(boardDir, 'wall-lead', { width: 60, now, alive: () => false });
    assert.match(stopped, new RegExp(`■ ${a.id} · Codex · stopped`));
    assert.match(stopped, /type \/continue or \/board/);
    assert.match(activity.snapshot(boardDir, 'wall-lead', { width: 60, now, alive: () => true }), new RegExp(`◐ ${a.id} · Codex · working`));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
