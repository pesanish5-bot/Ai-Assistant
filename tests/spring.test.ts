import assert from "node:assert/strict";
import test from "node:test";
import { Spring, type SpringConfig } from "../lib/spring.ts";

function simulate(from: number, to: number, config: SpringConfig) {
  const spring = new Spring(from, config);
  spring.to(to);
  let peak = from;
  let low = from;
  let settledAt = -1;
  for (let frame = 1; frame <= 180; frame++) {
    spring.step(1 / 60);
    peak = Math.max(peak, spring.value);
    low = Math.min(low, spring.value);
    if (settledAt < 0 && spring.settled) settledAt = frame / 60;
  }
  return { spring, peak, low, settledAt };
}

test("critically damped spring reaches its target without overshoot", () => {
  const { spring, peak, low, settledAt } = simulate(132, 0, { damping: 1, response: 0.32 });
  assert.equal(spring.value, 0);
  assert.ok(low >= -0.01, `tucking must not go below the top edge (low=${low})`);
  assert.ok(peak <= 132);
  assert.ok(settledAt > 0 && settledAt < 1.2, `settled in ${settledAt}s`);
});

test("under-damped spring overshoots a little, then settles", () => {
  const { spring, peak, settledAt } = simulate(-70, 94, { damping: 0.68, response: 0.5 });
  assert.equal(spring.value, 94);
  const overshoot = peak - 94;
  assert.ok(overshoot > 1 && overshoot < 25, `orb drop overshoot ${overshoot.toFixed(1)}px`);
  assert.ok(settledAt > 0 && settledAt < 2.5, `settled in ${settledAt}s`);
});

test("retargeting mid-flight continues from the current value and velocity", () => {
  const spring = new Spring(-70, { damping: 0.68, response: 0.5 });
  spring.to(94);
  for (let frame = 0; frame < 9; frame++) spring.step(1 / 60);
  const before = spring.value;
  const velocity = spring.velocity;
  assert.ok(velocity > 0);
  spring.to(20, { damping: 1, response: 0.34 });
  spring.step(1 / 60);
  assert.ok(Math.abs(spring.value - before) < velocity / 60 + 5, "no jump on interrupt");
});

test("a long frame is clamped so the spring stays stable", () => {
  const spring = new Spring(0, { damping: 0.82, response: 0.42 });
  spring.to(468);
  spring.step(5);
  assert.ok(Number.isFinite(spring.value));
  assert.ok(spring.value < 600);
});

test("set() jumps straight to a value for reduced motion", () => {
  const spring = new Spring(10, { damping: 1, response: 0.3 });
  spring.to(50);
  spring.step(1 / 60);
  spring.set(50);
  assert.equal(spring.value, 50);
  assert.equal(spring.velocity, 0);
  assert.ok(spring.settled);
});
