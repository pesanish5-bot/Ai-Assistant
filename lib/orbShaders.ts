/** GLSL for Bakshi's orb. Every value it reads is set in orbScene.ts. */

const COMMON = /* glsl */ `
precision highp float;
#define TAU 6.2831853
uniform float uTime, uLevel, uBeat, uLight, uAmp, uPx, uRatio, uHover, uPress, uAsk, uWeave;
uniform vec3 uHeart, uSkin, uSpark, uGaze, uTouch, uOrb;
uniform vec4 uForm;
uniform mat3 uSpin;
uniform vec2 uSize;
uniform vec4 uRipple[4];
uniform vec3 uRing[4];

vec3 hash3(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return -1.0 + 2.0 * fract(sin(p) * 43758.5453);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p), w = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(dot(hash3(i), f), dot(hash3(i + vec3(1, 0, 0)), f - vec3(1, 0, 0)), w.x),
        mix(dot(hash3(i + vec3(0, 1, 0)), f - vec3(0, 1, 0)), dot(hash3(i + vec3(1, 1, 0)), f - vec3(1, 1, 0)), w.x), w.y),
    mix(mix(dot(hash3(i + vec3(0, 0, 1)), f - vec3(0, 0, 1)), dot(hash3(i + vec3(1, 0, 1)), f - vec3(1, 0, 1)), w.x),
        mix(dot(hash3(i + vec3(0, 1, 1)), f - vec3(0, 1, 1)), dot(hash3(i + vec3(1, 1, 1)), f - vec3(1, 1, 1)), w.x), w.y),
    w.z);
}
/** The line the silk is hung on; it leans forward to listen and faces you to ask. */
float lean() { return 0.42 + 0.5 * uForm.y + 1.15 * uAsk; }
mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec4 light(vec3 c) { return vec4(c, max(c.r, max(c.g, c.b))); }
vec3 touchDir() {
  float d = length(uTouch.xy);
  return d < 1.0 ? vec3(uTouch.xy, sqrt(1.0 - d * d)) : vec3(uTouch.xy / d, 0.0);
}
`;

// ——— Skin ———
export const SKIN_VERTEX = /* glsl */ `${COMMON}
varying vec3 vNormal, vView;
varying float vGlow, vFilm;

/** How far the skin stands out along direction n. */
float swell(vec3 n) {
  vec3 q = n * uSpin; // The body turns under the finger, the finger stays put.
  float h = noise(q * 1.5 + vec3(0.0, uTime * 0.32, 0.0)) * 0.15 * uAmp;
  h += noise(q * 3.4 - vec3(uTime * 0.45)) * (0.035 + uLevel * 0.24);
  // Thinking draws the skin in around the hourglass.
  float along = dot(q, vec3(0.0, cos(lean()), sin(lean())));
  h -= uForm.z * 0.2 * exp(-along * along * 5.0);
  float facing = dot(n, touchDir());
  h += uHover * 0.13 * exp((facing - 1.0) * 7.0);
  h -= uPress * 0.42 * exp((facing - 1.0) * 13.0);
  for (int i = 0; i < 4; i++) {
    float age = uTime - uRipple[i].w;
    if (age > 4.0) continue;
    float front = acos(clamp(dot(n, uRipple[i].xyz), -1.0, 1.0)) - age * 1.7;
    h += cos(front * 13.0) * exp(-front * front * 7.0 - age * 0.9) * 0.085;
  }
  return 1.0 + h;
}

void main() {
  vec3 n = normalize(position);
  vec3 a = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0)));
  vec3 b = cross(n, a);
  float e = 0.035;
  vec3 p = n * swell(n);
  vec3 na = normalize(n + a * e), nb = normalize(n + b * e);
  vNormal = normalize(normalMatrix * cross(na * swell(na) - p, nb * swell(nb) - p));
  vec4 view = modelViewMatrix * vec4(p, 1.0);
  vView = normalize(-view.xyz);
  vFilm = noise(n * uSpin * 2.2 + uTime * 0.12);
  vGlow = uHover * exp((dot(n, touchDir()) - 1.0) * 10.0);
  for (int i = 0; i < 4; i++) {
    float age = uTime - uRipple[i].w;
    if (age > 4.0) continue;
    float front = acos(clamp(dot(n, uRipple[i].xyz), -1.0, 1.0)) - age * 1.7;
    vGlow += exp(-front * front * 26.0 - age * 1.0);
  }
  gl_Position = projectionMatrix * view;
}`;

