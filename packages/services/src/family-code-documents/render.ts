import { A4, esc, longDate } from "../fee-documents/html";

/**
 * Family code slips as finished HTML (ADR-100): eight cut-out slips on an A4,
 * two across and four down, black and white safe. Each carries the parent's
 * phone and code, so it is handed to the child it names first.
 *
 * Nothing here reads the database.
 */

export const SLIPS_PER_SHEET = 8;
/** Children named on a slip before "and 2 more". */
const NAMED = 3;

export type FamilySlip = {
  parentName: string;
  phone: string;
  code: string;
  children: { name: string; className: string | null; sectionName: string | null; rollNumber: string | null }[];
  /** Already signs in: the slip says how to add the child, not how to join. */
  hasPassword: boolean;
};

export type FamilySlipsInput = {
  school: { name: string; logoDataUri: string | null };
  slips: FamilySlip[];
  /** The last day the codes work, as an ISO date in India. */
  until: string;
  appQrSvg: string | null;
};

const CSS = `
@page{size:595pt 842pt;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0}
body{font-family:"Noto Sans","Noto Sans Bengali","Noto Sans Devanagari",Roboto,Arial,sans-serif;color:#111}
.page{width:595pt;height:841pt;display:grid;grid-template-columns:297.5pt 297.5pt;grid-template-rows:repeat(4,210.25pt);overflow:hidden}
.page.break{break-after:page;page-break-after:always}
.slip{padding:13pt 16pt 11pt;display:flex;flex-direction:column;overflow:hidden;border-right:1pt dashed #9AA3AF;border-bottom:1pt dashed #9AA3AF}
.slip:nth-child(2n){border-right:none}
.slip:nth-child(n+7){border-bottom:none}
.sh{display:flex;align-items:center;gap:6pt}
.logo{width:20pt;height:20pt;flex:none;background-size:contain;background-repeat:no-repeat;background-position:center}
.sn{font-size:9.5pt;font-weight:800;line-height:1.15;flex:1;min-width:0;max-height:22pt;overflow:hidden}
.tag{font-size:6.5pt;font-weight:800;letter-spacing:.8pt;text-transform:uppercase;border:1pt solid #111;border-radius:2pt;padding:1.5pt 4pt;flex:none}
.kids{margin-top:6pt;flex:none}
.kid{display:flex;gap:6pt;align-items:baseline;font-size:9pt;line-height:1.35}
.kid b{font-size:11pt;font-weight:800;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kid+.kid b{font-size:9pt}
.kid span{color:#333;white-space:nowrap;flex:none;max-width:45%;overflow:hidden;text-overflow:ellipsis}
.par{font-size:8.5pt;color:#333;margin-top:1pt;flex:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.key{margin-top:6pt;border:1.5pt solid #111;border-radius:3pt;display:flex}
.key>div{padding:3pt 8pt 4pt;flex:1}
.key>div+div{border-left:1pt solid #111}
.key small{display:block;font-size:6.5pt;font-weight:800;letter-spacing:.6pt;text-transform:uppercase;color:#333}
.key b{font-size:14pt;font-weight:800;line-height:1.2;white-space:nowrap;font-variant-numeric:tabular-nums}
.key .code b{letter-spacing:2pt}
.how{margin-top:auto;padding-top:5pt;display:flex;gap:9pt;align-items:center}
.qr{width:44pt;height:44pt;flex:none}
.qr svg{width:100%;height:100%;display:block}
ol{margin:0;padding:0 0 0 11pt;font-size:8pt;line-height:1.35}
.end{font-size:7.5pt;margin-top:4pt;color:#333}
.end b{color:#111}
`;

const spaced = (digits: string, at: number) => `${digits.slice(0, at)} ${digits.slice(at)}`;

function place(child: FamilySlip["children"][number]): string {
  if (!child.className) return "";
  const klass = [child.className, child.sectionName].filter(Boolean).join("-");
  return child.rollNumber ? `${klass} · Roll ${child.rollNumber}` : klass;
}

function slipHtml(input: FamilySlipsInput, slip: FamilySlip): string {
  const named = slip.children.slice(0, NAMED);
  const more = slip.children.length - named.length;
  // One line for both, so a big family still fits.
  const under = [more > 0 ? `and ${more} more` : "", slip.parentName ? `For ${esc(slip.parentName)}` : ""].filter(Boolean).join(" · ");
  const steps = slip.hasPassword
    ? ["Open the mskool app and sign in as usual", "Tap <b>Profile</b>, then <b>Add another child</b>", "Enter the code"]
    : [
        input.appQrSvg ? "Scan to install the mskool app, tap <b>Student / Parent</b>" : "Install the mskool app, tap <b>Student / Parent</b>",
        "Enter the phone number, then the code",
        "Choose a password",
      ];
  return `<div class="slip"><div class="sh">${
    input.school.logoDataUri ? '<span class="logo"></span>' : ""
  }<span class="sn">${esc(input.school.name)}</span><span class="tag">Family app</span></div><div class="kids">${named
    .map((child) => `<div class="kid"><b>${esc(child.name)}</b><span>${esc(place(child))}</span></div>`)
    .join("")}</div>${under ? `<div class="par">${under}</div>` : ""}<div class="key"><div><small>Phone</small><b>${esc(spaced(slip.phone, 5))}</b></div><div class="code"><small>Code</small><b>${esc(
    spaced(slip.code, 3),
  )}</b></div></div><div class="how">${input.appQrSvg && !slip.hasPassword ? `<span class="qr">${input.appQrSvg}</span>` : ""}<ol>${steps
    .map((step) => `<li>${step}</li>`)
    .join("")}</ol></div><div class="end">Works once, till <b>${esc(longDate(input.until))}</b>. Keep it private.</div></div>`;
}

export function renderFamilySlips(input: FamilySlipsInput) {
  const sheets: string[] = [];
  for (let start = 0; start < input.slips.length; start += SLIPS_PER_SHEET) {
    sheets.push(input.slips.slice(start, start + SLIPS_PER_SHEET).map((slip) => slipHtml(input, slip)).join(""));
  }
  const logo = input.school.logoDataUri ? `.logo{background-image:url("${input.school.logoDataUri}")}` : "";
  const body = sheets
    .map((sheet, index) => `<div class="page${index < sheets.length - 1 ? " break" : ""}">${sheet}</div>`)
    .join("");
  return {
    html: `<!doctype html><html><head><meta charset="utf-8"/><title>Family codes</title><style>${CSS}${logo}</style></head><body>${body}</body></html>`,
    ...A4,
    slips: input.slips.length,
    sheets: sheets.length,
  };
}
