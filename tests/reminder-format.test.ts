import test from 'node:test';
import assert from 'node:assert/strict';
import { countdown, when } from '../lib/reminderFormat.ts';

test('timer countdown rounds up, pads, adds hours and never goes negative', () => {
  assert.equal(countdown(65_000), '1:05');
  assert.equal(countdown(64_100), '1:05');
  assert.equal(countdown(999), '0:01');
  assert.equal(countdown(3_729_000), '1:02:09');
  assert.equal(countdown(-5_000), '0:00');
});

test('reminder time says today, tomorrow or the weekday', () => {
  const now = new Date(2026, 10, 22, 14, 0);
  assert.equal(when(new Date(2026, 10, 22, 18, 30), now), '18:30');
  assert.equal(when(new Date(2026, 10, 23, 7, 5), now), 'Tomorrow 07:05');
  assert.equal(when(new Date(2026, 10, 25, 9, 15), now), 'Wed 09:15');
});
