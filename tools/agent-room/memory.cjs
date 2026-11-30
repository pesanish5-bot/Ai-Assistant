'use strict';
// Team memory: short, checked facts about the Ultron code that every agent gets with
// each task, so nobody re-reads the repo to rediscover them (saves tokens).
// Facts come from the owner (/remember) or from a finished task's "Notes for next time",
// learned only when the owner marks that task done. Stored in tasks/board/memory.md.
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');

const maxFacts = 40;
const maxFactLength = 300;
const maxNotesPerTask = 5;
const header = '# Ultron team memory\n\nShort facts every agent gets with each task. Edit with /remember and /forget in the Agent Room.\n\n';

const file = boardDir => join(boardDir, 'memory.md');
// This PC's date (not UTC), so a fact added at 1 a.m. in India shows today's date.
const localDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const clean = text =>String(text ?? '').replace(/\s+/g, ' ').trim();

function load(boardDir) {
  const path = file(boardDir);
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split(/\r?\n/)
    .map(line => /^- (.+?)(?: _\((.+)\)_)?$/.exec(line))
    .filter(Boolean)
    .map(([, text, source]) => ({ text, source: source ?? '' }));
}

function save(boardDir, facts) {
  const path = file(boardDir);
  mkdirSync(dirname(path), { recursive: true });
  const lines = facts.map(f => `- ${f.text}${f.source ? ` _(${f.source})_` : ''}`);
  writeFileSync(path, header + lines.join('\n') + (lines.length ? '\n' : ''));
}

// Adds facts, skipping repeats. Keeps the newest maxFacts; returns { added, dropped }.
function add(boardDir, texts, source, now = new Date()) {
  const facts = load(boardDir);
  const known = new Set(facts.map(f => f.text.toLowerCase()));
  let added = 0;
  for (const raw of [].concat(texts)) {
    let text = clean(raw);
    if (!text) continue;
    if (text.length > maxFactLength) text = `${text.slice(0, maxFactLength - 1)}…`;
    if (known.has(text.toLowerCase())) continue;
    known.add(text.toLowerCase());
    facts.push({ text, source: `${source}, ${localDate(now)}` });
    added++;
  }
  const dropped = Math.max(0, facts.length - maxFacts);
  save(boardDir, facts.slice(dropped));
  return { added, dropped };
}

function remove(boardDir, which) {
  const facts = load(boardDir);
  if (which === 'all') { save(boardDir, []); return facts.length; }
  const n = Number(which);
  if (!Number.isInteger(n) || n < 1 || n > facts.length) throw new Error(`Use /forget <1-${facts.length || 1}> or /forget all.`);
  facts.splice(n - 1, 1);
  save(boardDir, facts);
  return 1;
}

// The block agents receive: plain numbered facts, no sources (fewer tokens).
function render(boardDir) {
  const facts = load(boardDir);
  return facts.length ? facts.map((f, i) => `${i + 1}. ${f.text}`).join('\n') : '';
}

// "## Notes for next time" bullets from a worker's report (at most 5).
function notesFromReport(report) {
  const match = /^#{1,4}\s*Notes for next time\s*$([\s\S]*?)(?=^#{1,4}\s|(?![\s\S]))/im.exec(String(report ?? ''));
  if (!match) return [];
  return match[1].split(/\r?\n/)
    .map(line => /^\s*(?:[-*]|\d+[.)])\s+(.+)$/.exec(line)?.[1])
    .filter(Boolean)
    .map(clean)
    .filter(text => text && !/^(none|n\/a|nothing)\.?$/i.test(text))
    .slice(0, maxNotesPerTask);
}

module.exports = { load, add, remove, render, notesFromReport, file, maxFacts };
