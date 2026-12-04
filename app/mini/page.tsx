import type { Metadata } from "next";
import MiniPanel from "@/components/MiniPanel";
import NativeInteractionBridge from "@/components/NativeInteractionBridge";

// The voice host finds this window by its exact title; keep it in sync with voice/mini_hud.py.
export const metadata: Metadata = { title: "Bakshi Mini [Local]" };

export default function MiniPage() {
  return (
    <>
      <MiniPanel />
      <NativeInteractionBridge />
    </>
  );
}