export const SKIN_FRAGMENT = /* glsl */ `${COMMON}
varying vec3 vNormal, vView;
varying float vGlow, vFilm;
void main() {
  vec3 n = normalize(vNormal), v = normalize(vView);
  float facing = abs(dot(n, v));
  float rim = pow(1.0 - facing, 2.4);
  // Thin film, like a soap bubble or a squid: colour depends on angle and thickness.
  vec3 film = 0.5 + 0.5 * cos(TAU * (facing * 1.25 + vFilm * 0.9 + vec3(0.0, 0.3, 0.62)));
  vec3 c = mix(uSkin, film * uSkin * 1.7 + film * 0.22, 0.55) * (rim * 0.95 + 0.03);
  c += uSpark * pow(1.0 - facing, 7.0) * 0.55;
  // Wet highlights.
  c += vec3(0.9, 1.0, 0.98) * pow(max(dot(reflect(-v, n), normalize(vec3(-0.5, 0.75, 0.55))), 0.0), 46.0) * 0.55;
  c += uHeart * pow(max(dot(reflect(-v, n), normalize(vec3(0.55, -0.7, 0.45))), 0.0), 18.0) * 0.2;
  c += mix(uSkin, uSpark, 0.6) * vGlow * (0.16 + rim * 0.6);
  if (!gl_FrontFacing) c *= 0.4;
  gl_FragColor = light(c * uLight * (1.0 - uAsk * 0.72));
}`;

// ——— Heart ———
export const HEART_VERTEX = /* glsl */ `${COMMON}
varying vec2 vAt;
void main() {
  vAt = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(uGaze + position * (1.0 + uBeat * 0.07 + uLevel * 0.25), 1.0);
}`;

export const HEART_FRAGMENT = /* glsl */ `${COMMON}
varying vec2 vAt;
void main() {
  float r = length(vAt), a = atan(vAt.y, vAt.x);
  float edge = r * (1.0 + 0.1 * noise(vec3(cos(a) * 1.6, sin(a) * 1.6, uTime * 0.9)));
  float core = exp(-edge * edge * 190.0) * 1.15;
  float body = exp(-edge * edge * 26.0) * (0.5 + uBeat * 0.16 + uLevel * 0.22);
  float halo = exp(-r * 4.2) * 0.34;
  vec3 c = uHeart * (body + halo) + mix(uHeart, vec3(1.0), 0.75) * core;
  gl_FragColor = light(c * uLight * smoothstep(1.0, 0.6, r));
}`;

// ——— Nerves ———
export const NERVE_VERTEX = /* glsl */ `${COMMON}
attribute vec3 aStrand; // along, side, seed
varying float vAlong, vSeed, vSide, vNear;

vec3 strand(float t) {
  vec3 end = uSpin * position * 0.97;
  vec3 p = mix(uGaze, end, t);
  float slack = sin(t * 3.14159);
  float s = aStrand.z * 40.0;
  p += slack * 0.24 * vec3(
    noise(vec3(s, t * 1.8, uTime * 0.3)), noise(vec3(s + 9.0, t * 1.8, uTime * 0.3)), noise(vec3(s + 21.0, t * 1.8, uTime * 0.3)));
  // They reach for whatever is near the glass.
  vec2 pull = uTouch.xy - p.xy;
  p.xy += pull * exp(-dot(pull, pull) * 3.0) * uHover * slack * 0.6;
  return p;
}

void main() {
  float t = aStrand.x;
  vec3 p = strand(t);
  vec4 view = modelViewMatrix * vec4(p, 1.0);
  vec4 ahead = modelViewMatrix * vec4(strand(t + 0.02), 1.0);
  vec2 dir = normalize(ahead.xy - view.xy + 1e-6);
  float scale = length(modelViewMatrix[0].xyz);
  view.xy += vec2(-dir.y, dir.x) * aStrand.y * scale * mix(0.012, 0.0045, t);
  vAlong = t; vSeed = aStrand.z; vSide = aStrand.y;
  vec2 q = p.xy - uTouch.xy;
  vNear = exp(-dot(q, q) * 6.0) * uHover;
  gl_Position = projectionMatrix * view;
}`;

export const NERVE_FRAGMENT = /* glsl */ `${COMMON}
varying float vAlong, vSeed, vSide, vNear;
void main() {
  // Listening carries light inwards; everything else sends it out from the heart.
  float way = mix(1.0, -1.0, smoothstep(0.4, 0.7, uForm.y));
  float speed = 0.32 + uForm.z * 0.75 + uForm.w * 0.5;
  float along = fract(vAlong * 0.8 - uTime * speed * way + vSeed * 7.0);
  float pulse = exp(-pow((along - 0.5) * 11.0, 2.0));
  vec3 c = mix(uHeart, uSkin, smoothstep(0.05, 0.75, vAlong)) * (0.15 + vNear * 0.7);
  c += mix(uHeart, uSpark, vAlong) * pulse * (0.5 + uLevel * 1.4);
  gl_FragColor = light(c * (1.0 - vSide * vSide) * uLight * smoothstep(0.0, 0.12, vAlong) * (1.0 - uAsk * 0.8));
}`;

