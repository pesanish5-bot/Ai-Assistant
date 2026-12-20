import { test } from "node:test";
import assert from "node:assert/strict";
import { changeVoiceMode, readVoiceMode, voiceModeAvailable } from "../lib/voiceMode.ts";

test("voice selection defaults to local; stored values are validated", () => {
  assert.equal(readVoiceMode(null), "local");
  assert.equal(readVoiceMode("fish"), "fish");
  assert.equal(readVoiceMode("grok"), "grok");
  assert.equal(readVoiceMode("unknown"), "local");
});
test("unconfigured paid providers cannot be selected and local remains available", () => {
  const available = { grok: false, fish: true };
  assert.equal(voiceModeAvailable("local", available), true);
  assert.equal(changeVoiceMode("local", "grok", false, available), "local");
  assert.equal(changeVoiceMode("local", "fish", false, available), "fish");
});
test("a connecting or live paid session must stop before switching", () => {
  const available = { grok: true, fish: true };
  assert.equal(changeVoiceMode("fish", "grok", true, available), "fish");
  assert.equal(changeVoiceMode("grok", "local", true, available), "grok");
  assert.equal(changeVoiceMode("fish", "grok", false, available), "grok");
  assert.equal(changeVoiceMode("grok", "local", false, available), "local");
});
