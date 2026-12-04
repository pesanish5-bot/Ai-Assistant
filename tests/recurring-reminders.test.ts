import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createFileReminderStore } from "../core/reminders.ts";
import { nextOccurrence, parseRecurringReminder } from "../core/reminderRecurrence.ts";
import { createReminderSkill } from "../core/skills/reminderSkill.ts";
import { loadConfig } from "../core/config.ts";
import { MemoryLogger } from "../core/observability.ts";

const now = new Date("2026-03-07T15:00:00Z");
const zone = "America/New_York";
const parse = (message: string, time = now) => parseRecurringReminder(message, time, zone);

test("parses bounded intervals and daily, weekday and Monday schedules, both speakable orders", () => {
  for (const [message, expected] of [
    ["Remind me every day at 8 am to stretch", "2026-03-08T12:00:00.000Z"],
    ["Remind me to stretch every weekday at 08:30", "2026-03-09T12:30:00.000Z"],
    ["Remind me every Monday at 8 am to stretch", "2026-03-09T12:00:00.000Z"],
    ["Remind me to stretch every 5 minutes", "2026-03-07T15:05:00.000Z"],
    ["Remind me every 2 hours to stretch", "2026-03-07T17:00:00.000Z"],
    ["Remind me every 24 hours to stretch", "2026-03-08T15:00:00.000Z"],
  ]) assert.equal(parse(message)?.fireAt.toISOString(), expected, message);
  for (const invalid of ["remind me every day at 8 am", "remind me every 4 minutes to stretch",
    "remind me every 25 hours to stretch", "remind me every 1.5 hours to stretch", "remind me to stretch every weekday at 13 pm",
    "remind me every Monday at 8:63 to stretch", "remind me every 0 minutes to stretch"]) {
    assert.equal(parse(invalid), null, invalid);
  }
});

test("DST skips a missing wall time, uses the earlier overlap once, and keeps wall-clock hour", () => {
  assert.equal(parse("remind me every day at 2:30 am to stretch", new Date("2026-03-07T19:00:00Z"))?.fireAt.toISOString(),
    "2026-03-09T06:30:00.000Z");
  const fall = parse("remind me every day at 1:30 am to stretch", new Date("2026-10-31T15:00:00Z"))!;
  assert.equal(fall.fireAt.toISOString(), "2026-11-01T05:30:00.000Z");
  assert.equal(nextOccurrence(fall.repeat, fall.fireAt, new Date("2026-11-01T05:40:00Z")).toISOString(), "2026-11-02T06:30:00.000Z");
});

test("recurrence advances only after successful delivery, keeps its origin, and stops on cancellation", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-repeat-"));
  try {
    const store = createFileReminderStore(dir, () => now);
    const created = await store.create(parse("remind me every 5 minutes to stretch")!);
    const late = new Date("2026-03-07T15:16:00Z");
    const first = (await store.claimDue(late))!;
    assert.equal(first.id, created.id);
    await store.finishDelivery(first.id, first.deliveryId!, false, late);
    assert.equal((await store.list())[0].fireAt, "2026-03-07T15:05:00.000Z", "failed playback does not advance schedule");
    assert.equal(await store.claimDue(late), null, "retry still honors the lease");
    const retry = (await store.claimDue(new Date("2026-03-07T15:17:00Z")))!;
    const next = (await store.finishDelivery(retry.id, retry.deliveryId!, true, new Date("2026-03-07T15:17:30Z")))!;
    assert.equal(next.fireAt, "2026-03-07T15:20:00.000Z");
    assert.equal(next.id, created.id);
    assert.equal(await store.finishDelivery(retry.id, retry.deliveryId!, true, late), null);
    await store.cancel(next.id);
    assert.equal(await store.claimDue(new Date("2026-03-07T16:00:00Z")), null);
    assert.deepEqual(await store.list(), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("chat lists the recurrence and rejects invalid repeats instead of quietly creating a one-off", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-repeat-skill-"));
  try {
    const config = loadConfig({ BAKSHI_DATA_DIR: dir, BAKSHI_TIMEZONE: zone, BAKSHI_LLM_PROVIDER: "disabled" });
    const skill = createReminderSkill((dataDir) => createFileReminderStore(dataDir, () => now));
    const execute = (message: string) => skill.execute({ message, now, config, logger: new MemoryLogger() } as unknown as Parameters<typeof skill.execute>[0]);
    const created = await execute("remind me to stretch every weekday at 8 am");
    assert.equal(created.data.action, "created");
    assert.match(created.summary, /every weekday/i);
    assert.match((await execute("list reminders")).sections[0].items.join(" "), /every weekday/i);
    assert.equal((await execute("remind me to stretch every 4 minutes")).data.action, "needs_input");
    assert.equal((await execute("cancel reminder stretch")).data.action, "cancelled");
    assert.equal((await execute("list reminders")).data.reminders.length, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("weekday from Friday evening next fires Monday; Monday after 8 am rolls to next week", () => {
  // Friday 2026-03-06 20:00 local (EST) is 2026-03-07T01:00Z; the next weekday 8 am is Monday 8 am EDT.
  assert.equal(parse("remind me every weekday at 8 am to stretch", new Date("2026-03-07T01:00:00Z"))?.fireAt.toISOString(),
    "2026-03-09T12:00:00.000Z");
  // Monday 2026-03-09 09:00 local (EDT) is 2026-03-09T13:00Z; 8 am already passed, so the next Monday.
  assert.equal(parse("remind me every Monday at 8 am to stretch", new Date("2026-03-09T13:00:00Z"))?.fireAt.toISOString(),
    "2026-03-16T12:00:00.000Z");
});

test("cancelling a repeat by name removes the whole series after an occurrence has fired", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-repeat-cancel-"));
  try {
    const store = createFileReminderStore(dir, () => now);
    const created = await store.create(parse("remind me every 5 minutes to stretch")!);
    const first = (await store.claimDue(new Date("2026-03-07T15:06:00Z")))!;
    assert.equal(first.id, created.id);
    await store.finishDelivery(first.id, first.deliveryId!, true, new Date("2026-03-07T15:06:00Z"));
    assert.equal((await store.list())[0].fireAt, "2026-03-07T15:10:00.000Z", "the series advanced to its next occurrence");
    const config = loadConfig({ BAKSHI_DATA_DIR: dir, BAKSHI_TIMEZONE: zone, BAKSHI_LLM_PROVIDER: "disabled" });
    const skill = createReminderSkill(() => store);
    const result = await skill.execute({ message: "cancel reminder stretch", now, config, logger: new MemoryLogger() } as unknown as Parameters<typeof skill.execute>[0]);
    assert.equal(result.data.action, "cancelled");
    assert.deepEqual(await store.list(), [], "the whole series is gone");
    assert.equal(await store.claimDue(new Date("2026-03-07T16:00:00Z")), null, "no future occurrence remains");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
