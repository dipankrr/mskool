import type { SiteCta } from "@repo/contracts";
import type { ReactNode } from "react";

import { linkProps, type SiteCtx } from "./context";
import { AccentWord } from "./decor";
import { SiteImage } from "./site-image";

/**
 * The pieces the sections share. The four looks differ in site.css
 * (corners, borders, shadows, buttons) and here where the shape differs.
 */

/** Four colours that go round: two of the school's, two that suit most. */
export const CYCLE = ["var(--site-primary)", "#F5B301", "var(--site-accent)", "#2A9D8F"] as const;
export const cycle = (i: number) => CYCLE[i % CYCLE.length]!;

/** Small text and icons in a cycling colour. Only the playful look cycles. */
export function markColor(site: SiteCtx, i: number): string {
  return site.look === "playful" ? cycle(i) : "var(--site-primary)";
}

export function Section({
  site,
  index,
  alt,
  narrow,
  aside,
  children,
}: {
  site: SiteCtx;
  index: number;
  /** The playful look decides by kind of section; the others alternate. */
  alt?: boolean;
  narrow?: boolean;
  /** Heading and list. The grand look sets the two side by side on a wide screen. */
  aside?: boolean;
  children: ReactNode;
}) {
  const grand = site.look === "grand";
  const tinted = site.look === "playful" ? alt : index % 2 === 0;
  return (
    <section className={`site-section px-4 md:px-6 ${tinted ? "bg-[var(--site-surface-alt)]" : ""}`}>
      <div className={`mx-auto ${narrow && !grand ? "max-w-3xl" : "max-w-6xl"} ${aside && grand ? "site-aside" : ""}`}>{children}</div>
    </section>
  );
}

export function SectionHeader({ site, title, subtitle }: { site: SiteCtx; title: string; subtitle?: string }) {
  const words = title.split(" ");
  const last = words.length - 1;
  const left = site.look === "modern" || site.look === "grand";
  return (
    <div className={left ? "max-w-2xl" : "mx-auto max-w-3xl text-center"}>
      {/* data-edit-rich: the underline is decoration, so the canvas treats the
          whole title as one text. */}
      <h2 data-cpath="title" data-edit-rich className="site-heading text-3xl text-[var(--site-primary)] sm:text-4xl md:text-[2.75rem]">
        {site.look === "playful"
          ? words.map((w, i) => (i === last && w ? <AccentWord key={i}>{w}</AccentWord> : `${w} `))
          : title}
      </h2>
      {site.look === "classic" ? <span aria-hidden className="site-rule" /> : null}
      {subtitle ? (
        <p data-cpath="subtitle" className={`mt-4 max-w-[58ch] text-base leading-relaxed text-[color-mix(in_srgb,var(--site-ink)_75%,transparent)] sm:text-lg ${left ? "" : "mx-auto"}`}>
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}

/** `on` is what the button sits on: the page, the school's colour, or the accent. */
export function Ctas({
  site,
  ctas,
  on = "page",
  className = "",
}: {
  site: SiteCtx;
  ctas?: SiteCta[];
  on?: "page" | "primary" | "accent";
  className?: string;
}) {
  if (!ctas || ctas.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-3 sm:gap-4 ${className}`}>
      {ctas.map((cta, i) => (
        <a
          key={`${cta.href}-${i}`}
          data-cpath={`ctas.${i}.label`}
          {...linkProps(site, cta.href)}
          className={`site-btn ${cta.style === "secondary" ? "site-btn-line" : "site-btn-fill"} site-on-${on}`}
        >
          {cta.label}
        </a>
      ))}
    </div>
  );
}

/** The grand look's window: a photo in a tall arch with a thin moulding around it. */
export function Arch({ src, alt, cpath, className = "", ratio = "aspect-[3/4]", priority }: { src: string; alt: string; cpath?: string; className?: string; ratio?: string; priority?: boolean }) {
  return (
    <div data-cpath={cpath} className={`site-arch ${className}`}>
      <div className={`site-arch-pane ${ratio}`}>
        <SiteImage src={src} alt={alt} width={900} height={1200} priority={priority} sizes="(min-width: 1024px) 40vw, 90vw" className="h-full w-full object-cover" />
      </div>
    </div>
  );
}

/** A photo in the look's own frame. */
export function Photo({
  site,
  src,
  alt,
  i = 0,
  cpath,
  className = "",
  imageClass = "",
  width = 840,
  height = 640,
  priority,
}: {
  site: SiteCtx;
  src?: string;
  alt: string;
  i?: number;
  cpath?: string;
  className?: string;
  imageClass?: string;
  width?: number;
  height?: number;
  priority?: boolean;
}) {
  if (!src) return null;
  return (
    <div
      data-cpath={cpath}
      className={`site-frame ${className}`}
      style={
        site.look === "playful"
          ? { background: cycle(i), boxShadow: `0 14px 34px color-mix(in srgb, ${cycle(i)} 32%, transparent)` }
          : undefined
      }
    >
      <SiteImage src={src} alt={alt} width={width} height={height} priority={priority} sizes="(min-width: 1024px) 50vw, 100vw" className={`h-full w-full object-cover ${imageClass}`} />
    </div>
  );
}

/** Text the school typed with line breaks in it. */
export const PRE = "whitespace-pre-line";
export const SOFT = "text-[color-mix(in_srgb,var(--site-ink)_75%,transparent)]";
