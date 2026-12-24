"use client";

import type { inferRouterOutputs } from "@trpc/server";
import { toast } from "sonner";

import type { AppRouter } from "@repo/trpc";

import { useActiveContext } from "@/features/session/active-context";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/format";
import { trpc } from "@/lib/trpc/client";

import { canBillIn } from "../corrections/logic";
import { fromPaise } from "@/lib/money";
import { monthShort, paise, shortDate } from "../format";

type Outputs = inferRouterOutputs<AppRouter>;
export type Summary = Outputs["fees"]["dashboard"]["student"];
export type Due = Summary["dues"][number];
export type PreviousDue = Summary["previousDues"][number];
export type Payment = Summary["payments"][number];
export type Concession = Summary["concessions"][number];
export type Guardian = Outputs["guardian"]["list"][number];
export type Service = Outputs["fees"]["subscription"]["list"][number];

const MINUTE = 60 * 1000;

/** The month a due is FOR, the way the server counts it (fees-dashboard feeMonthOf). */
export function feeMonthOf(due: Pick<Due, "periodYear" | "periodMonth" | "periodKey" | "dueDate">): string {
  if (due.periodYear !== null && due.periodMonth !== null) {
    return `${due.periodYear}-${String(due.periodMonth).padStart(2, "0")}`;
  }
  const match = /^[qh]:(\d{4}-\d{2})$/.exec(due.periodKey);
  return match?.[1] ?? due.dueDate.slice(0, 7);
}

export function isOpen(due: Pick<Due, "paymentStatus">): boolean {
  return due.paymentStatus === "unpaid" || due.paymentStatus === "partial";
}

/** Left to pay on a due: net less paid while it is open, else nothing. */
export function leftOn(due: Due): bigint {
  return isOpen(due) ? paise(due.netAmount) - paise(due.paidAmount) : 0n;
}

/** What a due is called on the page: its fee, plus the month only when it's not a monthly fee. */
export function dueName(due: Due): string {
  if (due.periodKey.startsWith("one:")) return due.description?.trim() || due.feeHeadName;
  return due.feeHeadName;
}

export type YearBox = {
  key: string;
  label: string;
  amount: bigint;
  state: "paid" | "overdue" | "due" | "later" | "none";
  paidPct: number;
  note: string;
  /** Nothing billed in this month yet; the amount is what the plan will bill. */
  planned: boolean;
  isNow: boolean;
  isOld: boolean;
};

export type LedgerRow = {
  date: string;
  what: string;
  ref: string;
  charged: bigint;
  received: bigint;
  balance: bigint;
  undone: boolean;
  /** What a due cost before its price was corrected, oldest first. */
  oldPrices?: Due["priceHistory"];
};

export function useStudentFees(studentId: string) {
  const { scopeArgs, activeSession, has } = useActiveContext();
  const yearId = activeSession?.id ?? "";

  const can = {
    read: has("fee_report:read"),
    collect: has("fee_payment:create"),
    concession: has("fee_waiver:create"),
    waive: has("fee_waiver:approve"),
    manage: has("student_fee_assignment:update"),
    movePlan: has("student_fee_assignment:update") && canBillIn(activeSession),
    assign: has("student_fee_assignment:create"),
    approve: has("fee_payment:approve"),
    refund: has("fee_refund:create"),
    services: has("fee_structure:read"),
    heads: has("fee_head:read"),
    profile: has("student:read"),
  };

  const summary = trpc.fees.dashboard.student.useQuery(
    { ...scopeArgs(), academicYearId: yearId, studentId },
    { enabled: can.read && Boolean(yearId && studentId), staleTime: MINUTE, retry: false },
  );
  const guardians = trpc.guardian.list.useQuery(
    { ...scopeArgs(), id: studentId },
    { enabled: can.profile && Boolean(studentId), staleTime: 5 * MINUTE, retry: false },
  );
  const services = trpc.fees.subscription.list.useQuery(
    { ...scopeArgs(), academicYearId: yearId, includeHistory: false, studentId },
    { enabled: can.services && Boolean(yearId && studentId), staleTime: MINUTE, retry: false },
  );
  const heads = trpc.fees.head.list.useQuery(scopeArgs(), {
    enabled: can.heads,
    staleTime: 5 * MINUTE,
  });

  return { can, yearId, sessionName: activeSession?.name ?? "", summary, guardians, services, heads };
}

