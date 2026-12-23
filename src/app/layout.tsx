import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PwaServiceWorker } from "@/components/PwaInstall";
import "./globals.css";

export const metadata: Metadata = {
  title: "LiteDnD",
  description: "A text-first AI world simulation and RPG.",
};

export const viewport = {
  themeColor: "#141312",
  width: "device-width",
  initialScale: 1,
  // edge-to-edge under the Android status/nav bars; safe-area insets are
  // applied in css so content never hides behind system chrome
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased"><PwaServiceWorker />{children}</body>
    </html>
  );
}
