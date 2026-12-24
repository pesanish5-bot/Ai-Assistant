import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFileReminderStore, parseRelativeDelay, parseAbsoluteReminder } from '../core/reminders.ts';
import { POST } from '../app/api/reminders/delivery/route.ts';
import { GET as listUpcoming } from '../app/api/reminders/route.ts';
import { BakshiRuntime } from '../core/runtime.ts';
import { MemoryLogger } from '../core/observability.ts';

test('reminders preserve concurrent creates, overdue items, and pending capacity', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'bakshi-reminders-'));
  try {
    const now = new Date('2026-11-19T04:00:00Z');
    const clock = () => now;
    const store = createFileReminderStore(dir, clock);
    const fireAt = new Date(now.getTime() + 10000);
    const rows = await Promise.all(Array.from({ length: 12 }, (_, i) =>
      createFileReminderStore(dir, clock).create({ kind: 'timer', text: `timer ${i}`, fireAt })));
    assert.equal((await store.list()).length, 12);
    const due = await store.claimDue(new Date(fireAt.getTime() + 1));
    assert.ok(due?.deliveryId);
    assert.equal((await store.list()).length, 12);
    assert.equal(await store.finishDelivery(due!.id, 'wrong-attempt', true), null);
    await store.finishDelivery(due!.id, due!.deliveryId!, false);
    assert.equal((await store.list()).length, 12, 'failed playback is not delivered');
    await store.cancel(rows[1].id);
    assert.equal((await store.list()).length, 11);
    const next = await store.claimDue(new Date(fireAt.getTime() + 100000));
    assert.ok(next);
    await store.finishDelivery(next!.id, next!.deliveryId!, true);
    assert.equal((await store.list()).length, 10);
    assert.equal(await store.finishDelivery(next!.id, next!.deliveryId!, true), null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('damaged reminder file is not silently replaced by an empty schedule', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'bakshi-reminders-'));
  try {
    await mkdir(path.join(dir, 'state'));
    const file = path.join(dir, 'state/reminders.json');
    await writeFile(file, 'damaged');
    await assert.rejects(createFileReminderStore(dir).create({ kind: 'timer', text: 'test', fireAt: new Date(Date.now() + 10000) }));
    assert.equal(await readFile(file, 'utf8'), 'damaged');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('timer parser supports spoken forms and rejects unsafe or missing durations', () => {
  const now = new Date('2026-11-19T04:00:00Z');
  for (const input of ['set a timer for 5 minutes', 'remind me in 5 minutes to stretch', 'remind me to stretch in 5 minutes']) {
    assert.equal(parseRelativeDelay(input, now)?.fireAt.toISOString(), '2026-11-19T04:05:00.000Z');
  }
  assert.equal(parseRelativeDelay('set a timer for 0 seconds', now), null);
  assert.equal(parseRelativeDelay('set a timer for 900 hours', now), null);
  assert.equal(parseAbsoluteReminder('remind me to stretch at 10 am', now, 'Asia/Kolkata')?.fireAt.toISOString(), '2026-11-19T04:30:00.000Z');
  assert.equal(parseAbsoluteReminder('remind me to stretch at 9 am', new Date('2026-03-07T15:00:00Z'), 'America/New_York')?.fireAt.toISOString(), '2026-03-08T13:00:00.000Z');
});

test('relative reminders accept English number words and preserve reminder text', () => {
  const now = new Date('2026-11-19T04:00:00Z');
  const cases = [
    { input: 'remind me in twenty minutes to drink water', kind: 'reminder', text: 'drink water', time: '04:20:00' },
    { input: 'remind me to read for twenty minutes in Twenty-Five minutes', kind: 'reminder', text: 'read for twenty minutes', time: '04:25:00' },
    { input: 'set a timer for twenty five minutes', kind: 'timer', text: 'Timer finished', time: '04:25:00' },
    { input: 'set an alarm in an hour', kind: 'alarm', text: 'Reminder', time: '05:00:00' },
    { input: 'set a timer for a minute', kind: 'timer', text: 'Timer finished', time: '04:01:00' },
    { input: 'set a timer for one hour 2 minutes fifty-nine seconds', kind: 'timer', text: 'Timer finished', time: '05:02:59' },
    { input: 'remind me in 20 minutes to drink water', kind: 'reminder', text: 'drink water', time: '04:20:00' },
    { input: 'remind me to 20 minutes to check back in an hour', kind: 'reminder', text: 'check back in an hour', time: '04:20:00' },
  ];
  for (const { input, kind, text, time } of cases) {
    assert.deepEqual(parseRelativeDelay(input, now), { kind, text, fireAt: new Date(`2026-11-19T${time}Z`) }, input);
  }
  for (const input of ['set a timer for blorf minutes', 'set a timer for sixty minutes', 'set a timer for two seconds']) {
    assert.equal(parseRelativeDelay(input, now), null, input);
  }
});

test('active reminders are never evicted to make space for a new timer', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'bakshi-capacity-'));
  try {
    const store = createFileReminderStore(dir);
    const row = await store.create({ kind: 'timer', text: 'existing', fireAt: new Date(Date.now() + 10000) });
    const file = path.join(dir, 'state/reminders.json');
    await writeFile(file, JSON.stringify({ reminders: Array.from({ length: 200 }, (_, i) => ({ ...row, id: String(i) })) }));
    await assert.rejects(store.create({ kind: 'timer', text: 'new', fireAt: new Date(Date.now() + 10000) }), /limit reached/);
    assert.equal((await store.list()).length, 200);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('native reminder bridge rejects browser calls and binds delivery acknowledgements', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'bakshi-delivery-'));
  const oldDir = process.env.BAKSHI_DATA_DIR;
  const oldToken = process.env.BAKSHI_LOCAL_EVENT_TOKEN;
  process.env.BAKSHI_DATA_DIR = dir;
  process.env.BAKSHI_LOCAL_EVENT_TOKEN = 'test-only-native-reminder-token-12345';
  const request = (body: object, token?: string, origin?: string) => new Request('http://localhost:3000/api/reminders/delivery', {
    method: 'POST', body: JSON.stringify(body), headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(origin ? { Origin: origin } : {}),
    },
  });
  try {
    assert.equal((await POST(request({ action: 'claim' }))).status, 401);
    assert.equal((await POST(request({ action: 'claim' }, 'wrong'))).status, 401);
    assert.equal((await POST(request({ action: 'claim' }, process.env.BAKSHI_LOCAL_EVENT_TOKEN, 'https://untrusted.example'))).status, 403);
    assert.equal((await POST(request({ action: 'finish', id: '../../secret' }, process.env.BAKSHI_LOCAL_EVENT_TOKEN))).status, 400);
    const store = createFileReminderStore(dir);
    const item = await store.create({ kind: 'timer', text: 'private-local-text', fireAt: new Date(Date.now() + 10000) });
    const file = path.join(dir, 'state/reminders.json');
    const doc = JSON.parse(await readFile(file, 'utf8'));
    doc.reminders[0].fireAt = new Date(Date.now() - 1000).toISOString();
    await writeFile(file, JSON.stringify(doc));
    const claims = await Promise.all([1, 2].map(() => POST(request({ action: 'claim' }, process.env.BAKSHI_LOCAL_EVENT_TOKEN))));
    const values = await Promise.all(claims.map((r) => r.json()));
    assert.equal(values.filter((v) => v.reminder).length, 1);
    const claimed = values.find((v) => v.reminder)!.reminder;
    assert.equal(claimed.id, item.id);
    const ack = await POST(request({ action: 'finish', id: item.id, deliveryId: claimed.deliveryId, spoken: true }, process.env.BAKSHI_LOCAL_EVENT_TOKEN));
    assert.equal(ack.status, 200);
    assert.equal((await store.list()).length, 0);
  } finally {
    if (oldDir === undefined) delete process.env.BAKSHI_DATA_DIR; else process.env.BAKSHI_DATA_DIR = oldDir;
    if (oldToken === undefined) delete process.env.BAKSHI_LOCAL_EVENT_TOKEN; else process.env.BAKSHI_LOCAL_EVENT_TOKEN = oldToken;
    await rm(dir, { recursive: true, force: true });
  }
});

