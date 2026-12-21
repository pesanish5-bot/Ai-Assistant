import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { TTS_VOICES } from "../core/voiceTuning.ts";
import { parsePremiumVoice } from "../core/premiumSpeech.ts";

function pythonVoiceKeys(source: string, name: string): string[] {
  const literal = new RegExp("^" + name + "(?:\\s*:\\s*dict\\[str, int\\])?\\s*=\\s*\\{([^}]*)\\}", "m").exec(source);
  assert.ok(literal, name + " must be a dict literal");
  return literal[1].split(",").map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    const key = /^"([a-z]+)"\s*:\s*\d+$/.exec(entry);
    assert.ok(key, name + " has an invalid voice entry");
    return key[1];
  });
}

test("HUD English voice order matches Kokoro v1.0 and its first four match the legacy model", async () => {
  const source = await readFile(new URL("../voice/tuning.py", import.meta.url), "utf8");
  // Paid voices (Grok, Fish) come after the local ones and are not Kokoro voices.
  const hudIds = TTS_VOICES.map(({ id }) => id).filter((id) => parsePremiumVoice(id) === null);
  assert.deepEqual(hudIds, pythonVoiceKeys(source, "KOKORO_V1_VOICES"));
  assert.deepEqual(hudIds.slice(0, 4), pythonVoiceKeys(source, "KOKORO_VOICES"));
});

test("HUD paid voices match the voice host's PREMIUM_VOICE_IDS", async () => {
  const source = await readFile(new URL("../voice/tuning.py", import.meta.url), "utf8");
  const literal = /^PREMIUM_VOICE_IDS = frozenset\(\{([^}]*)\}\)/m.exec(source);
  assert.ok(literal, "PREMIUM_VOICE_IDS must be a frozenset literal");
  const python = [...literal[1].matchAll(/"([a-z-]+)"/g)].map((match) => match[1]).sort();
  const hud = TTS_VOICES.map(({ id }) => id).filter((id) => parsePremiumVoice(id) !== null).sort();
  assert.deepEqual(hud, python);
});
