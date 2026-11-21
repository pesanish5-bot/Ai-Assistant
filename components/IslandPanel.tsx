"use client";

import { useEffect, useState } from "react";
import MiniPanel from "./MiniPanel";
import NativeInteractionBridge from "./NativeInteractionBridge";

/** Desktop WebGL/session view: mount renderer and event bridge together.
 * No server-rendered orb or stale server-side panel markup needs hydration.
 */
export default function IslandPanel() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? <><MiniPanel island /><NativeInteractionBridge /></> : null;
}
