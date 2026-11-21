"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { FaceState } from "@/lib/faceState";
import { createOrbScene, type OrbSceneApi } from "@/lib/orbScene";
import { Spring, type SpringConfig } from "@/lib/spring";
import type { IslandState } from "@/lib/islandState";
import { bindFaceRenderer } from "@/interaction/face/bindFaceRenderer";
import s from "./Island.module.css";

/**
 * Design preview: Ultron's drop-down as a black island flush with the top of
 * the screen. The orb drops out of it while listening, tucks inside while
 * thinking, and the island grows into a reply panel. Defaults to sample content;
 * /island passes live data using the same shape, springs and renderer.
 */

export interface LiveIsland {
  state: IslandState;
  face: FaceState;
  audioLevel: RefObject<number>;
  caption: string;
  heard: string;
  approval?: {
    title: string; description: string; allowLabel: string; disabled: boolean;
    onAllow: () => void; onDeny: () => void;
  };
  onStop: () => void;
  stopping: boolean;
}

const MAX_W = 520;
const MAX_H = 220;
const ORB_PX = 88; // on-screen orb diameter at scale 1
const ORB_RENDER = 520; // rendered size; smaller renders lose the orb's detail

interface Shape {
  w: number;
  h: number;
  r: number;
  ox: number; // orb centre, px from the island's horizontal centre
  oy: number; // orb centre, px from the top edge of the screen
  os: number; // orb scale
  oo: number; // orb opacity
}

const SHAPES: Record<IslandState, Shape> = {
  hidden: { w: 150, h: 0, r: 0, ox: 0, oy: -70, os: 0.45, oo: 0 },
  listening: { w: 212, h: 36, r: 18, ox: 0, oy: 36 + 14 + ORB_PX / 2, os: 1, oo: 1 },
  thinking: { w: 236, h: 40, r: 20, ox: -88, oy: 20, os: 0.34, oo: 1 },
  reply: { w: 468, h: 132, r: 34, ox: -186, oy: 58, os: 0.62, oo: 1 },
  approval: { w: 468, h: 158, r: 34, ox: -186, oy: 58, os: 0.62, oo: 1 },
};

const FACE: Record<IslandState, FaceState> = {
  hidden: "idle",
  listening: "listening",
  thinking: "thinking",
  reply: "speaking",
  approval: "authenticating",
};

// Island: a touch of bounce when it grows (it is "thrown" open), none when it tucks away.
const GROW: SpringConfig = { damping: 0.82, response: 0.42 };
const TUCK: SpringConfig = { damping: 1, response: 0.32 };
// Orb: the drop is physical, so it overshoots a little like the reference video.
const DROP: SpringConfig = { damping: 0.68, response: 0.5 };
const DOCK: SpringConfig = { damping: 1, response: 0.34 };

const STEPS: Array<{ id: IslandState; label: string }> = [
  { id: "hidden", label: "Hidden" },
  { id: "listening", label: "Listening" },
  { id: "thinking", label: "Thinking" },
  { id: "reply", label: "Reply" },
  { id: "approval", label: "Approval" },
];

const SEQUENCE: Array<[IslandState, number]> = [
  ["listening", 2600],
  ["thinking", 1500],
  ["reply", 3800],
  ["hidden", 1400],
];

function Wave({ bars, live }: { bars: number; live: boolean }) {
  return (
    <span className={s.wave} data-live={live} aria-hidden="true">
      {Array.from({ length: bars }, (_, i) => (
        <i key={i} style={{ animationDelay: `${(i * 131) % 520}ms` }} />
      ))}
    </span>
  );
}

function useTime() {
  const [time, setTime] = useState("");
  useEffect(() => {
    const fmt = () =>
      setTime(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date()));
    fmt();
    const id = window.setInterval(fmt, 10_000);
    return () => window.clearInterval(id);
  }, []);
  return time;
}

