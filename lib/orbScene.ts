import * as THREE from "three";
import { interactionEventBus } from "../interaction/events";
import {
  clampFaceSignal,
  decayFaceSignal,
  nextSpeakingSpin,
  resolveFaceVisualProfile,
  speakingSpinTarget,
  type FaceState,
} from "./faceState";
import {
  HEART_FRAGMENT,
  HEART_VERTEX,
  NERVE_FRAGMENT,
  NERVE_VERTEX,
  PLANKTON_FRAGMENT,
  PLANKTON_VERTEX,
  SEA_FRAGMENT,
  SEA_VERTEX,
  SILK_VERTEX,
  SKIN_FRAGMENT,
  SKIN_VERTEX,
  SPARK_VERTEX,
} from "./orbShaders";

/**
 * Bakshi's body: a small sea creature made of light. A warm heart that looks
 * where you point, nerves that carry pulses, a folded silk of tiny lights, a
 * skin that dents and ripples under a finger, and plankton that lights up when
 * it is disturbed.
 */
export type OrbRest = "asleep" | "waking";

export interface OrbSceneApi {
  setState(state: FaceState): void;
  /** While nothing else happens: asleep (voice off) or waking (voice loading, progress 0 to 1). */
  setRest(rest: OrbRest | null, progress?: number): void;
  setAudioLevel(level: number): void;
  setGestureEnergy(energy: number): void;
  setIntensity(intensity: number): void;
  /** Turn the orb by the given angles (radians). */
  rotateBy(deltaTheta: number, deltaPhi: number): void;
  /** Change the viewing distance by `factor` (<1 zooms in, >1 zooms out). */
  zoomBy(factor: number): void;
  zoomIn(): void;
  zoomOut(): void;
  resetView(): void;
  dispose(): void;
}

export interface OrbSceneOptions {
  /** Hold still when idle or silent; move with the microphone level while listening. */
  voiceDrivenMotion?: boolean;
  /** Render with a see-through background for desktop overlays. */
  transparentBackground?: boolean;
  /** Full-screen mode: the orb lives in water and swims to wherever this element is laid out. */
  anchor?: HTMLElement;
  /** A press on the orb that was not a drag. */
  onTap?: () => void;
}

type Rgb = [number, number, number];
interface Mood {
  heart: Rgb;
  skin: Rgb;
  spark: Rgb;
  /** How the plankton gathers: drifting, an iris, orbits, a choir of bands. */
  form: [number, number, number, number];
  light: number;
}

