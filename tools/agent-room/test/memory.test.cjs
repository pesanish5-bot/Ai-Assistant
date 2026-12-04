'use strict';
// Agents know the whole STATUS page + a team memory, follow no-guessing rules,
// and learn short facts from finished tasks instead of re-reading the repo.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const memory = require('../memory.cjs');
const board = require('../board.cjs');
const { createRoom } = require('../room.cjs');
const { discover } = require('../providers.cjs');

const statusPage = ['# Bakshi status — where we are', '', ...Array.from({ length: 30 }, (_, i) => `line ${i + 1}`), '## Known gaps', '- Reply time ~3.4–3.7 s median (target 3.0)'].join('\n');

function setup({ answers = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'agent-room-memory-'));
  const workRoot = join(root, 'bakshi');
  const repoRoot = join(workRoot, 'Ai-Assistant');
  mkdirSync(join(repoRoot, 'docs'), { recursive: true });
  writeFileSync(join(repoRoot, 'docs', 'STATUS.md'), statusPage);
  const out = [], asked = [], spawns = [], replies = [...answers];
  const room = createRoom({
    repoRoot, mainRepo: repoRoot, workRoot, runtime: root, codexUsage: null,
    providers: discover({ env: { PATH: 'C:\\fake' }, exists: () => true }).filter(p => p.id !== 'local'),
    print: text => out.push(String(text)),
    confirm: async () => replies.shift() ?? false,
    ask: async (provider, prompt) => { asked.push({ name: provider.name, prompt }); return `${provider.name} says hi`; },
    runGit: () => ({ code: 0, out: '', err: '' }),
    spawnFn: () => {
      const child = new EventEmitter();
      child.pid = 4242;
      child.stdin = { on() {}, end(input) { child.input = input; } };
      child.unref = () => {};
      spawns.push(child);
      return child;
    },
    now: () => new Date(2026, 11, 1, 9, 0),
  });
  const boardDir = join(repoRoot, 'tasks', 'board');
  return { room, out, asked, spawns, boardDir, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('team memory adds, skips repeats, numbers, forgets and stays small', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-room-mem-'));
  try {
    assert.equal(memory.render(dir), '');
    assert.deepEqual(memory.add(dir, ['Kokoro runs on CPU', '  kokoro RUNS on cpu  ', ''], 'owner', new Date(2026, 11, 1, 0, 30)), { added: 1, dropped: 0 });
    memory.add(dir, 'Benchmark: voice/benchmark.py', 'T-001');
    assert.equal(memory.render(dir), '1. Kokoro runs on CPU\n2. Benchmark: voice/benchmark.py');
    assert.match(readFileSync(memory.file(dir), 'utf8'), /- Kokoro runs on CPU _\(owner, 2026-12-01\)_/);
    memory.remove(dir, '1');
    assert.equal(memory.render(dir), '1. Benchmark: voice/benchmark.py');
    assert.throws(() => memory.remove(dir, '9'), /Use \/forget/);
    const many = Array.from({ length: memory.maxFacts + 3 }, (_, i) => `fact ${i}`);
    assert.equal(memory.add(dir, many, 'x').dropped, 4);
    assert.equal(memory.load(dir).length, memory.maxFacts);
    assert.equal(memory.load(dir).at(-1).text, `fact ${memory.maxFacts + 2}`, 'the newest facts are kept');
    assert.equal(memory.add(dir, 'y'.repeat(900), 'x').added, 1);
    assert.ok(memory.load(dir).at(-1).text.length <= 300);
    assert.equal(memory.remove(dir, 'all'), memory.maxFacts);
    assert.equal(memory.render(dir), '');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('notes are read from the report\'s "Notes for next time" section only', () => {
  const report = '# T-001\n\n## Changed\n- a.ts\n\n## Notes for next time\n- TTS lives in voice/local_conversation_audio.py\n* Run voice tests with npm run test:voice\n1. None\n\n## Checks\n- 5 passed';
  assert.deepEqual(memory.notesFromReport(report), ['TTS lives in voice/local_conversation_audio.py', 'Run voice tests with npm run test:voice']);
  assert.deepEqual(memory.notesFromReport('## Notes for next time\n' + Array.from({ length: 8 }, (_, i) => `- n${i}`).join('\n')).length, 5);
  assert.deepEqual(memory.notesFromReport('no notes here'), []);
});

test('/team gives every fact-finding agent the whole STATUS page, the memory and the no-guessing rules', async () => {
  const t = setup();
  try {
    await t.room.handle('/remember Kokoro TTS uses sherpa-onnx on CPU');
    await t.room.handle('/team Plan the reply time fix');
    assert.equal(t.asked.length, 7);
    for (const { prompt } of t.asked) assert.match(prompt, /Never invent file names, functions, settings, numbers or test results/);
    for (const { prompt } of t.asked.slice(0, 6)) {
      assert.match(prompt, /Reply time ~3\.4–3\.7 s median/, 'the whole STATUS page, not just the first lines');
      assert.match(prompt, /1\. Kokoro TTS uses sherpa-onnx on CPU/);
    }
    assert.doesNotMatch(t.asked[6].prompt, /line 30/, 'the final summary works from notes, not the whole page again');
    assert.match(t.asked[6].prompt, /do not turn guesses into facts/);
  } finally { t.done(); }
});

test('workers get the memory and must write notes; /done learns them; /memory and /forget work', async () => {
  const t = setup({ answers: [true] });
  try {
    await t.room.handle('/remember Use voice/benchmark.py for TTS timing');
    await t.room.handle('/task codex Measure Kokoro threads');
    assert.equal(t.spawns.length, 1);
    const input = t.spawns[0].input;
    assert.match(input, /Start from the team memory below instead of re-exploring/);
    assert.match(input, /never claim something works without checking it/);
    assert.match(input, /"## Notes for next time" section/);
    assert.match(input, /Team memory \(checked facts[^\n]*\n1\. Use voice\/benchmark\.py for TTS timing/);

    const task = board.loadTasks(t.boardDir)[0];
    mkdirSync(board.paths(t.boardDir).reports, { recursive: true });
    writeFileSync(board.reportFiles(t.boardDir, task).board, '## Notes for next time\n- Kokoro threads are set by num_threads in voice/local_conversation_audio.py\n');
    await t.room.handle(`/done ${task.id}`);
    assert.match(t.out.join('\n'), /learned 1 fact from T-001/);

    t.out.length = 0;
    await t.room.handle('/memory');
    assert.match(t.out.join('\n'), / 1\. Use voice\/benchmark\.py for TTS timing[\s\S]* 2\. Kokoro threads are set by num_threads[\s\S]*\n(\x1b\[2m)?2\/40 facts/);
    await t.room.handle('/forget 1');
    assert.equal(memory.load(t.boardDir).length, 1);
    await t.room.handle('/forget all'); // asks first; the fake answers no
    assert.equal(memory.load(t.boardDir).length, 1);
  } finally { t.done(); }
});
