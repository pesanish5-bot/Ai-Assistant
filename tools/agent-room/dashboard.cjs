'use strict';
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { delimiter, join } = require('node:path');

function windowsAlias(name) {
  const where = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'where.exe');
  const result = spawnSync(where, ['$PATH:' + name], { encoding: 'utf8', windowsHide: true });
  return result.status === 0 ? result.stdout.trim().split(/\r?\n/, 1)[0] : undefined;
}

function chooseTerminal({ env = process.env, platform = process.platform, exists = existsSync, alias = windowsAlias } = {}) {
  const path = (env.PATH || '').split(delimiter).filter(Boolean);
  const find = name => path.map(folder => join(folder, name)).find(exists)
    || (platform === 'win32' ? alias(name) : undefined);
  const native = env.ULTRON_MUX;
  if (native) {
    if (!exists(native)) throw new Error('ULTRON_MUX must point to an installed tmux or psmux executable.');
    return { kind: 'mux', command: native };
  }
  const mux = platform === 'win32' ? find('psmux.exe') || find('tmux.exe') : find('tmux');
  if (mux) return { kind: 'mux', command: mux };
  const wt = platform === 'win32' && find('wt.exe');
  return wt ? { kind: 'wt', command: wt } : undefined;
}

function launchDashboard({ terminal = chooseTerminal(), entry, node = process.execPath, shared = false, run = spawnSync }) {
  if (!terminal) throw new Error('No tmux, psmux or Windows Terminal executable was found. Open Agent Room normally and run a separate room --watch command.');
  const session = shared ? 'ultron-agent-room' : 'ultron-agent-room-local';
  const room = [node, entry, ...(shared ? ['--shared-board'] : [])];
  const pane = view => [...room, '--watch', view];

  function command(args, { capture = false, probe = false } = {}) {
    const result = run(terminal.command, args, {
      encoding: 'utf8',
      stdio: capture || probe ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    });
    if (!probe && (result.error || result.status !== 0)) throw new Error(result.error?.message ?? 'Terminal command failed: ' + args[0] + ' (exit ' + result.status + ').');
    return result;
  }

  if (terminal.kind === 'wt') {
    return command([
      '-M', '-w', 'new', 'new-tab', '--title', 'Ultron Agent Room', ...room,
      ';', 'split-pane', '-V', '--title', 'Team Activity', ...pane('all'),
      ';', 'split-pane', '-H', '--title', 'Task Board', ...pane('board'),
      ';', 'move-focus', 'left',
      ';', 'split-pane', '-H', '--title', 'Builder Log', ...pane('worker'),
      ';', 'move-focus', 'up',
    ]);
  }

  if (command(['has-session', '-t', '=' + session], { probe: true }).status !== 0) {
    const idFormat = ['-P', '-F', '#{pane_id}'];
    const first = command(['new-session', '-d', ...idFormat, '-s', session, '-n', 'room', '--', ...room], { capture: true }).stdout.trim();
    if (!/^%\d+$/.test(first)) throw new Error('The multiplexer did not return the room pane ID.');
    const activity = command(['split-window', '-h', ...idFormat, '-t', first, '--', ...pane('all')], { capture: true }).stdout.trim();
    if (!/^%\d+$/.test(activity)) throw new Error('The multiplexer did not return the activity pane ID.');
    command(['split-window', '-v', '-t', activity, '--', ...pane('board')]);
    command(['split-window', '-v', '-t', first, '--', ...pane('worker')]);
    command(['select-pane', '-t', first]);
  }
  return command(['attach-session', '-t', session]);
}

module.exports = { chooseTerminal, launchDashboard };
