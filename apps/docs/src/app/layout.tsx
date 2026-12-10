import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cinecode Documentation",
  description: "Evergreen contract-driven documentation for Cinecode.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-background text-foreground font-sans">{children}</body>
    </html>
  );
}
