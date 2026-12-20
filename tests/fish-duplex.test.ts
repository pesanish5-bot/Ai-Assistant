import assert from "node:assert/strict";
import { test } from "node:test";
import { createFishDuplexToken, fishDuplexAvailable, FISH_DUPLEX_MAX_SECONDS } from "../core/fishDuplex.ts";
import { committedFishTurn, fishReplyFrame } from "../lib/fishDuplex.ts";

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
