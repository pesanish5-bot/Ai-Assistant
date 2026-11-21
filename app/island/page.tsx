import type { Metadata } from "next";
import MiniPanel from "@/components/MiniPanel";
import NativeInteractionBridge from "@/components/NativeInteractionBridge";

export const metadata: Metadata = { title: "Ultron Island [Local]" };

// Same live session, renderer and permission requests as /mini; no demo data.
export default function IslandPage() {
  return <><MiniPanel island /><NativeInteractionBridge /></>;
}
