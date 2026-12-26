import type {
  FeeDocument,
  PayrollEntryKind,
  PayrollLedgerLine,
  PayrollPerson,
  PayrollSettlement,
  SalaryPaymentMode,
  SalaryPaymentRow,
  SalarySlipRow,
} from "@repo/contracts";

import { amountInWords } from "./fee-documents/amount-words";
import { A4, esc, fileNameOf, longDate, pageShell, schoolHeader, signatureBlock, type PrintIdentity } from "./fee-documents/html";
import { fromCents, toCents } from "./fees-maths";
import { rs } from "./payroll-store";

/**
 * PAYROLL ON PAPER (ADR-088): salary slips, two to an A4 page, and one
 * person's ledger. Plain data in, finished HTML out; nothing here reads the
 * database. The school's heading is the one its fee papers use.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthOf = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1] ?? ""} ${month.slice(0, 4)}`;
const MODES: Record<SalaryPaymentMode, string> = { bank_transfer: "Bank transfer", cash: "Cash", upi: "UPI", cheque: "Cheque" };
const has = (amount: string) => toCents(amount) !== 0n;

const CSS = `
.slip{height:421pt;padding:22pt 34pt;position:relative;break-inside:avoid;page-break-inside:avoid}
.slip+.slip{border-top:1px dashed #999}
.slip:nth-child(2n){break-after:page;page-break-after:always}
.slip:last-child{break-after:auto;page-break-after:auto}
.cols{display:flex;gap:18pt}
.cols>div{flex:1}
.cols td{border-bottom:1px solid #e3e3e3}
.net{display:flex;justify-content:space-between;margin-top:8pt;padding:5pt 6pt;border:1px solid #111;font-size:12pt;font-weight:700}
.slip .sign{margin-top:16pt}
.slip.full{height:auto;min-height:421pt}
.slip.full td{font-size:8.5pt;padding-top:1.5pt;padding-bottom:1.5pt}
.slip.full td .muted,.sheet td .muted{font-size:7.5pt}
.sum td{font-weight:700}
.sheet{position:relative}
.sheet h3{margin:12pt 0 4pt;font-size:10.5pt}
.draft{position:absolute;top:40%;left:0;right:0;text-align:center;font-size:90pt;font-weight:800;color:#eee;transform:rotate(-24deg);z-index:-1}
thead{display:table-header-group}
.led td,.led th{font-size:8.5pt}
.muted{color:#555}
.sums{display:flex;justify-content:space-between;gap:8pt;margin:8pt 0;padding:6pt 8pt;border:1px solid #111}
.sums b{display:block;font-size:11pt}
`;

const facts = (person: PayrollPerson, more: readonly (readonly [string, string])[]) =>
  `<div class="facts">${[
    ["Name", person.name] as const,
    ["Employee code", person.employeeCode] as const,
    ...(person.designation ? [["Job", person.designation] as const] : []),
    ...more,
  ]
    .map(([label, value]) => `<span>${esc(label)}: <b>${esc(value)}</b></span>`)
    .join("")}</div>`;

const row = (label: string, amount: string) => `<tr><td>${esc(label)}</td><td class="num">${esc(amount)}</td></tr>`;

/** What was earned beside what was taken. A full month has every line; a tracked one is told from its figures. */
function slipTables(slip: Omit<SalarySlipRow, "id">): string {
  const line = (l: { label: string; note: string | null; amount: string }) =>
    `<tr><td>${esc(l.label)}${l.note ? `<div class="muted">${esc(l.note)}</div>` : ""}</td><td class="num">${esc(rs(l.amount))}</td></tr>`;
  const sums = (lines: readonly { amount: string }[]) => rs(lines.reduce((n, l) => n + toCents(l.amount), 0n));
  if (slip.detail) {
    const { earnings, deductions } = slip.detail;
    return `<div class="cols"><div><table><tr><th>Earned</th><th class="num">Amount</th></tr>${earnings.map(line).join("")}<tr class="sum"><td>Earned</td><td class="num">${esc(sums(earnings))}</td></tr></table></div>
<div><table><tr><th>Deductions</th><th class="num">Amount</th></tr>${deductions.map(line).join("") || row("None", "")}<tr class="sum"><td>Deducted</td><td class="num">${esc(sums(deductions))}</td></tr></table></div></div>`;
  }
  const added = toCents(slip.change) > 0n;
  const earned = [
    row(slip.payKind === "daily" ? `${slip.days} days at ${rs(slip.salary)} a day` : "Salary", rs(slip.earned)),
    added ? row(slip.changeReason ?? "Added", rs(slip.change)) : "",
  ];
  const cut = [
    has(slip.pf) ? row("PF", rs(slip.pf)) : "",
    has(slip.esi) ? row("ESI", rs(slip.esi)) : "",
    has(slip.professionalTax) ? row("Professional tax", rs(slip.professionalTax)) : "",
    has(slip.tds) ? row("TDS", rs(slip.tds)) : "",
    has(slip.advance) ? row("Advance taken back", rs(slip.advance)) : "",
    toCents(slip.change) < 0n ? row(slip.changeReason ?? "Cut", rs(-toCents(slip.change))) : "",
  ].filter(Boolean);
  return `<div class="cols"><div><table><tr><th>Earned</th><th class="num">Amount</th></tr>${earned.join("")}</table></div>
<div><table><tr><th>Deductions</th><th class="num">Amount</th></tr>${cut.join("") || row("None", "")}</table></div></div>`;
}

