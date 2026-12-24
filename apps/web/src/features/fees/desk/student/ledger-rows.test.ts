import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trpc/client", () => ({ trpc: {} }));
vi.mock("@/features/session/active-context", () => ({ useActiveContext: () => ({}) }));

import { ledgerRows, type Summary } from "./use-student-fees";

/**
 * The Ledger tab has to end on what the student owes, whatever happened to the
 * money. The 2026-12-24 browser walk found it ₹100 out after a counter discount
 * (taken off twice) and after a refund that gave a late fee back.
 */
const words = {
  carried: "Old", late: "Late", payment: (m: string) => `Pay ${m}`, undone: (w: string) => `${w} (undone)`, refund: "Refund",
  lateBack: "Late back", notOwed: "Not owed", discount: "Discount", waived: (w: string) => `Waived ${w}`, away: (w: string) => `Away ${w}`, mode: (m: string) => m,
};
const due = (net: number, over: Record<string, unknown> = {}) => ({
  feeHeadName: "Tuition", description: null, periodKey: "2026-04", periodYear: 2026, periodMonth: 4, dueDate: "2026-04-01",
  amount: "1000.00", netAmount: net.toFixed(2), discountAmount: "0.00", forgivenAmount: "0.00", awayWrittenOff: "0.00", paidAmount: "0.00", paymentStatus: "unpaid", ...over,
});
const pay = (amount: number, over: Record<string, unknown> = {}) => ({
  receiptNumber: "R1", paymentDate: "2026-04-20", paymentMode: "cash", paymentStatus: "cleared", amount: amount.toFixed(2),
  totalAmount: amount.toFixed(2), lateFeeAmount: "0.00", discountAmount: "0.00", refundedAmount: "0.00", moneyBackAmount: "0.00", ...over,
});
const end = (dues: unknown[], payments: unknown[]) =>
  ledgerRows({ previousDues: [], dues, payments } as unknown as Summary, words).at(-1)?.balance;

describe("the student's Ledger tab ends on what is owed", () => {
  it("a counter discount comes off once", () => {
    expect(end([due(900, { discountAmount: "100.00", paidAmount: "900.00", paymentStatus: "paid" })], [pay(900, { discountAmount: "100.00" })])).toBe(0n);
  });
  it("a full refund gives the late fee back too", () => {
    expect(end([due(1000)], [pay(1000, { totalAmount: "1050.00", lateFeeAmount: "50.00", refundedAmount: "1050.00" })])).toBe(100000n);
  });
  it("a part refund reopens just that much", () => {
    expect(end([due(1000, { paidAmount: "700.00", paymentStatus: "partial" })], [pay(1000, { totalAmount: "1050.00", lateFeeAmount: "50.00", refundedAmount: "300.00" })])).toBe(30000n);
  });
  it("a part refund and then a reversal owes the due once", () => {
    expect(end([due(1000)], [pay(1000, { refundedAmount: "300.00", paymentStatus: "reversed" })])).toBe(100000n);
  });
  it("money given back without owing it again leaves nothing owed", () => {
    expect(end([due(1000, { paidAmount: "1000.00", paymentStatus: "paid" })], [pay(1000, { refundedAmount: "400.00", moneyBackAmount: "400.00" })])).toBe(0n);
  });
  it("a waived due owes nothing", () => {
    expect(end([due(1000, { paidAmount: "300.00", paymentStatus: "waived" })], [pay(300)])).toBe(0n);
  });
  it("the rest of a part-paid due let off, or not owed for time away, owes nothing", () => {
    const settled = { discountAmount: "300.00", paidAmount: "700.00", paymentStatus: "paid" };
    expect(end([due(700, { ...settled, forgivenAmount: "300.00" })], [pay(700)])).toBe(0n);
    expect(end([due(700, { ...settled, awayWrittenOff: "300.00" })], [pay(700)])).toBe(0n);
  });
});
