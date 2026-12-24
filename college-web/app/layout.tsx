import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import "./styles.css";

export const metadata: Metadata = { title: "Bakshi for college", description: "Your private study space.", robots: { index: false, follow: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#04161b", interactiveWidget: "resizes-content" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  await headers(); // Every page is made for its own request, so its scripts carry that request's nonce.
  return <html lang="en"><body>{children}</body></html>;
}
