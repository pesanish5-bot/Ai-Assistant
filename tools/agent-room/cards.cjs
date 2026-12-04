'use strict';
// When docs/agent-tasks.md has no ready card, Claude proposes the next small cards from
// STATUS.md and the card list. Nothing is added or started without the owner's yes.
const { existsSync, readdirSync, readFileSync, statSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { excerpt, plain, groundingRules } = require('./discussion.cjs');

const maxCards = 3;
const fields = ['CARD', 'KIND', 'FILES', 'WHY', 'DO', 'DONE WHEN'];

// The card table rows only, so the planner always sees every card however long the file gets.
// `onBoard` maps a card id to its board task (the table's own status can lag behind).
function cardTable(backlog, onBoard = {}) {
  return [...String(backlog ?? '').matchAll(/^\|\s*(D-\d+)\s*\|.*\|[ \t]*$/gm)]
    .map(m => (onBoard[m[1]] ? `${m[0].trim()} board: ${onBoard[m[1]]}` : m[0].trim())).join('\n');
}

// Card id → "T-x done (report)" for every board task that names a card.
function boardCards(tasks = []) {
  const map = {};
  for (const task of tasks) {
    for (const id of new Set(String(task.task ?? '').toUpperCase().match(/\bD-\d+\b/g) ?? [])) {
      map[id] = `${task.id} ${task.status}${task.autoState ? ` (${task.autoState})` : ''}`;
    }
  }
  return map;
}

// The start of the newest task reports (not reviews): what recent work found and proposed.
function recentResults(reportsDir, { count = 6, chars = 900 } = {}) {
  if (!reportsDir || !existsSync(reportsDir)) return [];
  return readdirSync(reportsDir)
    .filter(name => /^T-\d+\.md$/.test(name))
    .map(name => ({ name, time: statSync(join(reportsDir, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time).slice(0, count)
    .map(({ name }) => `${name}: ${excerpt(plain(readFileSync(join(reportsDir, name), 'utf8')).replace(/\s+/g, ' '), chars)}`);
}

function proposalPrompt({ status, backlog, recent = [], onBoard = {} }) {
  return [
    'You are Claude, the planner in the Bakshi Agent Room. Text only, no tools.',
    'Every task card in docs/agent-tasks.md is done or waits for the owner. Propose the next 1 to 3 small cards a helper agent can finish alone in one session.',
    'Pick them only from problems the project context or the card list below actually names (Next, Known gaps, review notes). ' + groundingRules,
    'Each card: one clear outcome; at most a few files and about 200 changed lines; no installs or downloads; no pushes; no new dependencies;',
    'never touch core/localHttp.ts, approvals, auth, secrets, .env files, package.json, .github/, tools/agent-room/, AGENTS.md or CLAUDE.md;',
    'nothing that needs the owner\'s microphone, a live test, money or a decision (leave those out). Prefer report-only cards when the fix is unclear.',
    'Do not repeat a card that is already in the list.',
    'Read Recent results first. Prefer a card that applies a fix a recent report already proposed (quote that report).',
    'Never propose checking, reporting on or adding a test for something that Recent results, team memory or the card list says already exists or is covered.',
    'At most one Report card per answer; the others must change files.',
    '',
    'Answer with only the cards, each in exactly this form (one line per field, no Markdown):',
    'CARD: <short title, under 70 characters>',
    'KIND: <Docs | Tests only | Report | TypeScript + tests | Python + tests | PowerShell>',
    'FILES: <the files to change, or "read only" for a report>',
    'WHY: <one or two sentences, quoting the STATUS.md line it comes from>',
    'DO: <what to do, two to four sentences>',
    'DONE WHEN: <how the reviewer can check it>',
    '',
    `Project context JSON\n${JSON.stringify(status ?? '')}`,
    `Card table JSON (every card and its status)\n${JSON.stringify(cardTable(backlog, onBoard))}`,
    `Recent results JSON (newest task reports, start only)\n${JSON.stringify(recent)}`,
  ].join('\n');
}

// Reads "CARD: …" blocks. Anything malformed is dropped, never guessed.
function parseProposals(answer) {
  const cards = [];
  let current;
  for (const raw of plain(String(answer ?? '')).split(/\r?\n/)) {
    const line = raw.replace(/\*\*/g, '').replace(/^[\s*#>-]+/, '').trim();
    const match = /^(CARD|KIND|FILES|WHY|DO|DONE WHEN)\s*:\s*(.+)$/i.exec(line);
    if (!match) continue;
    const field = match[1].toUpperCase();
    if (field === 'CARD') { current = {}; cards.push(current); }
    if (current) current[field] = match[2].trim();
  }
  const clean = text => excerpt(text.replace(/\|/g, '/').replace(/\s+/g, ' ').trim(), 600);
  return cards.filter(card => fields.every(field => card[field]))
    .slice(0, maxCards)
    .map(card => ({ title: clean(card.CARD).slice(0, 80), kind: clean(card.KIND).slice(0, 30),
      files: clean(card.FILES), why: clean(card.WHY), do: clean(card.DO), done: clean(card['DONE WHEN']) }));
}

// Adds the cards as `todo` rows under the table plus their sections. Returns the new ids.
function appendCards(file, cards, { by = 'Claude (Agent Room), approved by the owner' } = {}) {
  let text = readFileSync(file, 'utf8');
  const numbers = [...text.matchAll(/^\|\s*D-(\d+)\s*\|/gm)].map(m => Number(m[1]));
  let next = Math.max(0, ...numbers) + 1;
  const last = [...text.matchAll(/^\|\s*D-\d+\s*\|.*\|[ \t]*$/gm)].at(-1);
  if (!last) throw new Error('Could not find the card table in docs/agent-tasks.md.');
  const ids = cards.map(() => `D-${String(next++).padStart(2, '0')}`);
  const newRows = cards.map((card, i) => `| ${ids[i]} | ${card.title} | ${card.kind} | todo |`).join('\n');
  const end = last.index + last[0].length;
  text = `${text.slice(0, end)}\n${newRows}${text.slice(end)}`;
  const sections = cards.map((card, i) => [
    '---', '', `## ${ids[i]} — ${card.title}`, '', `_Proposed by ${by}._`, '',
    `**Why:** ${card.why}`, '', `**Files:** ${card.files}`, '', `**Do:** ${card.do}`, '', `**Done when:** ${card.done}`, '',
  ].join('\n')).join('\n');
  writeFileSync(file, `${text.replace(/\s*$/, '\n')}\n${sections}`, 'utf8');
  return ids;
}

module.exports = { proposalPrompt, parseProposals, appendCards, cardTable, boardCards, recentResults, maxCards };
