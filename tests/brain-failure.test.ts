import assert from "node:assert/strict";
import test from "node:test";
import { brainFailureMessage } from "../core/brainFailure.ts";

test("every failure says in plain words what to do, and names the right company", () => {
  for (const provider of ["gemini", "openrouter", "openai-compatible", "local", undefined]) for (const code of ["rate_limit", "timeout", "unavailable", "authentication", "configuration", "approval_missing", "conversation_failed", "invalid_response"]) {
    const said = brainFailureMessage(code, provider, "SOME_KEY");
    assert.doesNotMatch(said, /provider|endpoint|billing|request|configuration|conversational/i, said);
    assert.match(said, /ask|restart me/i);
    assert.match(said, /^[A-Z]/);
    if (provider !== "gemini") assert.doesNotMatch(said, /Google/);
  }
  assert.match(brainFailureMessage("rate_limit", "gemini", ""), /^Google is busy.*Wait a minute.*tomorrow/);
});
