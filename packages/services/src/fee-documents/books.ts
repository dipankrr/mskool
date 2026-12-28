import type { FeeDocument, FeeLedgerSearch, FeeReceiptSearch } from "@repo/contracts";
import { fromCents, toCents } from "../fees-maths";
import { A4, esc, fileNameOf, footerBlock, longDate, pageShell, rupees, schoolHeader, type PrintIdentity } from "./html";

/** The Payments and Ledger lists on paper: the same rows the screen shows, and what they add up to. */

const CSS = `
thead{display:table-header-group}
tr{page-break-inside:avoid}
td,th{font-size:8.5pt}
h3{margin:10pt 0 3pt;font-size:10pt}
.muted{color:#555}
.date{white-space:nowrap}
`;

export type BookList = {
  sessionName: string;
  /** The days asked for; without them, the whole session. */
  from: string | null;
  to: string | null;
  /** What the list is narrowed to, in words. */
  only: string[];
};

const NOTE: Record<string, string> = { pending: "Waiting to clear", bounced: "Bounced", reversed: "Reversed", cancelled: "Cancelled" };

const daysOf = (list: BookList) =>
  !list.from || !list.to ? "Whole session" : list.from === list.to ? longDate(list.from) : `${longDate(list.from)} to ${longDate(list.to)}`;

const facts = (list: BookList) =>
  `<div class="facts"><div>Session: <b>${esc(list.sessionName)}</b></div><div><b>${daysOf(list)}</b></div>${list.only.length ? `<div>Only: <b>${esc(list.only.join(", "))}</b></div>` : ""}</div>`;

const place = (row: { className: string | null; sectionName: string | null }) => {
  const at = [row.className, row.sectionName].filter(Boolean).join(" ");
  return at ? `<div class="muted">${esc(at)}</div>` : "";
};

const sumRow = (label: string, amount: bigint, total = false) =>
  `<tr${total ? ' class="total"' : ""}><td>${esc(label)}</td><td class="num">${rupees(fromCents(amount))}</td></tr>`;

const page = (identity: PrintIdentity, title: string, list: BookList, table: string, name: string): FeeDocument => ({
  html: pageShell({
    title,
    size: A4,
    identity,
    css: CSS,
    body: `<div class="sheet">
${schoolHeader(identity)}
<div class="doc-title">${esc(title)}</div>
${facts(list)}
${table}
${footerBlock(identity)}
</div>`,
  }),
  fileName: fileNameOf(name, list.from ?? list.sessionName, list.to && list.to !== list.from ? list.to : null),
  ...A4,
});

type Payment = FeeReceiptSearch["rows"][number];

/** Money that arrived or may still: a bounced, reversed or cancelled receipt is listed and not added. */
export function paymentListTotals(rows: readonly Payment[], modeLabel: (mode: string) => string) {
  const ways = new Map<string, bigint>();
  let taken = 0n;
  let waiting = 0n;
  let refunded = 0n;
  for (const row of rows) {
    if (row.status !== "cleared" && row.status !== "pending") continue;
    const amount = toCents(row.totalAmount);
    ways.set(modeLabel(row.mode), (ways.get(modeLabel(row.mode)) ?? 0n) + amount);
    taken += amount;
    if (row.status === "pending") waiting += amount;
    refunded += toCents(row.refundedAmount);
  }
  return { ways: [...ways].sort((a, b) => (b[1] > a[1] ? 1 : -1)), taken, waiting, refunded };
}

