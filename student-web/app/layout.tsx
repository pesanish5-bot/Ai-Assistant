import type { Metadata } from "next";
import type { ReactNode } from "react";
import "katex/dist/katex.min.css";
import "./styles.css";

export const metadata: Metadata = {
  title: "Bakshi Student Mode",
  description: "A CBSE Class 10 Maths tutor.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