const rgb = (hex: number): Rgb => [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

const IDLE: Mood = { heart: rgb(0xffa94d), skin: rgb(0x35d6c2), spark: rgb(0xa8ffe6), form: [1, 0, 0, 0], light: 1 };
const THINKING: Mood = { heart: rgb(0xff8f7a), skin: rgb(0x9a7dff), spark: rgb(0xffc4ee), form: [0.12, 0, 0.88, 0], light: 1.1 };
const MOODS: Record<FaceState, Mood> = {
  idle: IDLE,
  listening: { heart: rgb(0xfff0a8), skin: rgb(0x4ff09a), spark: rgb(0xdcffc2), form: [0.1, 0.9, 0, 0], light: 1.2 },
  transcribing: { ...THINKING, form: [0.4, 0.2, 0.4, 0] },
  thinking: THINKING,
  working: THINKING,
  speaking: { heart: rgb(0xffdc9c), skin: rgb(0x4a8cff), spark: rgb(0xc4e4ff), form: [0.12, 0, 0, 0.88], light: 1.2 },
  gesture_active: { ...IDLE, light: 1.35 },
  authenticating: { heart: rgb(0xffe08a), skin: rgb(0xffae42), spark: rgb(0xffe9b8), form: [0.3, 0.7, 0, 0], light: 1.1 },
  error: { heart: rgb(0xff4a3d), skin: rgb(0xd2426a), spark: rgb(0xffa79c), form: [1, 0, 0, 0], light: 0.75 },
  offline: { heart: rgb(0x8a7a66), skin: rgb(0x3f6266), spark: rgb(0x7d9a98), form: [1, 0, 0, 0], light: 0.35 },
};

const RESTS: Record<OrbRest, Mood> = {
  asleep: { heart: rgb(0x8a6238), skin: rgb(0x2f5f8a), spark: rgb(0x6f9fc0), form: [1, 0, 0, 0], light: 0.4 },
  waking: { heart: rgb(0xffb0d8), skin: rgb(0xff4fb0), spark: rgb(0xff8fcb), form: [0.25, 0.15, 0.6, 0], light: 1 },
};

const FOV = 26;
const CAMERA_Z = 10;
const RIPPLES = 4;
const NERVES = 30;
const NERVE_STEPS = 34;
const TAP_SLOP = 8;

const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

function reportRendererStatus(status: "ready" | "error" | "lost" | "restored", error?: unknown): void {
  const message = error instanceof Error ? error.message : undefined;
  interactionEventBus.emit({
    type: "face.renderer_status",
    timestamp: Date.now(),
    payload: { status, ...(message ? { message } : {}) },
  });
}

/** Even directions over a sphere. */
function direction(i: number, n: number): Rgb {
  const y = 1 - (2 * (i + 0.5)) / n;
  const r = Math.sqrt(1 - y * y);
  const a = i * 2.399963;
  return [Math.cos(a) * r, y, Math.sin(a) * r];
}

export function createOrbScene(container: HTMLElement, options: OrbSceneOptions = {}): OrbSceneApi {
  const { anchor, voiceDrivenMotion = false } = options;
  const inWater = anchor !== undefined;
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      alpha: !inWater,
      antialias: true,
      powerPreference: "high-performance",
    });
  } catch (error) {
    reportRendererStatus("error", error);
    throw error;
  }
  if (!inWater) renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // The shaders write display colours directly.
  const maxRatio = Math.min(window.devicePixelRatio, inWater ? 1.5 : 2);
  let ratio = maxRatio;
  renderer.setPixelRatio(ratio);
  const canvas = renderer.domElement;
  container.appendChild(canvas);
  reportRendererStatus("ready");

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50);
  camera.position.z = CAMERA_Z;
  const orb = new THREE.Group();
  scene.add(orb);

  // One set of values shared by every shader.
  const u = {
    uTime: { value: 0 },
    uLevel: { value: 0 },
    uBeat: { value: 0 },
    uLight: { value: 1 },
    uAmp: { value: 1 },
    uPx: { value: 300 },
    uRatio: { value: 1 },
    uHeart: { value: new THREE.Vector3(...IDLE.heart) },
    uSkin: { value: new THREE.Vector3(...IDLE.skin) },
    uSpark: { value: new THREE.Vector3(...IDLE.spark) },
    uForm: { value: new THREE.Vector4(...IDLE.form) },
    uSpin: { value: new THREE.Matrix3() },
    uGaze: { value: new THREE.Vector3() },
    uTouch: { value: new THREE.Vector3(9, 9, 0) },
    uHover: { value: 0 },
    uPress: { value: 0 },
    /** Waiting for approval. */
    uAsk: { value: 0 },
    /** Half the silk's threads, so neighbours can swing apart. */
    uWeave: { value: 1 },
    uRipple: { value: Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 1, -99)) },
    uSize: { value: new THREE.Vector2(1, 1) },
    uOrb: { value: new THREE.Vector3(0, 0, 100) },
    uRing: { value: Array.from({ length: RIPPLES }, () => new THREE.Vector3(0, 0, -99)) },
  };

  // Light adds up, and alpha follows it, so the same materials work over water,
  // black, or a transparent desktop overlay.
  const lightMaterial = (vertexShader: string, fragmentShader: string, side: THREE.Side = THREE.FrontSide) =>
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader,
      fragmentShader,
      side,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });

  const add = <T extends THREE.Object3D>(parent: THREE.Object3D, object: T, order: number): T => {
    object.frustumCulled = false;
    object.renderOrder = order;
    parent.add(object);
    return object;
  };

  // ——— Water ———
  if (inWater) {
    add(scene, new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({ uniforms: u, vertexShader: SEA_VERTEX, fragmentShader: SEA_FRAGMENT, depthTest: false, depthWrite: false }),
    ), 0);
  }

  // Loose plankton across the whole screen: the pointer stirs it and it glows, as in a real sea at night.
  const sparkCount = inWater ? (small ? 160 : 340) : 0;
  const sparkPosition = new Float32Array(sparkCount * 3); // x, y as 0..1 of the screen, z = depth
  const sparkLight = new Float32Array(sparkCount);
  const sparkVelocity = new Float32Array(sparkCount * 2);
  const sparkGeometry = new THREE.BufferGeometry();
  for (let i = 0; i < sparkCount; i++) {
    sparkPosition.set([Math.random(), Math.random(), 0.25 + Math.random() * 0.75], i * 3);
  }
  sparkGeometry.setAttribute("position", new THREE.BufferAttribute(sparkPosition, 3).setUsage(THREE.DynamicDrawUsage));
  sparkGeometry.setAttribute("aLight", new THREE.BufferAttribute(sparkLight, 1).setUsage(THREE.DynamicDrawUsage));
  if (sparkCount) add(scene, new THREE.Points(sparkGeometry, lightMaterial(SPARK_VERTEX, PLANKTON_FRAGMENT)), 1);

  // ——— Nerves: ribbons from the heart to the skin ———
  {
    const vertices = NERVES * (NERVE_STEPS + 1) * 2;
    const end = new Float32Array(vertices * 3);
    const strand = new Float32Array(vertices * 3); // along, side, seed
    const index: number[] = [];
    let v = 0;
    for (let n = 0; n < NERVES; n++) {
      const to = direction(n, NERVES);
      const seed = Math.random();
      for (let step = 0; step <= NERVE_STEPS; step++) {
        for (const side of [-1, 1]) {
          end.set(to, v * 3);
          strand.set([step / NERVE_STEPS, side, seed], v * 3);
          v++;
        }
        if (step < NERVE_STEPS) index.push(v - 2, v - 1, v, v - 1, v + 1, v);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(end, 3));
    geometry.setAttribute("aStrand", new THREE.BufferAttribute(strand, 3));
    geometry.setIndex(index);
    add(orb, new THREE.Mesh(geometry, lightMaterial(NERVE_VERTEX, NERVE_FRAGMENT, THREE.DoubleSide)), 2);
  }

  // ——— Silk ———
  const silkRows = small ? 84 : 132;
  const silkColumns = small ? 190 : 300;
  const silkCount = silkRows * silkColumns;
  u.uWeave.value = silkColumns / 2;
  const silk = new THREE.BufferGeometry();
  {
    const position = new Float32Array(silkCount * 3); // longitude, latitude, seed
    let at = 0;
    // Every other row first, so a slow device can draw half the sheet and still show all of it.
    for (const first of [0, 1]) for (let row = first; row < silkRows; row += 2) {
      for (let column = 0; column < silkColumns; column++) {
        position.set([(column / silkColumns) * Math.PI * 2, ((row + 0.5) / silkRows) * Math.PI, Math.random()], at);
        at += 3;
      }
    }
    silk.setAttribute("position", new THREE.BufferAttribute(position, 3));
    add(orb, new THREE.Points(silk, lightMaterial(SILK_VERTEX, PLANKTON_FRAGMENT)), 3);
  }

  // ——— Plankton inside the orb ———
  const planktonCount = small ? 2400 : inWater ? 5200 : 3200;
  const plankton = new THREE.BufferGeometry();
  {
    const position = new Float32Array(planktonCount * 3);
    const seed = new Float32Array(planktonCount * 4);
    for (let i = 0; i < planktonCount; i++) {
      position.set(direction(i, planktonCount), i * 3);
      seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    }
    plankton.setAttribute("position", new THREE.BufferAttribute(position, 3));
    plankton.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
    add(orb, new THREE.Points(plankton, lightMaterial(PLANKTON_VERTEX, PLANKTON_FRAGMENT)), 3);
  }

  add(orb, new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lightMaterial(HEART_VERTEX, HEART_FRAGMENT)), 4);
  add(orb, new THREE.Mesh(
    new THREE.SphereGeometry(1, small ? 64 : 112, small ? 44 : 72),
    lightMaterial(SKIN_VERTEX, SKIN_FRAGMENT, THREE.DoubleSide),
  ), 5);

  // ——— State ———
  let faceState: FaceState = "idle";
  let rest: OrbRest | null = null;
  let waking = 0;
  let nextWave = 0;
  let stateBeforeContextLoss: FaceState = "idle";
  let audioLevel = 0;
  let gestureEnergy = 0;
  let intensity = 0.5;
  let time = 0;
  let speakSpin = 0;
  let zoom = 1;
  let zoomTarget = 1;
  let homing = false;
  const spin = new THREE.Quaternion();
  const spinVelocity = new THREE.Vector2(); // radians per second around y and x
  const frame = { x: 0, y: 0, r: 100, set: false };
  const pointer = { x: 0, y: 0, dx: 0, dy: 0, inside: false, seen: -99 };
  const pressed = new Map<number, { x: number; y: number }>();
  const grab = { orb: false, moved: 0, pinch: 0 };
  const gaze = new THREE.Vector3();
  let rippleIndex = 0;

  function ripple(x: number, y: number, z: number) {
    u.uRipple.value[rippleIndex].set(x, y, z, time);
    rippleIndex = (rippleIndex + 1) % RIPPLES;
  }

  function setState(state: FaceState) {
    // Waking up to listen sends a wave over the skin, so being heard is visible at once.
    if (state === "listening" && faceState !== "listening") ripple(0, 0, 1);
    faceState = state;
    canvas.dataset.faceState = state;
  }

  function setRest(next: OrbRest | null, progress = 0) {
    // Awake: one wave runs over the skin while the colour changes.
    if (rest === "waking" && next === null) ripple(0, 0, 1);
    rest = next;
    waking = progress;
  }

  function onContextLost(event: Event) {
    event.preventDefault();
    stateBeforeContextLoss = faceState;
    setState("offline");
    reportRendererStatus("lost");
  }

  function onContextRestored() {
    setState(stateBeforeContextLoss);
    reportRendererStatus("restored");
  }

  const scratchQuaternion = new THREE.Quaternion();
  const scratchVector = new THREE.Vector3();
  const scratchMatrix = new THREE.Matrix4();
  const AXIS_X = new THREE.Vector3(1, 0, 0);
  const AXIS_Y = new THREE.Vector3(0, 1, 0);

  function rotateBy(deltaTheta: number, deltaPhi: number) {
    homing = false;
    spin.premultiply(scratchQuaternion.setFromAxisAngle(AXIS_Y, deltaTheta));
    spin.premultiply(scratchQuaternion.setFromAxisAngle(AXIS_X, deltaPhi)).normalize();
  }

  function zoomBy(factor: number) {
    zoomTarget = THREE.MathUtils.clamp(zoomTarget / factor, 0.5, 2.4);
  }

  function resetView() {
    zoomTarget = 1;
    spinVelocity.set(0, 0);
    homing = true;
  }

  // ——— Touch ———
  function place(event: PointerEvent) {
    const box = canvas.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    if (pointer.inside) {
      pointer.dx += x - pointer.x;
      pointer.dy += y - pointer.y;
    }
    pointer.x = x;
    pointer.y = y;
    pointer.inside = true;
    pointer.seen = performance.now();
  }

  /** Pointer position in orb units: the skin is at distance 1. */
  const localX = () => (pointer.x - frame.x) / frame.r;
  const localY = () => (frame.y - pointer.y) / frame.r;

  function onPointerMove(event: PointerEvent) {
    place(event);
    const last = pressed.get(event.pointerId);
    if (!last) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    last.x = event.clientX;
    last.y = event.clientY;
    grab.moved += Math.hypot(dx, dy);
    if (pressed.size === 2) {
      const [a, b] = [...pressed.values()];
      const spread = Math.hypot(a.x - b.x, a.y - b.y);
      if (grab.pinch > 0 && spread > 0) zoomBy(grab.pinch / spread);
      grab.pinch = spread;
    } else if (grab.orb && grab.moved > TAP_SLOP) {
      const turnX = dx / frame.r;
      const turnY = dy / frame.r;
      rotateBy(turnX, turnY);
      spinVelocity.set(turnX * 38, turnY * 38);
    }
  }

  function onPointerDown(event: PointerEvent) {
    pointer.inside = false;
    place(event);
    // Every press rings the water, wherever it lands.
    u.uRing.value[rippleIndex].set(pointer.x, pointer.y, time);
    ripple(...touchDirection());
    if (event.target !== canvas) return;
    pressed.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture(event.pointerId);
    grab.orb = Math.hypot(localX(), localY()) < 1.2;
    grab.moved = 0;
    grab.pinch = 0;
    if (grab.orb) {
      spinVelocity.set(0, 0);
      homing = false;
    }
  }

  function onPointerUp(event: PointerEvent) {
    const wasPressed = pressed.delete(event.pointerId);
    grab.pinch = 0;
    if (wasPressed && event.type === "pointerup" && grab.orb && grab.moved <= TAP_SLOP) options.onTap?.();
    if (event.pointerType !== "mouse") pointer.inside = false;
  }

  const onPointerLeave = () => { pointer.inside = false; };

  function onWheel(event: WheelEvent) {
    event.preventDefault();
    zoomBy(Math.exp(event.deltaY * 0.0012));
  }

  function touchDirection(): Rgb {
    const x = localX();
    const y = localY();
    const d = Math.hypot(x, y);
    return d < 1 ? [x, y, Math.sqrt(1 - d * d)] : [x / d, y / d, 0];
  }

  // ——— Layout ———
  let width = 1;
  let height = 1;
  function resize() {
    width = Math.max(1, container.clientWidth);
    height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function swim(dt: number) {
    let x = width / 2;
    let y = height / 2;
    let r = Math.min(width, height) * 0.34;
    if (anchor) {
      const box = anchor.getBoundingClientRect();
      const home = canvas.getBoundingClientRect();
      x = box.left - home.left + box.width / 2;
      y = box.top - home.top + box.height / 2;
      r = Math.max(24, Math.min(box.width, box.height) / 2);
    }
    const k = frame.set ? ease(reducedMotion.matches ? 30 : 5.5, dt) : 1;
    frame.set = true;
    frame.x += (x - frame.x) * k;
    frame.y += (y - frame.y) * k;
    frame.r += (r - frame.r) * k;
    zoom += (zoomTarget - zoom) * ease(8, dt);
  }

  // Drops resolution, then half the silk, then plankton, when a device cannot keep up.
  let slowSum = 0;
  let slowFrames = 0;
  function watchSpeed(dt: number) {
    if (dt > 0.25 || last - born < 2500) return; // The tab was hidden, or everything is still loading.
    slowSum += dt;
    if (++slowFrames < 50) return;
    const average = slowSum / slowFrames;
    slowSum = slowFrames = 0;
    if (average < 0.024) return;
    if (ratio > 0.75) {
      ratio = Math.max(0.75, ratio * 0.8);
      renderer.setPixelRatio(ratio);
    } else if (silk.drawRange.count > silkCount / 2) {
      silk.setDrawRange(0, silkCount / 2);
    } else {
      plankton.setDrawRange(0, Math.max(900, Math.min(planktonCount, plankton.drawRange.count) * 0.6 | 0));
    }
  }

  function stirWater(dt: number) {
    const reach = 130;
    for (let i = 0; i < sparkCount; i++) {
      const p = i * 3;
      const v = i * 2;
      const depth = sparkPosition[p + 2];
      const px = sparkPosition[p] * width;
      const py = sparkPosition[p + 1] * height;
      if (pointer.inside) {
        const near = Math.exp(-((px - pointer.x) ** 2 + (py - pointer.y) ** 2) / (reach * reach));
        const speed = Math.min(60, Math.hypot(pointer.dx, pointer.dy));
        sparkVelocity[v] += pointer.dx * near * depth * 3;
        sparkVelocity[v + 1] += pointer.dy * near * depth * 3;
        sparkLight[i] = Math.min(1, sparkLight[i] + near * speed * 0.035);
      }
      for (const ring of u.uRing.value) {
        const age = time - ring.z;
        if (age > 2) continue;
        const front = Math.hypot(px - ring.x, py - ring.y) - age * 420;
        sparkLight[i] = Math.max(sparkLight[i], Math.exp(-front * front * 0.0006) * (1 - age / 2) * 0.9);
      }
      const drift = Math.sin(time * 0.3 + i) * 5;
      sparkPosition[p] = (sparkPosition[p] + ((sparkVelocity[v] + drift) * dt) / width + 1) % 1;
      sparkPosition[p + 1] = (sparkPosition[p + 1] + ((sparkVelocity[v + 1] - 7 * depth) * dt) / height + 1) % 1;
      const drag = Math.exp(-2.2 * dt);
      sparkVelocity[v] *= drag;
      sparkVelocity[v + 1] *= drag;
      sparkLight[i] *= Math.exp(-1.5 * dt);
    }
    sparkGeometry.attributes.position.needsUpdate = true;
    sparkGeometry.attributes.aLight.needsUpdate = true;
  }

  // ——— Life ———
  let rafId = 0;
  let disposed = false;
  let last = performance.now();
  const born = last;

  function animate(now: number) {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    const rawDt = Math.max(0, (now - last) / 1000);
    last = now;
    watchSpeed(rawDt);
    const dt = Math.min(rawDt, 0.05);
    const calm = reducedMotion.matches;

    const visuals = resolveFaceVisualProfile({ state: faceState, audioLevel, gestureEnergy, intensity });
    const resting = faceState === "idle" ? rest : null;
    const mood = resting ? RESTS[resting] : MOODS[faceState];
    const voice = u.uLevel.value += (audioLevel - u.uLevel.value) * ease(14, dt);

    // The drop-down orb rests until it hears you; the big one always breathes.
    let pace = visuals.rotationMultiplier;
    if (voiceDrivenMotion && faceState === "idle") pace = 0.12;
    if (voiceDrivenMotion && faceState === "listening") pace = 0.2 + Math.min(1, voice * 3) * 2.4;
    if (resting === "asleep") pace = 0.22;
    if (resting === "waking") {
      pace = 0.8 + waking * 1.6;
      if (!calm && now > nextWave) { ripple(gaze.x * 2, gaze.y * 2, 1); nextWave = now + 2200 - waking * 1200; }
    }
    if (calm) pace *= 0.2;
    time += dt * pace;
    u.uTime.value = time;

    const k = ease(3.4, dt);
    u.uHeart.value.lerp(scratchVector.set(...mood.heart), k);
    u.uSkin.value.lerp(scratchVector.set(...mood.skin), k);
    u.uSpark.value.lerp(scratchVector.set(...mood.spark), k);
    const form = u.uForm.value;
    form.set(
      form.x + (mood.form[0] - form.x) * k,
      form.y + (mood.form[1] - form.y) * k,
      form.z + (mood.form[2] - form.z) * k,
      form.w + (mood.form[3] - form.w) * k,
    );
    u.uAsk.value += ((faceState === "authenticating" ? 1 : 0) - u.uAsk.value) * k;
    u.uLight.value += (mood.light * (resting === "waking" ? 0.55 + waking * 0.6 : 1) * (0.85 + intensity * 0.3) + visuals.signalEnergy * 0.25 - u.uLight.value) * k;
    u.uAmp.value += ((calm ? 0.35 : visuals.pulseAmplitude) - u.uAmp.value) * k;

    // A heartbeat: two soft thumps, quicker when it is busy.
    const beat = (time * 0.85) % 1;
    u.uBeat.value = Math.exp(-(((beat - 0.1) * 16) ** 2)) + 0.6 * Math.exp(-(((beat - 0.3) * 16) ** 2));

    // Turning: by hand with momentum, by itself, and as a flick while speaking.
    const speaking = faceState === "speaking" && !calm;
    speakSpin = nextSpeakingSpin(speakSpin, speaking ? speakingSpinTarget(faceState, audioLevel) : 0, speaking, dt);
    if (homing) {
      spin.slerp(scratchQuaternion.identity(), ease(6, dt));
      if (spin.angleTo(scratchQuaternion) < 0.01) homing = false;
    } else {
      const free = pressed.size === 0;
      if (free) spinVelocity.multiplyScalar(Math.exp(-1.6 * dt));
      else spinVelocity.multiplyScalar(Math.exp(-12 * dt));
      const turn = 0.1 * pace + speakSpin * 0.6 + (free ? spinVelocity.x : 0);
      spin.premultiply(scratchQuaternion.setFromAxisAngle(AXIS_Y, turn * dt));
      if (free) spin.premultiply(scratchQuaternion.setFromAxisAngle(AXIS_X, spinVelocity.y * dt));
      spin.normalize();
    }
    u.uSpin.value.setFromMatrix4(scratchMatrix.makeRotationFromQuaternion(spin));

    swim(dt);

    // The heart looks at the pointer; left alone, it looks around.
    const x = localX();
    const y = localY();
    const distance = Math.hypot(x, y);
    const noticed = pointer.inside && now - pointer.seen < 6000;
    if (noticed) gaze.set(x, y, 0).multiplyScalar(0.36 / Math.max(1, distance));
    else if (calm || (voiceDrivenMotion && faceState === "idle")) gaze.set(0, 0, 0);
    else gaze.set(Math.sin(time * 0.37) * 0.17, Math.sin(time * 0.53 + 1) * 0.12, 0);
    u.uGaze.value.lerp(gaze, ease(noticed ? 7 : 1.5, dt));

    const near = pointer.inside ? 1 - THREE.MathUtils.smoothstep(distance, 0.9, 2.1) : 0;
    u.uHover.value += (near - u.uHover.value) * ease(7, dt);
    u.uPress.value += ((pressed.size && grab.orb ? 1 : 0) - u.uPress.value) * ease(pressed.size ? 16 : 7, dt);
    if (pointer.inside) u.uTouch.value.lerp(scratchVector.set(x, y, 0), ease(18, dt));

    if (inWater) stirWater(dt);
    pointer.dx = pointer.dy = 0;

    // Pixels to world units at the orb's plane.
    const unit = (2 * CAMERA_Z * Math.tan(THREE.MathUtils.degToRad(FOV / 2))) / height;
    const radius = frame.r * zoom * visuals.shellScale * (1 + u.uBeat.value * 0.008 + voice * 0.05);
    orb.position.set((frame.x - width / 2) * unit, (height / 2 - frame.y) * unit, 0);
    orb.scale.setScalar(radius * unit);
    u.uPx.value = radius * ratio;
    u.uSize.value.set(width, height);
    u.uRatio.value = ratio;
    u.uOrb.value.set(frame.x, frame.y, radius);

    audioLevel *= Math.exp(-3.7 * dt);
    gestureEnergy *= Math.exp(-5 * dt);
    intensity = decayFaceSignal(intensity);

    renderer.render(scene, camera);
  }

  // In water the whole window stirs it; elsewhere only the orb's own box does.
  const surface: HTMLElement | Window = inWater ? window : container;
  surface.addEventListener("pointermove", onPointerMove as EventListener, { passive: true });
  surface.addEventListener("pointerdown", onPointerDown as EventListener, { passive: true });
  surface.addEventListener("pointerup", onPointerUp as EventListener);
  surface.addEventListener("pointercancel", onPointerUp as EventListener);
  document.documentElement.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();
  setState("idle");
  rafId = requestAnimationFrame(animate);

  function dispose() {
    disposed = true;
    cancelAnimationFrame(rafId);
    observer.disconnect();
    surface.removeEventListener("pointermove", onPointerMove as EventListener);
    surface.removeEventListener("pointerdown", onPointerDown as EventListener);
    surface.removeEventListener("pointerup", onPointerUp as EventListener);
    surface.removeEventListener("pointercancel", onPointerUp as EventListener);
    document.documentElement.removeEventListener("pointerleave", onPointerLeave);
    canvas.removeEventListener("webglcontextlost", onContextLost);
    canvas.removeEventListener("webglcontextrestored", onContextRestored);
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Points)) return;
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
    });
    renderer.dispose();
    canvas.remove();
  }

  return {
    setState,
    setRest,
    setAudioLevel: (level) => { audioLevel = clampFaceSignal(level); },
    setGestureEnergy: (energy) => { gestureEnergy = clampFaceSignal(energy); },
    setIntensity: (value) => { intensity = clampFaceSignal(value); },
    rotateBy,
    zoomBy,
    zoomIn: () => zoomBy(0.78),
    zoomOut: () => zoomBy(1.28),
    resetView,
    dispose,
  };
}
