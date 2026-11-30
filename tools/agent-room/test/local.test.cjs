'use strict';
// Step 3: a free local model (Ollama) as the last helper, text only, this PC only.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtempSync, mkdirSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const providersModule = require('../providers.cjs');
const { createAsker } = require('../discussion.cjs');
const team = require('../team.cjs');
const { createRoom } = require('../room.cjs');

const { discover, ollamaChat, ollamaReadiness, describeProvider } = providersModule;
const json = (status, body) => ({ ok: status < 400, status, json: async () => body });

test('the local model is called on this PC only, text only, without thinking output', async () => {
  const calls = [];
  const text = await ollamaChat({ model: 'qwen3.5:4b', prompt: 'Hi', fetchFn: async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return json(200, { message: { content: '<think>hmm</think>\nHello there' }, done: true });
  } });
  assert.equal(text, 'Hello there');
  assert.equal(calls[0].url, 'http://127.0.0.1:11434/api/chat');
  assert.deepEqual({ ...calls[0].body, options: undefined }, { model: 'qwen3.5:4b', messages: [{ role: 'user', content: 'Hi' }], stream: false, think: false, options: undefined });
  assert.ok(!('tools' in calls[0].body), 'no tools are offered to the local model');
});

test('clear messages when Ollama is off or the model is missing', async () => {
  await assert.rejects(ollamaChat({ model: 'm', prompt: 'x', fetchFn: async () => { throw new TypeError('fetch failed'); } }), /Ollama is not running/);
  await assert.rejects(ollamaChat({ model: 'm', prompt: 'x', fetchFn: async () => json(404, { error: "model 'm' not found" }) }), /not downloaded\. Run: ollama pull m/);
  assert.equal(await ollamaReadiness({ model: 'qwen3.5:4b', fetchFn: async () => json(200, { models: [{ name: 'qwen3.5:4b' }] }) }), undefined);
  assert.match(await ollamaReadiness({ model: 'qwen3.5:4b', fetchFn: async () => json(200, { models: [] }) }), /ollama pull qwen3\.5:4b/);
  assert.match(await ollamaReadiness({ model: 'x', fetchFn: async () => { throw new Error('ECONNREFUSED'); } }), /not running/);
});

test('Ollama is found on F: or on PATH; otherwise /status says how to get it', () => {
  const found = discover({ env: { PATH: '' }, exists: file => file === 'F:\\ultron\\ollama\\ollama.exe' }).find(p => p.id === 'local');
  assert.equal(found.command, 'F:\\ultron\\ollama\\ollama.exe');
  assert.equal(found.model, 'qwen3.5:4b');
  const missing = discover({ env: { PATH: '' }, exists: () => false }).find(p => p.id === 'local');
  assert.match(describeProvider(missing), /Local\s+not installed — install with: Ollama/);
  assert.match(describeProvider({ ...found, notReady: 'Ollama is not running — start it from the Start menu' }), /Local\s+installed, Ollama is not running/);
});

test('the asker talks to the local model over its API, not a CLI', async () => {
  let cliCalls = 0;
  const ask = createAsker({ run: async () => { cliCalls++; return { code: 0, out: '', err: '' }; } });
  const local = { id: 'local', name: 'Local', model: 'qwen3.5:4b', chat: async (p, prompt) => `${p.model}: ${prompt.length}` };
  assert.equal(await ask(local, 'abcd'), 'qwen3.5:4b: 4');
  assert.equal(cliCalls, 0);
});

test('Local is the last backup for every role, so work continues when all plans are resting', () => {
  for (const role of team.definitions) assert.deepEqual(role.backups.at(-1), { provider: 'local', model: 'qwen3.5:4b' }, role.id);
  const providers = discover({ env: { PATH: 'C:\\fake' }, exists: () => true });
  const all = new Set(['codex', 'claude', 'deepseek', 'agy', 'local']);
  const restingFor = id => (id === 'local' ? undefined : { until: '2999-01-01T00:00:00Z' });
  const roles = team.teamProfiles(providers, all, new Set(), {}, { restingFor });
  assert.equal(roles.length, team.definitions.filter(r => !r.optional).length);
  for (const role of roles) {
    assert.equal(role.id, 'local');
    assert.equal(role.model, 'qwen3.5:4b');
    assert.match(role.name, /\(Local standing in\)$/);
  }
  // Not downloaded / not running: Local is skipped like any unavailable helper.
  const notReady = providers.map(p => (p.id === 'local' ? { ...p, notReady: 'Ollama is not running' } : p));
  assert.deepEqual(team.teamProfiles(notReady, all, new Set(), {}, { restingFor }), []);
});

test('in the room: Local shows its state, joins chat last, and is never started as a worker', async () => {
  const root = mkdtempSync(join(tmpdir(), 'agent-room-local-'));
  try {
    const repoRoot = join(root, 'ultron', 'Ai-Assistant');
    mkdirSync(repoRoot, { recursive: true });
    const out = [], asked = [];
    let readiness = 'Ollama is not running — start it from the Start menu';
    const room = createRoom({
      repoRoot, mainRepo: repoRoot, workRoot: join(root, 'ultron'), codexUsage: null,
      providers: discover({ env: { PATH: 'C:\\fake' }, exists: () => true }),
      localReadiness: async () => readiness,
      ask: async provider => { asked.push(provider.id); if (provider.id !== 'local') throw new Error('Offline'); return 'local answer'; },
      print: t => out.push(String(t)),
    });
    await room.handle('/status');
    assert.match(out.join('\n'), /Local\s+installed, Ollama is not running/);
    await room.handle('Summarise this');
    assert.ok(!asked.includes('local'), 'Local is skipped while Ollama is off');
    readiness = undefined;
    await room.checkSignIns();
    asked.length = 0;
    await room.handle('Summarise this');
    assert.deepEqual(asked, ['codex', 'claude', 'deepseek', 'agy', 'local'], 'Local is tried last');
    assert.match(out.join('\n'), /local answer/);
    await assert.rejects(room.handle('/task local Write docs'), /Use \/task codex\|deepseek\|agy\|claude/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
