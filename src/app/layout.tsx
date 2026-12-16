import type { Metadata, Viewport } from "next";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "BuildLedger",
    template: "%s · BuildLedger",
  },
  description:
    "Construction-linked collections and site inventory for builders: read contracts, bill every buyer when a slab is done, and keep stock under control.",
};

export const viewport: Viewport = {
  themeColor: "#F2F0EB",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
