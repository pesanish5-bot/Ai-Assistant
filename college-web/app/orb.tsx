"use client";

import { useEffect, useRef, useState } from "react";
import { interactionEventBus } from "../../interaction/events.ts";
import type { FaceState } from "../../lib/faceState.ts";
import type { OrbSceneApi } from "../../lib/orbScene.ts";

/** Bakshi's own orb in its water, the same one as on the PC. The page works before it is there, and without it. */
export default function Orb({ mood = "idle", onTap }: { mood?: FaceState; onTap?: () => void }) {
  const water = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const scene = useRef<OrbSceneApi>(undefined);
  const now = useRef({ mood, onTap });
  const [flat, setFlat] = useState(true);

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
      <div className="orb-space" aria-hidden="true"><div ref={anchor} className="anchor">{flat && <div className="flat" onClick={onTap} />}</div></div>
    </>
  );
}
