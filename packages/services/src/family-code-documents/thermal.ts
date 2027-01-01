import type { ThermalPaper } from "@repo/contracts";
import { BASE_CSS, esc } from "../fee-documents/html";
import { textHeight, thermalCss, thermalWidth, type TextBlock } from "../fee-documents/thermal";
import { WORDS, classOf, spaced, type FamilySlip, type FamilySlipsInput, type Words } from "./render";

/**
 * A family's joining code on a receipt roll (ADR-132), one strip a family: no
 * colour, no icons, and never the hand-out list, which is an A4 page to sign.
 */
const CSS = `
.kid{text-align:center;font-size:8pt}
.kid b{display:block;font-size:11pt;line-height:1.25}
.par{text-align:center;font-size:8pt;margin-top:2pt}
.key{margin:6pt 0;border:1.5pt solid;text-align:center}
.key>div{padding:3pt}
.key>div+div{border-top:1px solid}
.key small{display:block;font-size:6.5pt;font-weight:700}
.key b{font-size:14pt;line-height:1.2}
.key .code b{font-size:18pt;letter-spacing:2pt}
.feats{text-align:center;font-size:7pt;font-weight:600}
.qr{width:72pt;height:72pt;margin:6pt auto 0}
.qr svg{width:100%;height:100%;display:block}
ol{margin:6pt 0 0;padding:0 0 0 12pt;font-size:8pt}
.end{margin-top:5pt;padding-top:4pt;border-top:1px dashed;text-align:center;font-size:7pt}
.page+.page{break-before:page;page-break-before:always}
`;

const plain = (html: string) => html.replace(/<[^>]+>/g, "");

function strip(input: FamilySlipsInput, slip: FamilySlip, paper: ThermalPaper): { html: string; height: number } {
  const words: Words = WORDS[input.look.language];
  const blocks: TextBlock[] = [];
  /** Counts the words' height; they arrive escaped, or from this file's own wording. */
  const say = (html: string, size: number, more: Partial<TextBlock> = {}) => {
    blocks.push({ text: plain(html), size, ...more });
    return html;
  };
  // Borders, padding and the paper's ends.
  let fixed = 66;
  if (input.school.logoDataUri) fixed += 36;
  if (!slip.hasPassword) fixed += 80;

  const kids = slip.children
    .map((child) => {
      const place = [classOf(child), child.className && child.rollNumber ? words.roll(child.rollNumber) : ""].filter(Boolean).join(" · ");
      return `<div class="kid"><b>${say(esc(child.name), 11)}</b>${place ? `<span>${say(esc(place), 8)}</span>` : ""}</div>`;
    })
    .join("");
  const steps = (slip.hasPassword ? words.add : words.join)
    .map((step) => `<li>${say(step, 8, { share: 0.9 })}</li>`)
    .join("");
  const html = `<div class="page"><div class="sheet"><header class="school">${
    input.school.logoDataUri ? '<div class="logo"></div>' : ""
  }<div class="school-text"><div class="school-name">${say(esc(input.school.name), 10)}</div></div></header><div class="doc-title">${say(
    words.tag,
    8.5,
  )}</div>${kids}${slip.parentName ? `<div class="par">${say(words.for(esc(slip.parentName)), 8)}</div>` : ""}<div class="key"><div><small>${say(
    words.phone,
    6.5,
  )}</small><b>${say(esc(spaced(slip.phone, 5)), 14)}</b></div><div class="code"><small>${say(words.code, 6.5)}</small><b>${say(
    slip.code ? esc(spaced(slip.code, 3)) : "••• •••",
    18,
  )}</b></div></div>${
    input.look.features ? `<div class="feats">${say(Object.values(words.features).join(" · "), 7)}</div>` : ""
  }${slip.hasPassword ? "" : `<div class="qr">${input.appQrSvg}</div>`}<ol>${steps}</ol><div class="end">${say(
    words.end(esc(words.date(input.until))),
    7,
  )}</div></div></div>`;
  return { html, height: Math.ceil(fixed + textHeight(paper, blocks)) };
}

/** One family to a page; a PDF has one page size, so all take the longest's. */
export function renderThermalFamilySlips(input: FamilySlipsInput, paper: ThermalPaper) {
  const strips = input.slips.map((slip) => strip(input, slip, paper));
  const width = thermalWidth(paper);
  const height = Math.max(...strips.map((one) => one.height));
  const logo = input.school.logoDataUri ? `.logo{background-image:url("${input.school.logoDataUri}")}` : "";
  return {
    html: `<!doctype html><html lang="${input.look.language}"><head><meta charset="utf-8"/><title>Family codes</title><style>
@page{size:${width}pt ${height}pt;margin:0}
${BASE_CSS}${logo}${thermalCss(paper)}${CSS}</style></head><body>${strips.map((one) => one.html).join("")}</body></html>`,
    width,
    height,
    slips: strips.length,
    sheets: strips.length,
  };
}
