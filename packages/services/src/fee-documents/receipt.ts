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

export type ReceiptData = {
  receiptNumber: string;
  paymentDate: string;
  studentName: string;
  admissionNumber: string;
  classLine: string | null;
  lines: { label: string; amount: string }[];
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

function receiptBody(identity: PrintIdentity, data: ReceiptData, copyLabel: string | null): string {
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
    ...data.lines.map((line) => moneyRow(line.label, line.amount)),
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
        ...data.lines.map((line) => row(line.label)),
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
  const layout: FeeReceiptLayout =
    halfRequested && data.lines.length > HALF_PAGE_MAX_LINES ? "a4_full" : requested;

  const fileName = fileNameOf("Receipt", data.receiptNumber);
  const title = titleOf(identity, "receipt");

  if (isThermal(layout)) {
    const size = { width: thermalWidth(layout), height: thermalHeight(identity, data, layout) };
    return {
      html: pageShell({
        title,
        size,
        identity,
        css: thermalCss(layout),
        body: `<div class="sheet">${receiptBody(identity, data, null)}</div>`,
      }),
      fileName,
      ...size,
    };
  }

  const halves =
    layout === "a4_half_two"
      ? `<div class="half">${receiptBody(identity, data, "Parent copy")}</div><div class="half">${receiptBody(identity, data, "Office copy")}</div>`
      : layout === "a4_half_top"
        ? `<div class="half">${receiptBody(identity, data, null)}</div>`
        : layout === "a4_half_bottom"
          ? `<div class="spacer"></div><div class="half">${receiptBody(identity, data, null)}</div>`
          : `<div class="sheet">${receiptBody(identity, data, null)}</div>`;

  return {
    html: pageShell({ title, size: A4, identity, css: HALF_CSS, body: `<div class="a4">${halves}</div>` }),
    fileName,
    ...A4,
  };
}
