import type { FeeMonthReport } from "@repo/contracts";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { toCents } from "../fees-maths";
import type { PrintIdentity } from "./html";
import { monthReportExcel, monthReportLines, renderMonthReport } from "./month-report";

const identity: PrintIdentity = {
  schoolName: "Demo School",
  addressLine: "",
  contactLine: "",
  affiliationLine: "",
  headerLines: [],
  subLines: [],
  footerLines: [],
  signatureLabel: "",
  titles: {},
  showAmountInWords: true,
  logoDataUri: null,
};

/** ₹12,000 taken, ₹1,500 given back. */
const report: FeeMonthReport = {
  month: "2026-11",
  from: "2026-11-01",
  to: "2026-11-30",
  running: false,
  months: [{ month: "2026-11", received: "10500.00" }],
  received: {
    net: "10500.00",
    back: "1500.00",
    ways: [
      { mode: "cash", amount: "8000.00" },
      { mode: "upi", amount: "4000.00" },
    ],
    waiting: { count: 1, amount: "700.00" },
    before: null,
  },
  days: [
    { date: "2026-11-02", receipts: 3, ways: [{ mode: "cash", amount: "8000.00" }] },
    { date: "2026-11-09", receipts: 1, ways: [{ mode: "upi", amount: "4000.00" }] },
  ],
  paidFor: {
    thisMonth: "7000.00",
    older: "3000.00",
    lastSession: "500.00",
    ahead: "1400.00",
    lateFees: "100.00",
    heads: [
      { name: "Tuition", amount: "11000.00" },
      { name: "Bus", amount: "400.00" },
    ],
  },
  fees: { billed: "9000.00", discounts: "1000.00", left: "1500.00", students: 9, unpaid: 2 },
  owed: { open: "6000.00", again: "0.00", paid: "9500.00", paidBefore: "500.00", close: "5500.00" },
  classes: [{ classId: null, className: "Class <1>", fees: "9000.00", left: "1500.00", students: 9, unpaid: 2, owed: "5500.00" }],
  corrections: [
    {
      kind: "refund",
      counted: true,
      paymentId: "00000000-0000-4000-8000-000000000000",
      receiptNumber: "R-1",
      studentName: "=1+1",
      className: "Class 1",
      sectionName: "A",
      amount: "1500.00",
      reason: null,
      by: null,
      date: "2026-11-20",
    },
  ],
  letOff: { lateFees: "0.00", fees: "0.00", discounts: "0.00" },
  who: [{ name: "Meena", receipts: 4, cash: "8000.00", other: "4000.00" }],
};
const adds = (lines: [string, string][]) => lines.reduce((sum, [, amount]) => sum + toCents(amount), 0n);

describe("the monthly fee report on paper", () => {
  it("every list adds up to the total under it", () => {
    const lines = monthReportLines(report);
    for (const list of [lines.ways, lines.paidFor, lines.heads]) expect(adds(list)).toBe(toCents(report.received.net));
    expect(adds(lines.owed)).toBe(toCents(report.owed.close));
  });

  it("says money was given back when more went out than came in", () => {
    const lines = monthReportLines({ ...report, owed: { ...report.owed, paid: "200.00", close: "14800.00" } });
    expect(lines.owed.at(-1)).toEqual(["Given back in November", "300.00"]);
    expect(adds(lines.owed)).toBe(toCents("14800.00"));
  });

  it("prints names safely, the waiting money, and both sign lines", () => {
    const { html, fileName } = renderMonthReport(identity, report, "2026-27");
    expect(fileName).toBe("Fee-report-2026-11.pdf");
    expect(html).toContain("Class &lt;1&gt;");
    expect(html).toContain("₹700.00");
    expect(html).toContain("Principal");
    expect(html).not.toContain("month not over");
  });

  it("the Excel file holds real numbers and dates, and a name can't run as a formula", async () => {
    const file = await monthReportExcel("Demo School", report);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(file.base64, "base64") as unknown as ArrayBuffer);
    const days = wb.getWorksheet("Day by day")!;
    expect(days.getCell("A2").value).toEqual(new Date("2026-11-02T00:00:00.000Z"));
    expect(days.getCell("E2").value).toBe(8000);
    expect(wb.getWorksheet("Refunds and corrections")!.getCell("C2").value).toBe("=1+1");
    expect(wb.getWorksheet("Refunds and corrections")!.getCell("C2").type).toBe(ExcelJS.ValueType.String);
  });
});
