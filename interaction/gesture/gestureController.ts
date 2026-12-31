export type GestureMode = "idle" | "spin" | "zoom";

export interface TrackerStatus {
  hands: number;
  mode: GestureMode;
  /** The hand is open towards the camera. */
  open?: boolean;
}

export interface GesturePoint {
  x: number;
  y: number;
}

export interface HandGestureObservation {
  id: string;
  pinchRatio: number;
  grab: GesturePoint;
  /** Where the palm is, while the hand is open towards the camera. */
  palm?: GesturePoint;
}

export type GestureIntent =
  | { kind: "spin"; deltaTheta: number; deltaPhi: number }
  | { kind: "zoom"; factor: number }
  /** An open hand held still. */
  | { kind: "stop" }
  /** An open hand moved across: next is to the left, as with a page. */
  | { kind: "swipe"; to: "next" | "previous" }
  /** A pinch pulled down (more) or pushed up (less), known when it is let go. */
  | { kind: "help"; to: "more" | "less" };

export interface GestureFrameResult {
  status: TrackerStatus;
  intent: GestureIntent | null;
}

export interface GestureControllerOptions {
  pinchOn: number;
  pinchOff: number;
  rotateSpeed: number;
  smoothing: number;
  minimumMovement: number;
  minimumZoomDistance: number;
  minimumZoomFactor: number;
  maximumZoomFactor: number;
}

export const DEFAULT_GESTURE_OPTIONS: Readonly<GestureControllerOptions> = {
  pinchOn: 0.32,
  pinchOff: 0.45,
  rotateSpeed: 5,
  smoothing: 0.4,
  minimumMovement: 1e-4,
  minimumZoomDistance: 1e-4,
  minimumZoomFactor: 0.85,
  maximumZoomFactor: 1.18,
};

const HOLD_MS = 600, HOLD_STILL = 0.05;
const SWIPE_MS = 400, SWIPE_FAR = 0.2, REST_MS = 900;
/** A fast hand is blurred: for this long it may go unseen. */
const BLUR_MS = 200;
const PULL_FAR = 0.15, PULL_MS = 2_500;

interface HandState {
  pinching: boolean;
  grab: GesturePoint;
}

export function classifyGestureMode(pinchedHands: number): GestureMode {
  if (pinchedHands >= 2) return "zoom";
  if (pinchedHands === 1) return "spin";
  return "idle";
}

/**
 * Converts normalized hand observations into the two original Bakshi intents.
 * It knows nothing about MediaPipe, the camera, React, or the face renderer.
 */
export class GestureController {
  private readonly options: GestureControllerOptions;
  private readonly handStates = new Map<string, HandState>();
  private previousMode: GestureMode = "idle";
  private previousSpinGrab: GesturePoint | null = null;
  private previousZoomDistance: number | null = null;
  private pull: { from: GesturePoint; to: GesturePoint; at: number } | null = null;
  private palms: Array<GesturePoint & { at: number }> = [];
  private held: { from: GesturePoint; at: number; told: boolean } | null = null;
  private restUntil = 0;

  constructor(options: Partial<GestureControllerOptions> = {}) {
    this.options = { ...DEFAULT_GESTURE_OPTIONS, ...options };
  }

