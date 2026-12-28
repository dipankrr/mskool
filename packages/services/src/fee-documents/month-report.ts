import type { FeeDocument, FeeMonthReport } from "@repo/contracts";
import ExcelJS from "exceljs";
import { fromCents, toCents } from "../fees-maths";
import {
  A4,
  esc,
  fileNameOf,
  footerBlock,
  pageShell,
  rupees,
  schoolHeader,
  signatureBlock,
  type PrintIdentity,
} from "./html";

/** The monthly fee report on paper (one A4 page) and as an Excel file. Same figures, same words. */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1] ?? key;
const dayName = (iso: string) => `${Number(iso.slice(8, 10))} ${monthName(iso)}`;

const MODE_LABEL: Record<string, string> = {
  cash: "Cash",
  upi: "UPI",
  cheque: "Cheque",
  neft_rtgs: "Bank transfer",
  card: "Card",
  dd: "Demand draft",
  online_portal: "Online",
};
const modeLabel = (mode: string) => MODE_LABEL[mode] ?? mode;

const KIND_LABEL: Record<FeeMonthReport["corrections"][number]["kind"], string> = {
  refund: "Refund",
  bounced: "Cheque bounced",
  reversed: "Receipt undone",
  cancelled: "Receipt cancelled",
};

type Line = [label: string, amount: string];
const minus = (amount: string) => fromCents(-toCents(amount));
const some = (lines: Line[]) => lines.filter(([, amount]) => toCents(amount) !== 0n);

/** Each list's lines add up to its total. */
export function monthReportLines(r: FeeMonthReport) {
  const month = monthName(r.month);
  const back: Line = ["Refunded, bounced or cancelled", minus(r.received.back)];
  const paidNow = toCents(r.owed.paid) - toCents(r.owed.paidBefore);
  return {
    ways: some([...r.received.ways.map((w): Line => [modeLabel(w.mode), w.amount]), back]),
    paidFor: some([
      [`${month} fees`, r.paidFor.thisMonth],
      ["Older months", r.paidFor.older],
      ["Last session", r.paidFor.lastSession],
      ["Paid ahead", r.paidFor.ahead],
      ["Late fees", r.paidFor.lateFees],
      back,
    ]),
    heads: some([
      ...r.paidFor.heads.map((h): Line => [h.name, h.amount]),
      ["Last session", r.paidFor.lastSession],
      ["Late fees", r.paidFor.lateFees],
      back,
    ]),
    owed: [
      [`Owed on 1 ${month}`, r.owed.open],
      ...some([
        [`${month} fees`, fromCents(toCents(r.fees.billed) + toCents(r.fees.discounts))],
        ["Discounts", minus(r.fees.discounts)],
        ["Owed again from last session", r.owed.again],
        [`Already paid before ${month}`, minus(r.owed.paidBefore)],
        [paidNow < 0n ? `Given back in ${month}` : `Paid in ${month}`, fromCents(-paidNow)],
      ]),
    ] as Line[],
    owedTotal: [`Owed on ${dayName(r.to)}`, r.owed.close] as Line,
  };
}

const CSS = `
.sheet{padding:26pt 34pt;min-height:841pt;display:flex;flex-direction:column}
.doc-title{margin:8pt 0 4pt}
h4{margin:11pt 0 2pt;font-size:9.5pt}
td,th{font-size:8.5pt;padding:2.4pt 0}
td+td,th+th{padding-left:8pt}
.two{display:flex;gap:26pt}
.two>div{flex:1;min-width:0}
.signs{margin-top:auto;padding-top:14pt;gap:180pt}
`;

export function renderMonthReport(identity: PrintIdentity, r: FeeMonthReport, sessionName: string): FeeDocument {
  const month = monthName(r.month);
  const lines = monthReportLines(r);
  const list = (rows: Line[], [label, amount]: Line) =>
    `<table><tbody>${rows.map(([a, b]) => `<tr><td>${esc(a)}</td><td class="num">${rupees(b)}</td></tr>`).join("")}<tr class="total"><td>${esc(label)}</td><td class="num">${rupees(amount)}</td></tr></tbody></table>`;
  const sum = (f: (c: FeeMonthReport["classes"][number]) => string) => fromCents(r.classes.reduce((a, c) => a + toCents(f(c)), 0n));
  const paid = (c: { fees: string; left: string }) => fromCents(toCents(c.fees) - toCents(c.left));
  const cells = (name: string, students: number, fees: string, paidAmount: string, left: string, owed: string) =>
    `<td>${esc(name)}</td><td class="num">${students}</td>${[fees, paidAmount, left, owed].map((v) => `<td class="num">${rupees(v)}</td>`).join("")}`;
  const title = `${month} ${r.month.slice(0, 4)} fee report`;
  const waiting = r.received.waiting;
  const body = `<div class="sheet">
${schoolHeader(identity)}
<div class="doc-title">${esc(title)}</div>
<div class="facts"><div>Session: <b>${esc(sessionName)}</b></div><div><b>1 to ${dayName(r.to)} ${r.to.slice(0, 4)}</b>${r.running ? " (month not over)" : ""}</div></div>
<div class="two"><div><h4>Money received</h4>${list(lines.ways, ["Received", r.received.net])}</div><div><h4>What it was for</h4>${list(lines.paidFor, ["Received", r.received.net])}</div></div>
<h4>What parents owe</h4>${list(lines.owed, lines.owedTotal)}
<h4>Class by class</h4>
<table><thead><tr><th>Class</th><th class="num">Students</th><th class="num">${month} fees</th><th class="num">Paid</th><th class="num">Not paid</th><th class="num">Owed with older dues</th></tr></thead><tbody>${r.classes
    .map((c) => `<tr>${cells(c.className ?? "No class", c.students, c.fees, paid(c), c.left, c.owed)}</tr>`)
    .join("")}<tr class="total">${cells(
    "Whole school",
    r.classes.reduce((a, c) => a + c.students, 0),
    sum((c) => c.fees),
    sum(paid),
    sum((c) => c.left),
    sum((c) => c.owed),
  )}</tr></tbody></table>
${waiting.count ? `<p class="note">Not counted: ${rupees(waiting.amount)} in cheques and transfers still waiting to clear.</p>` : ""}
<div class="signs">${signatureBlock("Accountant")}${signatureBlock("Principal")}</div>
${footerBlock(identity)}
</div>`;
  return { html: pageShell({ title, size: A4, identity, css: CSS, body }), fileName: fileNameOf("Fee-report", r.month), ...A4 };
}

