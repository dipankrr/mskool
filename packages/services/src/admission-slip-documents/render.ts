import type { AdmissionSlipFees, AdmissionSlipLayout } from "@repo/contracts";
import { FAMILY_APP_HOST } from "../family-app-link";
import { A4, esc, longDate } from "../fee-documents/html";
import { isThermal } from "../fee-documents/thermal";
import { admissionTable, CAPACITY, fitColumns, fitSlip, plainAmount, type AdmissionTable, type FontStep, type SlipFeeItem, type SlipLine } from "./lines";
import { renderThermalSlips } from "./thermal";

/**
 * Admission slips as finished HTML (ADR-083). Black and white safe, because most
 * school printers are mono lasers. The look is the approved mockup
 * (docs/design/mobile/prototype/admission-slip.html).
 *
 * Two copies: the parent's half on top (with the app QR), the office's half
 * below, cut along the dashed line. A student whose fees don't fit half a page
 * gets two full pages instead, one per copy. One page: the parent's copy only.
 * A receipt roll has its own shorter slip, in thermal.ts.
 *
 * Nothing here reads the database.
 */

export type SlipSchool = {
  name: string;
  addressLine: string;
  contactLine: string;
  /** Inline data URI, or null for the lettered circle. */
  logoDataUri: string | null;
};

export type SlipFamilyMember = {
  relation: string;
  name: string;
  phone: string | null;
  occupation: string | null;
};

/** What the parent's copy says about signing in; null when nothing was asked or found. */
export type SlipJoin =
  | { kind: "code"; code: string; until: string }
  /** Signs in already; the code adds this child. */
  | { kind: "add"; code: string; until: string }
  /** A code given earlier still works. */
  | { kind: "out" }
  | { kind: "joined" };

export type SlipStudent = {
  studentId: string;
  name: string;
  admissionNumber: string;
  admissionDate: string | null;
  dateOfBirth: string;
  gender: "male" | "female" | "other";
  bloodGroup: string | null;
  className: string | null;
  sectionName: string | null;
  rollNumber: string | null;
  sessionName: string | null;
  address: string | null;
  photoDataUri: string | null;
  family: SlipFamilyMember[];
  /** The phone the family signs in with, printed on the parent's copy. */
  signInPhone: string | null;
  join: SlipJoin | null;
  items: SlipFeeItem[];
  receiptsToday: string[];
};

export type SlipRenderInput = {
  school: SlipSchool;
  students: SlipStudent[];
  layout: AdmissionSlipLayout;
  fees: AdmissionSlipFees;
  /** With "admission_only": the first billed month as well. */
  firstMonth?: boolean;
  today: string;
  /** The app's link as an SVG QR, or null to leave the app box out. */
  appQrSvg: string | null;
};

const GENDER = { male: "Male", female: "Female", other: "Other" } as const;

const lettersOf = (name: string) =>
  name
    .split(/\s+/)
    .filter((word) => /^[\p{L}]/u.test(word))
    .slice(0, 3)
    .map((word) => word[0]!.toUpperCase())
    .join("");

const dash = (cents: bigint) => (cents === 0n ? "—" : plainAmount(cents));
const total = (cents: bigint) => `₹${plainAmount(cents)}`;

