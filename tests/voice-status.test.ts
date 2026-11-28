import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parseVoiceStatus } from "../core/voiceStatus.ts";

test("parseVoiceStatus reports stopped when the process is gone or the file is empty", () => {
  assert.equal(parseVoiceStatus(null, () => true).state, "stopped");
  assert.equal(parseVoiceStatus({ state: "listening", pid: 1 }, () => false).state, "stopped");
  assert.equal(parseVoiceStatus({ state: "not-a-state", pid: 1 }, () => true).state, "stopped");
});

test("parseVoiceStatus keeps only short printable diagnostic fields", () => {
  const status = parseVoiceStatus(
    {
      state: "speaking",
      reason: "tts_started",
      since: 1_700_000_000_000,
      pid: 42,
      modelsReady: true,
      sttActiveModel: "small",
      sttActiveDevice: "cuda",
      settings: { sttModel: "small", sttDevice: "auto", sttLanguage: "en" },
      bargeIn: { mode: "auto", enabled: true, disabledReason: null, falseTriggers: 1 },
      transcript: "should never leak",
      reply: "should never leak",
    },
    () => true,
  );
  assert.deepEqual(status, {
    running: true,
    state: "speaking",
    reason: "tts_started",
    since: 1_700_000_000_000,
    modelsReady: true,
    stt: { model: "small", device: "cuda", language: "en" },
    bargeIn: { mode: "auto", enabled: true, disabledReason: null, falseTriggers: 1 },
  });
  assert.equal("transcript" in status, false);
  assert.equal("reply" in status, false);
});

test("parseVoiceStatus drops oversized or non-printable strings", () => {
  const status = parseVoiceStatus(
    {
      state: "error",
      reason: "x".repeat(200),
      pid: 7,
      settings: { sttModel: "small<script>" },
      bargeIn: { mode: "auto", enabled: false, disabledReason: "repeated_false_triggers", falseTriggers: 2 },
    },
    () => true,
  );
  assert.equal(status.running, true);
  assert.equal(status.reason, "");
  assert.equal(status.stt.model, null);
  assert.equal(status.bargeIn?.disabledReason, "repeated_false_triggers");
});

test("hotkey diagnostics expose registration conflicts without trusting arbitrary values", () => {
  assert.equal(parseVoiceStatus({ state: 'idle', pid: 7, pushToTalkRegistered: false }, () => true).pushToTalkRegistered, false);
  assert.equal(parseVoiceStatus({ state: 'idle', pid: 7, pushToTalkRegistered: 'secret' }, () => true).pushToTalkRegistered, undefined);
});

test("diagnostics display an exhausted supervisor even when there is no live voice process", () => {
  const stopped = parseVoiceStatus({ state: "stopped", reason: "supervisor_limit", since: 123, transcript: "not output" }, () => false);
  assert.equal(stopped.running, false);
  assert.equal(stopped.reason, "supervisor_limit");
  assert.equal(stopped.since, 123);
  assert.equal("transcript" in stopped, false);
  assert.equal(parseVoiceStatus({ state: "stopped", reason: "invented" }, () => false).reason, "");
});

test("startup duration is optional, numeric and visible only for a ready host", async () => {
  const ready = { state: "idle", pid: 12, modelsReady: true, startupReadyMs: 2457 };
  assert.equal(parseVoiceStatus(ready, () => true).startupReadyMs, 2457);
  for (const value of [-1, 1.5, "2457", 86_400_001, Infinity]) {
    assert.equal(parseVoiceStatus({ ...ready, startupReadyMs: value }, () => true).startupReadyMs, undefined);
  }
  assert.equal(parseVoiceStatus({ ...ready, modelsReady: false }, () => true).startupReadyMs, undefined);
  assert.equal(parseVoiceStatus(ready, () => false).startupReadyMs, undefined);
  const hud = await readFile(new URL("../components/HudStatusPanels.tsx", import.meta.url), "utf8");
  assert.match(hud, /Voice ready in/);
  assert.match(hud, /host.*startupReadyMs/);
});
