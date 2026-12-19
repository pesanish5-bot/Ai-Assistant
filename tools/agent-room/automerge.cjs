'use strict';
// Auto-merge: a finished task lands on production-pass by itself, but only when every
// check passes. Anything risky waits for the owner with a plain reason. Never pushes.
//
// Order (cheap checks first, so a failing task costs no review tokens or test time):
//   1. the worker committed everything, there is something to merge, it's a worktree task
//   2. no protected files, not too big, no deleted tests
//   3. bring the branch up to date with production-pass (in the task's own folder)
//   4. Claude's review says VERDICT: MERGE
//   5. the room runs the tests itself (it doesn't trust the worker's report)
//   6. fast-forward production-pass in the main folder (only if it's on production-pass)
const { spawn } = require('node:child_process');
const { cpSync, existsSync, mkdirSync, openSync, closeSync, readFileSync, rmSync, writeFileSync, symlinkSync } = require('node:fs');
const { dirname, join } = require('node:path');

const sizeLimits = { files: 15, lines: 400 };

// Paths the room never merges by itself (the owner can still /merge them after a look).
const protectedPaths = [
  [/^core\/localHttp\.ts$/i, 'loopback/Tailscale auth'],
  [/(^|\/)[^/]*(auth|approv|secret|token|credential|permission)[^/]*$/i, 'security or approvals'],
  [/(^|\/)\.env/i, 'environment or keys'],
  [/(^|\/)(package\.json|package-lock\.json|requirements[^/]*\.txt|pyproject\.toml)$/i, 'dependencies (installs)'],
  [/^\.github\//i, 'CI or GitHub settings'],
  [/^tools\/agent-room\//i, 'the Agent Room itself'],
  [/^\.claude\//i, 'Claude settings'],
  [/(^|\/)(AGENTS|CLAUDE)\.md$/i, 'agent rules'],
];

const isTest = path => /(^|\/)(tests?|__tests__)\/|[._-]test[._]|(^|\/)test_[^/]*\.py$/i.test(path);

// Which npm scripts prove a change, from the files it touches.
function testsFor(files) {
  const wanted = new Set();
  for (const file of files) {
    if (/\.(md|txt)$/i.test(file) || file.startsWith('docs/')) continue;
    if (file.startsWith('student-web/')) wanted.add('test:student');
    else if (file.startsWith('voice/') || file.endsWith('.py')) wanted.add('test:voice');
    else if (/\.ps1$/i.test(file) || file.startsWith('scripts/')) wanted.add('test:launcher');
    else { wanted.add('typecheck'); wanted.add('test:node'); }
  }
  return ['typecheck', 'test:node', 'test:student', 'test:voice', 'test:launcher'].filter(s => wanted.has(s));
}

// Checks the changed files. Returns { files, lines, holds: [reasons] }.
function inspectChanges({ nameStatus, numstat }) {
  const changes = nameStatus.split(/\r?\n/).filter(Boolean).map(line => {
    const [status, ...paths] = line.split('\t').map(part => part.replaceAll('\\', '/'));
    // A rename lists "from" then "to": both are checked, so moving a file can't hide it.
    return { status: status[0], path: paths.at(-1), from: paths.length > 1 ? paths[0] : undefined };
  });
  const lines = numstat.split(/\r?\n/).filter(Boolean)
    .reduce((sum, line) => sum + line.split('\t').slice(0, 2).reduce((n, v) => n + (Number(v) || 0), 0), 0);
  const holds = [];
  const hits = new Map();
  for (const { path, from } of changes) {
    for (const p of from ? [from, path] : [path]) {
      const rule = protectedPaths.find(([pattern]) => pattern.test(p));
      if (rule) hits.set(rule[1], [...(hits.get(rule[1]) ?? []), p]);
    }
  }
  for (const [why, paths] of hits) holds.push(`touches ${why} (${paths.slice(0, 3).join(', ')}${paths.length > 3 ? ', …' : ''})`);
  const deletedTests = changes.filter(c => (c.status === 'D' && isTest(c.path)) || (c.from && isTest(c.from) && !isTest(c.path)))
    .map(c => c.from ?? c.path);
  if (deletedTests.length) holds.push(`deletes tests (${deletedTests.slice(0, 3).join(', ')})`);
  if (changes.length > sizeLimits.files) holds.push(`big change: ${changes.length} files (auto-merge limit ${sizeLimits.files})`);
  if (lines > sizeLimits.lines) holds.push(`big change: ${lines} changed lines (auto-merge limit ${sizeLimits.lines})`);
  return { files: changes.map(c => c.path), lines, holds };
}

// The review must agree with itself: a quoted "VERDICT: MERGE" next to a final
// "VERDICT: FIX FIRST" is CONFLICTING, which holds the task for the owner.
function verdictOf(review) {
  const found = new Set([...String(review ?? '').matchAll(/VERDICT:\s*\**\s*(MERGE|FIX FIRST|REJECT)/gi)].map(m => m[1].toUpperCase()));
  return found.size > 1 ? 'CONFLICTING' : [...found][0];
}

// Runs one npm script in the task folder, output to a log. Resolves { code }.
function runNpmScript(folder, script, { logFile, timeout = 20 * 60_000, env = process.env } = {}) {
  const npmCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  mkdirSync(dirname(logFile), { recursive: true });
  const log = openSync(logFile, 'a');
  return new Promise(resolve => {
    const child = existsSync(npmCli)
      ? spawn(process.execPath, [npmCli, 'run', script], { cwd: folder, env, stdio: ['ignore', log, log], windowsHide: true })
      : spawn('npm', ['run', script], { cwd: folder, env, stdio: ['ignore', log, log], windowsHide: true, shell: true });
    const timer = setTimeout(() => child.kill(), timeout);
    const done = code => { clearTimeout(timer); try { closeSync(log); } catch {} resolve({ code }); };
    child.once('exit', code => done(code ?? 1));
    child.once('error', () => done(1));
  });
}

function runRobocopy(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('robocopy.exe', args, { stdio: 'ignore', windowsHide: true });
    child.once('error', reject);
    child.once('exit', code => resolve(code));
  });
}

// Copies a folder with robocopy on Windows (fast, multi-threaded), else Node's cpSync.
// Local copy only: no install, no download.
// On exFAT, 32 threads sometimes hit passing file errors (exit 9 on 2026-12-06 while
// every file arrived). A second, gentler pass copies only what is missing or
// different; only a failure there counts.
async function copyFolder(from, to, { platform = process.platform, run = runRobocopy } = {}) {
  if (platform !== 'win32') { cpSync(from, to, { recursive: true }); return; }
  const quiet = ['/NFL', '/NDL', '/NJH', '/NJS', '/NP'];
  // robocopy: 0-7 mean success (files copied or nothing to copy), 8+ mean failure.
  const first = await run([from, to, '/E', '/MT:32', ...quiet, '/R:1', '/W:1']);
  if (first !== null && first < 8) return;
  const second = await run([from, to, '/E', '/MT:4', ...quiet, '/R:3', '/W:2']);
  if (second === null || second >= 8) throw new Error(`robocopy exit ${second} (first pass ${first})`);
}

// A git worktree has no node_modules; link the main folder's (no install, no download).
// exFAT (the owner's F:) supports neither junctions nor symlinks, so fall back to a copy.
async function linkNodeModules(folder, mainRepo, { link: makeLink = symlinkSync, copy = copyFolder } = {}) {
  const target = join(mainRepo, 'node_modules');
  const link = join(folder, 'node_modules');
  if (existsSync(link) || !existsSync(target)) return 'present';
  try {
    makeLink(target, link, 'junction');
    return 'linked';
  } catch {
    try {
      await copy(target, link);
    } catch (error) {
      rmSync(link, { recursive: true, force: true });
      throw error;
    }
    return 'copied';
  }
}

// Runs the whole pipeline for one task. Returns { merged, sha?, reason? }.
async function tryMerge(task, deps) {
  const { mainRepo, base = 'production-pass', runGit, review, runTests = runNpmScript, linkModules = linkNodeModules, logDir, print = () => {}, force = false, voicePython } = deps;
  const hold = (reason, overridable = false) => ({ merged: false, reason, overridable });
  const ok = result => result.code === 0;
  const git = (...args) => runGit(args);

  if (task.kind && task.kind !== 'worktree') return hold(`${task.agent} works in its own clone; merge it by hand`);
  if (!existsSync(task.folder)) return hold(`the task folder ${task.folder} is gone`);
  const dirty = git('-C', task.folder, 'status', '--porcelain', '--untracked-files=no');
  if (!ok(dirty)) return hold('could not read the task folder with git');
  if (dirty.out.trim()) return hold('the worker left uncommitted changes in its folder');
  const ahead = git('-C', mainRepo, 'rev-list', '--count', `${base}..${task.branch}`);
  if (!ok(ahead)) return hold(`could not find branch ${task.branch}`);
  // A report-only task (an investigation) commits nothing; the room closes it with its report.
  if (Number(ahead.out.trim()) === 0) return { ...hold('no committed changes to merge'), nothingToMerge: true };

  const range = `${base}...${task.branch}`;
  const nameStatus = git('-C', mainRepo, 'diff', '--name-status', range);
  const numstat = git('-C', mainRepo, 'diff', '--numstat', range);
  if (!ok(nameStatus) || !ok(numstat)) return hold('could not read the changes');
  const changes = inspectChanges({ nameStatus: nameStatus.out, numstat: numstat.out });
  if (changes.holds.length && !force) return hold(changes.holds.join('; '), true);

  // Up to date with production-pass, so the tests check exactly what will land.
  const current = git('-C', mainRepo, 'merge-base', '--is-ancestor', base, task.branch);
  if (current.code !== 0) {
    print(`${task.id}: bringing ${task.branch} up to date with ${base} …`);
    const merge = git('-C', task.folder, 'merge', '--no-edit', base);
    if (!ok(merge)) {
      git('-C', task.folder, 'merge', '--abort');
      return hold(`${task.branch} conflicts with the latest ${base}; it needs a hand merge`);
    }
  }

  print(`${task.id}: Claude is reviewing the changes …`);
  let answer;
  try { answer = await review(task); } catch (error) { return hold(`no review: ${error.message}`); }
  const verdict = verdictOf(answer);
  if (verdict !== 'MERGE' && !force) return hold(`Claude's verdict is ${verdict ?? 'missing'} (reports/${task.id}-review.md)`, true);

  const scripts = testsFor(changes.files);
  if (scripts.length) {
    if (scripts.some(s => s !== 'test:voice' && s !== 'test:launcher')) {
      if (!existsSync(join(task.folder, 'node_modules'))) print(`${task.id}: preparing node_modules (a local copy on exFAT can take a few minutes) …`);
      try {
        await linkModules(task.folder, mainRepo);
        // Student Mode has its own packages; its type check needs them.
        if (scripts.includes('test:student')) await linkModules(join(task.folder, 'student-web'), join(mainRepo, 'student-web'));
      } catch (error) { return hold(`could not link or copy node_modules: ${error.message}`); }
    }
    const logFile = join(logDir, `${task.id}-tests.log`);
    for (const script of scripts) {
      print(`${task.id}: running npm run ${script} …`);
      // A task folder has no .env.local, so tell the voice tests where the voice Python is.
      const env = voicePython && !process.env.BAKSHI_VOICE_PYTHON ? { ...process.env, BAKSHI_VOICE_PYTHON: voicePython } : process.env;
      const result = await runTests(task.folder, script, { logFile, env });
      if (result.code !== 0) return hold(`npm run ${script} failed (logs/${task.id}-tests.log)`);
    }
  }

  const branchNow = git('-C', mainRepo, 'branch', '--show-current');
  if (!ok(branchNow) || branchNow.out.trim() !== base) return hold(`the main folder is not on ${base}`);
  const ff = git('-C', mainRepo, 'merge', '--ff-only', task.branch);
  if (!ok(ff)) return hold(`${base} moved or local edits block it; try /merge ${task.id} again`);
  const sha = git('-C', mainRepo, 'rev-parse', '--short', 'HEAD').out.trim();
  return { merged: true, sha, tests: scripts };
}

// Owner switch, saved in tasks/board/settings.json. On unless turned off.
function settingsFile(boardDir) { return join(boardDir, 'settings.json'); }
function enabled(boardDir) {
  try { return JSON.parse(readFileSync(settingsFile(boardDir), 'utf8')).automerge !== false; } catch { return true; }
}
function setEnabled(boardDir, on) {
  let settings = {};
  try { settings = JSON.parse(readFileSync(settingsFile(boardDir), 'utf8')); } catch {}
  mkdirSync(boardDir, { recursive: true });
  writeFileSync(settingsFile(boardDir), JSON.stringify({ ...settings, automerge: on }, null, 2));
}

module.exports = { tryMerge, inspectChanges, testsFor, verdictOf, protectedPaths, sizeLimits, enabled, setEnabled, runNpmScript, linkNodeModules, copyFolder };
