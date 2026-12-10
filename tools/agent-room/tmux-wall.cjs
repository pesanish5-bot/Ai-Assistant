'use strict';
const { spawn, spawnSync } = require('node:child_process');
const { existsSync, readdirSync, readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { join } = require('node:path');

// A short fingerprint of the room's own code. An open wall started from older code
// is rebuilt on the next open, so updates show up without killing tmux by hand.
function codeVersion(dir = __dirname) {
  const hash = createHash('sha1');
  for (const name of readdirSync(dir).filter(n => /\.(cjs|json|sh)$/.test(n)).sort()) {
    hash.update(`${name}|`).update(readFileSync(join(dir, name))).update('|');
  }
  return hash.digest('hex').slice(0, 12);
}

function wallOptions(entry, shared, env = process.env, version = codeVersion()) {
  const portable = env.BAKSHI_MSYS_ROOT || join(env.LOCALAPPDATA || '', 'BakshiTmux');
  const bash = process.platform === 'win32' ? join(portable, 'usr', 'bin', 'bash.exe') : 'bash';
  const mintty = join(portable, 'usr', 'bin', 'mintty.exe');
  const script = join(__dirname, 'tmux-wall.sh').replaceAll('\\', '/');
  // Without HOME, MSYS2 makes up /home/<user>, so git in the room misses the owner's
  // ~/.gitconfig and refuses to commit ("unable to auto-detect email address").
  const home = env.HOME || env.USERPROFILE;
  return {
    bash, mintty, script,
    env: { ...env, ...(home ? { HOME: home } : {}), MSYSTEM: 'MSYS', LANG: 'C.UTF-8', BAKSHI_NODE_EXE: process.execPath,
      BAKSHI_ROOM_ENTRY: entry, BAKSHI_ROOM_VERSION: version, BAKSHI_SHARE_BOARD: shared ? '1' : '0' },
  };
}

async function launchWall(entry, { shared = false, mode = 'open' } = {}) {
  const { bash, mintty, script, env } = wallOptions(entry, shared);
  if (process.platform === 'win32' && !existsSync(bash)) {
    throw new Error('Set BAKSHI_MSYS_ROOT to an MSYS2 installation with tmux, winpty, and mintty.');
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
  if (!existsSync(mintty)) throw new Error('MSYS2 mintty is missing from BAKSHI_MSYS_ROOT.');
  const terminal = spawn(mintty, ['-w', 'max', '-o', 'FontHeight=10', '-t', 'Bakshi Agent Room / tmux',
    '-e', '/usr/bin/bash', '--noprofile', '--norc', script, '--attach'],
    { env, detached: true, stdio: 'ignore', windowsHide: false });
  await new Promise((resolve, reject) => { terminal.once('spawn', resolve); terminal.once('error', reject); });
  terminal.unref();
}

module.exports = { launchWall, wallOptions, codeVersion };
