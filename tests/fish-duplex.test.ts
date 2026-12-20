import assert from "node:assert/strict";
import { test } from "node:test";
import { createFishDuplexToken, fishDuplexAvailable, FISH_DUPLEX_MAX_SECONDS } from "../core/fishDuplex.ts";
import { committedFishTurn, decodeFishFrame, encodeFishFrame, FishTurnGate, fishReplyFrame } from "../lib/fishDuplex.ts";

const env = { BAKSHI_FISH_DUPLEX: "on", FISH_API_KEY: "fictional-local-key" };
test("Fish is explicitly opt-in", () => {
  assert.equal(fishDuplexAvailable({ FISH_API_KEY: "key" }), false);
  assert.equal(fishDuplexAvailable({ BAKSHI_FISH_DUPLEX: "on" }), false);
  assert.equal(fishDuplexAvailable(env), true);
});
test("token mint restricts scope, origin and paid session duration; only one-use token is returned", async () => {
  const result = await createFishDuplexToken("http://localhost:3000", env, async (url, init) => {
    assert.equal(url, "https://api.fish.audio/v1/auth/tokens");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fictional-local-key");
    assert.equal(init.redirect, "error");
    assert.deepEqual(JSON.parse(String(init.body)), { scopes: ["realtime:write"], ttl_seconds: 60,
      max_session_duration_seconds: 300, allowed_origins: ["http://localhost:3000"] });
    return Response.json({ token: "ek-fish-fixture", private: "fictional-local-key" }, { status: 201 });
  });
  assert.deepEqual(result, { token: "ek-fish-fixture", maxSeconds: FISH_DUPLEX_MAX_SECONDS });
});
test("foreign origins cannot mint tokens and response errors cannot leak the key", async () => {
  await assert.rejects(createFishDuplexToken("http://evil.test", env, async () => { throw new Error("unexpected fetch"); }), /local HUD/);
  await assert.rejects(createFishDuplexToken("http://localhost:3000", env, async () => new Response("fictional-local-key", { status: 403 })), /^Error: Fish Live 3 token request failed \(HTTP 403\)\.$/);
  await assert.rejects(createFishDuplexToken("http://localhost:3000", env, async () => Response.json({ token: "fictional-local-key" })), /one-use token/);
});
test("only committed final user turns can be sent to the brain", () => {
  const turn = { kind: "turn", turn_id: "t1", text: " Hello " };
  for (const type of ["turn.eager", "turn.resumed", "turn.interim", "turn.backchannel", "reply.done"]) {
    assert.equal(committedFishTurn({ ...turn, type }), null);
  }
  assert.equal(committedFishTurn({ ...turn, type: "turn.committed", kind: "backchannel" }), null);
  assert.equal(committedFishTurn({ ...turn, type: "turn.committed", text: "a".repeat(4001) }), null);
  assert.deepEqual(committedFishTurn({ ...turn, type: "turn.committed" }), { id: "t1", text: "Hello" });
});
test("reply chunks respect the UTF-8 boundary", () => {
  const reply = fishReplyFrame("r1", "a🙂b", 5);
  assert.deepEqual(reply, { type: "reply.text", reply_id: "r1", text: "a🙂", last: true });
});
test("binary MessagePack frames carry raw PCM; malformed and oversized frames fail closed", () => {
  const frame = encodeFishFrame({ type: "audio", data: Uint8Array.of(0, 0, 255, 127) });
  assert.deepEqual(decodeFishFrame(frame.buffer), { type: "audio", data: Uint8Array.of(0, 0, 255, 127) });
  assert.equal(decodeFishFrame(new Uint8Array([0xc1]).buffer), null);
  assert.equal(decodeFishFrame(new ArrayBuffer(131_073)), null);
});
test("duplicate final turns and interrupted or superseded replies are not replayed", () => {
  const gate = new FishTurnGate();
  const turn = { type: "turn.committed", kind: "turn", turn_id: "t1", text: "hello" };
  const first = gate.claim(turn)!;
  assert.equal(gate.claim(turn), null);
  assert.equal(gate.current(first.generation), true);
  gate.interrupt();
  assert.equal(gate.current(first.generation), false);
  const second = gate.claim({ ...turn, turn_id: "t2" })!;
  assert.equal(gate.current(second.generation), true);
});

test("a Fish token's session time follows the minutes left, within 30 s to 5 min", async () => {
  const { createFishDuplexToken } = await import("../core/fishDuplex.ts");
  const asked: number[] = [];
  const fake = async (_url: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)).max_session_duration_seconds);
    return Response.json({ token: "ek-fish-abc" });
  };
  const env = { BAKSHI_FISH_DUPLEX: "on", FISH_API_KEY: "k" };
  assert.equal((await createFishDuplexToken("http://localhost:3000", env, fake, 120)).maxSeconds, 120);
  assert.equal((await createFishDuplexToken("http://localhost:3000", env, fake, 9_999)).maxSeconds, 300);
  assert.equal((await createFishDuplexToken("http://localhost:3000", env, fake, 5)).maxSeconds, 30);
  assert.deepEqual(asked, [120, 300, 30]);
});
