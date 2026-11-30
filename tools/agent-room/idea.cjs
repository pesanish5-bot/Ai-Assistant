'use strict';
// /idea: post an idea as a GitHub Issue with the "idea" label, only after the owner says yes.
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join, delimiter } = require('node:path');
const { plain } = require('./discussion.cjs');

function findGh(env = process.env) {
  const dirs = (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean);
  return [...dirs.map(dir => join(dir, 'gh.exe')), join(env.ProgramFiles ?? 'C:\\Program Files', 'GitHub CLI', 'gh.exe')].find(existsSync);
}

function createGh({ cwd, command = findGh() } = {}) {
  return args => new Promise((resolve, reject) => {
    if (!command) return reject(new Error('GitHub CLI (gh) is not installed. Install with: winget install GitHub.cli   then: gh auth login'));
    const child = spawn(command, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1', GH_PROMPT_DISABLED: '1' } });
    let out = '', err = '';
    child.stdout.setEncoding('utf8').on('data', d => { out += d; });
    child.stderr.setEncoding('utf8').on('data', d => { err += d; });
    child.once('error', reject);
    child.once('close', code => resolve({ code, out, err }));
  });
}

function ideaIssue(text) {
  const clean = plain(String(text ?? '').replace(/\r\n?/g, '\n')).trim();
  if (!clean) throw new Error('Write the idea after /idea.');
  if (clean.length > 8000) throw new Error('Keep ideas under 8,000 characters.');
  const first = clean.split('\n')[0].trim();
  const short = first.length <= 70 ? first : `${first.slice(0, 70).replace(/\s+\S*$/, '')}…`;
  return { title: `Idea: ${short}`, body: `${clean}\n\n---\nPosted from the Ultron Agent Room (\`/idea\`).` };
}

function ghFailure(result, what) {
  const line = plain(result.err || result.out).trim().split(/\r?\n/).at(-1) || `exit ${result.code}`;
  return new Error(`${what} failed: ${line}. If you are not signed in, run: gh auth login`);
}

async function postIdea(text, { confirm, gh, print }) {
  const { title, body } = ideaIssue(text);
  print(`This will create a GitHub Issue in this project's GitHub repo (everyone who can see the repo can read it):\n\nTitle: ${title}\nLabel: idea\nBody:\n${body}\n`);
  if (!await confirm('Post this idea to GitHub?')) { print('Not posted.'); return { posted: false }; }
  const labels = await gh(['label', 'list', '--search', 'idea', '--json', 'name', '--limit', '100']);
  if (labels.code !== 0) throw ghFailure(labels, 'Checking labels');
  let names = [];
  try { names = JSON.parse(labels.out || '[]').map(l => String(l.name).toLowerCase()); } catch { /* treat as missing */ }
  if (!names.includes('idea')) {
    if (!await confirm('The label "idea" does not exist yet. Create it?')) { print('Not posted (the label is missing).'); return { posted: false }; }
    const made = await gh(['label', 'create', 'idea', '--color', 'A2EEEF', '--description', 'Idea from the Agent Room']);
    if (made.code !== 0) throw ghFailure(made, 'Creating the label');
  }
  const created = await gh(['issue', 'create', '--title', title, '--body', body, '--label', 'idea']);
  if (created.code !== 0) throw ghFailure(created, 'Creating the issue');
  const url = created.out.trim().split(/\r?\n/).at(-1);
  print(`Posted: ${url}`);
  return { posted: true, url, title, body };
}

module.exports = { findGh, createGh, ideaIssue, postIdea };
