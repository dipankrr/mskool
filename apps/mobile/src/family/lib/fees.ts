import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@repo/trpc";

import { parseMoney, toMoneyString } from "../../lib/money";

type Out = inferRouterOutputs<AppRouter>["portalFees"];
export type FeeSummary = Out["summary"];
export type FeeDue = FeeSummary["dues"][number];
export type FeePayment = FeeSummary["payments"][number];
export type FeePaymentDetail = FeePayment;

/**
 * Pure rules for the family Fees screen. Money stays in wire strings
 * ("1250.00") and is added in paise, never floats.
 *
 * What the server means by its figures (read from the fee services):
 * - `totals.dueNow` is every open due dated up to the end of this month, plus
 *   dues carried from earlier sessions. `totals.lateFeeNow` is what the office
 *   would add today for the late ones. Together they are what is owed.
 * - A due's `lateFeeAmount` was ALREADY taken on a receipt, on top of
 *   `paidAmount`. It is never part of a balance.
 * - A payment waiting for the bank already lowers the dues, and counts in
 *   `totals.paid`. A returned, reversed or cancelled one opens them again.
 */

const paise = (value: string | null | undefined) => parseMoney(value) ?? 0n;
const wire = (value: bigint) => toMoneyString(value);
const sumOf = <T>(list: readonly T[], pick: (item: T) => string) => list.reduce((total, item) => total + paise(pick(item)), 0n);

export function isPositive(value: string | null | undefined): boolean {
  return paise(value) > 0n;
}

/** Adds wire amounts in paise. */
export function sumMoney(values: readonly (string | null | undefined)[]): string {
  return wire(values.reduce((total, value) => total + paise(value), 0n));
}

/** Open dues: something left to pay, not waived or cancelled. */
export function isOpen(due: Pick<FeeDue, "status" | "balance">): boolean {
  return (due.status === "unpaid" || due.status === "partial") && isPositive(due.balance);
}

type Period = { periodKey: string; dueDate: string };

/**
 * The month a due charges for, the way the server counts it: April's fee billed
 * late in December is still April's. A quarter is its first month; a one-off or
 * yearly fee has only its due date.
 */
export function feeMonth(due: Period): string {
  return /^(?:[qh]:)?(\d{4}-\d{2})$/.exec(due.periodKey)?.[1] ?? due.dueDate.slice(0, 7);
}

export type Span = 1 | 3 | 6;

/** Months a recurring due covers; null for a yearly, term or one-off one. */
function spanOf(due: Pick<Period, "periodKey">): Span | null {
  if (/^\d{4}-\d{2}$/.test(due.periodKey)) return 1;
  if (due.periodKey.startsWith("q:")) return 3;
  if (due.periodKey.startsWith("h:")) return 6;
  return null;
}

function commonSpan(dues: readonly Pick<Period, "periodKey">[]): Span | null {
  const spans = new Set(dues.map(spanOf).filter((span) => span !== null));
  return spans.size === 1 ? [...spans][0]! : null;
}