const CSS = `
@page{size:595pt 842pt;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0}
body{font-family:"Noto Sans","Noto Sans Bengali","Noto Sans Devanagari",Roboto,Arial,sans-serif;color:#111}
.page{width:595pt;height:841pt;display:flex;flex-direction:column;overflow:hidden}
.page.break{break-after:page;page-break-after:always}
.half{height:420.5pt;padding:12pt 24pt 8pt;display:flex;flex-direction:column;position:relative;overflow:hidden}
.half+.half{border-top:1pt dashed #9AA3AF}
.half+.half:before{content:"\\2702";position:absolute;top:-8pt;left:16pt;background:#fff;padding:0 4pt;font-size:10pt;color:#9AA3AF}
.full{height:841pt;padding:28pt 32pt 20pt;display:flex;flex-direction:column;overflow:hidden}
.sh{display:flex;align-items:center;gap:10pt}
.sh>span{min-width:0}
.logo{width:34pt;height:34pt;border-radius:50%;border:1.5pt solid #111;display:flex;align-items:center;justify-content:center;font-size:11pt;font-weight:800;flex:none;background-size:cover;background-position:center}
.logo.img{border:none;border-radius:0;background-size:contain;background-repeat:no-repeat}
.sn{font-size:15pt;font-weight:800;letter-spacing:.4pt;text-transform:uppercase;line-height:1.1}
.sa{font-size:8.5pt;color:#444;margin-top:2pt}
.cp{margin-left:auto;font-size:7.5pt;font-weight:800;letter-spacing:1.4pt;border:1pt solid #111;padding:2pt 6pt;border-radius:2pt;flex:none;white-space:nowrap}
.band{margin-top:6pt;background:#111;color:#fff;display:flex;align-items:center;padding:3pt 8pt}
.band .xn{font-size:12pt;font-weight:800;letter-spacing:1.3pt;text-transform:uppercase;flex:1}
.band .xd{font-size:9pt;font-weight:700;letter-spacing:.5pt;text-transform:uppercase;white-space:nowrap}
.st{display:flex;gap:10pt;margin-top:6pt;align-items:stretch}
.photo{width:56pt;height:68pt;border:1pt solid #111;flex:none;background-size:cover;background-position:center}
.paste{width:56pt;height:68pt;border:1pt dashed #777;flex:none;display:flex;align-items:center;justify-content:center;text-align:center;font-size:7pt;color:#666;line-height:1.3;padding:4pt}
.who{flex:1;min-width:0}
.nm{font-size:15pt;font-weight:800;letter-spacing:.3pt;text-transform:uppercase;line-height:1.1;overflow-wrap:anywhere}
.cl{font-size:10.5pt;font-weight:700;margin-top:3pt}
.kv{display:flex;flex-wrap:wrap;gap:1.5pt 12pt;font-size:9pt;margin-top:4pt}
.kv div{white-space:nowrap}
.kv span{color:#555;margin-right:4pt}
.kv b{font-weight:700}
.adm{width:108pt;border:2pt solid #111;display:flex;flex-direction:column;align-items:center;justify-content:center;flex:none;text-align:center;padding:3pt}
.adm small{font-size:7pt;font-weight:800;letter-spacing:1.1pt}
.adm b{font-size:16pt;font-weight:800;line-height:1.1;margin-top:3pt;white-space:nowrap}
.adm b.long{font-size:12pt}
.adm i{font-style:normal;font-size:7.5pt;color:#444;margin-top:2pt}
.fam{margin-top:5pt;display:flex;flex-wrap:wrap;gap:0 14pt;font-size:9pt;border-top:1pt solid #BBB;border-bottom:1pt solid #BBB;padding:3pt 0}
.fam span{color:#555;margin-right:4pt}
.fam b{font-weight:700;margin-right:5pt}
.fth{margin-top:5pt;display:flex;align-items:baseline;gap:8pt;font-size:8pt;font-weight:800;letter-spacing:1.1pt;text-transform:uppercase}
.fth span{margin-left:auto;font-weight:600;letter-spacing:.2pt;text-transform:none;color:#333;font-size:8.5pt;text-align:right}
table.ft{width:100%;border-collapse:collapse;margin-top:3pt;table-layout:fixed}
table.ft td:first-child{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
table.ft th{text-align:left;font-weight:800;padding:2pt 5pt;border-top:1.5pt solid #111;border-bottom:1pt solid #111;font-size:7.5pt;text-transform:uppercase;letter-spacing:.6pt}
table.ft td{padding:1.3pt 5pt;line-height:1.15;border-bottom:1pt solid #CCC;font-variant-numeric:tabular-nums}
table.ft th.r,table.ft td.r{text-align:right;white-space:nowrap}
table.ft td small{color:#555;font-size:.82em;margin-left:4pt}
table.ft td.bal{font-weight:800}
table.ft tr.has td{border-bottom:none}
table.ft tr.pt td{white-space:normal;color:#333;font-size:.82em;padding-top:0}
.cols{display:flex;gap:12pt;align-items:flex-start}
.cols table.ft{flex:1;min-width:0}
table.ft tr.hd td{font-weight:800}
.sum{display:flex;gap:16pt;justify-content:flex-end;border-top:1.5pt solid #111;border-bottom:1.5pt solid #111;padding:2pt 5pt;font-weight:800;font-variant-numeric:tabular-nums}
.sum span:first-child{margin-right:auto}
.left{font-size:7.5pt;color:#333;margin-top:2pt}
table.ft tr.tot td{border-top:1.5pt solid #111;border-bottom:1.5pt solid #111;font-weight:800;font-size:1.1em}
.nofee{margin-top:7pt;font-size:9pt;border:1pt dashed #777;padding:5pt 8pt;color:#333}
.app{margin-top:5pt;display:flex;gap:9pt;align-items:center;border:1pt solid #111;padding:3pt 8pt}
.app .qr{width:30pt;height:30pt;flex:none}
.app .qr svg{width:100%;height:100%;display:block}
.app .x{min-width:0}
.app .t{font-size:9pt;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.app .s{font-size:8pt;color:#333;margin-top:1pt;line-height:1.3}
.app .s b{color:#111}
.app .code{margin-left:auto;flex:none;border:1.5pt solid #111;border-radius:3pt;padding:2pt 9pt;text-align:center}
.app .code small{display:block;font-size:6.5pt;font-weight:800;letter-spacing:.8pt}
.app .code b{font-size:15pt;font-weight:800;letter-spacing:1.5pt;line-height:1.1;white-space:nowrap}
.sig{margin-top:auto;display:flex;align-items:flex-end;justify-content:space-between;gap:14pt;padding-top:14pt;font-size:8.5pt}
.sig>div{flex:1;text-align:center;border-top:1pt solid #111;padding-top:2pt}
.sec{margin-top:14pt;font-size:8.5pt;font-weight:800;letter-spacing:1.3pt;text-transform:uppercase;display:flex;align-items:center;gap:8pt}
.sec:after{content:"";flex:1;height:1pt;background:#111}
.sec span{font-weight:600;letter-spacing:.2pt;text-transform:none;color:#333}
table.gd{width:100%;border-collapse:collapse;margin-top:5pt;font-size:10pt}
table.gd th{text-align:left;font-weight:800;padding:3pt 6pt;border-bottom:1.5pt solid #111;font-size:8pt;text-transform:uppercase;letter-spacing:.6pt}
table.gd td{padding:3pt 6pt;border-bottom:1pt solid #BBB}
.addr{font-size:10pt;margin-top:5pt;color:#333}
.full .nm{font-size:21pt}
.full .cl{font-size:12.5pt}
.full .kv{font-size:10.5pt;gap:3pt 16pt}
.full .band{padding:5pt 9pt;margin-top:8pt}
.full .band .xn{font-size:14pt}
.full .logo{width:40pt;height:40pt}
.full table.ft td{padding:2pt 6pt}
.full .photo,.full .paste{width:78pt;height:94pt}
.full .adm{width:130pt}
.full .adm b{font-size:20pt}
.full .adm b.long{font-size:15pt}
.full .sh .sn{font-size:18pt}
.full .sig{font-size:9.5pt}
.full .app .t{font-size:10.5pt}
.full .app .s{font-size:9pt}
.full .app .qr{width:44pt;height:44pt}
.cont{margin-top:10pt;font-size:11pt;font-weight:700}
`;

