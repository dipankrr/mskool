import type { Metadata } from "next";
import {
  Anek_Bangla,
  Baloo_2,
  Baloo_Da_2,
  Bricolage_Grotesque,
  Figtree,
  Hind_Siliguri,
  Instrument_Sans,
  Lora,
  Montserrat,
  Noto_Serif_Bengali,
  Nunito,
  Source_Sans_3,
  Zilla_Slab,
} from "next/font/google";

import "./site.css";
import "./grand.css";
import "./paper.css";

/**
 * The shell of every school's website (ADR-041): no desk, no sign-in, one
 * fixed theme. Thirteen fonts are declared but none is preloaded, so a visitor
 * downloads only the two or three their school uses. The names here match
 * SITE_FONTS in components/sites/theme.tsx.
 */
const baloo2 = Baloo_2({ subsets: ["latin"], variable: "--site-font-baloo2", display: "swap", preload: false });
const nunito = Nunito({ subsets: ["latin"], variable: "--site-font-nunito", display: "swap", preload: false });
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], variable: "--site-font-bricolage", display: "swap", preload: false });
const figtree = Figtree({ subsets: ["latin"], variable: "--site-font-figtree", display: "swap", preload: false });
const sourceSans = Source_Sans_3({ subsets: ["latin"], variable: "--site-font-source-sans", display: "swap", preload: false });
const lora = Lora({ subsets: ["latin"], variable: "--site-font-lora", display: "swap", preload: false });
const instrument = Instrument_Sans({ subsets: ["latin"], variable: "--site-font-instrument", display: "swap", preload: false });
const zilla = Zilla_Slab({ subsets: ["latin"], weight: ["700"], variable: "--site-font-zilla", display: "swap", preload: false });
const montserrat = Montserrat({ subsets: ["latin"], variable: "--site-font-montserrat", display: "swap", preload: false });
const anekBn = Anek_Bangla({ subsets: ["bengali", "latin"], variable: "--site-font-anek-bn", display: "swap", preload: false });
const balooDa = Baloo_Da_2({ subsets: ["bengali", "latin"], variable: "--site-font-baloo-da", display: "swap", preload: false });
const hind = Hind_Siliguri({ subsets: ["bengali", "latin"], weight: ["400", "500", "600", "700"], variable: "--site-font-hind", display: "swap", preload: false });
const notoSerifBn = Noto_Serif_Bengali({ subsets: ["bengali", "latin"], variable: "--site-font-noto-serif-bn", display: "swap", preload: false });

const fonts = [baloo2, nunito, bricolage, figtree, sourceSans, lora, instrument, zilla, montserrat, anekBn, balooDa, hind, notoSerifBn];

export const metadata: Metadata = {
  robots: { index: true, follow: true },
};

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <div className={fonts.map((f) => f.variable).join(" ")}>{children}</div>;
}
