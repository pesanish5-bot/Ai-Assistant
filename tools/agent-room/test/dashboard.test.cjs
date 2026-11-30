'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chooseTerminal, launchDashboard } = require('../dashboard.cjs');

test('Windows App Execution Aliases can be resolved even when stat cannot see them', () => {
  const result = chooseTerminal({ env: {}, platform: 'win32', exists: () => false,
    alias: name => name === 'wt.exe' ? 'WindowsApps/wt.exe' : undefined });
  assert.deepEqual(result, { kind: 'wt', command: 'WindowsApps/wt.exe' });
});

test('native and tmux dashboard layouts launch one input pane and three read-only viewers', () => {
  for (const kind of ['mux', 'wt']) {
    const calls = [];
    let pane = 0;
    launchDashboard({ terminal: { kind, command: kind }, entry: 'room.cjs', node: 'node.exe', shared: true,
      run(_command, args) {
        calls.push(args);
        return args[0] === 'has-session' ? { status: 1 } : { status: 0, stdout: '%' + pane++ + '\n' };
      },
    });
    const args = calls.flat();
    assert.equal(args.filter(arg => arg === 'room.cjs').length, 4);
    assert.equal(args.filter(arg => arg === '--shared-board').length, 4);
    assert.deepEqual(args.flatMap((arg, n) => arg === '--watch' ? [args[n + 1]] : []), ['all', 'board', 'worker']);
  }
});

test('reattaching to an existing tmux layout does not start another room', () => {
  const calls = [];
  launchDashboard({ terminal: { kind: 'mux', command: 'psmux' }, entry: 'room.cjs',
    run(_command, args) { calls.push(args); return { status: 0 }; },
  });
  assert.deepEqual(calls.map(args => args[0]), ['has-session', 'attach-session']);
});
