import assert from "node:assert/strict";
import test from "node:test";
import { acquireDiagnosticsBudget, acquireRequestBudget, RequestLimiter } from "../core/requestLimit.ts";

test("500 idle HUD polls never consume chat capacity, even when diagnostics are throttled", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 10_000 });
  for (const remote of [false, true]) {
    for (let i = 0; i < 500; i++) {
      assert.equal(acquireDiagnosticsBudget(remote).ok, true);
      t.mock.timers.tick(2_500);
    }
    for (let i = 0; i < 60; i++) acquireDiagnosticsBudget(remote);
    assert.equal(acquireDiagnosticsBudget(remote).ok, false);
    assert.equal(acquireRequestBudget(remote).ok, true);
  }
});

test("local request limiter enforces the shortest exhausted window", () => {
  let now = 1_000;
  const limiter = new RequestLimiter(
    [
      { windowMs: 1_000, max: 2 },
      { windowMs: 10_000, max: 5 },
    ],
    () => now,
  );

  assert.equal(limiter.tryAcquire().ok, true);
  assert.equal(limiter.tryAcquire().ok, true);
  const blocked = limiter.tryAcquire();
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.ok(blocked.retryAfterMs > 0 && blocked.retryAfterMs <= 1_000);

  now += 1_000;
  assert.equal(limiter.tryAcquire().ok, true);
});