// ——— Silk: one folded sheet of tiny lights, wrapped around the heart ———
export const SILK_VERTEX = /* glsl */ `${COMMON}
varying vec3 vColor;
void main() {
  float a = position.x, b = position.y, seed = position.z, t = uTime * 0.7;
  float open = uForm.y, coil = uForm.z, sing = uForm.w;

  // Listening smooths the folds, thinking winds them up, speaking throws them wider.
  float fold = (sin(a * 3.0 + b * 3.0 + t * 0.9) + 0.45 * sin(a * 5.0 - b * 3.0 - t * 0.6)) * (1.0 - open * 0.6 + sing * 0.25);
  float v = b + 0.34 * sin(b) * fold;
  float w = a + 0.42 * sin(b * 3.0 + t * 0.5) + 0.5 * b + coil * (b * 1.6 + uTime * 0.55);
  float r = 0.72 + 0.11 * sin(a * 2.0 + b * 4.0 + t) + 0.05 * cos(v * 6.0 - t) + 0.07 * fold;
  r = mix(r, 0.9 + 0.02 * fold, open * 0.8);
  r = mix(r, 0.6 + 0.09 * fold, coil * 0.75);
  r += sin(b * 9.0 - uTime * 5.0) * uLevel * mix(0.05, 0.12, sing);
  vec3 sheet = vec3(cos(w) * sin(v), cos(v), sin(w) * sin(v)) * r;

  // The same sheet takes a shape for each job: a bowl that listens,
  // an hourglass that thinks, waves that speak, a ring that asks.
  float y = cos(b), s = sin(b);
  float round = a + coil * (y * 2.4 * sin(uTime * 1.1) + 1.2 * sin(uTime * 0.7));
  float out_ = mix(s, 0.24 + 0.52 * y * y, coil) * (1.0 - 0.16 * open * smoothstep(0.0, 0.25, y));
  out_ *= 1.0 + open * uLevel * 0.14 * sin(abs(y) * 18.0 - uTime * 9.0);
  float up = y * (1.0 - 0.12 * coil);
  up = mix(up, mix(up, -0.8 * up, step(0.0, up)), open);
  up *= 1.0 - 0.97 * uAsk;
  out_ = mix(out_, 0.7 + 0.3 * s, uAsk);
  vec3 shape = vec3(cos(round) * out_, up, sin(round) * out_) * (0.88 + 0.03 * fold * (1.0 - uAsk) + uAsk * (0.12 + 0.05 * sin(uTime * 3.2)));
  // Neighbouring threads swing in opposite directions with Bakshi's voice.
  shape *= 1.0 + sing * (0.04 + uLevel * 0.24) * sin(b * 6.0 - uTime * 5.0) * mix(1.0, cos(a * uWeave), 0.6) * s;
  shape.yz = turn(-lean()) * shape.yz;
  float shaped = clamp(open * 1.1 + coil + sing * 0.95 + uAsk, 0.0, 1.0);
  vec3 p = mix(uSpin * mix(sheet, shape, shaped), shape, uAsk);

  // Threads part around the pointer.
  vec2 away = p.xy - uTouch.xy;
  float parting = exp(-dot(away, away) * 9.0) * uHover * smoothstep(-0.3, 0.3, p.z);
  p.xy += normalize(away + 1e-4) * parting * 0.12;

  // It gives way under a finger, together with the skin, and carries the ripple.
  vec3 n = normalize(p);
  float facing = dot(n, touchDir()) - 1.0;
  float near = exp(facing * 8.0) * uHover;
  p *= 1.0 + near * 0.12 - uPress * 0.38 * exp(facing * 11.0);
  float wave = 0.0;
  for (int i = 0; i < 4; i++) {
    float age = uTime - uRipple[i].w;
    if (age > 4.0) continue;
    float front = acos(clamp(dot(n, uRipple[i].xyz), -1.0, 1.0)) - age * 1.7;
    wave += exp(-front * front * 22.0 - age);
  }
  p *= 1.0 + wave * 0.07;

  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  float flare = pow(max(0.0, cos(b * 14.0 + a * 2.0 + t)), 6.0);
  float spark = step(0.985, seed);
  gl_PointSize = clamp(uPx * (0.0095 + flare * 0.004 + spark * 0.012 + wave * 0.004) * (190.0 / uWeave * 0.25 + 0.68 + uAsk * 0.5), 1.0, 14.0);
  // One side of the sheet leans to a cooler shade of whatever mood it is in.
  vec3 tone = mix(uSkin * vec3(0.45, 0.62, 1.25) + vec3(0.0, 0.02, 0.1), uSkin, smoothstep(-0.7, 0.7, p.y - p.x * 0.6 + fold * 0.2));
  tone = mix(tone, uSpark, flare * 0.55 + spark * 0.6);
  tone = mix(tone, uSkin * vec3(1.15, 1.0, 0.7), uAsk * 0.75);
  float rim = open * exp(-pow(y * 5.0, 2.0)); // The lip of the bowl.
  float beacon = uAsk * pow(0.5 + 0.5 * sin(a - uTime * 2.0), 4.0);
  vColor = tone * (0.36 + 0.7 * flare + shaped * 0.2 + open * 0.2 + rim * 0.9 + beacon * 0.8 + spark * 0.9 * (1.0 - uAsk * 0.7) + near * 0.35 + wave * 0.8 + uLevel * 0.25) * (0.42 + 0.58 * smoothstep(-0.9, 0.8, p.z)) * uLight;
}`;

