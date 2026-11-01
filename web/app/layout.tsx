import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "NPTEL Seek — Search lecture moments",
  description:
    "Search English NPTEL lecture transcripts and jump to the matching minute on YouTube. Keyword and optional semantic search run in your browser.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
