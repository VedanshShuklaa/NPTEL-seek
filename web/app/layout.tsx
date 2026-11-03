import type { Metadata, Viewport } from "next";
import { Martel, Martel_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { themeScript } from "../components/theme-toggle.tsx";
import "./globals.css";

// Martel and Martel Sans (Dan Reynolds, Indian Type Foundry) pair a book serif for the index
// with a sans for controls; both have Devanagari, ready for the planned Hindi search.
// Martel Sans figures are tabular by default, so the times line up.
const martel = Martel({ subsets: ["latin"], weight: ["400", "600", "800"], variable: "--font-martel", display: "swap" });
const martelSans = Martel_Sans({ subsets: ["latin"], weight: ["400", "600"], variable: "--font-martel-sans", display: "swap" });

export const metadata: Metadata = {
  title: "NPTEL Seek: search lecture moments",
  description:
    "Search English NPTEL lecture transcripts and jump to the matching minute on YouTube. Keyword and optional semantic search run in your browser.",
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#121316" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: themeScript may set data-theme on <html> before React hydrates.
    <html lang="en" className={`${martel.variable} ${martelSans.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