// ——— Plankton ———
export const PLANKTON_VERTEX = /* glsl */ `${COMMON}
attribute vec4 aSeed;
varying vec3 vColor;
void main() {
  // Drifting: a slow tide, faster near the heart.
  float deep = mix(0.32, 0.94, pow(aSeed.x, 0.55));
  vec3 drift = position * deep;
  drift.xz = turn(uTime * (0.06 + 0.3 * (1.0 - deep))) * drift.xz;
  drift += 0.05 * sin(uTime * 0.7 + aSeed.wzy * 20.0 + drift.yzx * 4.0);

  // Iris: rings that face you while Bakshi listens and widen with your voice.
  float lane = (floor(aSeed.y * 7.0) + 0.5) / 7.0;
  float ir = 0.3 + lane * 0.58 + (aSeed.z - 0.5) * 0.022;
  ir *= 1.0 + sin(ir * 15.0 - uTime * 5.0) * (0.012 + uLevel * 0.2);
  float ia = aSeed.x * TAU + uTime * (0.35 - lane * 0.5);
  vec3 iris = vec3(cos(ia) * ir, sin(ia) * ir, 0.3 * (1.0 - ir)) + vec3(uGaze.xy * (1.0 - ir), 0.0);

  // Orbits: thoughts circling.
  float ring = floor(aSeed.y * 6.0);
  float oa = aSeed.x * TAU + uTime * (0.9 + ring * 0.16) * (mod(ring, 2.0) * 2.0 - 1.0);
  vec3 orbit = vec3(cos(oa), 0.0, sin(oa)) * (0.42 + ring * 0.09) + vec3(0.0, (aSeed.z - 0.5) * 0.03, 0.0);
  orbit.yz = turn(0.5 + ring * 1.05) * orbit.yz;
  orbit.xy = turn(ring * 1.9) * orbit.xy;

  // Choir: bands around the body that sing with Bakshi's own voice.
  float band = (floor(aSeed.y * 11.0) + 0.5) / 11.0 * 2.0 - 1.0;
  float ca = aSeed.x * TAU;
  float cy = band * 0.84 + sin(ca * 4.0 + uTime * 3.0 + band * 5.0) * (0.02 + uLevel * 0.13);
  vec3 choir = vec3(cos(ca), 0.0, sin(ca)) * sqrt(max(0.0, 0.92 - band * band * 0.8)) * 0.92;
  choir.y = cy;

  vec3 p = uSpin * (drift * uForm.x + orbit * uForm.z + choir * uForm.w) + iris * uForm.y;

  // Disturbed plankton scatters and lights up.
  vec2 away = p.xy - uTouch.xy;
  float near = exp(-dot(away, away) * 11.0) * uHover;
  p.xy += normalize(away + 1e-4) * near * (0.13 + uPress * 0.2);

  vec4 view = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * view;
  float gathered = 1.0 - uForm.x;
  float twinkle = 0.55 + 0.45 * sin(uTime * (1.0 + aSeed.w * 3.0) + aSeed.z * TAU);
  float depth = 0.55 + 0.45 * p.z;
  gl_PointSize = clamp(uPx * (0.007 + aSeed.w * aSeed.w * 0.018) * (1.0 + near * 1.6), 1.0, 40.0);
  vColor = mix(uSkin, uSpark, aSeed.w) * (0.3 + twinkle * 0.5) * mix(depth, 1.0, uForm.y) * (1.0 - gathered * 0.25);
  vColor *= (1.0 - uForm.x * 0.55) * (1.0 - uAsk * 0.7) * (1.0 - uForm.y * 0.6) * (1.0 - uForm.w * 0.55); // Drifting, it leaves the stage to the silk.
  vColor = (vColor + uSpark * near * 1.1 + uSpark * uLevel * 0.35) * uLight;
}`;