/** The year strip: last session's dues, then each month of the session. */
export function yearBoxes(data: Summary, today = todayIso()): YearBox[] {
  const boxes: YearBox[] = [];
  if (data.previousDues.length > 0) {
    const amount = data.previousDues.reduce((acc, row) => acc + paise(row.amount), 0n);
    const paid = data.previousDues.reduce((acc, row) => acc + paise(row.paidAmount), 0n);
    const left = paise(data.totals.previousDues);
    boxes.push({
      key: "old",
      label: "Old",
      amount,
      state: left > 0n ? "overdue" : "paid",
      paidPct: amount > 0n ? Number((paid * 100n) / amount) : 100,
      note: "",
      planned: false,
      isNow: false,
      isOld: true,
    });
  }
  const now = today.slice(0, 7);
  for (const month of data.months) {
    // A month the plan charges but hasn't billed yet still shows its fee.
    const net = paise(month.net) + paise(month.planned);
    const paid = paise(month.paid);
    const firstOpen = data.dues
      .filter((due) => isOpen(due) && feeMonthOf(due) === month.month)
      .map((due) => due.dueDate)
      .sort()[0];
    const state: YearBox["state"] =
      month.state === "none"
        ? "none"
        : month.state === "paid"
          ? "paid"
          : month.state === "overdue"
            ? "overdue"
            : month.state === "due"
              ? "due"
              : "later";
    boxes.push({
      key: month.month,
      label: monthShort(month.month),
      amount: net,
      state,
      paidPct: net > 0n ? Number((paid * 100n) / net) : 0,
      note: firstOpen ? shortDate(firstOpen) : "",
      planned: month.state === "planned",
      isNow: month.month === now,
      isOld: false,
    });
  }
  return boxes;
}

/** What the school let the family off on a due: all of it, or the rest of a part-paid one. */
export function waivedOn(due: Pick<Due, "paymentStatus" | "netAmount" | "paidAmount" | "forgivenAmount">): string {
  const whole = due.paymentStatus === "waived" ? paise(due.netAmount) - paise(due.paidAmount) : 0n;
  return fromPaise(whole + paise(due.forgivenAmount));
}

/** "paid up to September": the last month in an unbroken paid run from the start. */
export function paidUpTo(data: Summary): { upTo: string | null; paid: number; billed: number } {
  let upTo: string | null = null;
  let broken = false;
  let paid = 0;
  let billed = 0;
  for (const month of data.months) {
    if (month.state === "none" || month.state === "planned") continue;
    billed += 1;
    if (month.state === "paid") {
      paid += 1;
      if (!broken) upTo = month.month;
    } else broken = true;
  }
  return { upTo, paid, billed };
}

/**
 * The student's account, line by line: what was charged (after concessions)
 * against what came in, with the balance after each. A payment that was undone
 * (bounced, reversed, cancelled) is listed and not counted.
 */
