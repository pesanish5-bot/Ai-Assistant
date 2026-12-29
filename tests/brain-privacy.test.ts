import assert from "node:assert/strict";
import test from "node:test";
import { brainPrivacy } from "../lib/brainPrivacy.ts";

test("the owner is told which company gets the questions, and that Google may read them", () => {
  assert.match(brainPrivacy("gemini")!.short, /Google.*may read/);
  assert.match(brainPrivacy("gemini")!.long, /free Google key/);
  assert.match(brainPrivacy("openai")!.long, /goes to OpenAI/);
  assert.doesNotMatch(brainPrivacy("openai")!.long, /Google/);
  assert.match(brainPrivacy("local")!.long, /not sent/);
  assert.equal(brainPrivacy("disabled"), null);
});