/** The final settlement (D7), one page, to sign. */
const size = (amount: string) => (toCents(amount) < 0n ? -toCents(amount) : toCents(amount));

export function renderSettlement(heading: PrintIdentity, s: PayrollSettlement): FeeDocument {
  const { person, slip } = s;
  const owing = toCents(s.total) < 0n;
  const end = owing ? fromCents(-toCents(s.total)) : s.total;
  const dues = s.dues.map((d) => row(d.kind === "opening" ? "From before mskool" : `${monthOf(d.month!)}${has(d.paid) ? `, ${rs(d.amount)} less ${rs(d.paid)} paid` : ""}`, rs(d.left)));
  const body = `<div class="sheet">${s.finalised ? "" : '<div class="draft">DRAFT</div>'}${schoolHeader(heading)}
<div class="doc-title">Final settlement</div>
${facts(person, [...(person.joinedOn ? [["Joined", longDate(person.joinedOn)] as const] : []), ["Left on", longDate(person.leftOn!)]])}
<h3>Last month, ${esc(monthOf(s.month))}</h3>
${slip ? slipTables(slip) : "<p>No pay for this month.</p>"}
<table><tr><th>In total</th><th class="num">Amount</th></tr>
${slip ? row("Last pay", rs(slip.net)) : ""}${slip && has(slip.paid) ? row("Already paid from it", `-${rs(slip.paid)}`) : ""}${dues.join("")}${s.waiting.map((l) => row(l.label, rs(l.amount))).join("")}${has(s.advanceOwed) ? row("Advance not yet paid back", `-${rs(s.advanceOwed)}`) : ""}</table>
<div class="net"><span>${owing ? "To be paid to the school" : "To pay in full"}</span><span>${esc(rs(end))}</span></div>
<div class="words">${esc(amountInWords(end))}</div>
${s.changed.map((x) => `<p>${esc(`${monthOf(x.month)} was fixed before the days changed. It should be ${rs(fromCents(size(x.amount)))} ${toCents(x.amount) < 0n ? "less" : "more"}. This total doesn't count that.`)}</p>`).join("")}
<div class="signs">${signatureBlock("Staff member")}${signatureBlock("For the school")}</div></div>`;
  return {
    html: pageShell({ title: "Final settlement", size: A4, body, css: CSS, identity: heading }),
    fileName: fileNameOf("Final-settlement", person.name),
    ...A4,
  };
}

export function renderSlips(
  heading: PrintIdentity,
  items: readonly { person: PayrollPerson; slip: SalarySlipRow; payments: readonly SalaryPaymentRow[] }[],
): FeeDocument {
  const body = items
    .map(({ person, slip, payments }) => {
      const partDays = slip.payKind === "monthly" && slip.days < slip.daysInMonth ? [["Days employed", `${slip.days} of ${slip.daysInMonth}`] as const] : [];
      const unpaid = slip.detail?.unpaid ? [["Unpaid days", String(slip.detail.unpaid)] as const] : [];
      const paid = payments.map((p) => `${rs(p.amount)} on ${longDate(p.paidOn)}, ${MODES[p.mode]}${p.reference ? ` (${p.reference})` : ""}`);
      return `<section class="slip${slip.detail ? " full" : ""}">${schoolHeader(heading)}
<div class="doc-title">Salary slip, ${esc(monthOf(slip.month))}</div>
${facts(person, [...partDays, ...unpaid])}
${slipTables(slip)}
<div class="net"><span>Net pay</span><span>${esc(rs(slip.net))}</span></div>
<div class="words">${esc(amountInWords(slip.net))}</div>
<div class="meta">${paid.length ? `Paid: ${esc(paid.join("; "))}` : "Not paid yet"}${has(slip.left) && paid.length ? `. Still to pay: ${esc(rs(slip.left))}` : ""}</div>
${signatureBlock("For the school")}</section>`;
    })
    .join("");
  const first = items[0];
  const same = items.every((i) => i.slip.month === first?.slip.month);
  return {
    html: pageShell({ title: "Salary slips", size: A4, body, css: CSS, identity: heading }),
    fileName: fileNameOf("Salary-slip", items.length === 1 ? first?.person.name : null, first && same ? first.slip.month : null),
    ...A4,
  };
}

