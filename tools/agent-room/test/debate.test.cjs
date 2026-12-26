'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { advisers, debate, joinPaste, render } = require('../debate.cjs');
const { discover } = require('../providers.cjs');

const pair = [{ name: 'Claude' }, { name: 'Astra' }];
const fake = (calls, fail = () => false) => async (who, prompt) => {
  calls.push({ who: who.name, prompt });
  if (fail(who, prompt)) throw new Error('usage limit');
  return prompt.includes('reply with only: AGREE') ? 'AGREE' : `${who.name} text ${calls.length}`;
};

test('first answers are independent, then each sees the other, and the one who did not write the result checks it', async () => {
  const calls = [];
  const r = await debate({ question: 'Q?', pair, first: 1, invoke: fake(calls) });
  assert.deepEqual(calls.map(c => c.who), ['Claude', 'Astra', 'Claude', 'Astra', 'Astra', 'Claude']);
  assert.doesNotMatch(calls[0].prompt + calls[1].prompt, /’s answer\n/);
  assert.match(calls[2].prompt, /# Astra’s answer\nAstra text 2/);
  assert.match(calls[3].prompt, /# Claude’s answer\nClaude text 1/);
  assert.equal(r.agreed, true);
  assert.match(render('Q?', pair, r), /## Result[\s\S]*Claude agrees/);
});

test('when one adviser is out, the other is shown as a single opinion, never as a debate', async () => {
  const r = await debate({ question: 'Q?', pair, invoke: fake([], who => who.name === 'Astra') });
  assert.equal(r.result, undefined);
  assert.equal(r.only, 0);
  assert.match(render('Q?', pair, r), /Claude’s opinion alone/);
});

test('an unchecked result says so, and a correction is not counted as agreement', async () => {
  const unchecked = await debate({ question: 'Q?', pair, invoke: fake([], (_, p) => p.includes('reply with only: AGREE')) });
  assert.match(render('Q?', pair, unchecked), /nobody checked/);
  const r = await debate({ question: 'Q?', pair, invoke: async (_, p) => p.includes('reply with only: AGREE') ? 'I do not agree: the price is wrong.' : 'x' });
  assert.equal(r.agreed, false);
  assert.match(render('Q?', pair, r), /the price is wrong/);
});

test('both advisers can search but get no files, shell or other tools', () => {
  const [claude, astra] = advisers(discover({ env: { PATH: 'C:\\fake' }, exists: () => true }));
  assert.equal(claude.args[claude.args.indexOf('--tools') + 1], 'WebSearch');
  for (const a of ['features.shell_tool=false', 'read-only', 'web_search="live"', 'gpt-6.3-astra']) assert.ok(astra.args.includes(a), a);
  assert.equal(astra.args.at(-1), '-');
});

test('a pasted text with many lines is one question', async () => {
  const got = [];
  const line = joinPaste(t => got.push(t), 20);
  ['one', '', 'two'].forEach(line);
  await new Promise(r => setTimeout(r, 60));
  assert.deepEqual(got, ['one\n\ntwo']);
});