export function renderPaymentList(identity: PrintIdentity, list: BookList, rows: readonly Payment[], modeLabel: (mode: string) => string): FeeDocument {
  const total = paymentListTotals(rows, modeLabel);
  const lines = rows
    .map((row) => {
      const notes = [NOTE[row.status], toCents(row.refundedAmount) > 0n ? `${rupees(row.refundedAmount)} refunded` : null].filter(Boolean);
      return `<tr>
<td class="date">${longDate(row.paymentDate)}</td>
<td>${esc(row.receiptNumber)}</td>
<td>${esc(row.studentName)}${place(row)}</td>
<td>${esc(modeLabel(row.mode))}${row.reference ? `<div class="muted">${esc(row.reference)}</div>` : ""}</td>
<td class="num">${rupees(row.totalAmount)}${notes.length ? `<div class="muted">${notes.join("<br>")}</div>` : ""}</td>
</tr>`;
    })
    .join("");
  const summary = [
    ...total.ways.map(([label, amount]) => sumRow(label, amount)),
    sumRow("Total received", total.taken, true),
    total.waiting > 0n ? sumRow("Of which waiting to clear", total.waiting) : "",
    total.refunded > 0n ? sumRow("Refunded since", total.refunded) : "",
  ].join("");
  const table = rows.length
    ? `<table><thead><tr><th>Date</th><th>Receipt</th><th>Student</th><th>Paid by</th><th class="num">Amount</th></tr></thead><tbody>${lines}</tbody></table>
<h3>Total</h3><table><tbody>${summary}</tbody></table>`
    : "<p>No payments in these days.</p>";
  return page(identity, "Payments", list, table, "Payments");
}

type Entry = FeeLedgerSearch["rows"][number];
const TYPE: Record<string, string> = {
  fee_payment: "Fee payment",
  late_fee_charged: "Late fee",
  opening_balance_payment: "Previous dues paid",
  advance_payment: "Advance",
  security_deposit_received: "Security deposit",
  fee_refund: "Refund",
  cheque_bounce_charge: "Bounced payment",
  payment_cancelled: "Payment cancelled",
  security_deposit_refunded: "Deposit refunded",
  opening_balance: "Previous dues",
  concession_applied: "Concession",
  waiver_applied: "Dues waived",
};
export const entryName = (type: string) => TYPE[type] ?? (type.charAt(0).toUpperCase() + type.slice(1)).replace(/_/g, " ");

const COLUMNS = { in: "Money in", out: "Money out", off: "Off dues", added: "Added to dues" } as const;
type Effect = keyof typeof COLUMNS;
/** Off the book, a debit takes dues away and a credit adds to them. */
const effectOf = (row: Entry): Effect => (row.cashEffect === "none" ? (row.direction === "debit" ? "off" : "added") : row.cashEffect);

export function renderLedgerList(identity: PrintIdentity, list: BookList, rows: readonly Entry[], student: string | null): FeeDocument {
  const sums = new Map<Effect, bigint>();
  for (const row of rows) sums.set(effectOf(row), (sums.get(effectOf(row)) ?? 0n) + toCents(row.amount));
  // Only the columns something is in.
  const columns = (Object.keys(COLUMNS) as Effect[]).filter((key) => sums.has(key));
  const lines = rows
    .map((row) => {
      const effect = effectOf(row);
      const under = [row.feeHeadName, row.description].filter(Boolean).join(" · ");
      return `<tr>
<td class="date">${longDate(row.date)}</td>
<td>${esc(entryName(row.type))}${under ? `<div class="muted">${esc(under)}</div>` : ""}</td>
${student ? "" : `<td>${esc(row.studentName ?? "School")}${place(row)}</td>`}
<td>${esc(row.receiptNumber ?? "")}</td>
${columns.map((key) => `<td class="num">${key === effect ? rupees(row.amount) : ""}</td>`).join("")}
</tr>`;
    })
    .join("");
  const table = rows.length
    ? `<table><thead><tr><th>Date</th><th>Entry</th>${student ? "" : "<th>Student</th>"}<th>Receipt</th>${columns.map((key) => `<th class="num">${COLUMNS[key]}</th>`).join("")}</tr></thead><tbody>${lines}<tr class="total"><td colspan="${student ? 3 : 4}">Total</td>${columns.map((key) => `<td class="num">${rupees(fromCents(sums.get(key) ?? 0n))}</td>`).join("")}</tr></tbody></table>${
        sums.has("in") && sums.has("out") ? `<h3>Money in less money out: ${rupees(fromCents((sums.get("in") ?? 0n) - (sums.get("out") ?? 0n)))}</h3>` : ""
      }`
    : "<p>No entries in these days.</p>";
  return page(identity, student ? `Ledger, ${student}` : "Fee ledger", list, table, student ? `Ledger-${student}` : "Ledger");
}