function header(school: SlipSchool, copy: string | null, full: boolean): string {
  const logo = school.logoDataUri
    ? `<span class="logo img" style="background-image:url('${school.logoDataUri}')"></span>`
    : `<span class="logo">${esc(lettersOf(school.name))}</span>`;
  const sub = full
    ? [school.addressLine, school.contactLine].filter(Boolean).join(" · ")
    : school.addressLine;
  return `<div class="sh">${logo}<span><div class="sn">${esc(school.name)}</div>${
    sub ? `<div class="sa">${esc(sub)}</div>` : ""
  }</span>${copy ? `<span class="cp">${esc(copy)}</span>` : ""}</div>`;
}

function band(student: SlipStudent, continued: boolean): string {
  return `<div class="band"><span class="xn">Admission slip${continued ? " (continued)" : ""}</span>${
    student.sessionName ? `<span class="xd">Session ${esc(student.sessionName)}</span>` : ""
  }</div>`;
}

function placeOf(student: SlipStudent): string {
  if (!student.className) return "Class not given yet";
  return [
    student.className,
    student.sectionName ? `Section ${student.sectionName}` : null,
    student.rollNumber ? `Roll ${student.rollNumber}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function who(student: SlipStudent, full: boolean, parentCopy: boolean): string {
  const photo = student.photoDataUri
    ? `<div class="photo" style="background-image:url('${student.photoDataUri}')"></div>`
    : `<div class="paste">Paste photo here</div>`;
  const facts: [string, string][] = [
    ["Admitted on", student.admissionDate ? longDate(student.admissionDate) : "—"],
    ["Date of birth", longDate(student.dateOfBirth)],
    ["Gender", GENDER[student.gender]],
  ];
  if (full && student.bloodGroup) facts.push(["Blood group", student.bloodGroup]);
  const kv = facts.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("");
  const long = student.admissionNumber.length > 9 ? ' class="long"' : "";
  return `<div class="st">${photo}<div class="who"><div class="nm">${esc(student.name)}</div><div class="cl">${esc(
    placeOf(student),
  )}</div><div class="kv">${kv}</div></div><div class="adm"><small>ADMISSION NO</small><b${long}>${esc(
    student.admissionNumber,
  )}</b>${parentCopy ? "<i>keep this safe</i>" : ""}</div></div>`;
}

function familyLine(student: SlipStudent): string {
  if (student.family.length === 0) return "";
  return `<div class="fam">${student.family
    .slice(0, 3)
    .map(
      (member) =>
        `<div><span>${esc(member.relation)}</span><b>${esc(member.name)}</b>${member.phone ? esc(member.phone) : ""}</div>`,
    )
    .join("")}</div>`;
}

function familyTable(student: SlipStudent): string {
  if (student.family.length === 0) return "";
  const occupation = student.family.some((member) => member.occupation);
  return `<div class="sec">Family</div><table class="gd"><tr><th>Relation</th><th>Name</th><th>Phone</th>${
    occupation ? "<th>Occupation</th>" : ""
  }</tr>${student.family
    .map(
      (member) =>
        `<tr><td>${esc(member.relation)}</td><td><b>${esc(member.name)}</b></td><td>${esc(member.phone ?? "")}</td>${
          occupation ? `<td>${esc(member.occupation ?? "")}</td>` : ""
        }</tr>`,
    )
    .join("")}</table>${student.address ? `<div class="addr">Address: ${esc(student.address)}</div>` : ""}`;
}

function paidNote(student: SlipStudent, today: string): string {
  if (student.receiptsToday.length > 0) {
    const list = student.receiptsToday;
    return `Paid today · Receipt${list.length > 1 ? "s" : ""} ${esc(list.join(", "))}`;
  }
  return `As on ${esc(longDate(today))}`;
}

function feeTable(lines: SlipLine[], font: FontStep, withDates: boolean, totals: SlipLine | null): string {
  const dated = withDates && lines.some((line) => line.dueDate);
  const rows = lines
    .map((line) => {
      const when = line.dueDate
        ? line.lastDueDate && line.lastDueDate !== line.dueDate
          ? `from ${longDate(line.dueDate)}`
          : longDate(line.dueDate)
        : "";
      const parts = line.parts ? `<tr class="pt"><td colspan="${dated ? 5 : 4}">${esc(line.parts)}</td></tr>` : "";
      return `<tr${parts ? ' class="has"' : ""}><td>${esc(line.label)}${line.note ? `<small>${esc(line.note)}</small>` : ""}</td>${
        dated ? `<td>${esc(when)}</td>` : ""
      }<td class="r">${plainAmount(line.amount)}</td><td class="r">${line.waived ? "waived" : dash(line.paid)}</td><td class="r${
        line.balance > 0n ? " bal" : ""
      }">${dash(line.balance)}</td></tr>${parts}`;
    })
    .join("");
  const tot = totals
    ? `<tr class="tot"><td>Total</td>${dated ? "<td></td>" : ""}<td class="r">${total(totals.amount)}</td><td class="r">${total(
        totals.paid,
      )}</td><td class="r">${total(totals.balance)}</td></tr>`
    : "";
  return `<table class="ft" style="font-size:${font}pt"><colgroup><col>${dated ? '<col style="width:17%">' : ""}<col style="width:14%"><col style="width:14%"><col style="width:14%"></colgroup><tr><th>Fee</th>${dated ? "<th>Due by</th>" : ""}<th class="r">Amount</th><th class="r">Paid</th><th class="r">Balance</th></tr>${rows}${tot}</table>`;
}

