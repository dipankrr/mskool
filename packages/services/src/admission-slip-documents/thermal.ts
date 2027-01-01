import type { ThermalPaper } from "@repo/contracts";
import { FAMILY_APP_HOST } from "../family-app-link";
import { BASE_CSS, esc, longDate } from "../fee-documents/html";
import { textHeight, thermalCss, thermalWidth, type TextBlock } from "../fee-documents/thermal";
import { admissionTable, OTHER_FEES_NOTE, plainAmount, slipLines, type SlipLine } from "./lines";
import type { SlipRenderInput, SlipStudent } from "./render";

/**
 * The admission slip on a receipt roll (ADR-132): the parent's copy only.
 *
 * Left out, because the office has it on screen and the roll is narrow: photo,
 * gender, blood group, address, occupations, the office copy, the parent's and
 * principal's signatures, and the paid and balance columns (the totals say it).
 * Kept: who was admitted, where, the admission number, one parent, the fees,
 * how to open the family app, and the office's signature.
 */
const CSS = `
.adm{margin:5pt 0;padding:3pt;border:1.5pt solid;text-align:center}
.adm small{display:block;font-size:6.5pt;font-weight:700;letter-spacing:.6pt}
.adm b{font-size:14pt;line-height:1.2}
.nm{font-size:11pt;font-weight:700;text-align:center;line-height:1.25}
.cl{font-size:8.5pt;font-weight:700;text-align:center;margin-bottom:4pt}
.ft{margin-top:5pt;padding-top:3pt;border-top:1px solid;font-size:8pt;font-weight:700}
.sub{font-size:6.5pt}
.app{margin-top:7pt;padding-top:5pt;border-top:1px dashed;text-align:center;font-size:7pt}
.app svg{width:64pt;height:64pt;display:block;margin:0 auto 3pt}
.code{margin:4pt auto;padding:2pt 8pt;border:1.5pt solid;width:fit-content}
.code small{display:block;font-size:6.5pt;font-weight:700}
.code b{font-size:14pt;letter-spacing:1.5pt;line-height:1.2}
.page+.page{break-before:page;page-break-before:always}
`;

