import { parseMoney, toMoneyString } from "../../../lib/money";
import type { FeeDue, FeePayment, FeePaymentDetail, FeeSummary } from "../../lib/fees";

/**
 * Dev-only: the sample families of the design mockup (`student-fees-v5.html`),
 * worked out the way the server works its figures out, so the preview and the
 * tests stand on the same data.
 */

export const FEE_CASES = [
  "due", "clear", "late", "many", "part", "old", "wait", "back", "full", "kids", "unset", "settle",
  // Beyond the mockup: things real schools do.
  "big", "partlate", "quarter", "yearly", "planned", "refund", "waitpart", "free",
] as const;
export type FeeCase = (typeof FEE_CASES)[number];

type Setup = {
  today: string;
  /** Months fully paid, from April. */
  paid: number;
  part?: string;
  lateFee?: string;
  /** What the office would add today. */
  lateFeeNow?: string;
  previous?: string;
  cheque?: "pending" | "bounced";
  /** Months the school has made bills for; the rest is only planned. */
  billed?: number;
  odd?: boolean;
  none?: "unset" | "settle";
};

const SETUP: Record<FeeCase, Setup> = {
  due: { today: "2027-01-07", paid: 9 },
  clear: { today: "2026-12-17", paid: 9 },
  late: { today: "2026-12-17", paid: 8 },
  many: { today: "2027-01-07", paid: 7, lateFeeNow: "100.00" },
  part: { today: "2027-01-07", paid: 9, part: "1000.00" },
  old: { today: "2027-01-07", paid: 9, previous: "2400.00" },
  wait: { today: "2027-01-08", paid: 10, cheque: "pending" },
  back: { today: "2027-01-09", paid: 9, cheque: "bounced" },
  full: { today: "2027-03-12", paid: 12 },
  kids: { today: "2027-01-07", paid: 9 },
  unset: { today: "2027-01-07", paid: 0, none: "unset" },
  settle: { today: "2027-01-07", paid: 3, none: "settle" },
  big: { today: "2027-01-17", paid: 7, previous: "112450.50" },
  partlate: { today: "2027-01-17", paid: 9, part: "1000.00", lateFee: "50.00" },
  quarter: { today: "2027-01-07", paid: 9 },
  yearly: { today: "2026-05-07", paid: 0 },
  planned: { today: "2026-12-17", paid: 8, billed: 9 },
  refund: { today: "2027-01-07", paid: 9, odd: true },
  waitpart: { today: "2027-01-07", paid: 9, cheque: "pending" },
  free: { today: "2027-01-07", paid: 0 },
};

type Head = { name: string; amount: string; off?: string; key?: (month: string) => string; description?: string };

const PAID_DAY = [8, 6, 9, 7, 5, 8, 6, 7, 8, 7, 9, 8];
const MODE = ["upi", "cash", "upi", "upi", "cash", "cheque", "upi", "cash", "upi", "upi", "upi", "upi"];
const MONTHS = Array.from({ length: 12 }, (_, i) => (i < 9 ? `2026-${String(i + 4).padStart(2, "0")}` : `2027-0${i - 8}`));

function headsOf(kind: FeeCase, i: number): Head[] {
  if (kind === "yearly") return i === 1 ? [{ name: "Yearly fee", amount: "24000.00", off: "2400.00", key: () => "once" }] : [];
  if (kind === "quarter") {
    if (i % 3) return [];
    return [
      { name: "Tuition", amount: "4500.00", off: "450.00", key: (m) => `q:${m}` },
      { name: "Bus", amount: "1500.00", key: (m) => `q:${m}` },
    ];
  }
  if (kind === "free") return [{ name: "Tuition", amount: "1500.00", off: "1500.00" }];
  if (kind === "big") {
    return [
      { name: "Senior Secondary Tuition and Coaching Fee", amount: "98500.00", off: "12250.50" },
      { name: "Hostel and Mess", amount: "26000.00" },
      { name: "Air-conditioned Transport", amount: "8500.00" },
      ...(i === 9 ? [{ name: "Activity Fee", amount: "15000.00", key: () => "one:trip", description: "Educational tour to Darjeeling and Kalimpong" }] : []),
    ];
  }
  return [
    { name: "Tuition", amount: "1500.00", off: "150.00" },
    { name: "Bus", amount: "500.00" },
    ...(i === 0 ? [{ name: "Yearly fee", amount: "3000.00", key: () => "once" }] : i === 5 ? [{ name: "Exam fee", amount: "300.00", key: () => "term:1" }] : []),
  ];
}

