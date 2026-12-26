"use client";

import { useEffect, useRef, useState } from "react";
import { interactionEventBus } from "../../interaction/events.ts";
import type { FaceState } from "../../lib/faceState.ts";
import type { OrbSceneApi } from "../../lib/orbScene.ts";

export type Hands = "off" | "starting" | "on" | "error";

/** Bakshi's own orb in its water, the same one as on the PC. The page works before it is there, and without it. */
export default function Orb({ mood = "idle", onTap, camera = false, onHands }: { mood?: FaceState; onTap?: () => void; camera?: boolean; onHands?: (state: Hands) => void }) {
  const water = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const scene = useRef<OrbSceneApi>(undefined);
  const now = useRef({ mood, onTap });
  const [flat, setFlat] = useState(true);
  const video = useRef<HTMLVideoElement>(null);
  const drawn = useRef<HTMLCanvasElement>(null);
  const [seen, setSeen] = useState(0);

  // The same hand tracker as on the PC. Its files (20 MB) are only loaded when somebody switches it on.
  useEffect(() => {
    if (!camera) return;
    let gone = false;
    let tracker: { start(): Promise<void>; stop(): void } | undefined;
    const failed = () => { if (gone) return; tracker?.stop(); onHands?.("error"); };
    void import("../../lib/handTracker.ts").then(async ({ HandTracker }) => {
      if (gone) return;
      tracker = new HandTracker(video.current!, drawn.current!, { onRotate: (x, y) => scene.current?.rotateBy(x, y), onZoom: factor => scene.current?.zoomBy(factor), onStatus: ({ hands }) => setSeen(hands), onError: failed });
      await tracker.start();
      if (!gone) onHands?.("on");
    }).catch(failed);
    return () => { gone = true; tracker?.stop(); setSeen(0); };
  }, [camera, onHands]);

  useEffect(() => { now.current = { mood, onTap }; scene.current?.setState(mood); }, [mood, onTap]);
  useEffect(() => {
    let gone = false;
    const off = interactionEventBus.on("face.renderer_status", ({ payload }) => setFlat(payload.status === "lost" || payload.status === "error"));
    void import("../../lib/orbScene.ts").then(({ createOrbScene }) => {
      if (gone) return;
      scene.current = createOrbScene(water.current!, { anchor: anchor.current!, onTap: () => now.current.onTap?.() });
      scene.current.setState(now.current.mood);
    }).catch(() => setFlat(true)); // No 3D here, or it did not load: the drawn orb stays.
    return () => { gone = true; off(); scene.current?.dispose(); scene.current = undefined; };
  }, []);

  return (
    <>
      <div ref={water} className="water" aria-hidden="true" />
      <div className="camera" hidden={!camera}><video ref={video} muted playsInline /><canvas ref={drawn} width={208} height={156} aria-hidden="true" /><p>{seen ? seen === 1 ? "1 hand" : `${seen} hands` : "Show your hands"}</p></div>
      <div className="orb-space" aria-hidden="true"><div ref={anchor} className="anchor">{flat && <div className="flat" onClick={onTap} />}</div></div>
    </>
  );
}
