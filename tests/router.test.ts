import assert from "node:assert/strict";
import test from "node:test";
import { createInboxSkill } from "../core/skills/inboxSkill.ts";
import { createMetricsSkill } from "../core/skills/metricsSkill.ts";
import { createPlanSkill } from "../core/skills/planSkill.ts";
import { SkillRegistry } from "../core/skills/registry.ts";
import { IntentRouter } from "../core/skills/router.ts";
import type { SkillDefinition } from "../core/skills/types.ts";
import { createTrendsSkill } from "../core/skills/trendsSkill.ts";
import { createVaultSkill } from "../core/skills/vaultSkill.ts";
import { createVoiceSettingsSkill } from "../core/skills/voiceSettingsSkill.ts";

function createRouter() {
  const registry = new SkillRegistry();
  registry.register(createVaultSkill());
  registry.register(createInboxSkill());
  registry.register(createMetricsSkill());
  registry.register(createTrendsSkill());
  registry.register(createPlanSkill());
  const router = new IntentRouter(registry);
  router.registerWorkflow("morning", [{ phrases: ["good morning", "start my day", "शुभ प्रभात"], weight: 15 }], 5);
  return { registry, router };
}

test("natural language routes deterministically to focused skills", () => {
  const { router } = createRouter();
  const cases = [
    ["What needs me today?", "skill", "inbox"],
    ["How are things performing?", "skill", "metrics"],
    ["What's changed since yesterday?", "skill", "trends"],
    ["What should I work on?", "skill", "plan"],
    ["Remember that Brave is my browser", "skill", "vault"],
    ["Update entry 8dc0ed77-4c68-4cbd-a377-0c059792b76e to changed context", "skill", "vault"],
    ["Good morning", "workflow", "morning"],
    ["शुभ प्रभात", "workflow", "morning"],
    ["মনে রাখো that tea is ready", "skill", "vault"],
  ] as const;

  for (const [message, type, id] of cases) {
    const decision = router.route(message);
    assert.ok(decision, `Expected a route for: ${message}`);
    assert.deepEqual(decision.target, { type, id });
  }
  assert.equal(router.route("compose a symphony"), null);
  assert.equal(router.route("Can you remember what I said about the project?"), null);
  assert.equal(router.route("I wonder what's new in general"), null);
});

test("skill registry rejects malformed and duplicate definitions", () => {
  const { registry } = createRouter();
  assert.throws(() => registry.register({ ...createVaultSkill(), id: "Bad Skill" }), /Malformed skill id/);
  assert.throws(() => registry.register(createVaultSkill()), /already registered/);
});

function createVoiceSettingsRouter() {
  const registry = new SkillRegistry();
  registry.register(createVoiceSettingsSkill());
  return new IntentRouter(registry);
}

test("voice settings routes exact commands and command prefixes", () => {
  const router = createVoiceSettingsRouter();
  const exact = router.route("slow down");
  const prefix = router.route("slow down please");
  const target = { type: "skill", id: "voice-settings" };

  assert.ok(exact);
  assert.ok(prefix);
  assert.deepEqual(exact.target, target);
  assert.deepEqual(prefix.target, target);
  assert.equal(prefix.matchedPhrase, "slow down");
  assert.ok(exact.score > prefix.score);
  assert.equal(router.route("slow cooker recipes"), null);
  assert.equal(router.route("please slow down"), null);
});

test("uppercase voice commands with punctuation route like lowercase commands", () => {
  const router = createVoiceSettingsRouter();
  const decision = router.route("speak faster");

  assert.deepEqual(decision?.target, { type: "skill", id: "voice-settings" });
  assert.deepEqual(router.route("SPEAK FASTER!!"), decision);
});

function matchingSkill(id: string, weight: number): SkillDefinition {
  return {
    id,
    name: id,
    description: "Fixture for competing routes",
    routes: [{ phrases: ["shared command"], weight }],
    async execute() {
      throw new Error("Routing should not execute a skill");
    },
  };
}

test("the higher-scoring skill wins a shared route", () => {
  const registry = new SkillRegistry();
  registry.register(matchingSkill("alpha", 5));
  registry.register(matchingSkill("zulu", 10));
  const router = new IntentRouter(registry);

  assert.deepEqual(router.route("shared command")?.target, { type: "skill", id: "zulu" });
});

test("equal scores are resolved by skill id regardless of registration order", () => {
  for (const ids of [["zulu", "alpha"], ["alpha", "zulu"]]) {
    const registry = new SkillRegistry();
    for (const id of ids) {
      registry.register(matchingSkill(id, 10));
    }
    const router = new IntentRouter(registry);

    assert.deepEqual(router.route("shared command")?.target, { type: "skill", id: "alpha" });
  }
});

test("Hindi and Bengali voice commands route to voice settings", () => {
  const router = createVoiceSettingsRouter();
  for (const phrase of ["तेज़ बोलो", "আস্তে বলো"]) {
    assert.deepEqual(router.route(phrase)?.target, { type: "skill", id: "voice-settings" }, phrase);
  }
});

// Vowel signs are kept, so "ताज बोलो" (say Taj) no longer matches "तेज़ बोलो" (speak faster).
test("an unrelated Hindi phrase does not route to voice settings", () => {
  const router = createVoiceSettingsRouter();
  assert.equal(router.route("ताज बोलो"), null);
});

test("Hindi voice commands match with or without the nukta dot", () => {
  const router = createVoiceSettingsRouter();
  for (const phrase of ["तेज़ बोलो", "तेज बोलो", "तेज़ बोलो"]) {
    assert.deepEqual(router.route(phrase)?.target, { type: "skill", id: "voice-settings" }, phrase);
  }
});

test("empty and punctuation-only messages have no route", () => {
  const router = createVoiceSettingsRouter();
  for (const message of ["", "   ", "!?..."]) {
    assert.equal(router.route(message), null, JSON.stringify(message));
  }
});