export default function IslandPreview({ live }: { live?: LiveIsland }) {
  const [previewState, setState] = useState<IslandState>("hidden");
  const state = live?.state ?? previewState;
  const liveRef = useRef(live);
  liveRef.current = live;
  const [wallpaper, setWallpaper] = useState<"dark" | "light">("dark");
  const [playing, setPlaying] = useState(false);
  const time = useTime();

  const islandRef = useRef<HTMLDivElement>(null);
  const shoulderL = useRef<HTMLSpanElement>(null);
  const shoulderR = useRef<HTMLSpanElement>(null);
  const orbRef = useRef<HTMLDivElement>(null);
  const orbRenderRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<OrbSceneApi | null>(null);
  const stateRef = useRef<IslandState>("hidden");
  const levelRef = useRef(0);
  const springs = useRef<Record<keyof Shape, Spring> | null>(null);

  useEffect(() => {
    if (!liveRef.current) return;
    const html = document.documentElement.style.background;
    const body = document.body.style.background;
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";
    return () => {
      document.documentElement.style.background = html;
      document.body.style.background = body;
    };
  }, []);

  if (!springs.current) {
    const h = SHAPES.hidden;
    springs.current = {
      w: new Spring(h.w, TUCK),
      h: new Spring(h.h, TUCK),
      r: new Spring(h.r, TUCK),
      ox: new Spring(h.ox, DOCK),
      oy: new Spring(h.oy, DOCK),
      os: new Spring(h.os, DOCK),
      oo: new Spring(h.oo, DOCK),
    };
  }

  // Orb renderer (transparent, so only its light shows).
  useEffect(() => {
    const el = orbRenderRef.current;
    if (!el) return;
    try {
      const scene = createOrbScene(el, { transparentBackground: true, voiceDrivenMotion: true });
      sceneRef.current = scene;
      const unbind = liveRef.current ? bindFaceRenderer(scene) : undefined;
      return () => {
        unbind?.();
        scene.dispose();
        sceneRef.current = null;
      };
    } catch {
      return;
    }
  }, []);

  // Animation loop: springs drive the island shape and the orb.
  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const sp = springs.current!;
      for (const spring of Object.values(sp)) spring.step(dt);

      // Simulated microphone level while listening (the real host sends this).
      const listening = stateRef.current === "listening";
      const source = liveRef.current;
      const level = listening ? (source ? source.audioLevel.current : Math.max(0, 0.38 + 0.3 * Math.sin(now / 160) + 0.18 * Math.sin(now / 47))) : 0;
      levelRef.current += (level - levelRef.current) * 0.2;
      sceneRef.current?.setAudioLevel(Math.min(1, levelRef.current));
      islandRef.current?.style.setProperty("--mic-level", String(levelRef.current));

      const w = Math.max(0, sp.w.value);
      const h = Math.max(0, sp.h.value);
      const r = Math.max(0, Math.min(sp.r.value, h / 2, w / 2));
      const side = (MAX_W - w) / 2;
      const island = islandRef.current;
      if (island) {
        island.style.clipPath = `inset(0px ${side}px ${MAX_H - h}px ${side}px round 0px 0px ${r}px ${r}px)`;
      }
      // Concave "shoulders" where the island meets the top edge, like a notch.
      const shoulder = Math.min(10, h * 0.6);
      if (shoulderL.current) {
        shoulderL.current.style.transform = `translateX(${-w / 2}px) scale(${shoulder / 10})`;
      }
      if (shoulderR.current) {
        shoulderR.current.style.transform = `translateX(${w / 2}px) scale(${shoulder / 10})`;
      }
      const orb = orbRef.current;
      if (orb) {
        // A small bob that follows your voice, not a looping wobble.
        const bob = listening ? levelRef.current * 3 : 0;
        orb.style.transform = `translate(${sp.ox.value}px, ${sp.oy.value + bob}px) scale(${Math.max(0, sp.os.value)})`;
        orb.style.opacity = String(Math.max(0, Math.min(1, sp.oo.value)));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  // Retarget springs on every state change; they continue from where they are.
  useEffect(() => {
    stateRef.current = state;
    sceneRef.current?.setState(live?.face ?? FACE[state]);
    const sp = springs.current!;
    const target = SHAPES[state];
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tucking = state === "hidden";
    const islandCfg = tucking ? TUCK : GROW;
    const orbCfg = state === "listening" ? DROP : DOCK;
    (["w", "h", "r"] as const).forEach((key) => {
      if (reduced) sp[key].set(target[key]);
      else sp[key].to(target[key], islandCfg);
    });
    (["ox", "oy", "os", "oo"] as const).forEach((key) => {
      if (reduced) sp[key].set(target[key]);
      else sp[key].to(target[key], tucking ? TUCK : orbCfg);
    });
  }, [state, live?.face]);

  // Scripted run of a whole turn.
  useEffect(() => {
    if (!playing) return;
    let cancelled = false;
    const timers: number[] = [];
    let at = 300;
    setState("hidden");
    for (const [step, hold] of SEQUENCE) {
      timers.push(window.setTimeout(() => !cancelled && setState(step), at));
      at += hold;
    }
    timers.push(window.setTimeout(() => !cancelled && setPlaying(false), at));
    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [playing]);

  useEffect(() => {
    if (liveRef.current) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "p" || event.key === "P") {
        setPlaying(true);
        return;
      }
      const index = Number(event.key) - 1;
      if (index >= 0 && index < STEPS.length) {
        setPlaying(false);
        setState(STEPS[index].id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={`${s.desk} ${live ? s.live : ""}`} data-wallpaper={wallpaper} data-island-ready={live ? "true" : undefined}>
      {!live && <><div className={s.wallpaper} aria-hidden="true" />
      <div className={s.fakeWindow} aria-hidden="true">
        <div className={s.fakeBar} />
        <div className={s.fakeLines}>
          <i />
          <i />
          <i />
          <i />
        </div>
      </div>
      <div className={s.taskbar} aria-hidden="true" /></>}

      {/* ——— The island ——— */}
      <div className={s.anchor} data-state={state}>
        <span ref={shoulderL} className={`${s.shoulder} ${s.shoulderLeft}`} aria-hidden="true" />
        <span ref={shoulderR} className={`${s.shoulder} ${s.shoulderRight}`} aria-hidden="true" />

        <div ref={islandRef} className={s.island} role="status" aria-live="polite">
          <div className={s.layer} data-for="listening" data-on={state === "listening"} inert={state !== "listening"} style={{ width: SHAPES.listening.w, height: SHAPES.listening.h }}>
            <span className={s.dot} />
            <span className={s.compactLabel}>Listening</span>
            <span className={live ? s.liveMic : undefined}><Wave bars={7} live={state === "listening"} /></span>
          </div>

          <div className={s.layer} data-for="thinking" data-on={state === "thinking"} inert={state !== "thinking"} style={{ width: SHAPES.thinking.w, height: SHAPES.thinking.h }}>
            <span className={s.thinkingText}>{live?.face === "transcribing" ? "Transcribing" : "Thinking"}</span>
          </div>

          <div className={s.layer} data-for="reply" data-on={state === "reply"} inert={state !== "reply"} style={{ width: SHAPES.reply.w, height: SHAPES.reply.h }}>
            <div className={s.panelHead}>
              <span className={s.name}>Ultron</span>
              <Wave bars={12} live={live ? live.face === "speaking" : state === "reply"} />
              <time className={s.time}>{time}</time>
              {live?.face === "speaking" && <button data-overlay-action type="button" className={s.stop} onClick={live.onStop} disabled={live.stopping}>Stop</button>}
            </div>
            <p className={s.caption}>
              {live ? live.caption : <>Two things tonight: the physics worksheet is due tomorrow, and you&rsquo;re calling Riya at 9:30.</>}
            </p>
          </div>

          <div className={s.layer} data-for="approval" data-on={state === "approval"} inert={state !== "approval"} style={{ width: SHAPES.approval.w, height: SHAPES.approval.h }}>
            <div className={s.panelHead}>
              <span className={s.name}>{live ? live.approval?.title ?? "Permission needed" : "Read your calendar?"}</span>
              <time className={s.time}>{time}</time>
            </div>
            <p className={s.caption}>{live ? live.approval?.description ?? "" : <>To plan your evening. Ultron can&rsquo;t change anything.</>}</p>
            <div className={s.actions}>
              <button data-overlay-action type="button" className={s.allow} tabIndex={state === "approval" ? 0 : -1} onClick={live?.approval?.onAllow} disabled={live?.approval?.disabled}>
                {live?.approval?.allowLabel ?? "Allow once"}
              </button>
              <button data-overlay-action type="button" className={s.deny} tabIndex={state === "approval" ? 0 : -1} onClick={live?.approval?.onDeny} disabled={live?.approval?.disabled}>
                Deny
              </button>
            </div>
          </div>
        </div>

        <div ref={orbRef} className={s.orb} aria-hidden="true">
          <div className={s.orbClip}>
            <div
              ref={orbRenderRef}
              className={s.orbRender}
              style={{ width: ORB_RENDER, height: ORB_RENDER, transform: `scale(${ORB_PX / ORB_RENDER})` }}
            />
          </div>
        </div>
      </div>

      {/* ——— Preview-only controls ——— */}
      {!live && <nav className={s.controls} aria-label="Preview controls">
        <span>Preview</span>
        {STEPS.map((step, index) => (
          <button
            key={step.id}
            type="button"
            aria-pressed={!playing && state === step.id}
            title={`Press ${index + 1}`}
            onClick={() => {
              setPlaying(false);
              setState(step.id);
            }}
          >
            {step.label}
          </button>
        ))}
        <button type="button" className={s.play} aria-pressed={playing} onClick={() => setPlaying(true)} title="Press P">
          Play a whole turn
        </button>
        <span className={s.sep} />
        <button
          type="button"
          onClick={() => setWallpaper((w) => (w === "dark" ? "light" : "dark"))}
          title="Check it over a light or dark desktop"
        >
          {wallpaper === "dark" ? "Light desktop" : "Dark desktop"}
        </button>
      </nav>}
    </div>
  );
}
