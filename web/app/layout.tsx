import type { Metadata, Viewport } from "next";
import { Anek_Latin } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

// Anek Latin (Ek Type) varies in width as well as weight: condensed 800 letters the lecture
// slates, normal width sets everything that is read. Its sibling Anek Devanagari keeps the
// planned Hindi search open.
const anek = Anek_Latin({ subsets: ["latin"], axes: ["wdth"], variable: "--font-anek", display: "swap" });

export const metadata: Metadata = {
  title: "NPTEL Seek: search lecture moments",
  description:
    "Search English NPTEL lecture transcripts and jump to the matching minute on YouTube. Keyword and optional semantic search run in your browser.",
};

// Lecture Slates is a dark world (late-night revision, a wall of title cards), so there is one scheme.
export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#000000",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={anek.variable}>
      <body>{children}</body>
    </html>
  );
}
