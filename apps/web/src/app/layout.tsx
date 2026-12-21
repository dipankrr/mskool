import "./globals.css";
import type { Metadata } from "next";
import { Anek_Bangla, Hind_Siliguri, Noto_Sans_Devanagari } from "next/font/google";
import { TrpcProvider } from "@/lib/trpc/provider";
import { cn } from "@/lib/utils";
import { Toaster } from "@/components/ui/sonner";

import { ThemeProvider } from "@/components/theme-provider";
import { ClientOnly } from "@/components/client-only";
import { isLocale, LOCALE_COOKIE } from "@/lib/i18n";
import { cookies } from "next/headers";

/*
 * Type: Clash Grotesk for headings and General Sans for text (the v1 desk
 * mockup), served by Fontshare. Neither has Bengali or Devanagari letters, so
 * Noto fills in for those scripts once screens are translated; the font stacks
 * in globals.css list them right after General Sans.
 */
// Bangla: Hind Siliguri for text (clear at desk sizes), Anek Bangla for headings
// (geometric, sits with Clash Grotesk). Noto Bengali looked plain and heavy.
const bnText = Hind_Siliguri({
  subsets: ["bengali"],
  weight: ["400", "500", "600"],
  variable: "--font-bn-text",
  display: "swap",
});
const bnHeading = Anek_Bangla({
  subsets: ["bengali"],
  weight: ["500", "600"],
  variable: "--font-bn-heading",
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

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Each person picks English or Bangla (lib/i18n.ts). In Bangla the page renders
  // only in the browser, where the copy modules can see the language.
  const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
  const lang = isLocale(saved) ? saved : "en";

  return (
    <html
      lang={lang}
      className={cn("font-sans", bnText.variable, bnHeading.variable, notoDevanagari.variable)}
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
          <TrpcProvider>{lang === "en" ? children : <ClientOnly>{children}</ClientOnly>}</TrpcProvider>
        </ThemeProvider>
        <Toaster />
      </body>
    </html>
  );
}
