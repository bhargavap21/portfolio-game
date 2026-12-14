import type { Metadata, Viewport } from "next";
import { Archivo, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";
import { profile } from "@/lib/content";

export const metadata: Metadata = {
  title: profile.identity.name,
  description: `${profile.identity.tagline} Explore a small open city, or read the plain resume.`,
};

/** Archivo (with its width axis, for the condensed signage) and Plex Mono (keys, dates, numbers). */
const sans = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--f-sans", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--f-mono", display: "swap" });

export const viewport: Viewport = { themeColor: "#0f0f0e" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
