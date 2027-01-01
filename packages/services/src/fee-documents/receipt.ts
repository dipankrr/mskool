import type { FeeDocument, FeeReceiptLayout, ThermalPaper } from "@repo/contracts";
import { toCents } from "../fees-maths";
import { amountInWords } from "./amount-words";
import {
  A4,
  esc,
  fileNameOf,
  footerBlock,
  longDate,
  pageShell,
  rupees,
  schoolHeader,
  signatureBlock,
  titleOf,
  type PrintIdentity,
} from "./html";
import { isThermal, textHeight, thermalCss, thermalWidth } from "./thermal";

/** A once-only fee's parts on a receipt (ADR-133). They add up to `fee`, its price before any discount. */
export type ReceiptBreakup = {
  parts: { name: string; amount: string }[];
  fee: string;
  discount: string;
  /** Paid on this fee by earlier receipts. */
  before: string;
  /** Left after this receipt; null when it can't be said, as after a refund. */
  balance: string | null;
};

export type ReceiptLine = { label: string; amount: string; breakup?: ReceiptBreakup | null };

export type ReceiptData = {
  receiptNumber: string;
  paymentDate: string;
  studentName: string;
  admissionNumber: string;
  classLine: string | null;
  lines: ReceiptLine[];
  amount: string;
  lateFee: string;
  discount: string;
  total: string;
  modeLabel: string;
  reference: string | null;
  bankName: string | null;
  chequeDate: string | null;
  remarks: string | null;
  status: string;
  refunded: string;
};

/** More lines than this won't fit half a sheet, so the receipt takes a full page. */
export const HALF_PAGE_MAX_LINES = 9;

const STAMP: Record<string, string> = {
  cancelled: "CANCELLED",
  bounced: "BOUNCED",
  reversed: "REFUNDED",
};

const positive = (amount: string) => toCents(amount) > 0n;

function moneyRow(label: string, amount: string, extraClass = ""): string {
  return `<tr class="${extraClass}"><td>${esc(label)}</td><td class="num">${rupees(amount)}</td></tr>`;
}

/** Nothing off and nothing left: the parts themselves are what was paid. */
const paidWhole = (line: ReceiptLine) => Boolean(line.breakup) && toCents(line.amount) === toCents(line.breakup!.fee);

