'use strict';
const { spawn, spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join } = require('node:path');

function wallOptions(entry, shared, env = process.env) {
  const portable = env.ULTRON_MSYS_ROOT || join(env.LOCALAPPDATA || '', 'UltronTmux');
  const bash = process.platform === 'win32' ? join(portable, 'usr', 'bin', 'bash.exe') : 'bash';
  const mintty = join(portable, 'usr', 'bin', 'mintty.exe');
  const script = join(__dirname, 'tmux-wall.sh').replaceAll('\\', '/');
  return {
    bash, mintty, script,
    env: { ...env, MSYSTEM: 'MSYS', LANG: 'C.UTF-8', ULTRON_NODE_EXE: process.execPath,
      ULTRON_ROOM_ENTRY: entry, ULTRON_SHARE_BOARD: shared ? '1' : '0' },
  };
}

async function launchWall(entry, { shared = false, mode = 'open' } = {}) {
  const { bash, mintty, script, env } = wallOptions(entry, shared);
  if (process.platform === 'win32' && !existsSync(bash)) {
    throw new Error('Set ULTRON_MSYS_ROOT to an MSYS2 installation with tmux, winpty, and mintty.');
  }
  const run = operation => {
    const result = spawnSync(bash, ['--noprofile', '--norc', script, operation],
      { env, stdio: 'inherit', windowsHide: true });
    if (result.error || result.status !== 0) throw new Error(result.error?.message ?? 'tmux wall setup failed while running ' + operation + '.');
  };
  if (mode === 'inspect') return run('--inspect');
  run('--prepare');
  if (mode === 'prepare') return;
  if (process.platform !== 'win32') return run('--attach');
  if (!existsSync(mintty)) throw new Error('MSYS2 mintty is missing from ULTRON_MSYS_ROOT.');
  const terminal = spawn(mintty, ['-w', 'max', '-o', 'FontHeight=10', '-t', 'Ultron Agent Room / tmux',
    '-e', '/usr/bin/bash', '--noprofile', '--norc', script, '--attach'],
    { env, detached: true, stdio: 'ignore', windowsHide: false });
  await new Promise((resolve, reject) => { terminal.once('spawn', resolve); terminal.once('error', reject); });
  terminal.unref();
}

module.exports = { launchWall };