function totalsOf(items: SlipFeeItem[]): SlipLine {
  return {
    label: "Total",
    note: null,
    parts: null,
    dueDate: null,
    lastDueDate: null,
    amount: items.reduce((sum, item) => sum + item.amount, 0n),
    paid: items.reduce((sum, item) => sum + item.paid, 0n),
    balance: items.reduce((sum, item) => sum + item.balance, 0n),
    waived: false,
  };
}

const sessionOf = (student: SlipStudent) => (student.sessionName ? ` · Session ${esc(student.sessionName)}` : "");

function noFees(student: SlipStudent, full: boolean): string {
  return `<div class="${full ? "sec" : "fth"}">Fees${sessionOf(student)}</div><div class="nofee">No fees are set for this student yet. The office will give the fee details.</div>`;
}

function feesHeading(input: SlipRenderInput, student: SlipStudent, title: string, full: boolean): string {
  return `<div class="${full ? "sec" : "fth"}">${esc(title)}${sessionOf(student)}<span>${paidNote(student, input.today)}</span></div>`;
}

/** Admission fees only (ADR-133): the breakup as rows, in columns when it is long, then one total. */
function admissionBlock(
  input: SlipRenderInput,
  student: SlipStudent,
  table: AdmissionTable,
  fit: { columns: number; font: FontStep },
  full: boolean,
): string {
  if (table.rows.length === 0) return noFees(student, full);
  const each = Math.ceil(table.rows.length / fit.columns);
  const columns = Array.from({ length: fit.columns }, (_, i) => table.rows.slice(i * each, (i + 1) * each))
    .map(
      (rows) =>
        `<table class="ft"><colgroup><col><col style="width:${fit.columns === 1 ? 18 : 30}%"></colgroup><tr><th>Particulars</th><th class="r">Amount</th></tr>${rows
          .map((row) =>
            row.amount === null
              ? `<tr class="hd"><td colspan="2">${esc(row.label)}</td></tr>`
              : `<tr><td>${esc(row.label)}</td><td class="r">${plainAmount(row.amount)}</td></tr>`,
          )
          .join("")}</table>`,
    )
    .join("");
  return `${feesHeading(input, student, table.title, full)}<div style="font-size:${fit.font}pt"><div class="cols">${columns}</div><div class="sum"><span>Total ${total(
    table.total,
  )}</span><span>Received ${total(table.paid)}</span><span>Balance ${total(table.balance)}</span></div></div>${
    table.note ? `<div class="left">${table.note}</div>` : ""
  }`;
}

