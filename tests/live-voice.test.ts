import assert from "node:assert/strict";
import { test } from "node:test";
import { ASK_BAKSHI_TOOL, createLiveVoiceSession, liveVoiceAvailable } from "../core/liveVoice.ts";
import { bytesToBase64, floatToPcm16, pcm16Base64ToFloat, toolCallFrom, toolOutputFor } from "../lib/liveVoice.ts";

test("live voice is available only with a key and not switched off", () => {
  assert.equal(liveVoiceAvailable({}), false);
  assert.equal(liveVoiceAvailable({ XAI_API_KEY: "  " }), false);
  assert.equal(liveVoiceAvailable({ XAI_API_KEY: "k" }), true);
  assert.equal(liveVoiceAvailable({ XAI_API_KEY: "k", BAKSHI_LIVE_VOICE: "off" }), false);
});

test("a token is minted on the first host and body that work, with the key only in the header", async () => {
  const calls: { url: string; auth: string | null; body: string }[] = [];
  const fake = async (url: string, init: RequestInit) => {
    calls.push({ url, auth: new Headers(init.headers).get("authorization"), body: String(init.body) });
    if (url.includes("api.x.ai")) return new Response("nope", { status: 404 });
    return calls.length === 3 ? new Response("bad", { status: 400 }) : Response.json({ client_secret: { value: "eph-1" } });
  };
  const session = await createLiveVoiceSession({ XAI_API_KEY: "secret-key" }, fake);
  assert.equal(session.host, "api.grok.com");
  assert.equal(session.token, "eph-1");
  assert.equal(session.model, "grok-voice-latest");
  assert.deepEqual(session.tools, [ASK_BAKSHI_TOOL]);
  assert.match(session.instructions, /ask_bakshi/);
  assert.match(session.instructions, /never approve/i);
  assert.equal(calls.length, 4); // x.ai twice, grok.com: first body refused, second accepted
  for (const call of calls) {
    assert.equal(call.auth, "Bearer secret-key");
    assert.doesNotMatch(call.body, /secret-key/);
  }
});

test("a refused token reports status codes only, never the key or xAI's text", async () => {
  const fake = async () => new Response("secret-key echoed back", { status: 401 });
  await assert.rejects(createLiveVoiceSession({ XAI_API_KEY: "secret-key" }, fake), (error: Error) => {
    assert.match(error.message, /401/);
    assert.doesNotMatch(error.message, /secret-key|echoed/);
    return true;
  });
  await assert.rejects(createLiveVoiceSession({}, fake), /XAI_API_KEY/);
  await assert.rejects(createLiveVoiceSession({ XAI_API_KEY: "k", BAKSHI_LIVE_VOICE: "off" }, fake), /off/);
});

test("tool calls are read from both event shapes; bad arguments give an empty request", () => {
  assert.deepEqual(toolCallFrom({ type: "response.function_call_arguments.done", call_id: "c1", name: "ask_bakshi", arguments: "{\"request\":\" open notes \"}" }),
    { callId: "c1", name: "ask_bakshi", request: "open notes" });
  assert.deepEqual(toolCallFrom({ type: "response.output_item.done", item: { type: "function_call", call_id: "c2", name: "ask_bakshi", arguments: "{\"request\":\"hi\"}" } }),
    { callId: "c2", name: "ask_bakshi", request: "hi" });
  assert.equal(toolCallFrom({ type: "response.output_item.done", item: { type: "message" } }), null);
  assert.equal(toolCallFrom({ type: "response.done" }), null);
  assert.equal(toolCallFrom({ type: "response.function_call_arguments.done", call_id: "c3", name: "ask_bakshi", arguments: "{oops" })?.request, "");
});

test("Bakshi's reply becomes speakable output; approvals are flagged for an on-screen click", () => {
  assert.deepEqual(toolOutputFor({ status: "ok", human: " Done. " }), { output: "Done." });
  const approval = toolOutputFor({ status: "confirmation_required", confirmation: { id: "a1", description: "Open Notepad", risk: "low" } });
  assert.deepEqual(approval.approval, { id: "a1", description: "Open Notepad", risk: "low" });
  assert.match(approval.output, /approve or decline it on screen/);
  assert.match(toolOutputFor({ error: "Too many requests" }).output, /could not do that: Too many requests/);
  assert.match(toolOutputFor(null).output, /could not do that/);
});

