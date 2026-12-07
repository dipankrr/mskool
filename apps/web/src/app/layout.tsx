import "./globals.css";
import type { Metadata } from "next";
import { Noto_Sans_Bengali, Noto_Sans_Devanagari } from "next/font/google";
import { TrpcProvider } from "@/lib/trpc/provider";
import { cn } from "@/lib/utils";
import { Toaster } from "@/components/ui/sonner";

import { ThemeProvider } from "@/components/theme-provider";

/*
 * Type: Clash Grotesk for headings and General Sans for text (the v1 desk
 * mockup), served by Fontshare. Neither has Bengali or Devanagari letters, so
 * Noto fills in for those scripts once screens are translated; the font stacks
 * in globals.css list them right after General Sans.
 */
const notoBengali = Noto_Sans_Bengali({
  subsets: ["bengali"],
  weight: ["400", "500", "600"],
  variable: "--font-noto-bengali",
  display: "swap",
});
const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "500", "600"],
  variable: "--font-noto-devanagari",
  display: "swap",
});

export const metadata: Metadata = {
  title: "mskool",
  description: "School management for private schools in India.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={cn("font-sans", notoBengali.variable, notoDevanagari.variable)}
      suppressHydrationWarning
    >
      <head>
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="" />
        {/* One link per family: a combined Fontshare URL dropped General Sans. */}
        <link
          rel="stylesheet"
          href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600&display=swap"
        />
        <link
          rel="stylesheet"
          href="https://api.fontshare.com/v2/css?f[]=clash-grotesk@500,600&display=swap"
        />
      </head>
      <body>
        {/* The desk is designed light-only for now: a dark sidebar on a light page. */}
        <ThemeProvider attribute="class" forcedTheme="light" disableTransitionOnChange>
          <TrpcProvider>{children}</TrpcProvider>
        </ThemeProvider>
        <Toaster />
      </body>
    </html>
  );
}