function feesBlock(
  input: SlipRenderInput,
  student: SlipStudent,
  lines: SlipLine[],
  font: FontStep,
  full: boolean,
  last: boolean,
): string {
  if (input.fees === "none") return "";
  if (student.items.length === 0) return noFees(student, full);
  const heading = feesHeading(input, student, "Fees", full);
  return `${heading}${feeTable(lines, font, full, last ? totalsOf(student.items) : null)}`;
}

function appBox(input: SlipRenderInput, student: SlipStudent): string {
  if (!input.appQrSvg) return "";
  const first = student.name.split(/\s+/)[0] ?? student.name;
  const open = `Scan, or open <b>${FAMILY_APP_HOST}</b>, and tap Student / Parent.`;
  const phone = student.signInPhone ? `<b>${esc(student.signInPhone)}</b>` : "the parent's phone number";
  const join = student.join;
  const ends = join && "until" in join ? ` The code works once, till <b>${esc(longDate(join.until))}</b>.` : "";
  const how =
    join?.kind === "code"
      ? `${open} Enter ${phone}, then the code, and choose a password.${ends}`
      : join?.kind === "add"
        ? `Sign in with ${phone} as usual, tap Profile, then Add another child, and enter the code.${ends}`
        : join?.kind === "joined"
          ? `${open} Sign in with ${phone} and your password.`
          : join?.kind === "out"
            ? `${open} Enter ${phone}, then the joining code the school has already given you. Lost it? Ask the office for a new one.`
            : `${open} Enter ${phone}. The first time, ask the school office for a joining code, then choose a password.`;
  const code = join && "code" in join ? `<div class="code"><small>JOINING CODE</small><b>${esc(`${join.code.slice(0, 3)} ${join.code.slice(3)}`)}</b></div>` : "";
  return `<div class="app"><span class="qr">${input.appQrSvg}</span><div class="x"><div class="t">${esc(
    first,
  )}'s homework, attendance, fees and results on your phone</div><div class="s">${how}</div></div>${code}</div>`;
}