const cents = (value: string | undefined) => parseMoney(value ?? "0") ?? 0n;
const sum = <T,>(list: readonly T[], pick: (item: T) => bigint) => list.reduce((total, item) => total + pick(item), 0n);
const min = (a: bigint, b: bigint) => (a < b ? a : b);

export type FeeSample = { data: FeeSummary; today: string };

export function feeSample(kind: FeeCase): FeeSample {
  const setup = SETUP[kind];
  const { today } = setup;
  const billed = setup.billed ?? 12;

  const dues: FeeDue[] = MONTHS.slice(0, billed).flatMap((month, i) => {
    let part = i === setup.paid ? cents(setup.part) : 0n;
    return headsOf(kind, i).map((head): FeeDue => {
      const net = cents(head.amount) - cents(head.off);
      const paid = i < setup.paid ? net : min(part, net);
      if (i >= setup.paid) part -= paid;
      const late = i === setup.paid && head.name === "Tuition" ? cents(setup.lateFee) : 0n;
      return {
        id: `${month}-${head.name}`,
        feeHeadName: head.name,
        description: head.description ?? null,
        periodKey: head.key?.(month) ?? month,
        dueDate: `${month}-10`,
        amount: head.amount,
        concessionAmount: head.off ?? "0.00",
        discountAmount: "0.00",
        lateFeeAmount: toMoneyString(late),
        netAmount: toMoneyString(net),
        paidAmount: toMoneyString(paid),
        balance: toMoneyString(net - paid),
        status: paid === net ? "paid" : paid > 0n ? "partial" : "unpaid",
      };
    });
  });

  const details: FeePaymentDetail[] = [];
  const pay = (id: string, number: string, date: string, mode: string, status: FeePayment["status"], mine: { due: FeeDue; amount: bigint }[], more: { lateFee?: string; refunded?: string } = {}) => {
    const amount = sum(mine, (m) => m.amount);
    details.unshift({
      id,
      receiptNumber: number,
      paymentDate: date,
      paymentMode: mode,
      amount: toMoneyString(amount),
      lateFeeAmount: more.lateFee ?? "0.00",
      totalAmount: toMoneyString(amount + cents(more.lateFee)),
      status,
      refundedAmount: more.refunded ?? "0.00",
      allocations: mine.map((m) => ({
        feeHeadName: m.due.feeHeadName,
        description: m.due.description,
        periodKey: m.due.periodKey,
        dueDate: m.due.dueDate,
        amount: toMoneyString(m.amount),
        lateFeeAmount: "0.00",
      })),
      previousDues: [],
    });
  };
  const duesOf = (i: number) => dues.filter((d) => d.dueDate.startsWith(MONTHS[i]!));
  const whole = (i: number) => duesOf(i).map((due) => ({ due, amount: cents(due.netAmount) }));
  for (let i = 0; i < Math.min(setup.paid, billed); i += 1) {
    if (duesOf(i).length === 0) continue;
    const waiting = i === 9 && setup.cheque === "pending";
    pay(`pay-${i}`, waiting ? "254" : String(118 + i * 13), waiting ? "2027-01-07" : `${MONTHS[i]}-${String(PAID_DAY[i]).padStart(2, "0")}`, waiting ? "cheque" : MODE[i]!, waiting ? "pending" : "cleared", whole(i));
  }
  if (kind === "waitpart") {
    // The bus money is a cheque on its way; tuition is still to pay.
    const bus = duesOf(9).find((d) => d.feeHeadName === "Bus")!;
    Object.assign(bus, { paidAmount: bus.netAmount, balance: "0.00", status: "paid" });
    pay("pay-cheque", "254", "2027-01-06", "cheque", "pending", [{ due: bus, amount: cents(bus.netAmount) }]);
  }
  if (setup.cheque === "bounced") pay("pay-cheque", "254", "2027-01-07", "cheque", "bounced", whole(9));
  if (setup.part) {
    pay("pay-part", "241", "2027-01-05", "cash", "cleared", duesOf(9).filter((d) => cents(d.paidAmount) > 0n).map((due) => ({ due, amount: cents(due.paidAmount) })), { lateFee: setup.lateFee });
  }
  if (setup.odd) {
    details[0] = { ...details[0]!, refundedAmount: "250.00" };
    pay("pay-reversed", "236", "2026-12-09", "upi", "reversed", whole(8));
    pay("pay-cancelled", "237", "2026-12-10", "card", "cancelled", whole(8));
    pay("pay-refunded", "238", "2026-12-11", "neft_rtgs", "cleared", whole(8), { refunded: "1850.00" });
  }

  const anchor = today.slice(0, 7);
  const planned = MONTHS.slice(billed).map((month, k) => ({ month, amount: sum(headsOf(kind, billed + k), (h) => cents(h.amount) - cents(h.off)) }));
  const later = sum(dues.filter((d) => d.dueDate.slice(0, 7) > anchor), (d) => cents(d.balance)) + sum(planned, (p) => p.amount);
  const thisMonth = sum(dues.filter((d) => d.dueDate.startsWith(anchor)), (d) => cents(d.balance));
  const overdue = sum(dues.filter((d) => d.dueDate.slice(0, 7) < anchor), (d) => cents(d.balance));
  const none = "0.00";
  const empty = setup.none !== undefined;
  const payments: FeePayment[] = details;

  const data: FeeSummary = {
    student: { id: "sample", name: "Aditi Sharma", className: "Class 7", sectionName: "B", rollNumber: "12" },
    academicYear: { id: "year", name: "2026-27", isCurrent: true },
    feeAssigned: setup.none !== "unset",
    settling: setup.none === "settle",
    totals: empty
      ? { dueNow: none, lateFeeNow: none, thisMonth: none, overdue: none, previousDues: none, later: none, paid: none, concession: none, discount: none }
      : {
          dueNow: toMoneyString(thisMonth + overdue + cents(setup.previous)),
          lateFeeNow: setup.lateFeeNow ?? none,
          thisMonth: toMoneyString(thisMonth),
          overdue: toMoneyString(overdue),
          previousDues: setup.previous ?? none,
          later: toMoneyString(later),
          paid: toMoneyString(sum(dues, (d) => cents(d.paidAmount))),
          concession: toMoneyString(sum(dues, (d) => cents(d.concessionAmount))),
          discount: none,
        },
    months: empty
      ? []
      : MONTHS.map((month) => {
          const mine = dues.filter((d) => d.dueDate.startsWith(month));
          const extra = planned.find((p) => p.month === month)?.amount ?? 0n;
          const net = sum(mine, (d) => cents(d.netAmount)) + extra;
          const paid = sum(mine, (d) => cents(d.paidAmount));
          const state = mine.length === 0 && extra === 0n ? "none" : net === paid ? "paid" : month < anchor ? "overdue" : month === anchor ? "due" : "upcoming";
          return { month, label: "", net: toMoneyString(net), paid: toMoneyString(paid), balance: toMoneyString(net - paid), state };
        }),
    dues: empty ? [] : dues,
    previousDues: setup.previous ? [{ id: "previous", label: "Carried forward from 2025-26", amount: setup.previous, paidAmount: none, balance: setup.previous, status: "unpaid" }] : [],
    concessions: kind === "unset" || empty ? [] : [{ concessionType: "sibling_discount", amount: "1800.00" }],
    payments: setup.none === "unset" ? [] : payments,
  };
  return { data, today };
}