function place(student: SlipStudent): string {
  if (!student.className) return "Class not given yet";
  return [
    student.className,
    student.sectionName ? `Section ${student.sectionName}` : null,
    student.rollNumber ? `Roll ${student.rollNumber}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What is small under a fee's name: what it covers, and whether it is settled. */
function underLine(line: SlipLine): string {
  const state = line.waived
    ? "waived"
    : line.balance === 0n
      ? "paid"
      : line.paid > 0n
        ? `paid ${plainAmount(line.paid)}`
        : line.dueDate
          ? `due ${line.lastDueDate && line.lastDueDate !== line.dueDate ? "from " : ""}${longDate(line.dueDate)}`
          : "";
  return [line.note, state].filter(Boolean).join(" · ");
}

function appWords(student: SlipStudent): { how: string; code: string | null; until: string | null } {
  const join = student.join;
  const phone = student.signInPhone ?? "the parent's phone number";
  const open = `Scan, or open ${FAMILY_APP_HOST}, and tap Student / Parent.`;
  const code = join && "code" in join ? `${join.code.slice(0, 3)} ${join.code.slice(3)}` : null;
  const until = join && "until" in join ? `Works once, till ${longDate(join.until)}.` : null;
  const how =
    join?.kind === "code"
      ? `${open} Enter ${phone}, then this code.`
      : join?.kind === "add"
        ? `Sign in with ${phone}, tap Profile, then Add another child, and enter this code.`
        : join?.kind === "joined"
          ? `${open} Sign in with ${phone} and your password.`
          : join?.kind === "out"
            ? `${open} Enter ${phone}, then the joining code the school has already given you.`
            : `${open} Enter ${phone}. Ask the office for a joining code.`;
  return { how, code, until };
}

function slip(input: SlipRenderInput, student: SlipStudent, paper: ThermalPaper): { html: string; height: number } {
  const blocks: TextBlock[] = [];
  /** Escapes the words and counts their height in one go, so neither is forgotten. */
  const say = (text: string, size: number, more: Partial<TextBlock> = {}) => {
    blocks.push({ text, size, ...more });
    return esc(text);
  };
  // Borders, padding, the signature's blank space and the paper's ends.
  let fixed = 96;

  const { school } = input;
  if (school.logoDataUri) fixed += 36;
  const head = `<header class="school">${
    school.logoDataUri ? `<div class="logo"></div>` : ""
  }<div class="school-text"><div class="school-name">${say(school.name, 10)}</div>${[school.addressLine, school.contactLine]
    .filter(Boolean)
    .map((line) => `<div class="school-line">${say(line, 7)}</div>`)
    .join("")}</div></header>
<div class="doc-title">${say(`Admission slip${student.sessionName ? ` · ${student.sessionName}` : ""}`, 8.5)}</div>`;

  const parent = student.family[0];
  const facts = [
    student.admissionDate ? `Admitted on: ${longDate(student.admissionDate)}` : "",
    `Date of birth: ${longDate(student.dateOfBirth)}`,
    parent ? `${parent.relation}: ${parent.name}${parent.phone ? `, ${parent.phone}` : ""}` : "",
  ].filter(Boolean);
  const who = `<div class="nm">${say(student.name, 11)}</div><div class="cl">${say(place(student), 8.5)}</div>
<div class="adm"><small>${say("ADMISSION NO", 6.5)}</small><b>${say(student.admissionNumber, 14)}</b></div>
<div class="facts">${facts.map((fact) => `<div>${say(fact, 8)}</div>`).join("")}</div>`;

  let fees = "";
  if (input.fees !== "none") {
    const only = input.fees === "admission_only" ? admissionTable(student.items, input.today) : null;
    if (student.items.length === 0 || only?.rows.length === 0) {
      fees = `<div class="ft">${say("No fees are set yet. The office will give the fee details.", 8, { gap: 8 })}</div>`;
    } else {
      const lines = input.fees === "admission_only" ? [] : slipLines(student.items, input.fees, input.today);
      const sum = (key: "amount" | "paid" | "balance") =>
        `₹${plainAmount(only ? only[key === "amount" ? "total" : key] : student.items.reduce((total, item) => total + item[key], 0n))}`;
      const onlyRows = (only?.rows ?? [])
        .map((row) =>
          row.amount === null
            ? `<tr><td colspan="2"><b>${say(row.label, 7.5, { gap: 5 })}</b></td></tr>`
            : `<tr><td>${say(row.label, 7.5, { share: 0.65, gap: 5 })}</td><td class="num">${plainAmount(row.amount)}</td></tr>`,
        )
        .join("");
      const total = (label: string, amount: string) =>
        `<tr class="total"><td>${say(label, 7.5, { gap: 6 })}</td><td class="num">${amount}</td></tr>`;
      const receipts = student.receiptsToday;
      fees = `<div class="ft">${say(only ? (only.title ?? "Admission fees") : "Fees", 8, { gap: 9 })}</div><table><tbody>${onlyRows}${lines
        .map((line) => {
          const under = underLine(line);
          return `<tr><td>${say(line.label, 7.5, { share: 0.65, gap: 5 })}${
            under ? `<div class="sub">${say(under, 6.5, { share: 0.65 })}</div>` : ""
          }${line.parts ? `<div class="sub">${say(line.parts, 6.5, { share: 0.65 })}</div>` : ""}</td><td class="num">${plainAmount(line.amount)}</td></tr>`;
        })
        .join("")}${total("Total", sum("amount"))}${total("Paid", sum("paid"))}${total("Balance", sum("balance"))}</tbody></table>
<div class="note">${say(
        receipts.length
          ? `Paid today · Receipt${receipts.length > 1 ? "s" : ""} ${receipts.join(", ")}`
          : `As on ${longDate(input.today)}`,
        7,
        { gap: 3 },
      )}</div>${only?.others ? `<div class="note">${say(OTHER_FEES_NOTE, 7, { gap: 3 })}</div>` : ""}`;
    }
  }

  let app = "";
  if (input.appQrSvg) {
    const words = appWords(student);
    fixed += 82;
    if (words.code) fixed += 14;
    app = `<div class="app">${input.appQrSvg}<div>${say(words.how, 7)}</div>${
      words.code ? `<div class="code"><small>${say("JOINING CODE", 6.5)}</small><b>${say(words.code, 14)}</b></div>` : ""
    }${words.until ? `<div>${say(words.until, 7)}</div>` : ""}</div>`;
  }

  const html = `<div class="page"><div class="sheet">${head}${who}${fees}${app}<div class="sign"><div class="sign-line"></div><div>${say(
    "Office",
    7,
  )}</div></div></div></div>`;
  return { html, height: Math.ceil(fixed + textHeight(paper, blocks)) };
}

/** One slip to a page. A PDF has one page size, so they all take the longest slip's. */
export function renderThermalSlips(input: SlipRenderInput, paper: ThermalPaper) {
  const slips = input.students.map((student) => slip(input, student, paper));
  const width = thermalWidth(paper);
  const height = Math.max(...slips.map((one) => one.height));
  const logo = input.school.logoDataUri ? `.logo{background-image:url("${input.school.logoDataUri}")}` : "";
  return {
    html: `<!doctype html><html><head><meta charset="utf-8"/><title>Admission slips</title><style>
@page{size:${width}pt ${height}pt;margin:0}
${BASE_CSS}${logo}${thermalCss(paper)}${CSS}</style></head><body>${slips.map((one) => one.html).join("")}</body></html>`,
    width,
    height,
    slips: slips.length,
    sheets: slips.length,
    fullPage: 0,
  };
}
