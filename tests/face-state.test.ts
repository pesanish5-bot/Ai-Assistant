import assert from "node:assert/strict";
import test from "node:test";
import {
  FACE_STATES,
  clampFaceSignal,
  decayFaceSignal,
  isFaceState,
  listeningBounce,
  resolveFaceVisualProfile,
  speakingPaletteTarget,
} from "../lib/faceState.ts";

test("face states resolve to finite restrained visual profiles", () => {
  for (const state of FACE_STATES) {
    const profile = resolveFaceVisualProfile({
      state,
      audioLevel: 0.5,
      gestureEnergy: 0.5,
      intensity: 0.5,
    });

    for (const value of Object.values(profile)) assert.equal(Number.isFinite(value), true);
    assert.ok(profile.rotationMultiplier >= 0 && profile.rotationMultiplier < 2);
    assert.ok(profile.bloomStrength >= 0 && profile.bloomStrength < 3);
    assert.ok(profile.exposure >= 0 && profile.exposure < 2);
    assert.ok(profile.shellScale >= 0.9 && profile.shellScale < 1.1);
  }
});

test("speaking turns the face blue and listening alone makes it bounce", () => {
  assert.equal(speakingPaletteTarget("speaking"), 1);
  assert.equal(speakingPaletteTarget("listening"), 0);
  assert.equal(speakingPaletteTarget("idle"), 0);
  assert.notEqual(listeningBounce("listening", 0), listeningBounce("listening", 0.2));
  assert.equal(listeningBounce("speaking", 0.2), 0);
  assert.equal(listeningBounce("idle", 0.2), 0);
});

test("transient face intensity decays toward the idle baseline", () => {
  const fromBright = decayFaceSignal(1);
  const fromDim = decayFaceSignal(0);
  assert.ok(fromBright < 1 && fromBright > 0.5);
  assert.ok(fromDim > 0 && fromDim < 0.5);
});

test("face signals are clamped and validated", () => {
  assert.equal(clampFaceSignal(-2), 0);
  assert.equal(clampFaceSignal(4), 1);
  assert.equal(clampFaceSignal(Number.NaN), 0);
  assert.equal(isFaceState("authenticating"), true);
  assert.equal(isFaceState("unknown"), false);

  const quiet = resolveFaceVisualProfile({
    state: "speaking",
    audioLevel: 0,
    gestureEnergy: 0,
    intensity: 0.5,
  });
  const active = resolveFaceVisualProfile({
    state: "speaking",
    audioLevel: 3,
    gestureEnergy: 3,
    intensity: 3,
  });

  assert.ok(active.signalEnergy > quiet.signalEnergy);
  assert.ok(active.bloomStrength > quiet.bloomStrength);
  assert.ok(active.shellScale > quiet.shellScale);
});

// Owner request 2026-11-28: while speaking, spin the orb like a hand flick
// instead of only pulsing; faster on louder words, coasting to a stop after.
test("speaking spins the orb like a hand flick and coasts to a stop", async () => {
  const { speakingSpinTarget, nextSpeakingSpin, SPEAKING_SPIN } = await import("../lib/faceState.ts");
  assert.equal(speakingSpinTarget("idle", 1), 0);
  assert.equal(speakingSpinTarget("listening", 1), 0);
  const quiet = speakingSpinTarget("speaking", 0);
  const loud = speakingSpinTarget("speaking", 1);
  assert.ok(quiet >= SPEAKING_SPIN.base && loud > quiet && loud <= SPEAKING_SPIN.base + SPEAKING_SPIN.boost);
  // Spins up smoothly (no jump), then coasts down after speaking ends.
  let spin = 0;
  for (let frame = 0; frame < 3; frame++) spin = nextSpeakingSpin(spin, loud, true, 1 / 60);
  assert.ok(spin > 0 && spin < loud, "eases in");
  for (let frame = 0; frame < 240; frame++) spin = nextSpeakingSpin(spin, loud, true, 1 / 60);
  assert.ok(Math.abs(spin - loud) < 0.05, "reaches the target");
  const afterOneFrame = nextSpeakingSpin(spin, 0, false, 1 / 60);
  assert.ok(afterOneFrame > 0 && afterOneFrame < spin, "coasts, does not stop dead");
  let coast = spin;
  for (let frame = 0; frame < 600; frame++) coast = nextSpeakingSpin(coast, 0, false, 1 / 60);
  assert.equal(coast, 0, "eventually settles completely");
  assert.ok(Number.isFinite(nextSpeakingSpin(1, 2, true, 10)), "a long frame gap stays finite");
});

test("speaking pulses less than before now that it spins", () => {
  const speaking = resolveFaceVisualProfile({ state: "speaking", audioLevel: 1, gestureEnergy: 0, intensity: 0.5 });
  assert.ok(speaking.pulseAmplitude <= 1.3, "calmer pulse while speaking");
});