const MONEY = "#,##,##0.00;[Red]-#,##,##0.00";

/** Real numbers and dates, so a school can add and sort them in Excel. */
export async function monthReportExcel(schoolName: string, r: FeeMonthReport): Promise<{ fileName: string; base64: string }> {
  const wb = new ExcelJS.Workbook();
  const month = monthName(r.month);
  const lines = monthReportLines(r);
  const num = (amount: string) => Number(amount);
  const date = (iso: string) => new Date(`${iso}T00:00:00Z`);

  const page = (name: string, widths: number[]) => {
    const ws = wb.addWorksheet(name);
    ws.columns = widths.map((width) => ({ width }));
    return ws;
  };
  const row = (ws: ExcelJS.Worksheet, values: (string | number | Date | null)[], opts: { bold?: boolean; money?: number[]; date?: number } = {}) => {
    const added = ws.addRow(values);
    if (opts.bold) added.font = { bold: true };
    for (const col of opts.money ?? []) added.getCell(col).numFmt = MONEY;
    if (opts.date) added.getCell(opts.date).numFmt = "dd-mmm-yyyy";
  };

  const main = page("Report", [38, 18]);
  row(main, [schoolName], { bold: true });
  row(main, [`${month} ${r.month.slice(0, 4)} fee report, 1 to ${dayName(r.to)}${r.running ? " (month not over)" : ""}`]);
  const block = (title: string, rows: Line[], [label, amount]: Line) => {
    main.addRow([]);
    row(main, [title], { bold: true });
    for (const [a, b] of rows) row(main, [a, num(b)], { money: [2] });
    row(main, [label, num(amount)], { bold: true, money: [2] });
  };
  block("Money received", lines.ways, ["Received", r.received.net]);
  block("What it was for: which month", lines.paidFor, ["Received", r.received.net]);
  block("What it was for: which fee", lines.heads, ["Received", r.received.net]);
  block("What parents owe", lines.owed, lines.owedTotal);
  if (r.received.waiting.count) {
    main.addRow([]);
    row(main, ["Not counted: still waiting to clear", num(r.received.waiting.amount)], { money: [2] });
  }

  const modes = r.received.ways.map((w) => w.mode);
  const cols = modes.map((_, i) => i + 3);
  const days = page("Day by day", [14, 10, ...modes.map(() => 15), 15]);
  row(days, ["Date", "Receipts", ...modes.map(modeLabel), "Total"], { bold: true });
  for (const d of r.days) {
    const of = (mode: string) => d.ways.find((w) => w.mode === mode)?.amount ?? "0";
    row(days, [date(d.date), d.receipts, ...modes.map((m) => num(of(m))), num(fromCents(modes.reduce((a, m) => a + toCents(of(m)), 0n)))], {
      money: [...cols, modes.length + 3],
      date: 1,
    });
  }

  const classes = page("Class by class", [18, 11, 16, 16, 16, 13, 22]);
  row(classes, ["Class", "Students", `${month} fees`, "Paid", "Not paid", "Still to pay", "Owed with older dues"], { bold: true });
  for (const c of r.classes) {
    row(classes, [c.className ?? "No class", c.students, num(c.fees), num(fromCents(toCents(c.fees) - toCents(c.left))), num(c.left), c.unpaid, num(c.owed)], {
      money: [3, 4, 5, 7],
    });
  }

  const changes = page("Refunds and corrections", [14, 20, 26, 14, 18, 14, 34, 22, 16]);
  row(changes, ["Date", "What", "Student", "Class", "Receipt", "Amount", "Reason", "By", "Taken off total"], { bold: true });
  for (const c of r.corrections) {
    row(
      changes,
      [
        date(c.date),
        KIND_LABEL[c.kind],
        c.studentName,
        [c.className, c.sectionName].filter(Boolean).join(" "),
        c.receiptNumber,
        num(c.amount),
        c.reason ?? "",
        c.by ?? "",
        c.counted ? "Yes" : "No",
      ],
      { money: [6], date: 1 },
    );
  }

  const who = page("Who took the money", [28, 11, 16, 16]);
  row(who, ["Name", "Receipts", "Cash", "Other ways"], { bold: true });
  for (const w of r.who) row(who, [w.name ?? "Not known", w.receipts, num(w.cash), num(w.other)], { money: [3, 4] });

  const buf = await wb.xlsx.writeBuffer();
  return {
    fileName: `Fee report ${month} ${r.month.slice(0, 4)}.xlsx`,
    base64: Buffer.from(buf as ArrayBuffer).toString("base64"),
  };
}

