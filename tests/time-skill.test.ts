import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { MemoryLogger } from "../core/observability.ts";
import { MemoryPermissionGrantStore, PermissionService } from "../core/permissions.ts";
import { BakshiRuntime } from "../core/runtime.ts";
import { createTimeSkill } from "../core/skills/timeSkill.ts";
import { SkillRegistry } from "../core/skills/registry.ts";
import { IntentRouter } from "../core/skills/router.ts";

test("spoken clock word order routes locally without catching unrelated time questions", () => {
  const registry = new SkillRegistry();
  registry.register(createTimeSkill());
  const router = new IntentRouter(registry);
  for (const message of ["What time it is?", "What time it is now?", "What is time now?"]) {
    assert.deepEqual(router.route(message)?.target, { type: "skill", id: "time" }, message);
  }
  for (const message of ["What time does the match start?", "What is time dilation?"]) {
    assert.equal(router.route(message), null, message);
  }
});

test("Hindi, Hinglish and Bengali time questions route to the local clock", () => {
  const registry = new SkillRegistry();
  registry.register(createTimeSkill());
  const router = new IntentRouter(registry);
  for (const message of ["अभी क्या टाइम है?", "टाइम क्या हुआ है?", "कितने बजे हैं?", "abhi kya time hai", "kitne baje hain", "এখন কটা বাজে?", "সময় কত?"]) {
    assert.deepEqual(router.route(message)?.target, { type: "skill", id: "time" }, message);
  }
  assert.equal(router.route("टाइम मशीन क्या है?"), null);
});

test("the conversation prompt carries the local date and time in the configured zone", async () => {
  const { localDateTimeLine } = await import("../core/brain.ts");
  const line = localDateTimeLine(new Date("2026-12-05T06:04:07.000Z"), "Asia/Kolkata");
  assert.match(line, /Saturday, 5 December 2026, 11:34/);
  assert.match(line, /India Standard Time/);
  assert.match(line, /any language/);
});

test("time skill uses the configured timezone and an injected clock value", async () => {
  const skill = createTimeSkill();
  const now = new Date("2026-01-01T00:00:00.000Z");
  const result = await skill.execute({
    message: "What time is it?", requestId: "clock-test", now,
    config: { dataDir: ".bakshi", vaultDir: ".bakshi/vault", timezone: "Asia/Kolkata", github: { repositories: [] } },
    vault: {} as never, tools: {} as never, logger: new MemoryLogger(), priorResults: new Map(),
  });
  assert.equal(result.skill, "time");
  assert.equal(result.data.timezone, "Asia/Kolkata");
  assert.match(result.summary, /5:30\s*am/i);
  assert.equal(result.data.isoTimestamp, now.toISOString());
});

test("ordinary time question routes locally without an LLM key", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "bakshi-time-test-"));
  try {
    const runtime = new BakshiRuntime({
      config: { dataDir: directory, vaultDir: path.join(directory, "vault"), timezone: "Asia/Kolkata", github: { repositories: [] } },
      permissions: new PermissionService(new MemoryPermissionGrantStore()),
      logger: new MemoryLogger(),
    });
    const response = await runtime.execute({ message: "What time is it?" });
    assert.equal(response.status, "ok");
    if (response.status === "ok") {
      assert.equal(response.output.skill, "time");
      assert.equal((response.output.data as { timezone: string }).timezone, "Asia/Kolkata");
      assert.match(response.human, /^It's /);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
