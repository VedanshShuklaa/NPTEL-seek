import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "NPTEL Seek",
  description:
    "Moment search for NPTEL lectures. Find the lecture minute that teaches a concept in English or Hindi.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
