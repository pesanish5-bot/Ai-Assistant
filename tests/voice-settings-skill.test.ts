import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createVoiceSettingsSkill } from "../core/skills/voiceSettingsSkill.ts";
import { IntentRouter } from "../core/skills/router.ts";
import { SkillRegistry } from "../core/skills/registry.ts";
import { readVoiceTuning } from "../core/voiceTuning.ts";

async function harness() {
  const dir = await mkdtemp(path.join(tmpdir(), "ultron-voice-skill-"));
  const file = path.join(dir, "state", "voice-tuning.json");
  const skill = createVoiceSettingsSkill(() => file);
  const registry = new SkillRegistry();
  registry.register(skill);
  const router = new IntentRouter(registry);
  const say = async (message: string) => (await skill.execute({ message, now: new Date() } as never)).summary;
  return { dir, file, router, say };
}

test("voice-setting phrases route to the skill; unrelated requests do not", async () => {
  const h = await harness();
  try {
    for (const yes of ["Speak faster", "talk slower please", "slow down", "change your voice to Onyx", "use a British voice",
      "next voice", "wait longer", "don't cut me off", "normal speed", "धीरे बोलो", "আস্তে বলো"]) {
      assert.equal(h.router.route(yes)?.target.id, "voice-settings", yes);
    }
    for (const no of ["What time is it?", "Open notepad", "speak to me about planets", "use the browser", "slow cooker recipes"]) {
      assert.notEqual(h.router.route(no)?.target.id, "voice-settings", no);
    }
  } finally {
    await rm(h.dir, { recursive: true, force: true });
  }
});

test("speed and wait change in steps within the HUD's limits", async () => {
  const h = await harness();
  try {
    assert.match(await h.say("speak faster"), /faster.*1\.10×/);
    assert.equal(readVoiceTuning(h.file).ttsSpeed, 1.1);
    for (let i = 0; i < 10; i++) await h.say("speak faster");
    assert.equal(readVoiceTuning(h.file).ttsSpeed, 1.4, "capped at the HUD maximum");
    assert.match(await h.say("speak faster"), /already as fast/i);
    assert.match(await h.say("normal speed"), /normal/i);
    assert.equal(readVoiceTuning(h.file).ttsSpeed, null);
    assert.match(await h.say("slow down"), /0\.90×/);
    assert.match(await h.say("wait longer"), /1\.0 s/);
    assert.equal(readVoiceTuning(h.file).endSilenceMs, 1000);
    assert.match(await h.say("answer quicker after I stop"), /0\.8 s/);
  } finally {
    await rm(h.dir, { recursive: true, force: true });
  }
});

test("voice names, British, next voice, and unknown names", async () => {
  const h = await harness();
  try {
    assert.match(await h.say("change your voice to Onyx"), /Onyx/);
    assert.equal(readVoiceTuning(h.file).ttsVoice, "onyx");
    assert.match(await h.say("use a British voice"), /George/);
    assert.equal(readVoiceTuning(h.file).ttsVoice, "george");
    await h.say("next voice");
    assert.equal(readVoiceTuning(h.file).ttsVoice, "lewis", "the voice after George");
    const unknown = await h.say("change your voice to Morgan Freeman");
    assert.match(unknown, /don't have that voice/i);
    assert.match(unknown, /Michael.*Daniel/);
    assert.equal(readVoiceTuning(h.file).ttsVoice, "lewis", "unchanged");
    const stored = JSON.parse(await readFile(h.file, "utf8")) as Record<string, unknown>;
    assert.deepEqual(Object.keys(stored).sort(), ["ttsVoice", "updatedAt"].sort());
  } finally {
    await rm(h.dir, { recursive: true, force: true });
  }
});
