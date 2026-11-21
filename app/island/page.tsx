import type { Metadata } from "next";
import IslandPanel from "@/components/IslandPanel";

export const metadata: Metadata = { title: "Ultron Island [Local]" };

// Same live session, renderer and permission requests as /mini; no demo data.
export default function IslandPage() {
  return <IslandPanel />;
}