export function ledgerRows(data: Summary, words: {
  carried: string;
  late: string;
  payment: (mode: string) => string;
  undone: (what: string) => string;
  refund: string;
  lateBack: string;
  notOwed: string;
  discount: string;
  waived: (what: string) => string;
  away: (what: string) => string;
  mode: (m: string) => string;
}): LedgerRow[] {
  type Line = Omit<LedgerRow, "balance"> & { order: number };
  const lines: Line[] = [];
  for (const row of data.previousDues) {
    lines.push({
      date: String(row.createdAt).slice(0, 10),
      what: row.description?.trim() || words.carried,
      ref: "",
      charged: paise(row.amount),
      received: 0n,
      undone: false,
      order: 0,
    });
  }
  for (const due of data.dues) {
    const name = dueName(due);
    const label = due.periodMonth ? `${name} · ${monthShort(feeMonthOf(due))}` : name;
    // The net already has a counter discount off; that has its own line, with its receipt.
    const charged = paise(due.netAmount) + paise(due.discountAmount);
    lines.push({ date: due.dueDate, what: label, ref: "", charged, received: 0n, undone: false, order: 1, oldPrices: due.priceHistory });
    const waived = paise(waivedOn(due));
    if (waived > 0n) lines.push({ date: due.dueDate, what: words.waived(label), ref: "", charged: -waived, received: 0n, undone: false, order: 3 });
    const away = paise(due.awayWrittenOff);
    if (away > 0n) lines.push({ date: due.dueDate, what: words.away(label), ref: "", charged: -away, received: 0n, undone: false, order: 3 });
  }
  for (const pay of data.payments) {
    const undone = pay.paymentStatus === "bounced" || pay.paymentStatus === "reversed" || pay.paymentStatus === "cancelled";
    const what = words.payment(words.mode(pay.paymentMode));
    lines.push({
      date: pay.paymentDate,
      what: undone ? words.undone(what) : what,
      ref: pay.receiptNumber,
      charged: 0n,
      received: paise(pay.totalAmount ?? pay.amount),
      undone,
      order: 4,
    });
    // The late fee is charged with the payment that pays it.
    const late = paise(pay.lateFeeAmount);
    if (late > 0n) {
      lines.push({ date: pay.paymentDate, what: words.late, ref: pay.receiptNumber, charged: late, received: 0n, undone, order: 3 });
    }
    const discount = paise(pay.discountAmount);
    if (discount > 0n && !undone) {
      lines.push({ date: pay.paymentDate, what: words.discount, ref: pay.receiptNumber, charged: -discount, received: 0n, undone: false, order: 4 });
    }
    const refunded = paise(pay.refundedAmount);
    if (refunded > 0n) {
      // An undone payment isn't counted, so neither is what went back out of it.
      const line = { date: pay.paymentDate, ref: pay.receiptNumber, received: 0n, undone };
      lines.push({ ...line, what: words.refund, charged: refunded, order: 5 });
      // A refund takes the fees first; whatever goes beyond them is late fee,
      // which is then not owed until it's charged again.
      const moneyBack = paise(pay.moneyBackAmount);
      const lateBack = refunded - moneyBack - paise(pay.amount);
      if (lateBack > 0n) lines.push({ ...line, what: words.lateBack, charged: -lateBack, order: 6 });
      if (moneyBack > 0n) lines.push({ ...line, what: words.notOwed, charged: -moneyBack, order: 6 });
    }
  }
  lines.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  let balance = 0n;
  return lines.map(({ order: _order, ...line }) => {
    if (!line.undone) balance += line.charged - line.received;
    return { ...line, balance };
  });
}

/** Every write on the page. Each refreshes the reads that change with money. */
export function useStudentFeeWrites() {
  const { scopeArgs } = useActiveContext();
  const utils = trpc.useUtils();

  // Starts the reloads without waiting for them, so a dialog can close at once;
  // the screens update as the data lands.
  const refresh = async () => {
    void Promise.all([
      utils.fees.dashboard.student.invalidate(),
      utils.fees.dashboard.overview.invalidate(),
      utils.fees.dashboard.desk.invalidate(),
      utils.fees.dashboard.receipts.invalidate(),
      utils.fees.dashboard.ledger.invalidate(),
      utils.fees.dashboard.list.invalidate(),
      utils.fees.payment.list.invalidate(),
      utils.fees.payment.detail.invalidate(),
      utils.fees.ledger.list.invalidate(),
      utils.fees.installment.dues.invalidate(),
      utils.fees.assignment.byStudent.invalidate(),
      utils.fees.subscription.list.invalidate(),
      utils.fees.matrix.list.invalidate(),
      utils.fees.correct.oldPrices.invalidate(),
    ]);
  };
  const opts = { onError: (error: unknown) => toast.error(errorMessage(error)) };
  return {
    scope: scopeArgs,
    refresh,
    waive: trpc.fees.installment.waive.useMutation(opts),
    undoWaive: trpc.fees.installment.undoWaive.useMutation(opts),
    cancelDue: trpc.fees.installment.cancel.useMutation(opts),
    restore: trpc.fees.installment.restore.useMutation(opts),
    addOneOff: trpc.fees.installment.addOneOff.useMutation(opts),
    clear: trpc.fees.payment.clear.useMutation(opts),
    bounce: trpc.fees.payment.bounce.useMutation(opts),
    reverse: trpc.fees.payment.reverse.useMutation(opts),
    cancelPayment: trpc.fees.payment.cancel.useMutation(opts),
    refund: trpc.fees.payment.refund.useMutation(opts),
    addConcession: trpc.fees.assignment.addConcession.useMutation(opts),
    voidConcession: trpc.fees.assignment.voidConcession.useMutation(opts),
    setStatus: trpc.fees.assignment.setStatus.useMutation(opts),
    setNewStudent: trpc.fees.assignment.setNewStudent.useMutation(opts),
    assign: trpc.fees.assignment.assign.useMutation(opts),
  };
}
