import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Chakra_Petch, IBM_Plex_Mono } from "next/font/google";
import RefinedHudPreview from "@/components/design/RefinedHudPreview";

const display = Chakra_Petch({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-display",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "Bakshi HUD preview",
  description: "Design preview of the refined Bakshi HUD with sample data.",
};

/** Design preview only: sample data, no live runtime calls. Hidden in production builds. */
export default function HudDesignPreviewPage() {
  if (process.env.NODE_ENV === "production" && process.env.BAKSHI_DESIGN_PREVIEW !== "1") notFound();
  return (
    <div className={`${display.variable} ${mono.variable}`}>
      <RefinedHudPreview />
    </div>
  );
}