/** "Full fee ₹5,000 · paid before ₹2,000 · balance ₹1,000". */
function breakupNote(line: ReceiptLine): string {
  const b = line.breakup;
  if (!b || paidWhole(line)) return "";
  return [
    `Full fee ${rupees(b.fee)}`,
    positive(b.discount) ? `discount ${rupees(b.discount)}` : null,
    positive(b.before) ? `paid before ${rupees(b.before)}` : null,
    b.balance === null ? null : `balance ${rupees(b.balance)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * One fee's rows. Paid whole, its parts are rows of their own. Paid in part, or
 * too long for the paper (`packed`), they go small under the fee, whose row
 * holds the money of this receipt, so the column always adds up.
 */
function lineRows(line: ReceiptLine, packed: boolean): string {
  const b = line.breakup;
  if (!b) return moneyRow(line.label, line.amount);
  if (paidWhole(line) && !packed) {
    return `<tr class="has"><td colspan="2"><b>${esc(line.label)}</b></td></tr>${b.parts
      .map((part) => moneyRow(part.name, part.amount, "part"))
      .join("")}`;
  }
  const note = breakupNote(line);
  return `${moneyRow(line.label, line.amount, "has")}<tr><td colspan="2" class="bk"><div class="grid">${b.parts
    .map((part) => `<div><span>${esc(part.name)}</span><span>${rupees(part.amount)}</span></div>`)
    .join("")}</div>${note ? `<div>${esc(note)}</div>` : ""}</td></tr>`;
}

const PART_COLUMNS = 3;

/** Rows the lines take on a page. */
const rowCount = (lines: ReceiptLine[], packed: boolean) =>
  lines.reduce((sum, line) => {
    if (!line.breakup) return sum + 1;
    const count = line.breakup.parts.length;
    return sum + 1 + (paidWhole(line) && !packed ? count : Math.ceil(count / PART_COLUMNS) + (paidWhole(line) ? 0 : 1));
  }, 0);

const BREAKUP_CSS = `
tr.has td{border-bottom:none}
tr.part td:first-child{padding-left:12pt}
td.bk{padding-top:0!important;font-size:7.5pt}
.grid{display:grid;grid-template-columns:repeat(${PART_COLUMNS},minmax(0,1fr));gap:0 14pt}
.grid>div{display:flex;justify-content:space-between;gap:6pt}
.grid span:last-child{white-space:nowrap}
`;

function receiptBody(identity: PrintIdentity, data: ReceiptData, copyLabel: string | null, packed = false): string {
  const stamp = STAMP[data.status];
  const facts = [
    ["Receipt No", data.receiptNumber],
    ["Date", longDate(data.paymentDate)],
    ["Student", data.studentName],
    ["Admission No", data.admissionNumber],
    ["Class", data.classLine],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `<div>${esc(label)}: <b>${esc(value)}</b></div>`)
    .join("");
  const rows = [
    ...data.lines.map((line) => lineRows(line, packed)),
    positive(data.lateFee) ? moneyRow("Late fee", data.lateFee) : "",
    moneyRow("Total", data.total, "total"),
  ].join("");
  const meta = [
    `Paid by: ${data.modeLabel}`,
    data.reference ? `Ref: ${data.reference}` : null,
    data.bankName ? `Bank: ${data.bankName}` : null,
    data.chequeDate ? `Cheque date: ${longDate(data.chequeDate)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const notes = [
    positive(data.discount) ? `Discount given: ${rupees(data.discount)}` : null,
    positive(data.refunded) && !stamp ? `Refunded: ${rupees(data.refunded)}` : null,
    data.status === "pending" ? "Subject to the money reaching the school." : null,
    data.remarks ? `Note: ${data.remarks}` : null,
  ]
    .filter(Boolean)
    .map((note) => `<div class="note">${esc(note)}</div>`)
    .join("");

  return `${stamp ? `<div class="stamp">${stamp}</div>` : ""}
${schoolHeader(identity)}
<div class="doc-title">${esc(titleOf(identity, "receipt"))}${copyLabel ? ` · ${esc(copyLabel)}` : ""}</div>
<div class="facts">${facts}</div>
<table><thead><tr><th>Particulars</th><th class="num">Amount</th></tr></thead><tbody>${rows}</tbody></table>
${identity.showAmountInWords ? `<div class="words">${esc(amountInWords(data.total))}</div>` : ""}
<div class="meta">${esc(meta)}</div>
${notes}
${signatureBlock(identity.signatureLabel)}
${footerBlock(identity)}`;
}

function thermalHeight(identity: PrintIdentity, data: ReceiptData, paper: ThermalPaper): number {
  const small = (text: string) => ({ text, size: 7, gap: 3 });
  const row = (text: string) => ({ text, size: 7.5, share: 0.6, gap: 5 });
  return Math.ceil(
    112 +
      (identity.logoDataUri ? 36 : 0) +
      (STAMP[data.status] ? 28 : 0) +
      textHeight(paper, [
        { text: identity.schoolName, size: 10 },
        ...[...identity.headerLines, identity.addressLine, identity.contactLine, identity.affiliationLine, ...identity.subLines].map(
          (text) => ({ text, size: 7 }),
        ),
        { text: titleOf(identity, "receipt"), size: 8.5 },
        ...[
          `Receipt No: ${data.receiptNumber}`,
          `Date: ${longDate(data.paymentDate)}`,
          `Student: ${data.studentName}`,
          `Admission No: ${data.admissionNumber}`,
          data.classLine ? `Class: ${data.classLine}` : "",
        ].map((text) => ({ text, size: 8 })),
        ...data.lines.flatMap((line) => [
          row(line.label),
          ...(line.breakup?.parts ?? []).map((part) =>
            paidWhole(line) ? row(part.name) : { text: part.name, size: 7, share: 0.65, gap: 1 },
          ),
          small(breakupNote(line)),
        ]),
        row(positive(data.lateFee) ? "Late fee" : ""),
        small(identity.showAmountInWords ? amountInWords(data.total) : ""),
        small(
          [`Paid by: ${data.modeLabel}`, data.reference, data.bankName, data.chequeDate ? longDate(data.chequeDate) : null]
            .filter(Boolean)
            .join(" · Cheque: "),
        ),
        small(positive(data.discount) ? `Discount given: ${rupees(data.discount)}` : ""),
        small(positive(data.refunded) ? `Refunded: ${rupees(data.refunded)}` : ""),
        small(data.status === "pending" ? "Subject to the money reaching the school." : ""),
        small(data.remarks ? `Note: ${data.remarks}` : ""),
        { text: identity.signatureLabel, size: 7, share: 0.7 },
        ...identity.footerLines.map((text) => ({ text, size: 6.5 })),
      ]),
  );
}

// A hair under a full page, so rounding never spills a blank second sheet.
const HALF_CSS = `
.a4{height:841pt;overflow:hidden}
.half{position:relative;height:420pt;padding:18pt 34pt;overflow:hidden}
.half + .half{border-top:1px dashed #777}
.half .sign{margin-top:14pt}
.half .doc-title{margin:5pt 0}
.half .foot{margin-top:5pt}
.half .school-name{font-size:12pt}
.half .logo{width:34pt;height:34pt}
.half th,.half td{padding:2pt 4pt}
.half .stamp{top:45%}
.spacer{height:420pt}
`;

export function renderReceipt(
  identity: PrintIdentity,
  data: ReceiptData,
  requested: FeeReceiptLayout,
): FeeDocument {
  const halfRequested =
    requested === "a4_half_two" || requested === "a4_half_top" || requested === "a4_half_bottom";
  // A long receipt moves to a full page rather than being cut off.
  const packed = halfRequested && rowCount(data.lines, false) > HALF_PAGE_MAX_LINES;
  const layout: FeeReceiptLayout =
    packed && rowCount(data.lines, true) > HALF_PAGE_MAX_LINES ? "a4_full" : requested;

  const fileName = fileNameOf("Receipt", data.receiptNumber);
  const title = titleOf(identity, "receipt");

  if (isThermal(layout)) {
    const size = { width: thermalWidth(layout), height: thermalHeight(identity, data, layout) };
    return {
      html: pageShell({
        title,
        size,
        identity,
        css: `${BREAKUP_CSS}${thermalCss(layout)}.grid{grid-template-columns:1fr}td.bk{font-size:7pt}tr.part td:first-child{padding-left:6pt}`,
        body: `<div class="sheet">${receiptBody(identity, data, null)}</div>`,
      }),
      fileName,
      ...size,
    };
  }

  const halves =
    layout === "a4_half_two"
      ? `<div class="half">${receiptBody(identity, data, "Parent copy", packed)}</div><div class="half">${receiptBody(identity, data, "Office copy", packed)}</div>`
      : layout === "a4_half_top"
        ? `<div class="half">${receiptBody(identity, data, null, packed)}</div>`
        : layout === "a4_half_bottom"
          ? `<div class="spacer"></div><div class="half">${receiptBody(identity, data, null, packed)}</div>`
          : `<div class="sheet">${receiptBody(identity, data, null)}</div>`;

  return {
    html: pageShell({ title, size: A4, identity, css: BREAKUP_CSS + HALF_CSS, body: `<div class="a4">${halves}</div>` }),
    fileName,
    ...A4,
  };
}
