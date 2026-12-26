import * as THREE from "three";
import { weekdayOf, type Cell } from "./calendarDays.ts";

export type Design = "spiral" | "month";
interface Box { left: number; top: number; right: number; bottom: number }
interface Options {
  /** The part of the screen no text or button is on, in pixels of the container. */
  free: () => Box;
  narrow: () => boolean;
  /** Where Bakshi's own orb goes (its middle and its width), and the weekday names over a month. */
  placed: (x: number, y: number, size: number, weekdays: Array<[number, number]>) => void;
  choose: (day: number) => void;
  /** A swipe over the month: 1 is the next one. */
  turn: (months: 1 | -1) => void;
  lost: () => void;
}

const TEAL = 0x35d6c2, GOLD = 0xffb44d, GREY = 0x3f7a80;
/** One round of the spiral is one week; later weeks wait nearer to Bakshi. */
const TURN = Math.PI * 2 / 7, SEEN = 20.5, R0 = 4.3, STEP = 0.15;
const TILE = 1.12;

// Days behind Bakshi are hidden by him: the orb is drawn on another canvas below this one.
const VEIL = `uniform vec3 uOrb;uniform float uBehind;float veil(){return mix(1.,smoothstep(.93,1.08,distance(gl_FragCoord.xy,uOrb.xy)/uOrb.z),uBehind);}`;
// ——— A day as a drop of water: the more to do, the fuller ———
const DROP_V = `uniform float uTime,uSeed,uLive;varying vec3 vN,vV,vP;void main(){vec3 p=position;float w=sin(p.x*3.+uTime*1.6+uSeed)*sin(p.y*3.4-uTime*1.2+uSeed*2.)*(.03+.012*uLive);p*=1.+w;vP=p;vec4 m=modelViewMatrix*vec4(p,1.);vN=normalize(normalMatrix*(normal+.6*w));vV=normalize(-m.xyz);gl_Position=projectionMatrix*m;}`;
const DROP_F = `uniform float uTime,uSeed,uFill,uGlow,uDim;uniform vec3 uColor;varying vec3 vN,vV,vP;${VEIL}
void main(){float f=1.-abs(dot(normalize(vN),normalize(vV)));float rim=pow(f,2.4);
float level=-1.+2.*uFill+.07*sin(vP.x*4.+uTime*2.+uSeed);float wet=smoothstep(level+.03,level-.03,vP.y)*step(.01,uFill);
float line=exp(-pow((vP.y-level)*16.,2.))*step(.01,uFill);
float shine=pow(max(dot(normalize(vN),normalize(vec3(-.45,.75,.5))),0.),46.);
vec3 blue=vec3(.29,.55,1.);vec3 c=mix(uColor,blue,smoothstep(.2,.9,-vN.y*.5+.35)*.55*(1.-uGlow));
vec3 col=c*rim*1.15+c*wet*(.26+.22*(1.-f))+c*line*.45+vec3(.95,1.,1.)*shine*.75+uColor*uGlow*(.32+.5*pow(1.-f,3.));
float a=clamp(rim*.55+wet*.4+.3+uGlow*.2,0.,.85);float k=uDim*veil();gl_FragColor=vec4(col*k,a*k);}`;
const HALO_V = `varying vec2 vUv;uniform float uSize;void main(){vUv=uv;vec4 m=modelViewMatrix*vec4(0.,0.,0.,1.);m.xy+=(uv-.5)*uSize;gl_Position=projectionMatrix*m;}`;
const HALO_F = `uniform vec3 uColor;uniform float uGlow,uDim;varying vec2 vUv;${VEIL}void main(){float d=length(vUv-.5)*2.;float g=exp(-d*d*5.)*uGlow*uDim*veil()*smoothstep(1.,.6,d);gl_FragColor=vec4(uColor*g,0.);}`;
const THREAD_V = `uniform float uTime,uFocus,uPx,uWide;varying float vA,vZ;void main(){float s=position.x*${SEEN.toFixed(1)};float a=s*${TURN.toFixed(5)};float r=${R0.toFixed(2)}-s*${STEP}+(position.y-.5)*.1;vec3 p=vec3(sin(a)*r*uWide,.02*s+(position.z-.5)*.08,cos(a)*r);vec4 m=modelViewMatrix*vec4(p,1.);vZ=p.z;gl_Position=projectionMatrix*m;gl_PointSize=uPx*(1.4+2.2*position.z)*13./-m.z;vA=(.3+.7*pow(.5+.5*sin((s+uFocus)*5.+uTime*2.2+position.y*2.),4.))*smoothstep(${SEEN.toFixed(1)},${(SEEN - 5).toFixed(1)},s)*smoothstep(-1.6,.2,s);}`;
const THREAD_F = `varying float vA,vZ;${VEIL}void main(){float d=length(gl_PointCoord-.5)*2.;float k=vZ<0.?veil():1.;gl_FragColor=vec4(vec3(.42,.9,.86)*smoothstep(1.,.1,d)*vA*.6*k,0.);}`;
// ——— A day as a tile of glass on the water: the more to do, the taller ———
const TILE_V = `varying vec3 vP,vN,vV,vO;void main(){vP=position;vO=normal;vec4 m=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-m.xyz);gl_Position=projectionMatrix*m;}`;
const TILE_F = `uniform float uTime,uSeed,uGlow,uDim;uniform vec3 uColor;varying vec3 vP,vN,vV,vO;
void main(){vec2 q=abs(vP.xz)-vec2(.26);float d=.24-(length(max(q,0.))+min(max(q.x,q.y),0.));float top=step(.6,vO.y);float edge=exp(-d*16.)*top+(1.-top)*.35;
float caustic=pow(.5+.5*sin(vP.x*9.+uTime*1.3+uSeed+2.*sin(vP.z*7.-uTime+uSeed)),3.);
vec3 col=uColor*(edge*.75+top*(.13+.13*caustic)+(1.-top)*(.05+.3*smoothstep(-.5,.5,vP.y)));
col+=uColor*uGlow*(top*(.34+.3*exp(-d*5.))+(1.-top)*.5*smoothstep(-.6,.5,vP.y));col+=vec3(.8,1.,1.)*pow(max(dot(normalize(vN),normalize(vec3(-.3,.85,.45))),0.),30.)*.18;
gl_FragColor=vec4(col*uDim,(top*.8+(1.-top)*.86)*uDim);}`;
const BEAM_V = `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const BEAM_F = `uniform vec3 uColor;uniform float uTime,uDim;varying vec2 vUv;void main(){float x=abs(vUv.x-.5)*2.;float g=exp(-x*x*16.)*pow(1.-vUv.y,1.5)*(.8+.2*sin(uTime*1.7+vUv.y*9.));gl_FragColor=vec4(uColor*g*.75*uDim,0.);}`;

function tile(): THREE.BufferGeometry {
  const a = 0.5, c = 0.24, q = new THREE.Shape();
  q.moveTo(-a + c, -a); q.lineTo(a - c, -a); q.absarc(a - c, -a + c, c, -Math.PI / 2, 0, false); q.lineTo(a, a - c); q.absarc(a - c, a - c, c, 0, Math.PI / 2, false);
  q.lineTo(-a + c, a); q.absarc(-a + c, a - c, c, Math.PI / 2, Math.PI, false); q.lineTo(-a, -a + c); q.absarc(-a + c, -a + c, c, Math.PI, Math.PI * 1.5, false);
  return new THREE.ExtrudeGeometry(q, { depth: 1, bevelEnabled: false, curveSegments: 14 }).rotateX(-Math.PI / 2).translate(0, -0.5, 0);
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** The student's days in 3D around Bakshi. `labels` has one element for each day, in the same order; this only moves them. Throws where there is no WebGL. */
export function createCalendar(container: HTMLElement, labels: HTMLElement, options: Options) {
  const canvas = document.createElement("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0, 0);
  container.append(canvas);
  let ratio = Math.min(devicePixelRatio, options.narrow() ? 1.75 : 2);
  renderer.setPixelRatio(ratio);
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const scene = new THREE.Scene(), world = new THREE.Group(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
  scene.add(world);
  const shared = { uTime: { value: 0 }, uOrb: { value: new THREE.Vector3(0, 0, 1) } };
  const thread = { uFocus: { value: 0 }, uPx: { value: 1 }, uWide: { value: 1 }, uBehind: { value: 1 } };
  const drop = new THREE.SphereGeometry(1, 48, 32), box = tile(), plane = new THREE.PlaneGeometry(1, 1);
  const light = (uniforms: Record<string, THREE.IUniform>, vertexShader: string, fragmentShader: string) => new THREE.ShaderMaterial({ uniforms: { ...shared, ...uniforms }, vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });

  const dayOf = (cell: Cell, i: number) => {
    const group = new THREE.Group();
    const u = { uSeed: { value: i * 1.7 }, uLive: { value: 0 }, uFill: { value: cell.exam ? 0.62 : cell.free ? 0 : [0, 0.3, 0.52, 0.74, 0.9][Math.min(cell.tasks.length, 4)]! }, uGlow: { value: cell.exam ? 1 : 0 }, uDim: { value: 0 }, uBehind: { value: 0 }, uSize: { value: 5 }, uColor: { value: new THREE.Color(cell.past || cell.free || (!cell.exam && !cell.tasks.length) ? GREY : cell.exam ? GOLD : TEAL) } };
    const mesh = new THREE.Mesh(design === "month" ? box : drop, design === "month" ? light(u, TILE_V, TILE_F) : light(u, DROP_V, DROP_F));
    const glow = cell.exam && !cell.past ? new THREE.Mesh(plane, design === "month" ? light(u, BEAM_V, BEAM_F) : light(u, HALO_V, HALO_F)) : undefined;
    group.add(mesh); if (glow) group.add(glow);
    world.add(group);
    return { cell, i, group, u, mesh, glow, up: 0, x: 0, y: 0, seen: 0 };
  };

  let design: Design = "spiral", days: Array<ReturnType<typeof dayOf>> = [];
  let width = 1, height = 1, wide = 1, gap = 1, rows = 5, lead = 0, narrow = false;
  /** Pixels for one unit in the middle of the scene: text and pulling follow it. */
  let unit = 60;
  let focus = 0, target = 0, chosen = 0, born = performance.now();
  const orb = { x: 0, y: 0, r: 1 };

  const v = new THREE.Vector3();
  const project = (x: number, y: number, z: number): [number, number] => { v.set(x, y, z).project(camera); return [(v.x + 1) / 2 * width, (1 - v.y) / 2 * height]; };
  const ring = (s: number): [number, number, number] => { const r = R0 - s * STEP, a = s * TURN; return [Math.sin(a) * r * wide, 0.02 * s, Math.cos(a) * r]; };

  /** Moves the camera back until every day is in the free part of the screen, and puts them in its middle. */
  function layout() {
    width = Math.max(1, container.clientWidth); height = Math.max(1, container.clientHeight); narrow = options.narrow();
    renderer.setSize(width, height);
    const month = design === "month", area = options.free();
    // The spiral gets narrower where the screen is.
    wide = clamp((area.right - area.left) / (area.bottom - area.top) * 0.9, 0.6, 1); 
    // A low window: the month needs the room more than Bakshi does.
    const low = narrow && area.bottom - area.top < 340;
    gap = narrow && !low ? 1.3 : 1.16;
    thread.uWide.value = wide; thread.uPx.value = ratio * (narrow ? 0.8 : 1.1);
    const size = Math.min((area.bottom - area.top) * (low ? 0.2 : 0.27), (area.right - area.left) * 0.42);
    if (month) { orb.x = (area.left + area.right) / 2; orb.y = area.top + size / 2; orb.r = size / 2; area.top += size + (narrow ? 32 : 44); }
    const steep = (month ? (narrow && !low ? 56 : 47) : narrow ? 56 : 40) * Math.PI / 180, z = rows / 2 * TILE * gap;
    const corners: Array<[number, number, number]> = month ? [[-3.9, 0, -z], [3.9, 0, -z], [-3.9, 0.3, z], [3.9, 0.3, z]] : [[-(R0 + 0.1) * wide - 0.35, 0, 0], [(R0 + 0.1) * wide + 0.35, 0, 0], [0, 0, R0 + 0.75], [0, 0.2, -R0 - 0.3]];
    camera.aspect = width / height; camera.clearViewOffset();
    for (let far = 5; far < 80; far += 0.2) {
      camera.position.set(0, Math.sin(steep) * far, Math.cos(steep) * far); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
      const at = corners.map(corner => project(...corner)), xs = at.map(([x]) => x), ys = at.map(([, y]) => y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (x1 - x0 > area.right - area.left || y1 - y0 > area.bottom - area.top) continue;
      camera.setViewOffset(width, height, -(area.left + area.right - x1 - x0) / 2, -(area.top + area.bottom - y1 - y0) / 2, width, height);
      unit = project(0.5, 0, 0)[0] - project(-0.5, 0, 0)[0];
      if (!month) { [orb.x, orb.y] = project(0, 0.35, 0); orb.r = Math.min((y1 - y0) * 0.36, (x1 - x0) * 0.32) / 2; }
      break;
    }
    options.placed(orb.x, orb.y, orb.r * 2, month ? Array.from({ length: 7 }, (_, i) => { const [x, y] = project((i - 3) * TILE, 0, -z); return [x, y - (narrow ? 10 : 14)]; }) : []);
  }

  function clear() {
    for (const mesh of world.children.flatMap(child => child instanceof THREE.Group ? child.children : [child]) as THREE.Mesh[]) {
      (mesh.material as THREE.Material).dispose();
      if (mesh.geometry !== drop && mesh.geometry !== box && mesh.geometry !== plane) mesh.geometry.dispose();
    }
    world.clear();
  }
  function show(next: Design, list: readonly Cell[], day: number) {
    clear();
    design = next; held = undefined;
    focus = target = chosen = day; born = performance.now();
    lead = list[0] ? weekdayOf(list[0].date) : 0; rows = Math.ceil((lead + list.length) / 7);
    days = list.map(dayOf);
    if (design === "spiral") {
      const at = new Float32Array(2600 * 3).map((_, i) => i % 3 ? Math.random() : i / 7800);
      const points = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(at, 3)), light(thread, THREAD_V, THREAD_F));
      points.frustumCulled = false; world.add(points);
    }
    layout();
  }

  // ——— Pull: the days follow the finger and settle on one ———
  let held: { id: number; x: number; from: number; moved: number; speed: number; at: number } | undefined;
  const last = () => days.length - 1;
  const pick = (day: number) => { if (day !== chosen) { chosen = day; options.choose(day); } };
  const down = (event: PointerEvent) => { if (held || event.button) return; held = { id: event.pointerId, x: event.clientX, from: event.clientX, moved: 0, speed: 0, at: event.timeStamp }; container.setPointerCapture(event.pointerId); };
  const move = (event: PointerEvent) => {
    if (held?.id !== event.pointerId) return;
    const pulled = (held.x - event.clientX) / Math.max(45, unit * 1.12);
    held.speed = pulled / Math.max(0.008, (event.timeStamp - held.at) / 1000);
    held.x = event.clientX; held.at = event.timeStamp; held.moved += Math.abs(pulled);
    if (design === "month" || held.moved < 0.06) return;
    focus = clamp(focus + pulled, -0.6, last() + 0.6);
    pick(clamp(Math.round(focus), 0, last()));
  };
  const up = (event: PointerEvent) => {
    if (held?.id !== event.pointerId) return;
    const { moved, speed, from, at } = held; held = undefined;
    if (event.type === "pointercancel") { target = chosen; return; }
    if (moved < 0.06) {
      const box = container.getBoundingClientRect(), far = ({ x, y }: { x: number; y: number }) => Math.hypot(x - event.clientX + box.left, y - event.clientY + box.top);
      const hit = days.filter(({ seen }) => seen > 0.35).sort((a, b) => far(a) - far(b))[0];
      if (hit && far(hit) < 60) { target = hit.i; pick(hit.i); }
    } else if (design === "month") { if (Math.abs(event.clientX - from) > 60) options.turn(event.clientX < from ? 1 : -1); }
    else { target = clamp(Math.round(focus + (event.timeStamp - at < 80 ? speed * 0.16 : 0)), 0, last()); pick(target); }
  };
  let rolled = 0;
  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    if (design === "month") return;
    rolled += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (Math.abs(rolled) < 50) return;
    target = clamp(target + Math.sign(rolled), 0, last()); rolled = 0; pick(target);
  };

  let before = born, slow = 0, count = 0, frameId = 0;
  function frame(now: number) {
    frameId = requestAnimationFrame(frame);
    const gone = (now - before) / 1000, dt = Math.min(gone, 0.05), calm = still.matches; before = now;
    // Fewer pixels when a device can't keep up.
    if (gone < 0.25 && now - born > 1500 && ++count) { slow += gone; if (count === 45) { if (slow / count > 0.024 && ratio > 0.75) { ratio = Math.max(0.75, ratio * 0.8); renderer.setPixelRatio(ratio); thread.uPx.value = ratio * (narrow ? 0.8 : 1.1); } slow = count = 0; } }
    if (!calm) shared.uTime.value += dt;
    const time = shared.uTime.value, age = calm ? 99 : Math.max(0, now - born) / 1000;
    shared.uOrb.value.set(orb.x * ratio, (height - orb.y) * ratio, orb.r * 0.84 * ratio);
    if (!held) focus += (target - focus) * (calm ? 1 : ease(7, dt));
    thread.uFocus.value = focus;
    for (const day of days) {
      const { cell, i, group, u, mesh, glow } = day, on = i === chosen, label = labels.children[i] as HTMLElement | undefined;
      if (!label) continue;
      if (design === "month") {
        const column = (i + lead) % 7, row = Math.floor((i + lead) / 7), shown = 1 - (1 - clamp(age * 1.6 - (column + row) * 0.09, 0, 1)) ** 3;
        day.up += ((on ? 0.3 : 0) - day.up) * (calm ? 1 : ease(9, dt));
        const tall = cell.exam && !cell.past ? 0.42 : cell.past || cell.free || !cell.tasks.length ? 0.06 : 0.08 + Math.min(cell.tasks.length, 4) * 0.1;
        group.position.set((column - 3) * TILE, Math.sin(time * 1.1 + column * 0.7 + row * 0.9) * 0.035 + day.up - (1 - shown) * 2, (row - (rows - 1) / 2) * TILE * gap);
        mesh.scale.set(0.98, tall, 0.98); mesh.position.y = tall / 2; mesh.renderOrder = row * 10 + 1;
        if (glow) { glow.scale.set(0.9, 1.9, 1); glow.position.set(0, tall + 0.95, -0.1); glow.renderOrder = row * 10 + 2; }
        u.uDim.value = shown * (cell.past && !on ? 0.5 : 1); u.uGlow.value = Math.max(cell.exam && !cell.past ? 1 : cell.today ? 0.3 : 0, day.up * 1.2);
        [day.x, day.y] = project(group.position.x, group.position.y + tall, group.position.z); day.seen = shown;
        label.style.cssText = `font-size:${clamp(unit * 0.3, 13, 28).toFixed(1)}px;opacity:${shown * (cell.past && !on ? 0.6 : 1)};transform:translate(${day.x.toFixed(1)}px,${day.y.toFixed(1)}px) translate(-50%,-50%)`;
        continue;
      }
      const s = i - focus, seen = day.seen = clamp((s + 1.5) / 1.1, 0, 1) * clamp((SEEN - s) / 5, 0, 1) * clamp(age * 2.2 - Math.max(s, 0) * 0.09, 0, 1);
      group.visible = seen > 0.01;
      if (!group.visible) { label.style.cssText = "opacity:0"; continue; }
      const [x, y, z] = ring(s), near = Math.exp(-s * s * 1.4), r = (0.4 - s * 0.0085) * (1 + 0.42 * near) * (narrow ? 0.8 : 1) * (cell.exam ? 1.1 : 1), deep = (z + R0) / (2 * R0);
      group.position.set(x, y + Math.sin(time * 1.25 + i) * 0.04, z); mesh.scale.setScalar(r); mesh.renderOrder = Math.round(z * 10) + 60;
      if (glow) { u.uSize.value = r * 6.5; glow.renderOrder = mesh.renderOrder - 1; }
      u.uDim.value = seen * (0.42 + 0.58 * deep) * (cell.free ? 0.75 : 1); u.uBehind.value = z < 0 ? 1 : 0; u.uLive.value = near; if (!cell.exam) u.uGlow.value = near * 0.35;
      [day.x, day.y] = project(group.position.x, group.position.y, z);
      const hidden = z < 0 && Math.hypot(day.x - orb.x, day.y - orb.y) < orb.r;
      if (hidden) day.seen = 0;
      label.style.cssText = `font-size:${(clamp(unit * 0.24, 12, 24) * (0.72 + 0.42 * deep) * (1 + 0.5 * near)).toFixed(1)}px;opacity:${hidden ? 0 : seen * (0.45 + 0.55 * deep)};z-index:${mesh.renderOrder};transform:translate(${day.x.toFixed(1)}px,${day.y.toFixed(1)}px) translate(-50%,-50%)`;
    }
    renderer.render(scene, camera);
  }

  const lost = (event: Event) => { event.preventDefault(); options.lost(); };
  const sizes = new ResizeObserver(layout);
  sizes.observe(container);
  container.addEventListener("pointerdown", down); container.addEventListener("pointermove", move); container.addEventListener("pointerup", up); container.addEventListener("pointercancel", up);
  container.addEventListener("wheel", wheel, { passive: false });
  canvas.addEventListener("webglcontextlost", lost);
  frameId = requestAnimationFrame(frame);

  return {
    show,
    /** Moves to a day chosen outside: with the keys, or from the page. */
    go(day: number) { chosen = day; if (!held) target = day; },
    dispose() {
      cancelAnimationFrame(frameId); sizes.disconnect(); clear();
      container.removeEventListener("pointerdown", down); container.removeEventListener("pointermove", move); container.removeEventListener("pointerup", up); container.removeEventListener("pointercancel", up);
      container.removeEventListener("wheel", wheel); canvas.removeEventListener("webglcontextlost", lost);
      for (const shape of [drop, box, plane]) shape.dispose();
      renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    },
  };
}
export type CalendarScene = ReturnType<typeof createCalendar>;
