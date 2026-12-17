import { Chakra_Petch, IBM_Plex_Mono } from "next/font/google";
import AssistantOrb from "@/components/AssistantOrb";
import AssistantConsole from "@/components/AssistantConsole";
import HudStatusPanels from "@/components/HudStatusPanels";
import NativeInteractionBridge from "@/components/NativeInteractionBridge";
import PcPlanPanel from "@/components/PcPlanPanel";
import s from "@/components/hud/Hud.module.css";

// Self-hosted by next/font at build time; no runtime font requests.
const display = Chakra_Petch({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-display" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono" });

export default function Home() {
  return (
    <main className={`${s.shell} ${display.variable} ${mono.variable}`}>
      <AssistantOrb />
      <AssistantConsole />
      <HudStatusPanels />
      <PcPlanPanel />
      <NativeInteractionBridge />
    </main>
  );
}
