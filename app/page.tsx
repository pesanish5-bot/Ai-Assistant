import AssistantOrb from "@/components/AssistantOrb";
import AssistantConsole from "@/components/AssistantConsole";
import HudStatusPanels from "@/components/HudStatusPanels";
import NativeInteractionBridge from "@/components/NativeInteractionBridge";
import PcPlanPanel from "@/components/PcPlanPanel";
import HudShell from "@/components/hud/HudShell";

export default function Home() {
  return (
    <HudShell>
      <AssistantOrb />
      <AssistantConsole />
      <HudStatusPanels />
      <PcPlanPanel />
      <PcPlanPanel route="/api/pc-job" />
      <NativeInteractionBridge />
    </HudShell>
  );
}
