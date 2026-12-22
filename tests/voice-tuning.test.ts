import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readVoiceTuning, TTS_VOICES, writeVoiceTuning } from "../core/voiceTuning.ts";
import { GET, POST } from "../app/api/voice/tuning/route.ts";
import { SkillRegistry } from "../core/skills/registry.ts";
import { IntentRouter } from "../core/skills/router.ts";
import { createVoiceSettingsSkill } from "../core/skills/voiceSettingsSkill.ts";

test("voice tuning falls back to defaults and validates every write", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-tuning-"));
  const file = path.join(dir, "state", "voice-tuning.json");
  try {
    assert.deepEqual(readVoiceTuning(file).endSilenceMs, null);
    await writeFile(path.join(dir, "broken.json"), "{oops");
    assert.equal(readVoiceTuning(path.join(dir, "broken.json")).ttsSpeed, null);

    const saved = writeVoiceTuning({ endSilenceMs: 1000, ttsSpeed: 1.123 }, file);
    assert.equal(saved.endSilenceMs, 1000);
    assert.equal(saved.ttsSpeed, 1.12);
    // The voice host reads plain numbers; nulls are omitted so it uses its defaults.
    const reset = writeVoiceTuning({ endSilenceMs: null }, file);
    assert.equal(reset.endSilenceMs, null);
    assert.equal(reset.ttsSpeed, 1.12);
    assert.deepEqual(Object.keys(JSON.parse(await readFile(file, "utf8"))).sort(), ["ttsSpeed", "updatedAt"]);

    for (const bad of [{ endSilenceMs: 499 }, { endSilenceMs: 2001 }, { endSilenceMs: 800.5 }, { ttsSpeed: 0.5 }, { ttsSpeed: Number.NaN }]) {
      assert.throws(() => writeVoiceTuning(bad, file), RangeError);
    }
    assert.equal(readVoiceTuning(file).ttsSpeed, 1.12, "a rejected write changes nothing");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("tuning API: HUD same-origin writes only, strict input, effective values", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-tuning-api-"));
  const oldDir = process.env.BAKSHI_DATA_DIR;
  process.env.BAKSHI_DATA_DIR = dir;
  const url = "http://localhost:3000/api/voice/tuning";
  const hud = { Origin: "http://localhost:3000", "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" };
  const post = (body: unknown, headers: Record<string, string> = hud) =>
    POST(new Request(url, { method: "POST", headers, body: JSON.stringify(body) }));
  try {
    const initial = await (await GET(new Request(url))).json();
    assert.equal(initial.endSilenceMs, null);
    assert.equal(initial.effective.endSilenceMs, 800);

    assert.equal((await post({ endSilenceMs: 900 }, { "Content-Type": "application/json" })).status, 401);
    assert.equal((await post({ endSilenceMs: 900 }, { ...hud, "Sec-Fetch-Site": "cross-site" })).status, 401);
    assert.equal((await post({ endSilenceMs: 900 }, { ...hud, Origin: "https://evil.example" })).status, 403);
    assert.equal((await post({ endSilenceMs: 900, extra: 1 })).status, 400);
    assert.equal((await post({ endSilenceMs: "900" })).status, 400);
    assert.equal((await post({ endSilenceMs: 100 })).status, 400);

    const ok = await post({ endSilenceMs: 950, ttsSpeed: 1.1 });
    assert.equal(ok.status, 200);
    const saved = await ok.json();
    assert.equal(saved.effective.endSilenceMs, 950);
    assert.equal(saved.effective.ttsSpeed, 1.1);
    const back = await (await post({ endSilenceMs: null })).json();
    assert.equal(back.effective.endSilenceMs, 800);
    assert.equal(back.ttsSpeed, 1.1);
  } finally {
    if (oldDir === undefined) delete process.env.BAKSHI_DATA_DIR; else process.env.BAKSHI_DATA_DIR = oldDir;
    await rm(dir, { recursive: true, force: true });
  }
});

test("voice choice: only Bakshi's built-in voices, stored by id, Michael by default", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-voice-choice-"));
  const file = path.join(dir, "state", "voice-tuning.json");
  try {
    assert.deepEqual(TTS_VOICES.map((voice) => voice.id), ["michael", "adam", "george", "lewis", "onyx", "fenrir", "echo", "eric", "liam", "puck", "fable", "daniel", "heart", "bella", "emma", "grok-eve", "grok-ara", "grok-rex", "grok-sal", "grok-leo", "fish"]);
    assert.equal(readVoiceTuning(file).ttsVoice, null);
    assert.equal(writeVoiceTuning({ ttsVoice: "grok-eve" }, file).ttsVoice, "grok-eve", "a paid voice is stored like any other");
    assert.equal(writeVoiceTuning({ ttsVoice: "george" }, file).ttsVoice, "george");
    assert.equal(JSON.parse(await readFile(file, "utf8")).ttsVoice, "george");
    for (const bad of ["George", "nova", "../x", ""]) {
      assert.throws(() => writeVoiceTuning({ ttsVoice: bad as never }, file), RangeError);
    }
    assert.equal(readVoiceTuning(file).ttsVoice, "george", "a rejected write changes nothing");
    await writeFile(file, JSON.stringify({ ttsVoice: "nova", updatedAt: "x" }));
    assert.equal(readVoiceTuning(file).ttsVoice, null, "unknown stored voice falls back to the default");
    const reset = writeVoiceTuning({ ttsVoice: null }, file);
    assert.equal(reset.ttsVoice, null);
    assert.equal("ttsVoice" in JSON.parse(await readFile(file, "utf8")), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("tuning API: voice choice is validated and reported with its options", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-voice-choice-api-"));
  const oldDir = process.env.BAKSHI_DATA_DIR;
  process.env.BAKSHI_DATA_DIR = dir;
  const url = "http://localhost:3000/api/voice/tuning";
  const hud = { Origin: "http://localhost:3000", "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" };
  const post = (body: unknown, headers: Record<string, string> = hud) =>
    POST(new Request(url, { method: "POST", headers, body: JSON.stringify(body) }));
  try {
    const initial = await (await GET(new Request(url))).json();
    assert.equal(initial.effective.ttsVoice, "michael");
    assert.equal(initial.effective.ttsHindiVoice, "omega");
    assert.deepEqual(initial.limits.ttsHindiVoice.map((voice: { id: string }) => voice.id), ["omega", "psi", "alpha", "beta"]);
    assert.deepEqual(initial.limits.ttsVoice.map((voice: { id: string }) => voice.id).slice(0, 4), ["michael", "adam", "george", "lewis"]);
    assert.equal((await post({ ttsVoice: "lewis" }, { "Content-Type": "application/json" })).status, 401);
    assert.equal((await post({ ttsVoice: 9 })).status, 400);
    assert.equal((await post({ ttsVoice: "nova" })).status, 400);
    const ok = await (await post({ ttsVoice: "lewis" })).json();
    assert.equal(ok.effective.ttsVoice, "lewis");
    assert.equal(ok.effective.endSilenceMs, 800, "other settings are untouched");
    assert.equal((await (await post({ ttsVoice: null })).json()).effective.ttsVoice, "michael");
    assert.equal((await post({ ttsHindiVoice: "psi" }, { "Content-Type": "application/json" })).status, 401);
    assert.equal((await post({ ttsHindiVoice: 34 })).status, 400);
    assert.equal((await post({ ttsHindiVoice: "lewis" })).status, 400);
    const hindi = await (await post({ ttsHindiVoice: "beta", ttsVoice: "george" })).json();
    assert.equal(hindi.effective.ttsHindiVoice, "beta");
    assert.equal(hindi.effective.ttsVoice, "george");
    assert.equal(readVoiceTuning().ttsHindiVoice, "beta");
    const reset = await (await post({ ttsHindiVoice: null })).json();
    assert.equal(reset.effective.ttsHindiVoice, "omega");
    assert.equal(reset.effective.ttsVoice, "george");
    assert.equal(initial.effective.ttsBengaliVoice, "bn1");
    assert.equal(initial.limits.ttsBengaliVoice.length, 16);
    assert.equal((await post({ ttsBengaliVoice: "bn17" })).status, 400);
    assert.equal((await post({ ttsBengaliVoice: "psi" })).status, 400);
    const bengali = await (await post({ ttsBengaliVoice: "bn4" })).json();
    assert.equal(bengali.effective.ttsBengaliVoice, "bn4");
    assert.equal(readVoiceTuning().ttsBengaliVoice, "bn4");
    assert.equal((await (await post({ ttsBengaliVoice: null })).json()).effective.ttsBengaliVoice, "bn1");
  } finally {
    if (oldDir === undefined) delete process.env.BAKSHI_DATA_DIR; else process.env.BAKSHI_DATA_DIR = oldDir;
    await rm(dir, { recursive: true, force: true });
  }
});

test("a talk language is saved by a whole spoken sentence only, and Auto clears it", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bakshi-talk-"));
  const file = path.join(dir, "voice-tuning.json");
  try {
    const skill = createVoiceSettingsSkill(() => file);
    const skills = new SkillRegistry();
    skills.register(skill);
    const router = new IntentRouter(skills);
    const say = async (message: string) => {
      if (!router.route(message)) return "not a setting";
      await skill.execute({ message, now: new Date() } as never);
      return readVoiceTuning(file).talkLanguage;
    };
    assert.equal(await say("Talk to me in Hindi, please."), "hi");
    assert.equal(await say("বাংলায় কথা বলো"), "bn");
    assert.equal(await say("मुझसे हिंदी में बात करो"), "hi");
    assert.equal(await say("speak Hindi words for hello"), "not a setting");
    assert.equal(await say("ऑटो लैंग्वेज"), null);
    assert.equal(await say("speak English"), "en");
    assert.throws(() => writeVoiceTuning({ talkLanguage: "fr" as never }, file), RangeError);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
