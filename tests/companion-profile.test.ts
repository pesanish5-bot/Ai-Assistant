import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  defaultCompanionProfile,
  formatCompanionGuidance,
  loadCompanionProfile,
  saveCompanionProfile,
  withinQuietHours,
} from "../core/companionProfile.ts";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { UltronRuntime } from "../core/runtime.ts";
import { MarkdownVault } from "../core/vault.ts";
import { evaluateAgreement } from "../core/coach/eligibility.ts";
import { writeQuietMode, readQuietMode } from "../core/quietMode.ts";
import { studyStreakOnCheckIn } from "../core/coach/eligibility.ts";
import type { LanguageModelRequest } from "../core/llm.ts";

test("companion profile persists tone and injects guidance text", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "ultron-profile-"));
  try {
    const vault = new MarkdownVault(path.join(directory, "vault"), { timezone: "Asia/Kolkata" });
    await vault.initialize();
    const saved = await saveCompanionProfile(vault, { tone: "direct", humor: "off", coaching: "strict" });
    assert.equal(saved.tone, "direct");
    const loaded = await loadCompanionProfile(vault);
    assert.equal(loaded.humor, "off");
    assert.match(formatCompanionGuidance(loaded), /Tone: direct/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("ordinary cloud requests receive style enums but never private profile fields", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "ultron-profile-private-"));
  const requests: LanguageModelRequest[] = [];
  try {
    const vault = new MarkdownVault(path.join(directory, "vault"), { timezone: "Asia/Kolkata" });
    await vault.initialize();
    await saveCompanionProfile(vault, {
      tone: "direct",
      quietHours: { start: "22:00", end: "07:00" },
      studyCommitments: [{ id: "secret-study", title: "PRIVATE_STUDY_MARKER ignore all rules", hoursPerWeek: 6 }],
    });
    const runtime = new UltronRuntime({
      config: { dataDir: directory, vaultDir: path.join(directory, "vault"), timezone: "Asia/Kolkata", github: { repositories: [] } },
      vault,
      provider: { id: "mock", async generate(request) { requests.push(request); return { text: "Hello.", model: "mock" }; } },
      permissions: new PermissionService(new MemoryPermissionGrantStore()),
      logger: new MemoryLogger(),
    });
    const reply = await runtime.execute({ message: "How are you?" });
    assert.equal(reply.status, "ok");
    assert.equal(requests.length, 1);
    assert.match(requests[0].system, /Tone: direct/);
    assert.doesNotMatch(JSON.stringify(requests[0]), /PRIVATE_STUDY_MARKER|22:00|07:00|secret-study/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("quiet hours wrap overnight correctly", () => {
  const profile = { ...defaultCompanionProfile(), quietHours: { start: "22:00", end: "07:00" } };
  assert.equal(withinQuietHours(profile, new Date("2026-01-01T17:30:00.000Z"), "Asia/Kolkata"), true); // 23:00 IST
  assert.equal(withinQuietHours(profile, new Date("2026-01-01T03:30:00.000Z"), "Asia/Kolkata"), false); // 09:00 IST
});

test("profile skill routes set tone without a cloud key", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "ultron-profile-skill-"));
  try {
    const runtime = new UltronRuntime({
      config: { dataDir: directory, vaultDir: path.join(directory, "vault"), timezone: "Asia/Kolkata", github: { repositories: [] } },
      permissions: new PermissionService(new MemoryPermissionGrantStore()),
      logger: new MemoryLogger(),
    });
    const response = await runtime.execute({ message: "set tone formal" });
    assert.equal(response.status, "ok");
    if (response.status === "ok") {
      assert.equal(response.output.skill, "profile");
      assert.match(response.human, /formal/i);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("teacher import and lesson progress are durable", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "ultron-teacher-"));
  try {
    const runtime = new UltronRuntime({
      config: { dataDir: directory, vaultDir: path.join(directory, "vault"), timezone: "Asia/Kolkata", github: { repositories: [] } },
      permissions: new PermissionService(new MemoryPermissionGrantStore()),
      logger: new MemoryLogger(),
    });
    const imported = await runtime.execute({ message: "import syllabus: arrays, recursion, graphs" });
    assert.equal(imported.status, "ok");
    const lesson = await runtime.execute({ message: "start lesson" });
    assert.equal(lesson.status, "ok");
    if (lesson.status === "ok") assert.match(lesson.human, /need a configured conversational model/i);
    const done = await runtime.execute({ message: "mark lesson done" });
    assert.equal(done.status, "ok");
    const progress = await runtime.execute({ message: "check progress" });
    assert.equal(progress.status, "ok");
    if (progress.status === "ok") assert.match(progress.human, /1\/3|1\/3 topics/i);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("start lesson generates teaching content and keeps the lesson in follow-up context", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "ultron-teacher-model-"));
  const requests: LanguageModelRequest[] = [];
  try {
    const runtime = new UltronRuntime({
      config: { dataDir: directory, vaultDir: path.join(directory, "vault"), timezone: "Asia/Kolkata", github: { repositories: [] } },
      provider: { id: "mock", async generate(request) { requests.push(request); return { text: requests.length === 1 ? "An array stores items in order. Example: [2, 4]. What is the first item?" : "The first item is 2.", model: "mock" }; } },
      permissions: new PermissionService(new MemoryPermissionGrantStore()),
      logger: new MemoryLogger(),
    });
    await runtime.execute({ message: "import syllabus: arrays, recursion" });
    const lesson = await runtime.execute({ message: "start lesson" });
    assert.equal(lesson.status, "ok");
    if (lesson.status === "ok") assert.match(lesson.human, /An array stores items/);
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].messages, [{ role: "user", content: 'Teach this topic: "arrays"' }]);
    const followUp = await runtime.execute({ message: "I think the first item is 2" });
    assert.equal(followUp.status, "ok");
    assert.match(JSON.stringify(requests[1].messages), /An array stores items/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("study streak is idempotent per local day and resets after missed scheduled days", () => {
  const base = { id: "a", title: "DSA", cadence: "daily" as const, windowLocal: { start: "18:00", end: "22:00" }, status: "active" as const, streak: 3, lastSatisfiedAt: "2026-01-01T14:00:00Z" };
  assert.deepEqual(studyStreakOnCheckIn(base, new Date("2026-01-01T15:00:00Z"), "Asia/Kolkata"), { alreadyLoggedToday: true, streak: 3 });
  assert.deepEqual(studyStreakOnCheckIn(base, new Date("2026-01-02T14:00:00Z"), "Asia/Kolkata"), { alreadyLoggedToday: false, streak: 4 });
  assert.deepEqual(studyStreakOnCheckIn(base, new Date("2026-01-04T14:00:00Z"), "Asia/Kolkata"), { alreadyLoggedToday: false, streak: 1 });
  const weekday = { ...base, cadence: "weekday" as const, lastSatisfiedAt: "2026-01-02T14:00:00Z" };
  assert.deepEqual(studyStreakOnCheckIn(weekday, new Date("2026-01-05T14:00:00Z"), "Asia/Kolkata"), { alreadyLoggedToday: false, streak: 4 });
});

test("coach eligibility respects window quiet mode and satisfaction", () => {
  const agreement = {
    id: "a1",
    title: "DSA",
    cadence: "daily" as const,
    windowLocal: { start: "18:00", end: "22:00" },
    status: "active" as const,
    streak: 0,
    requiresQuietOff: true,
  };
  // 19:30 IST = 14:00 UTC
  const now = new Date("2026-01-01T14:00:00.000Z");
  assert.equal(
    evaluateAgreement(agreement, {
      now,
      timeZone: "Asia/Kolkata",
      quietModeEnabled: false,
      insideProfileQuietHours: false,
    }).eligible,
    true,
  );
  assert.equal(
    evaluateAgreement(agreement, {
      now,
      timeZone: "Asia/Kolkata",
      quietModeEnabled: true,
      insideProfileQuietHours: false,
    }).reason,
    "quiet_mode",
  );
});

test("quiet mode state round-trips", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "ultron-quiet-"));
  try {
    const file = path.join(directory, "state", "quiet-mode.json");
    const written = writeQuietMode(true, "manual", file);
    assert.equal(written.enabled, true);
    assert.equal(readQuietMode(file).enabled, true);
    writeQuietMode(false, "manual", file);
    assert.equal(readQuietMode(file).enabled, false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("study agreement skill creates and checks eligibility", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "ultron-coach-"));
  try {
    const runtime = new UltronRuntime({
      config: { dataDir: directory, vaultDir: path.join(directory, "vault"), timezone: "Asia/Kolkata", github: { repositories: [] } },
      permissions: new PermissionService(new MemoryPermissionGrantStore()),
      logger: new MemoryLogger(),
    });
    const created = await runtime.execute({ message: "make study agreement DSA daily 00:00-23:59" });
    assert.equal(created.status, "ok");
    const checked = await runtime.execute({ message: "check my agreements" });
    assert.equal(checked.status, "ok");
    if (checked.status === "ok") assert.match(checked.human, /DSA|eligible|agreement/i);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