function signatures(copy: "parent" | "office" | null): string {
  return `<div class="sig"><div>Parent</div><div>${copy === "office" ? "Received by" : "Office"}</div><div>Principal</div></div>`;
}

function halfSlip(input: SlipRenderInput, student: SlipStudent, fees: string, copy: "parent" | "office") {
  return `<div class="half">${header(input.school, copy === "parent" ? "PARENT COPY" : "OFFICE COPY", false)}${band(
    student,
    false,
  )}${who(student, false, copy === "parent")}${familyLine(student)}${fees}${
    copy === "parent" ? appBox(input, student) : ""
  }${signatures(copy)}</div>`;
}

function fullSlip(
  input: SlipRenderInput,
  student: SlipStudent,
  /** The fee table, cut into pages. */
  pages: string[],
  copy: "parent" | "office" | null,
): string[] {
  const label = copy === "parent" ? "PARENT COPY" : copy === "office" ? "OFFICE COPY" : null;
  return pages.map((fees, index) => {
    const last = index === pages.length - 1;
    const top =
      index === 0
        ? `${band(student, false)}${who(student, true, copy !== "office")}${familyTable(student)}`
        : `${band(student, true)}<div class="cont">${esc(student.name)} · ${esc(student.admissionNumber)}</div>`;
    const tail = last ? `${copy !== "office" ? appBox(input, student) : ""}${signatures(copy)}` : "";
    return `<div class="full">${header(input.school, label, true)}${top}${fees}${tail}</div>`;
  });
}

/** One student's fee table, and the paper it needs. */
function feesOf(
  input: SlipRenderInput,
  student: SlipStudent,
  layout: "two" | "one",
): { paper: "half"; html: string } | { paper: "full"; pages: string[] } {
  if (input.fees === "admission_only") {
    const table = admissionTable(student.items, input.today, input.firstMonth);
    const half = layout === "two" ? fitColumns(table.rows.length, CAPACITY.half) : null;
    if (half) return { paper: "half", html: admissionBlock(input, student, table, half, false) };
    const full = fitColumns(table.rows.length, CAPACITY.full) ?? { columns: 4, font: 8 as const };
    return { paper: "full", pages: [admissionBlock(input, student, table, full, true)] };
  }
  const fit = fitSlip(student.items, input.fees, layout, input.today);
  if (fit.paper === "half") return { paper: "half", html: feesBlock(input, student, fit.lines, fit.font, false, true) };
  return {
    paper: "full",
    pages: fit.pages.map((lines, i) => feesBlock(input, student, lines, fit.font, true, i === fit.pages.length - 1)),
  };
}

/** Every student's slip, one after another; each starts on a fresh sheet. */
export function renderAdmissionSlips(input: SlipRenderInput): {
  html: string;
  width: number;
  height: number;
  slips: number;
  sheets: number;
  fullPage: number;
} {
  if (isThermal(input.layout)) return renderThermalSlips(input, input.layout);
  const pages: string[] = [];
  let fullPage = 0;
  for (const student of input.students) {
    const fees = feesOf(input, student, input.layout);
    if (fees.paper === "half") {
      pages.push(halfSlip(input, student, fees.html, "parent") + halfSlip(input, student, fees.html, "office"));
      continue;
    }
    if (input.layout === "two") {
      fullPage += 1;
      pages.push(...fullSlip(input, student, fees.pages, "parent"));
      pages.push(...fullSlip(input, student, fees.pages, "office"));
    } else {
      pages.push(...fullSlip(input, student, fees.pages, null));
    }
  }
  const body = pages
    .map((page, index) => `<div class="page${index < pages.length - 1 ? " break" : ""}">${page}</div>`)
    .join("");
  return {
    html: `<!doctype html><html><head><meta charset="utf-8"/><title>Admission slips</title><style>${CSS}</style></head><body>${body}</body></html>`,
    ...A4,
    slips: input.students.length,
    sheets: pages.length,
    fullPage,
  };
}