test('timer chat routes locally, persists, lists and cancels without an LLM', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'bakshi-timer-chat-'));
  try {
    const runtime = new BakshiRuntime({ config: { dataDir: dir, vaultDir: path.join(dir, 'vault'), timezone: 'Asia/Kolkata', github: { repositories: [] } }, logger: new MemoryLogger() });
    for (const duration of ['5 minutes', 'five minutes']) {
      const result = await runtime.execute({ message: `set a timer for ${duration}`, sessionId: 'test' });
      assert.match(JSON.stringify(result), /Timer finished/);
      assert.equal((await createFileReminderStore(dir).list()).length, 1);
      assert.match(JSON.stringify(await runtime.execute({ message: 'list timers', sessionId: 'test' })), /Timer finished/);
      await runtime.execute({ message: 'cancel timer', sessionId: 'test' });
      assert.equal((await createFileReminderStore(dir).list()).length, 0);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('polite or wake-word reminders route locally too (tester test C8)', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'bakshi-polite-reminder-'));
  try {
    const runtime = new BakshiRuntime({ config: { dataDir: dir, vaultDir: path.join(dir, 'vault'), timezone: 'Asia/Kolkata', github: { repositories: [] } }, logger: new MemoryLogger() });
    const said = [
      'Can you remind me in 5 minutes to drink water?',
      'Hey Bakshi, remind me in 5 minutes to drink water.',
      'Please remind me after 5 minutes to drink water',
      'Could you please set a timer for 5 minutes',
      'Can you remind me of 2 minutes to drink water?',
    ];
    for (const [index, message] of said.entries()) {
      const result = await runtime.execute({ message, sessionId: 'test' });
      assert.equal(result.status, 'ok', message);
      // Reminders ring in Quiet Mode too; the confirmation must not say otherwise (sprint P1-14).
      if (index === 0) assert.match('human' in result ? result.human : '', /even in Quiet Mode/);
      assert.equal((await createFileReminderStore(dir).list()).length, index + 1, message);
    }
    const texts = (await createFileReminderStore(dir).list()).map(reminder => reminder.text);
    assert.deepEqual(texts.slice(0, 3), ['drink water', 'drink water', 'drink water']);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('HUD reminder list is same-origin only, sorted, and hides delivery leases', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'bakshi-upcoming-'));
  const oldDir = process.env.BAKSHI_DATA_DIR;
  process.env.BAKSHI_DATA_DIR = dir;
  const get = (origin?: string) => listUpcoming(new Request('http://localhost:3000/api/reminders', {
    headers: origin ? { Origin: origin } : {},
  }));
  try {
    assert.equal((await get('https://untrusted.example')).status, 403);
    const empty = await (await get()).json();
    assert.deepEqual(empty, { upcoming: [], total: 0 });
    const store = createFileReminderStore(dir);
    const later = await store.create({ kind: 'reminder', text: 'call home', fireAt: new Date(Date.now() + 60 * 60_000) });
    const soon = await store.create({ kind: 'timer', text: 'Timer finished', fireAt: new Date(Date.now() + 5 * 60_000) });
    await store.cancel((await store.create({ kind: 'alarm', text: 'gone', fireAt: new Date(Date.now() + 1000 * 60) })).id);
    const body = await (await get('http://localhost:3000')).json();
    assert.equal(body.total, 2);
    assert.deepEqual(body.upcoming.map((r: { id: string }) => r.id), [soon.id, later.id]);
    assert.deepEqual(Object.keys(body.upcoming[0]).sort(), ['fireAt', 'id', 'kind', 'text']);
  } finally {
    if (oldDir === undefined) delete process.env.BAKSHI_DATA_DIR; else process.env.BAKSHI_DATA_DIR = oldDir;
    await rm(dir, { recursive: true, force: true });
  }
});

