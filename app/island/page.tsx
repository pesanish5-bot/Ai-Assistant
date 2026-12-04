import type { Metadata } from "next";
import { Chakra_Petch, IBM_Plex_Mono } from "next/font/google";
import IslandPanel from "@/components/IslandPanel";

// Same faces as the approved /design/island preview (self-hosted by next/font).
const display = Chakra_Petch({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-display" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono" });

export const metadata: Metadata = { title: "Bakshi Island [Local]" };

// Same live session, renderer and permission requests as /mini; no demo data.
export default function IslandPage() {
  return (
    <div className={`${display.variable} ${mono.variable}`}>
      <IslandPanel />
    </div>
  );
}