/** The words for a line. The screen has its own copy of these in its language file. */
const LINE: Record<PayrollEntryKind, string> = {
  opening_due: "Owed from before mskool",
  opening_due_changed: "Old amount corrected",
  opening_due_closed: "Old amount closed",
  month_added: "pay",
  month_changed: "pay changed",
  month_reopened: "reopened",
  payment: "Paid",
  payment_cancelled: "Payment cancelled",
  advance_opening: "Advance from before mskool",
  advance_given: "Advance given",
  advance_taken_back: "Advance taken back",
  advance_returned: "Advance paid back in cash",
  advance_closed: "Advance closed",
};

function lineLabel(l: PayrollLedgerLine): string {
  const month = l.month ? monthOf(l.month) : "";
  if (l.kind === "month_added" || l.kind === "month_changed" || l.kind === "month_reopened") return `${month} ${LINE[l.kind]}`;
  return l.kind === "payment" && month ? `Paid for ${month}` : LINE[l.kind];
}

export function renderPersonLedger(
  heading: PrintIdentity,
  data: {
    person: PayrollPerson;
    year: number;
    today: string;
    opening: { due: string; advance: string } | null;
    totals: { start: string; added: string; paid: string; due: string; advance: string };
    lines: readonly PayrollLedgerLine[];
  },
): FeeDocument {
  const { person, totals, opening } = data;
  const amount = (value: bigint) => (value === 0n ? "" : rs(value));
  const rows = data.lines
    .map((l) => {
      const due = toCents(l.dueChange);
      const isPaid = l.kind === "payment" || l.kind === "payment_cancelled";
      return `<tr><td>${esc(longDate(l.date))}</td><td>${esc(lineLabel(l))}${l.note ? `<div class="muted">${esc(l.note)}</div>` : ""}</td>
<td class="num">${esc(isPaid ? "" : amount(due))}</td><td class="num">${esc(isPaid ? amount(-due) : "")}</td><td class="num"><b>${esc(rs(l.due ?? "0"))}</b></td>
<td class="num">${esc(amount(toCents(l.advanceChange)))}</td><td class="num">${esc(rs(l.advance ?? "0"))}</td></tr>`;
    })
    .join("");
  const brought =
    opening && (has(opening.due) || has(opening.advance))
      ? `<tr><td></td><td>Brought forward</td><td></td><td></td><td class="num"><b>${esc(rs(opening.due))}</b></td><td></td><td class="num">${esc(rs(opening.advance))}</td></tr>`
      : "";
  const left = person.leftOn ? [["Left on", longDate(person.leftOn)] as const] : [];
  const body = `<div class="sheet">${schoolHeader(heading)}
<div class="doc-title">Salary ledger, April ${data.year} to March ${data.year + 1}</div>
${facts(person, [...left, ["Printed", longDate(data.today)]])}
<div class="sums"><span>Owed at the start<b>${esc(rs(totals.start))}</b></span><span>Pay added<b>${esc(rs(totals.added))}</b></span><span>Paid<b>${esc(rs(totals.paid))}</b></span><span>Salary due<b>${esc(rs(totals.due))}</b></span><span>Advance owed<b>${esc(rs(totals.advance))}</b></span></div>
<table class="led"><thead><tr><th>Date</th><th>What</th><th class="num">Pay added</th><th class="num">Paid</th><th class="num">Salary due</th><th class="num">Advance</th><th class="num">Advance owed</th></tr></thead><tbody>${brought}${rows}</tbody></table>
<div class="signs">${signatureBlock("Staff member")}${signatureBlock("For the school")}</div></div>`;
  return {
    html: pageShell({ title: "Salary ledger", size: A4, body, css: CSS, identity: heading }),
    fileName: fileNameOf("Salary-ledger", person.name),
    ...A4,
  };
}
