import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { TTS_VOICES } from "../core/voiceTuning.ts";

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
  const hudIds = TTS_VOICES.map(({ id }) => id);
  assert.deepEqual(hudIds, pythonVoiceKeys(source, "KOKORO_V1_VOICES"));
  assert.deepEqual(hudIds.slice(0, 4), pythonVoiceKeys(source, "KOKORO_VOICES"));
});
