import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Chakra_Petch, IBM_Plex_Mono } from "next/font/google";
import IslandPreview from "@/components/design/IslandPreview";

const display = Chakra_Petch({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-display" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "Ultron island preview",
  description: "Design preview of Ultron dropping out of a black island at the top of the screen.",
};

/** Design preview only: sample content, no live runtime calls. Hidden in production builds. */
export default function IslandPreviewPage() {
  if (process.env.NODE_ENV === "production" && process.env.ULTRON_DESIGN_PREVIEW !== "1") notFound();
  return (
    <div className={`${display.variable} ${mono.variable}`}>
      <IslandPreview />
    </div>
  );
}
