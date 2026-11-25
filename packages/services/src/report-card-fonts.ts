import type { ReportCardDesign } from "@repo/contracts";

import { ANEK_WOFF2 } from "./report-card-fonts.generated";

/**
 * The fonts a printed report card needs, carried inside the document as
 * @font-face rules (ADR-080), so a phone prints Bangla and Hindi the same
 * with or without internet, and never before the font has arrived. Only the
 * design's own font goes in (about 80–200 KB); "system" and "serif" carry none.
 */

const face = (family: string, key: string, weight: 400 | 600) =>
  `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${ANEK_WOFF2[`${key}-${weight}`]}) format("woff2");}`;

const latin = () => [400, 600].flatMap((w) => [face("Anek Latin", "latin", w as 400 | 600), face("Anek Latin", "latinExt", w as 400 | 600)]).join("");

export function reportCardFontCss(font: ReportCardDesign["style"]["font"]): string {
  if (font === "anek-latin") return latin();
  if (font === "anek-bangla") return face("Anek Bangla", "bangla", 400) + face("Anek Bangla", "bangla", 600) + latin();
  if (font === "anek-devanagari") return face("Anek Devanagari", "devanagari", 400) + face("Anek Devanagari", "devanagari", 600) + latin();
  return "";
}
