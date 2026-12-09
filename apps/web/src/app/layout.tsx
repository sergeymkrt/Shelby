import type { Metadata, Viewport } from "next";
import { Geologica, Golos_Text, JetBrains_Mono } from "next/font/google";
import type * as React from "react";
import { ConfirmHost } from "@/components/confirm";
import "./globals.css";

// Шрифты дизайн-системы, раздаются с нашего сервера. Geologica — с осью остроты SHRP (README «Типографика»).
const geologica = Geologica({
  subsets: ["latin", "cyrillic"],
  axes: ["SHRP"],
  variable: "--font-geologica-src",
  display: "swap",
});
const golos = Golos_Text({ subsets: ["latin", "cyrillic"], variable: "--font-golos-src", display: "swap" });
const mono = JetBrains_Mono({
  subsets: ["latin", "cyrillic"],
  variable: "--font-jetbrains-src",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Shelby", template: "%s · Shelby" },
  description: "Семья Shelby и EMS на Majestic RP.",
};

export const viewport: Viewport = { themeColor: "#0c0b0a", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={`${geologica.variable} ${golos.variable} ${mono.variable}`}>
      <body>
        {children}
        <ConfirmHost />
      </body>
    </html>
  );
}
