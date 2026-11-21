import assert from "node:assert/strict";
import test from "node:test";
import { islandState } from "../lib/islandState.ts";

test("live island follows voice state, with approval taking precedence", () => {
  assert.equal(islandState("idle", false, false), "hidden");
  assert.equal(islandState("listening", false, true), "listening");
  assert.equal(islandState("transcribing", false, true), "thinking");
  assert.equal(islandState("working", false, true), "thinking");
  assert.equal(islandState("speaking", false, true), "reply");
  assert.equal(islandState("idle", false, true), "reply");
  assert.equal(islandState("error", false, false), "reply");
  assert.equal(islandState("speaking", true, true), "approval");
});