  update(
    observations: readonly HandGestureObservation[],
    handsDetected = observations.length,
    now = performance.now(),
  ): GestureFrameResult {
    const pinchedGrabs: GesturePoint[] = [];
    const seen = new Set<string>();

    for (const observation of observations) {
      seen.add(observation.id);
      let state = this.handStates.get(observation.id);
      if (!state) {
        state = { pinching: false, grab: observation.grab };
        this.handStates.set(observation.id, state);
      }

      if (state.pinching && observation.pinchRatio > this.options.pinchOff) {
        state.pinching = false;
      } else if (
        !state.pinching &&
        observation.pinchRatio < this.options.pinchOn
      ) {
        state.pinching = true;
      }

      state.grab = {
        x:
          state.grab.x +
          (observation.grab.x - state.grab.x) * this.options.smoothing,
        y:
          state.grab.y +
          (observation.grab.y - state.grab.y) * this.options.smoothing,
      };
      if (state.pinching) pinchedGrabs.push(state.grab);
    }

    for (const id of this.handStates.keys()) {
      if (!seen.has(id)) this.handStates.delete(id);
    }

    const mode = classifyGestureMode(pinchedGrabs.length);
    let released: typeof this.pull = null;
    if (mode === "spin") {
      this.pull ??= { from: pinchedGrabs[0], to: pinchedGrabs[0], at: now };
      this.pull.to = pinchedGrabs[0];
    } else {
      // Only a hand that is still seen let go; one that left the picture did not.
      if (mode === "idle" && observations.length) released = this.pull;
      this.pull = null;
    }
    if (mode !== this.previousMode) {
      this.previousSpinGrab = null;
      this.previousZoomDistance = null;
      this.previousMode = mode;
    }

    let intent: GestureIntent | null = null;
    if (mode === "spin") {
      const grab = pinchedGrabs[0];
      if (this.previousSpinGrab) {
        const dx = grab.x - this.previousSpinGrab.x;
        const dy = grab.y - this.previousSpinGrab.y;
        if (
          Math.abs(dx) > this.options.minimumMovement ||
          Math.abs(dy) > this.options.minimumMovement
        ) {
          intent = {
            kind: "spin",
            deltaTheta: dx * this.options.rotateSpeed,
            deltaPhi: dy * this.options.rotateSpeed,
          };
        }
      }
      this.previousSpinGrab = grab;
    } else if (mode === "zoom") {
      const distance = Math.hypot(
        pinchedGrabs[0].x - pinchedGrabs[1].x,
        pinchedGrabs[0].y - pinchedGrabs[1].y,
      );
      if (
        this.previousZoomDistance !== null &&
        this.previousZoomDistance > this.options.minimumZoomDistance &&
        distance > this.options.minimumZoomDistance
      ) {
        intent = {
          kind: "zoom",
          factor: Math.min(
            this.options.maximumZoomFactor,
            Math.max(
              this.options.minimumZoomFactor,
              this.previousZoomDistance / distance,
            ),
          ),
        };
      }
      this.previousZoomDistance = distance;
    }

    if (!intent && released) intent = pulled(released, now);
    const palm = mode === "idle" && observations.length === 1 ? observations[0].palm : undefined;
    return { status: { hands: handsDetected, mode }, intent: this.openHand(palm, now) ?? intent };
  }

  private openHand(palm: GesturePoint | undefined, now: number): GestureIntent | null {
    if (!palm) {
      if (now - (this.palms.at(-1)?.at ?? 0) > BLUR_MS) { this.palms = []; this.held = null; }
      return null;
    }
    this.palms = [...this.palms.filter(({ at }) => now - at <= SWIPE_MS), { ...palm, at: now }];
    if (!this.held || Math.hypot(palm.x - this.held.from.x, palm.y - this.held.from.y) > HOLD_STILL) this.held = { from: palm, at: now, told: false };
    const dx = palm.x - this.palms[0].x, dy = palm.y - this.palms[0].y;
    if (Math.abs(dx) > SWIPE_FAR && Math.abs(dy) < Math.abs(dx) / 2) {
      this.palms = [];
      // The hand comes back the same way; that is not a second swipe.
      if (now < this.restUntil) return null;
      this.restUntil = now + REST_MS;
      return { kind: "swipe", to: dx < 0 ? "next" : "previous" };
    }
    if (this.held.told || now - this.held.at < HOLD_MS) return null;
    this.held.told = true;
    return { kind: "stop" };
  }

  reset(): void {
    this.handStates.clear();
    this.previousMode = "idle";
    this.previousSpinGrab = null;
    this.previousZoomDistance = null;
    this.pull = null;
    this.palms = [];
    this.held = null;
    this.restUntil = 0;
  }
}

function pulled({ from, to, at }: { from: GesturePoint; to: GesturePoint; at: number }, now: number): GestureIntent | null {
  const dx = to.x - from.x, dy = to.y - from.y;
  if (now - at > PULL_MS || Math.abs(dy) < PULL_FAR || Math.abs(dx) > Math.abs(dy) / 2) return null;
  return { kind: "help", to: dy > 0 ? "more" : "less" };
}