export const PLANKTON_FRAGMENT = /* glsl */ `${COMMON}
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, r);
  gl_FragColor = light(vColor * a * a);
}`;

/** Loose plankton: position is 0..1 of the screen, z is depth. */
export const SPARK_VERTEX = /* glsl */ `${COMMON}
attribute float aLight;
varying vec3 vColor;
void main() {
  gl_Position = vec4(position.x * 2.0 - 1.0, 1.0 - position.y * 2.0, 0.0, 1.0);
  gl_PointSize = (1.6 + position.z * 3.4 + aLight * 9.0 * position.z) * uRatio + 1.0;
  vColor = uSkin * 0.32 * position.z + mix(uSkin, uSpark, aLight) * aLight * 1.2;
}`;

// ——— Water ———
export const SEA_VERTEX = /* glsl */ `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const SEA_FRAGMENT = /* glsl */ `${COMMON}
void main() {
  // uSize, uOrb and uRing are in CSS pixels, measured from the top left.
  vec2 css = vec2(gl_FragCoord.x, 0.0) / uRatio + vec2(0.0, uSize.y - gl_FragCoord.y / uRatio);
  vec2 p = css / uSize;
  vec2 at = css / uSize.y;
  vec2 toOrb = (css - uOrb.xy) / uOrb.z;
  float d = length(toOrb);

  // The body bends the water behind it like a drop.
  float lens = 1.0 - smoothstep(0.75, 1.0, d);
  at -= toOrb * lens * d * d * 0.16;

  float bend = 0.0;
  for (int i = 0; i < 4; i++) {
    float age = uTime - uRing[i].z;
    if (age > 2.5) continue;
    float front = length(css - uRing[i].xy) - age * 420.0;
    bend += cos(front * 0.07) * exp(-front * front * 0.0007 - age * 1.7);
  }
  at += bend * 0.012;

  // Light falling from above in slow folds.
  float folds = noise(vec3(at * vec2(2.4, 1.1) + vec2(uTime * 0.02, 0.0), uTime * 0.07));
  folds += 0.5 * noise(vec3(at * vec2(6.0, 2.2) - vec2(uTime * 0.03, 0.0), uTime * 0.1 + 7.0));

  vec3 deep = vec3(0.006, 0.038, 0.062);
  vec3 shallow = vec3(0.02, 0.135, 0.17);
  vec3 c = mix(shallow, deep, smoothstep(-0.1, 0.95, p.y + folds * 0.32));
  // The creature lights its own surroundings.
  c += uSkin * (0.2 * exp(-d * 0.95) + 0.05 * exp(-d * 0.35)) * uLight * (0.92 + uBeat * 0.08);
  c += uHeart * 0.1 * exp(-d * d * 0.5) * uLight;
  c *= 1.0 - lens * 0.32;
  c += mix(uSkin, uSpark, 0.4) * max(bend, 0.0) * 0.22;

  // Currents: fine threads that gather at the creature and swell when it speaks.
  float side = abs(toOrb.x);
  float spread = 0.05 + (0.5 + uLevel * 0.35) * abs(sin(side * 0.85 - 1.15 + 0.12 * sin(uTime * 0.25)));
  float across = (toOrb.y - 0.12 * sin(toOrb.x * 1.3 + uTime * 0.35) + bend * 0.05) / spread;
  float lane = across * 9.0;
  float thread = 1.0 - smoothstep(0.0, 1.0, abs(fract(lane) - 0.5) / max(fwidth(lane), 0.0001) * 0.9);
  float there = smoothstep(1.15, 2.1, side) * (1.0 - smoothstep(0.75, 1.0, abs(across)));
  // Rings spread through the water while it waits for you.
  c += uSkin * smoothstep(0.88, 1.0, sin(d * 6.0 - uTime * 2.5)) * uAsk * 0.09 * exp(-d * 0.4) * smoothstep(1.0, 1.4, d);
  c += uSkin * thread * there * (0.1 + uLevel * 0.25) * uLight;
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 160.0; // No banding.
  gl_FragColor = vec4(c, 1.0);
}`;
