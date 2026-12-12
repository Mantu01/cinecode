import type { Metadata, Viewport } from "next";
import { Inter, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import "@cinecode/ui/globals.css";
import "./globals.css";
import { CodeCopy } from "@/components/code-copy";
import { SiteHeader } from "@/components/site-header";

const sans = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });
const display = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-instrument",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://cinecode.dev"),
  title: {
    default: "Cinecode — Deterministic media rendering in TypeScript",
    template: "%s · Cinecode",
  },
  description:
    "Code-first video, motion graphics, SVG, PDF, 3D, and audio rendering for Node.js. Deterministic, offline, and typed end to end.",
  applicationName: "Cinecode",
  authors: [{ name: "Cinecode" }],
  creator: "Cinecode",
  keywords: [
    "cinecode",
    "video rendering",
    "motion graphics",
    "typescript",
    "node.js",
    "deterministic rendering",
    "audio",
    "3d",
  ],
  openGraph: {
    type: "website",
    siteName: "Cinecode",
    title: "Cinecode — Deterministic media rendering in TypeScript",
    description: "Code-first video, motion graphics, SVG, PDF, 3D, and audio rendering for Node.js.",
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "Cinecode — Deterministic media rendering in TypeScript",
    description: "Code-first video, motion graphics, SVG, PDF, 3D, and audio rendering for Node.js.",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#efeee4",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${display.variable}`}>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <SiteHeader />
        {children}
        <CodeCopy />
      </body>
    </html>
  );
}
