import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  clearVoiceInterrupt,
  requestVoiceInterrupt,
  voiceInterruptRequested,
} from "../core/voiceInterrupt.ts";

test("voice interrupt stamps are observed only after the turn start watermark", () => {
  const directory = mkdtempSync(join(tmpdir(), "ultron-voice-interrupt-"));
  const path = join(directory, "voice-interrupt.json");
  try {
    assert.equal(voiceInterruptRequested(0, path), false);
    const before = Date.now() - 5;
    const stamped = requestVoiceInterrupt(path);
    assert.ok(stamped >= before);
    assert.equal(voiceInterruptRequested(before, path), true);
    assert.equal(voiceInterruptRequested(stamped + 1, path), false);
    clearVoiceInterrupt(path);
    assert.equal(voiceInterruptRequested(before, path), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
