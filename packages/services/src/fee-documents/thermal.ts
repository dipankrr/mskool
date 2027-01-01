import type { ThermalPaper } from "@repo/contracts";

/**
 * Receipt-roll paper, shared by every document that prints on it (ADR-132).
 *
 * The head prints 48mm of a 58mm roll and 72mm of an 80mm one; anything nearer
 * the edge is lost, so the side padding keeps the words inside that. The head
 * burns black or nothing: a grey turns into scattered dots, so nothing here
 * may be grey, faint or reversed out.
 */
const PAPER = {
  thermal_58: { width: 164, printable: 136 },
  thermal_80: { width: 227, printable: 204 },
} as const satisfies Record<ThermalPaper, { width: number; printable: number }>;

export const isThermal = (layout: string): layout is ThermalPaper => layout in PAPER;

export const thermalWidth = (paper: ThermalPaper) => PAPER[paper].width;

const sidePadding = (paper: ThermalPaper) => (PAPER[paper].width - PAPER[paper].printable) / 2;

/** Goes last, over the document's own look. `.sheet` holds everything. */
export const thermalCss = (paper: ThermalPaper) => `
body{font-size:8pt;color:#000}
.sheet{padding:6pt ${sidePadding(paper)}pt 10pt;overflow-wrap:anywhere}
.sheet *{color:#000!important;border-color:#000!important;opacity:1!important}
.school{flex-direction:column;gap:3pt}
.school-name{font-size:10pt}
.school-extra,.school-line{font-size:7pt}
.logo{width:30pt;height:30pt}
.doc-title{margin:4pt 0;padding:2pt 0;font-size:8.5pt}
.facts{display:block;margin-bottom:3pt}
th,td{padding:2pt 1pt;font-size:7.5pt}
td:not(.num),th:not(.num){overflow-wrap:anywhere}
.words,.meta,.note{font-size:7pt;margin-top:3pt}
.sign{width:70%;margin-top:18pt;font-size:7pt}
.foot{font-size:6.5pt;margin-top:5pt}
.stamp{position:static;transform:none;width:fit-content;margin:0 auto 4pt;font-size:12pt;border-width:1.5pt;padding:1pt 6pt}
`;

/** One run of text, for guessing how many lines it wraps to. */
export type TextBlock = { text: string; size: number; /** Share of the width it has, 1 when left out. */ share?: number; gap?: number };

/**
 * Roughly how tall some text is. The roll has no page height but the phone's
 * PDF needs one, and too short would push the end onto a second page. So it
 * guesses wide letters; the slack only feeds a little more paper.
 */
export function textHeight(paper: ThermalPaper, blocks: readonly TextBlock[]): number {
  const width = PAPER[paper].printable;
  return blocks.reduce((sum, { text, size, share = 1, gap = 0 }) => {
    if (!text) return sum;
    const lines = Math.ceil((text.length * size * 0.62) / (width * share));
    return sum + lines * size * 1.4 + gap;
  }, 0);
}
