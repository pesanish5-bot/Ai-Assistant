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
  assert.equal(env.ULTRON_ROOM_VERSION, 'abc123def456');
  assert.equal(wallOptions('F:/x/room.cjs', true, {}).env.ULTRON_ROOM_VERSION, codeVersion());
  const script = readFileSync(join(__dirname, '..', 'tmux-wall.sh'), 'utf8');
  assert.match(script, /show-environment -t "=\$session" ULTRON_ROOM_VERSION/);
  assert.match(script, /"\$\{version#ULTRON_ROOM_VERSION=\}" != "\$\{ULTRON_ROOM_VERSION:-\}"/);
  assert.match(script, /new-session [^\n]*-e "ULTRON_ROOM_VERSION=\$\{ULTRON_ROOM_VERSION:-\}"/);
});