test("audio converts to PCM16 and back, clamped", () => {
  const pcm = floatToPcm16([new Float32Array([0, 0.5, -1, 2]), new Float32Array([-2])]);
  assert.deepEqual([...pcm], [0, 16384, -32768, 32767, -32768]);
  const back = pcm16Base64ToFloat(bytesToBase64(new Uint8Array(pcm.buffer)));
  assert.equal(back.length, 5);
  assert.equal(back[1], 0.5);
  assert.equal(back[2], -1);
});

test("limits: sessions capped at 15 minutes, daily limit only when set", async () => {
  const { liveVoiceLimits } = await import("../core/liveVoice.ts");
  assert.deepEqual(liveVoiceLimits({}), { sessionMinutes: 15, dailyMinutes: null });
  assert.deepEqual(liveVoiceLimits({ BAKSHI_LIVE_VOICE_SESSION_MINUTES: "5", BAKSHI_LIVE_VOICE_DAILY_MINUTES: "15" }), { sessionMinutes: 5, dailyMinutes: 15 });
  assert.equal(liveVoiceLimits({ BAKSHI_LIVE_VOICE_SESSION_MINUTES: "90" }).sessionMinutes, 15); // can only be lowered
  assert.equal(liveVoiceLimits({ BAKSHI_LIVE_VOICE_DAILY_MINUTES: "lots" }).dailyMinutes, null);
  assert.equal(liveVoiceLimits({ BAKSHI_LIVE_VOICE_DAILY_MINUTES: "0" }).dailyMinutes, 0);
});

test("minutes: a tester's day runs out, unreported sessions still count, a new day resets", async () => {
  const { endLiveVoiceSession, localDay, secondsLeftToday, startLiveVoiceSession } = await import("../core/liveVoice.ts");
  const limits = { sessionMinutes: 5, dailyMinutes: 15 };
  const t0 = new Date(2026, 11, 21, 10, 0, 0).getTime();
  let usage = { day: "", usedSeconds: 0 };
  // Session 1: reports 2 minutes.
  let start = startLiveVoiceSession(usage, t0, limits);
  assert.equal(start.maxSeconds, 300);
  usage = endLiveVoiceSession(start.usage, t0 + 130_000, 120);
  assert.equal(usage.usedSeconds, 120);
  // Session 2: never reports its end (crash); counted as elapsed time, at most its cap.
  start = startLiveVoiceSession(usage, t0 + 200_000, limits);
  start = startLiveVoiceSession(start.usage, t0 + 200_000 + 3_600_000, limits);
  assert.equal(start.usage.usedSeconds, 120 + 300);
  // A HUD can't claim more than really elapsed, nor negative time.
  assert.equal(endLiveVoiceSession(start.usage, t0 + 3_900_000, 99_999).usedSeconds, 420 + 100);
  assert.equal(endLiveVoiceSession(start.usage, t0 + 3_900_000, -50).usedSeconds, 420);
  // Use up the day.
  usage = { day: localDay(t0), usedSeconds: 15 * 60 };
  assert.equal(startLiveVoiceSession(usage, t0 + 1000, limits).maxSeconds, 0);
  assert.equal(secondsLeftToday(usage, t0 + 1000, limits), 0);
  // The last minutes shorten the session.
  assert.equal(startLiveVoiceSession({ day: localDay(t0), usedSeconds: 14 * 60 }, t0, limits).maxSeconds, 60);
  // Next day starts fresh; the owner (no daily limit) has no countdown.
  assert.equal(startLiveVoiceSession(usage, t0 + 24 * 3_600_000, limits).maxSeconds, 300);
  assert.equal(secondsLeftToday(usage, t0, { sessionMinutes: 15, dailyMinutes: null }), null);
});

test("the premium switch is off unless the file says exactly on", async () => {
  const { readPremiumVoiceSwitch, writeJsonFile } = await import("../core/liveVoice.ts");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const dir = await mkdtemp(path.join(tmpdir(), "live-voice-"));
  try {
    const file = path.join(dir, "state", "premium-voice.json");
    assert.equal(readPremiumVoiceSwitch(file), false);
    writeJsonFile(file, { enabled: "yes" });
    assert.equal(readPremiumVoiceSwitch(file), false);
    writeJsonFile(file, { enabled: true });
    assert.equal(readPremiumVoiceSwitch(file), true);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
