import type { SiteTheme } from "@repo/contracts";

/**
 * Turns a site's theme into the CSS variables every section reads. The
 * (public) layout loads each font as a next/font variable; a token naming a
 * loaded font resolves to it. Bangla letters fall back to Hind Siliguri, so a
 * Bangla word looks right under any font.
 */
export const SITE_FONTS: Record<string, { css: string; bangla?: boolean; kind: "sans" | "serif" | "round" }> = {
  "Baloo 2": { css: "var(--site-font-baloo2)", kind: "round" },
  Nunito: { css: "var(--site-font-nunito)", kind: "round" },
  "Bricolage Grotesque": { css: "var(--site-font-bricolage)", kind: "sans" },
  Figtree: { css: "var(--site-font-figtree)", kind: "sans" },
  "Source Sans 3": { css: "var(--site-font-source-sans)", kind: "sans" },
  Lora: { css: "var(--site-font-lora)", kind: "serif" },
  "Instrument Sans": { css: "var(--site-font-instrument)", kind: "sans" },
  "Zilla Slab": { css: "var(--site-font-zilla)", kind: "serif" },
  Montserrat: { css: "var(--site-font-montserrat)", kind: "sans" },
  "Anek Bangla": { css: "var(--site-font-anek-bn)", bangla: true, kind: "sans" },
  "Baloo Da 2": { css: "var(--site-font-baloo-da)", bangla: true, kind: "round" },
  "Hind Siliguri": { css: "var(--site-font-hind)", bangla: true, kind: "sans" },
  "Noto Serif Bengali": { css: "var(--site-font-noto-serif-bn)", bangla: true, kind: "serif" },
};

function fontStack(name: string): string {
  const font = SITE_FONTS[name];
  const generic = font?.kind === "serif" ? "serif" : "sans-serif";
  const bangla = font?.kind === "serif" ? "var(--site-font-noto-serif-bn)" : "var(--site-font-hind)";
  return `${font ? font.css : `'${name.replace(/[^\w -]/g, "")}'`}, ${bangla}, ${generic}`;
}

function channels(hex: string): [number, number, number] {
  let h = hex.slice(1);
  if (h.length < 6) h = [...h].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast between two hex colours. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** White or near-black text, whichever reads better on this colour. White wins from 3:1 up. */
export function textOn(hex: string): string {
  return contrast(hex, "#ffffff") >= 3 ? "#ffffff" : "#1c1a17";
}

export function themeStyle(theme: SiteTheme): React.CSSProperties {
  return {
    "--site-primary": theme.colorPrimary,
    "--site-accent": theme.colorAccent,
    "--site-surface": theme.colorSurface,
    "--site-surface-alt": theme.colorSurfaceAlt,
    "--site-ink": theme.colorInk,
    "--site-on-primary": theme.colorOnPrimary,
    "--site-on-accent": textOn(theme.colorAccent),
    "--site-font-display": fontStack(theme.fontHeading),
    fontFamily: fontStack(theme.fontBody),
    color: "var(--site-ink)",
    background: "var(--site-surface)",
  } as React.CSSProperties;
}