export function addMonths(month: string, by: number): string {
  const at = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}`;
}

/** A one-off charge keeps the name the school typed; anything else is its fee head. */
export function dueName(due: { feeHeadName: string; description: string | null; periodKey: string }): string {
  return due.periodKey.startsWith("one:") && due.description ? due.description : due.feeHeadName;
}

// Payments --------------------------------------------------------------

/** Payment modes the language file names; anything else reads as "other". */
const MODES = ["cash", "upi", "cheque", "neft_rtgs", "card", "dd", "online"] as const;
export type ModeKey = (typeof MODES)[number] | "other";
export function modeKey(mode: string): ModeKey {
  return (MODES as readonly string[]).includes(mode) ? (mode as ModeKey) : "other";
}

/** Cheques and drafts are "with the bank" and "returned"; other modes are not. */
export function isPaper(mode: string): boolean {
  return mode === "cheque" || mode === "dd";
}

export type PaymentLook = "paid" | "waiting" | "returned" | "reversed" | "cancelled" | "refunded" | "partRefunded";

/** What became of a payment, in one word. */
export function paymentLook(p: Pick<FeePayment, "status" | "refundedAmount" | "totalAmount">): PaymentLook {
  if (p.status === "pending") return "waiting";
  if (p.status === "bounced") return "returned";
  if (p.status === "reversed" || p.status === "cancelled") return p.status;
  if (!isPositive(p.refundedAmount)) return "paid";
  return paise(p.refundedAmount) >= paise(p.totalAmount) ? "refunded" : "partRefunded";
}

/** Money the school still holds or expects. */
export function counts(look: PaymentLook): boolean {
  return look === "paid" || look === "partRefunded" || look === "waiting";
}

export type Cover =
  | { kind: "months"; from: string; to: string; part: boolean; previous: boolean }
  | { kind: "some"; count: number; previous: boolean }
  | { kind: "named"; name: string; previous: boolean }
  | { kind: "previous" };

/** What a payment was for, as a title: "January", "April to June", "Yearly fee". */
export function coverOf(detail: FeePaymentDetail, dues: readonly FeeDue[]): Cover | null {
  const previous = detail.previousDues.length > 0;
  if (detail.allocations.length === 0) return previous ? { kind: "previous" } : null;
  const recurring = detail.allocations.filter((a) => spanOf(a) !== null);
  if (recurring.length === 0) {
    const names = [...new Set(detail.allocations.map(dueName))];
    return names.length === 1 ? { kind: "named", name: names[0]!, previous } : { kind: "some", count: names.length, previous };
  }
  const span = commonSpan(recurring) ?? 1;
  const months = [...new Set(detail.allocations.map(feeMonth))].sort();
  const unbroken = months.every((month, i) => i === 0 || month === addMonths(months[i - 1]!, span));
  if (!unbroken) return { kind: "some", count: months.length, previous };
  const only = months[0]!;
  const net = sumOf(dues.filter((d) => feeMonth(d) === only && d.status !== "waived" && d.status !== "cancelled"), (d) => d.netAmount);
  const given = sumOf(detail.allocations, (a) => a.amount);
  return { kind: "months", from: only, to: addMonths(months.at(-1)!, span - 1), part: months.length === 1 && given < net, previous };
}

// Lines of a bill -------------------------------------------------------

/** One line of a bill or receipt. Amounts are signed, so the lines add up to the total. */
export type Line = {
  key: string;
  kind: "head" | "concession" | "discount" | "lateFee" | "paid" | "previous" | "notBilled" | "other";
  /** What the school calls it; the other kinds have their own words. */
  name: string | null;
  /** Set when lines of several months stand together. */
  month: string | null;
  amount: string;
};

const line = (kind: Line["kind"], amount: bigint, more: Partial<Line> = {}): Line => ({ key: kind, name: null, month: null, ...more, kind, amount: wire(amount) });

/** Lines plus whatever is missing to reach `total`: never a sum that is wrong. */
function closed(lines: Line[], total: bigint, kind: Line["kind"] = "other"): Line[] {
  const rest = total - sumOf(lines, (l) => l.amount);
  return rest === 0n ? lines : [...lines, line(kind, rest)];
}

/** A set of dues as their heads, what came off, and what was paid. Ends at what is left. */
export function headLines(dues: readonly FeeDue[], { withPaid }: { withPaid: boolean }): Line[] {
  const lines = dues.map((d) => line("head", paise(d.amount), { key: d.id, name: dueName(d) }));
  const concession = sumOf(dues, (d) => d.concessionAmount);
  const discount = sumOf(dues, (d) => d.discountAmount);
  // Taken with the money already paid; with nothing paid there was none.
  const late = sumOf(dues.filter((d) => isPositive(d.paidAmount)), (d) => d.lateFeeAmount);
  const paid = sumOf(dues, (d) => d.paidAmount) + late;
  if (concession !== 0n) lines.push(line("concession", -concession));
  if (discount !== 0n) lines.push(line("discount", -discount));
  if (late !== 0n) lines.push(line("lateFee", late));
  if (withPaid && paid !== 0n) lines.push(line("paid", -paid));
  return lines;
}

/** The server's line between "to pay now" and "later". */
export function duesNow(data: FeeSummary, today: string): FeeDue[] {
  const open = data.dues.filter(isOpen).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
  const target = paise(data.totals.overdue) + paise(data.totals.thisMonth);
  const upTo = (month: string) => open.filter((d) => d.dueDate.slice(0, 7) <= month);
  const usual = upTo(today.slice(0, 7));
  // The server stands on its own month (a session that ended, a phone whose
  // clock is off), so when today's month doesn't add up, take the one that does.
  for (const list of [usual, [], ...[...new Set(open.map((d) => d.dueDate.slice(0, 7)))].map(upTo)]) {
    if (sumOf(list, (d) => d.balance) === target) return list;
  }
  return usual;
}

export type BillGroup = { month: string; span: Span | null; dueDate: string; late: boolean; amount: string };
export type Bill = {
  total: string;
  /** Dues carried from earlier sessions still open. */
  previous: { id: string; label: string | null; amount: string }[];
  /** Newest last: one per month still to pay. */
  groups: BillGroup[];
  /** Set when one month is all there is: its heads are the bill. */
  heads: Line[] | null;
  /** What the office adds today for paying late; null when nothing. */
  lateFee: string | null;
  /** Something the server owes an explanation for: shown, not hidden. */
  rest: string | null;
};

const settled = (d: FeeDue) => !isOpen(d) && isPositive(d.paidAmount) && d.status !== "waived" && d.status !== "cancelled";

export function billOf(data: FeeSummary, today: string): Bill | null {
  const total = paise(data.totals.dueNow);
  if (total <= 0n) return null;
  const late = paise(data.totals.lateFeeNow);
  const lateFee = late > 0n ? wire(late) : null;
  const now = duesNow(data, today);
  const months = [...new Set(now.map(feeMonth))].sort();
  const groups = months.map((month): BillGroup => {
    const mine = now.filter((d) => feeMonth(d) === month);
    return {
      month,
      span: commonSpan(mine),
      dueDate: mine[0]!.dueDate,
      late: mine.some((d) => d.dueDate < today),
      amount: wire(sumOf(mine, (d) => d.balance)),
    };
  });
  const previous = data.previousDues.filter(isOpen).map((d) => ({ id: d.id, label: d.label, amount: d.balance }));
  if (groups.length === 1 && previous.length === 0) {
    const month = groups[0]!.month;
    // A part payment went to some heads in full: show them too, so what was
    // paid matches the receipt.
    const whole = now.some((d) => isPositive(d.paidAmount));
    const mine = data.dues.filter((d) => now.includes(d) || (whole && settled(d) && feeMonth(d) === month));
    const heads = closed(headLines(mine, { withPaid: true }), total);
    return { total: wire(total + late), previous, groups, heads: lateFee ? [...heads, line("lateFee", late, { key: "lateFeeNow" })] : heads, lateFee, rest: null };
  }
  const rest = total - sumOf(groups, (g) => g.amount) - sumOf(previous, (p) => p.amount);
  return { total: wire(total + late), previous, groups, heads: null, lateFee, rest: rest === 0n ? null : wire(rest) };
}

// The fee card ----------------------------------------------------------

export type CellState = "paid" | "waiting" | "late" | "part" | "due" | "next" | "none";
export type MonthCell = {
  month: string;
  span: Span;
  state: CellState;
  /** What is left, or what the month cost when nothing is. */
  amount: string;
  /** The first date to pay by; null while the school has not made the bill. */
  dueDate: string | null;
  /** The day the last of it was paid; null when not known. */
  paidOn: string | null;
  /** The payment to open from here. */
  paymentId: string | null;
  dues: FeeDue[];
};

const covers = (detail: FeePaymentDetail, month: string) => detail.allocations.some((a) => feeMonth(a) === month);

/** The session's months. A school that bills a few times a year gets only those. */
export function feeCard(data: FeeSummary, today: string): MonthCell[] {
  const now = new Set(duesNow(data, today).map((d) => d.id));
  const live = data.dues.filter((d) => d.status !== "waived" && d.status !== "cancelled");
  const usual = commonSpan(live) ?? 1;
  const known = data.payments.flatMap((p) => (counts(paymentLook(p)) ? [p] : []));
  const cells = data.months.map((row): MonthCell => {
    const dues = live.filter((d) => feeMonth(d) === row.month);
    const open = dues.filter(isOpen).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    // Newest first, as the payments come.
    const mine = known.filter((d) => covers(d, row.month));
    const left = paise(row.balance);
    const paid = sumOf(dues, (d) => d.paidAmount);
    const state: CellState =
      left <= 0n
        ? paise(row.net) <= 0n
          ? "none"
          : mine.some((d) => d.status === "pending")
            ? "waiting"
            : "paid"
        : open.some((d) => d.dueDate < today)
          ? "late"
          : // A cheque with the bank for some of it is not a part payment yet.
            paid > 0n && (mine.length === 0 || mine.some((d) => d.status !== "pending"))
            ? "part"
            : open.some((d) => now.has(d.id))
              ? "due"
              : "next";
    return {
      month: row.month,
      span: dues.some((d) => spanOf(d) !== null) ? (commonSpan(dues) ?? 1) : dues.length > 0 ? 1 : usual,
      state,
      amount: left > 0n ? row.balance : row.net,
      dueDate: open[0]?.dueDate ?? null,
      paidOn: state === "paid" ? (mine[0]?.paymentDate ?? null) : null,
      paymentId: mine[0]?.id ?? null,
      dues,
    };
  });
  const billed = cells.filter((cell) => cell.state !== "none");
  return billed.length <= 6 ? billed : cells;
}

export type MonthBill = { lines: Line[]; total: string; closing: "paid" | "waiting" | "left" | "total" };

/** One month opened: its heads down to what was paid, or what is left. */
export function monthBill(cell: MonthCell): MonthBill {
  if (cell.state === "paid" || cell.state === "waiting" || cell.state === "none") {
    const total = sumOf(cell.dues, (d) => d.paidAmount) + sumOf(cell.dues.filter((d) => isPositive(d.paidAmount)), (d) => d.lateFeeAmount);
    const closing = cell.state === "none" ? "total" : cell.state;
    return { lines: closed(headLines(cell.dues, { withPaid: false }), total), total: wire(total), closing };
  }
  const lines = closed(headLines(cell.dues, { withPaid: true }), paise(cell.amount), "notBilled");
  return { lines, total: cell.amount, closing: lines.some((l) => l.kind === "paid") ? "left" : "total" };
}

export type SessionMoney = { paid: string; waiting: string | null; left: string };

/** Paid, with the bank, and left. Earlier sessions' dues are not part of it. */
export function sessionMoney(data: FeeSummary): SessionMoney {
  const pending = data.payments.filter((p) => p.status === "pending");
  const waiting = pending.reduce((total, d) => total + sumOf(d.allocations, (a) => a.amount), 0n);
  const paid = paise(data.totals.paid) - waiting;
  const left = sumMoney([data.totals.overdue, data.totals.thisMonth, data.totals.later]);
  return { paid: wire(paid > 0n ? paid : 0n), waiting: waiting > 0n ? wire(waiting) : null, left };
}

/** The lines of a receipt; they always add up to its total. */
export function receiptLines(detail: FeePaymentDetail): Line[] {
  const several = new Set(detail.allocations.map(feeMonth)).size > 1;
  const lines = [
    ...detail.allocations.map((a, i) => line("head", paise(a.amount), { key: `a${i}`, name: dueName(a), month: several && spanOf(a) !== null ? feeMonth(a) : null })),
    ...detail.previousDues.map((d, i) => line("previous", paise(d.amount), { key: `p${i}`, name: d.originAcademicYearName ?? d.label })),
  ];
  if (isPositive(detail.lateFeeAmount)) lines.push(line("lateFee", paise(detail.lateFeeAmount)));
  return closed(lines, paise(detail.totalAmount));
}

// The top of the screen -------------------------------------------------

export type FeesTop =
  | { kind: "settling" }
  | { kind: "unset" }
  | { kind: "pay"; amount: string; note: PayNote; date: string | null; urgent: boolean }
  | { kind: "waiting"; payment: FeePayment }
  | { kind: "full" }
  | { kind: "clear"; next: { month: string; date: string | null; amount: string } | null };

export type PayNote =
  | { kind: "returned"; paper: boolean }
  | { kind: "late"; date: string }
  | { kind: "lateMonths"; count: number }
  | { kind: "lateSince"; date: string }
  | { kind: "previous"; all: boolean }
  | { kind: "by"; date: string }
  | { kind: "none" };

/** The one thing the top says. Amounts come from the server as they are. */
export function feesTop(data: FeeSummary, today: string): FeesTop {
  if (data.settling) return { kind: "settling" };
  const bill = billOf(data, today);
  if (bill) {
    const now = duesNow(data, today);
    const late = bill.groups.filter((g) => g.late);
    const date = now[0]?.dueDate ?? null;
    // Only when what that payment covered is still open.
    const back = data.payments.find(
      (p) => p.status === "bounced" && p.allocations.some((a) => now.some((d) => d.periodKey === a.periodKey && d.feeHeadName === a.feeHeadName)),
    );
    const note: PayNote = back
      ? { kind: "returned", paper: isPaper(back.paymentMode) }
      : late.length === 1 && bill.groups.length === 1 && bill.previous.length === 0
        ? { kind: "late", date: late[0]!.dueDate }
        : late.length > 0
          ? late.every((g) => g.span === 1)
            ? { kind: "lateMonths", count: late.length }
            : { kind: "lateSince", date: late[0]!.dueDate }
          : bill.previous.length > 0
            ? { kind: "previous", all: bill.groups.length === 0 }
            : date
              ? { kind: "by", date }
              : { kind: "none" };
    return { kind: "pay", amount: bill.total, note, date, urgent: !!back || late.length > 0 || bill.previous.length > 0 };
  }
  const waiting = data.payments.find((p) => p.status === "pending");
  if (waiting) return { kind: "waiting", payment: waiting };
  if (!data.feeAssigned && data.dues.length === 0 && data.previousDues.length === 0) return { kind: "unset" };
  if (!isPositive(data.totals.later) && isPositive(data.totals.paid)) return { kind: "full" };
  const next = feeCard(data, today).find((cell) => cell.state === "next" || cell.state === "part");
  return { kind: "clear", next: next ? { month: next.dueDate?.slice(0, 7) ?? next.month, date: next.dueDate, amount: next.amount } : null };
}

// Drawings --------------------------------------------------------------

/** First match wins, so the narrower names stand first. */
const ICONS = [
  ["late", /\b(late|fine|penalty)\b/],
  ["discount", /\b(discount|concession|scholarship|waiver|rebate)\b/],
  ["uniform", /\b(uniform|dress|blazer|shoes?|tie|costume)\b/],
  ["exam", /\b(exams?|examination|tests?|assessment|board)\b/],
  ["library", /\blibrary\b/],
  ["books", /\b(books?|notebooks?|stationery|diary|copies)\b/],
  ["bus", /\b(bus|transport|transportation|van|conveyance|vehicle|auto)\b/],
  ["computer", /\b(computers?|it|smart ?class|digital|robotics|software)\b/],
  ["lab", /\b(labs?|laboratory|science|practicals?)\b/],
  ["sports", /\b(sports?|games?|swimming|gym|yoga|karate|cricket|football)\b/],
  ["meal", /\b(meals?|food|mess|lunch|tiffin|canteen|snacks?)\b/],
  ["hostel", /\b(hostel|boarding|room)\b/],
  ["event", /\b(activity|activities|events?|functions?|picnic|tours?|trips?|excursion|cultural|music|dance|art|annual day|day)\b/],
  ["tuition", /\b(tuition|tution|teaching|coaching|monthly)\b/],
  ["school", /\b(school|admission|readmission|registration|annual|yearly|session|development|building|maintenance|infrastructure)\b/],
] as const;

export type HeadIcon = (typeof ICONS)[number][0] | "other";

/** Fee heads carry whatever name the school typed: match it by a word, else a plain bill. */
export function headIcon(name: string): HeadIcon {
  const words = name.toLowerCase();
  return ICONS.find(([, pattern]) => pattern.test(words))?.[0] ?? "other";
}