test('"after"/"of" only right after the command, and spoken numbers after "after" (reliability sprint P1-14)', () => {
  const now = new Date('2026-12-19T10:00:00Z');
  const minutes = (message: string) => {
    const parsed = parseRelativeDelay(message, now);
    return parsed ? [(parsed.fireAt.getTime() - now.getTime()) / 60_000, parsed.text] : null;
  };
  assert.deepEqual(minutes('remind me in 5 minutes to take a break after two hours'), [5, 'take a break after two hours']);
  assert.deepEqual(minutes('remind me after twenty five minutes to stretch'), [25, 'stretch']);
  assert.deepEqual(minutes('remind me of twenty-five minutes to stretch'), [25, 'stretch']);
  assert.deepEqual(minutes('remind me to drink water after 5 minutes'), [5, 'drink water']);
  assert.deepEqual(minutes('remind me to drink water after twenty minutes'), [20, 'drink water']);
});

test('a call-back that is too late is not spoken or listed any more', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'bakshi-reminders-'));
  try {
    let now = new Date('2026-11-19T04:00:00Z');
    const store = createFileReminderStore(dir, () => now);
    const later = (ms: number) => new Date(now.getTime() + ms);
    await store.create({ kind: 'reminder', text: 'YouTube is open', fireAt: later(1_000), expiresAt: later(90_000) });
    await store.create({ kind: 'reminder', text: 'call home', fireAt: later(1_000) });
    assert.equal((await store.list()).length, 2);
    now = later(5 * 3_600_000);
    assert.deepEqual((await store.list()).map(({ text }) => text), ['call home']);
    assert.equal((await store.claimDue(now))?.text, 'call home');
    assert.equal(await store.claimDue(now), null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
