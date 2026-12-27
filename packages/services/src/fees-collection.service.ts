import { isFeeHeld } from "./fees-hold";
import { moneySave } from "./fees-guard";
import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import {
  assertSessionOpen,
  cancelReopenedForTimeAway,
  lockDuesOf,
  lockFeeRecord,
  feesBillingService,
  isUniqueViolation,
  lockSessionRow,
} from "./fees-billing.service";
import { feesSessionService } from "./fees-session.service";
import { refuse } from "./service-error";
import { notificationService } from "./notify/notification.service";
import { atSchoolLevel, requireSchoolId, yearVisibilityWhere } from "./academic.service";
import {
  allocateOldestFirst,
  daysLateOf,
  daysInMonth,
  endOfMonthIso,
  fromCents,
  isoOf,
  monthsBetween,
  priceLateFees,
  toCents,
} from "./fees-maths";
import { feesService } from "./fees.service";
import { escapeLike, scopeWhere, type DataScope, type ScopeColumns } from "@repo/authz";
import type {
  CreateOneOffChargeInput,
  FeeMatrixCellInput,
  FeeMatrixCellOutput,
  FeeMatrixInput,
  FeeMatrixOutput,
  FeePaymentListRow,
  FinancialTransactionListRow,
  GatewayPaymentInput,
  LedgerCashEffect,
  PaymentDetailOutput,
  PaymentTransitionInput,
  QuotePaymentInput,
  RecordPaymentInput,
  RecordRefundInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  feeHeads,
  feeInstallments,
  feePayments,
  feeRefunds,
  financialTransactions,
  openingBalances,
  paymentAllocations,
  receiptNumberSequences,
  sections,
  studentEnrollments,
  studentFeeAssignments,
  students,
} from "@repo/db/schema";
import { and, asc, desc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";

/**
 * FEES — collection and the ledger. Phase 4, chunk F5.
 *
 * HARD RULE 3 is this file's spine: `financial_transactions` is append-only
 * (the migration 0011 trigger ENFORCES it) — every money movement INSERTs,
 * nothing ever updates or deletes, corrections are new offsetting rows.
 *
 * The money-safety discipline (plan, layer 2) lives in `recordPayment`:
 * ONE transaction, which
 *   1. answers the idempotency question first (a `clientReference` the
 *      school has already served returns the ORIGINAL payment — a
 *      double-click is one receipt, not two),
 *   2. row-locks the receipt sequence (`SELECT … FOR UPDATE`) so two
 *      concurrent cashiers serialize on the number,
 *   3. row-locks the target installments in DETERMINISTIC ID ORDER
 *      (deadlock prevention) and re-checks each balance INSIDE the
 *      transaction — neither cashier reads a stale balance,
 *   4. writes allocations, installment updates, and the ledger rows
 *      together, or none of it.
 *
 * Payment status is a LIFECYCLE moved only by the named operations below —
 * `clearPayment`, `bouncePayment`, `reversePayment`, `cancelPayment` — each
 * validating the current state and recording `status_updated_*`. There is no
 * free-form status PATCH anywhere. A bounce and a reversal RE-OPEN the
 * installment balances the payment reduced (allocations stay — they are
 * history) and write their own ledger rows; `cancelPayment` re-opens too and
 * writes `payment_cancelled` debits — no money moved, but the pending payment
 * was credited at entry, so the credit is offset (ADR-049).
 *
 * `recordGatewayPayment` is the ADR-009 `system` path: the webhook's signed
 * fact, not a session, is the authorization; the gateway's order id is the
 * idempotency key; allocation is server-side, oldest-due first; surplus is
 * REFUSED (the recorded deferral), not silently banked.
 */

const PAYMENT_SCOPE: ScopeColumns = {
  organizationId: feePayments.organizationId,
  schoolId: feePayments.schoolId,
};
const INSTALLMENT_SCOPE: ScopeColumns = {
  organizationId: feeInstallments.organizationId,
  schoolId: feeInstallments.schoolId,
};
const LEDGER_SCOPE: ScopeColumns = {
  organizationId: financialTransactions.organizationId,
  schoolId: financialTransactions.schoolId,
};
const MATRIX_ENROLLMENT_SCOPE: ScopeColumns = {
  organizationId: studentEnrollments.organizationId,
  schoolId: studentEnrollments.schoolId,
  classId: studentEnrollments.classId,
  sectionId: studentEnrollments.sectionId,
};
const MATRIX_STUDENT_SCOPE: ScopeColumns = {
  organizationId: students.organizationId,
  schoolId: students.schoolId,
};
const MATRIX_YEAR_SCOPE: ScopeColumns = {
  organizationId: academicYears.organizationId,
  schoolId: academicYears.schoolId,
};
const MATRIX_OPENING_BALANCE_SCOPE: ScopeColumns = {
  organizationId: openingBalances.organizationId,
  schoolId: openingBalances.schoolId,
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * ADR-049: the ledger types that move what is OWED, not cash. They keep their
 * written direction (rows are immutable) but never count as Money in/out.
 */
const NON_CASH_TRANSACTION_TYPES = new Set([
  "opening_balance",
  "concession_applied",
  "waiver_applied",
]);

function ledgerCashEffect(row: {
  transactionType: string;
  direction: "credit" | "debit";
}): LedgerCashEffect {
  if (NON_CASH_TRANSACTION_TYPES.has(row.transactionType)) return "none";
  return row.direction === "credit" ? "in" : "out";
}

type HeldLine = {
  kind: "installment" | "opening_balance";
  id: string;
  heldCents: bigint;
};

/**
 * Greedy walk: takes `cents` off the lines in order, mutating each line's
 * `heldCents`, and returns what was taken from each.
 */
function takeFromLines(lines: HeldLine[], cents: bigint) {
  let remaining = cents;
  const takes: { line: HeldLine; cents: bigint }[] = [];
  for (const line of lines) {
    if (remaining <= 0n) break;
    const take = line.heldCents < remaining ? line.heldCents : remaining;
    if (take === 0n) continue;
    line.heldCents -= take;
    remaining -= take;
    takes.push({ line, cents: take });
  }
  return takes;
}

function fullName(parts: {
  firstName: string;
  middleName: string | null;
  lastName: string | null;
}) {
  return [parts.firstName, parts.middleName, parts.lastName]
    .filter((part): part is string => Boolean(part))
    .join(" ");
}

/**
 * The modes where the money has arrived by the time it is recorded. Cheque, DD
 * and NEFT wait to be cleared. If a UPI payment turns out not to have landed,
 * Reverse puts it right.
 */
const IMMEDIATE_MODES = new Set(["cash", "upi", "card", "online_portal"]);
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** Money taken on the school's own paper, typed in when it joins (ADR-113). */
export type PaperPayment = { number: string | null; waiting: boolean };

type MatrixInstallment = {
  studentId: string;
  feeHeadId: string;
  amount: string;
  concessionAmount: string;
  netAmount: string;
  paidAmount: string;
  dueDate: string;
  paymentStatus: "unpaid" | "partial" | "paid" | "waived" | "cancelled";
};

/** A reference sent again for a different payment: say what the first one saved. */
function alreadySaved(payment: { receiptNumber: string; amount: string; totalAmount: string | null }) {
  return refuse(
    "CONFLICT",
    `The payment before this was saved: ${payment.receiptNumber} for ₹${payment.totalAmount ?? payment.amount}. This one was not. Check that receipt before taking more money.`,
  );
}

/** Months before a session that its fees can be taken in, and how long after it starts such a date can still be typed. */
const EARLY_MONTHS = 6;
const EARLY_TYPED_WITHIN_DAYS = 90;

/** The first day a paper receipt for this session can carry. */
export function earliestPaperDay(session: { startDate: string }): string {
  const [y, m] = session.startDate.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 - EARLY_MONTHS, 1)).toISOString().slice(0, 10);
}

/** A school joining in December still has receipts from before April, whenever it types them. */
function assertPaperDate(date: string, session: { startDate: string; endDate: string }) {
  if (date > todayInIst()) throw refuse("BAD_REQUEST", "The payment date can't be in the future.");
  if (date < earliestPaperDay(session) || date > session.endDate) {
    throw refuse("BAD_REQUEST", "The payment date is too far from this session.");
  }
}

/**
 * A real calendar date not in the future, inside the session. A closing
 * session is still collecting its old fees after it ended (that is what
 * closing is for), so there a date after its end is fine. A session's fees can
 * also be taken before its first day: a new admission pays in February, a family
 * pays April in March. Well into the session a date before it is a slip (last
 * year's January typed in this one), so it is refused then.
 */
function assertMoneyDate(
  label: string,
  date: string,
  session: { startDate: string; endDate: string; status?: string },
) {
  if (date > todayInIst()) {
    throw refuse("BAD_REQUEST", `${label} can't be in the future.`);
  }
  const afterEndAllowed = session.status === "closing";
  const early =
    date < session.startDate &&
    daysLateOf(session.startDate, todayInIst()) <= EARLY_TYPED_WITHIN_DAYS &&
    monthsBetween(date, session.startDate).length <= EARLY_MONTHS + 1;
  if ((date < session.startDate && !early) || (date > session.endDate && !afterEndAllowed)) {
    throw refuse("BAD_REQUEST", `${label} must fall inside the session's dates.`);
  }
}

type MatrixAccumulator = {
  assessedCents: bigint;
  concessionCents: bigint;
  netCents: bigint;
  paidCents: bigint;
  balanceCents: bigint;
  feeHeadIds: Set<string>;
  activeInstallmentCount: number;
  waivedInstallmentCount: number;
  outstandingDueDates: string[];
  oldestDueDate: string | null;
};

type MatrixOpeningBalanceRow = {
  amount: string;
  paidAmount: string;
  status: "unpaid" | "partial" | "paid" | "waived" | "cancelled";
  originAcademicYearId: string | null;
};

type MatrixOpeningBalanceAccumulator = {
  amountCents: bigint;
  paidCents: bigint;
  balanceCents: bigint;
  originAcademicYearIds: Set<string>;
  rowCount: number;
  waivedCount: number;
};

function emptyMatrixAccumulator(): MatrixAccumulator {
  return {
    assessedCents: 0n,
    concessionCents: 0n,
    netCents: 0n,
    paidCents: 0n,
    balanceCents: 0n,
    feeHeadIds: new Set<string>(),
    activeInstallmentCount: 0,
    waivedInstallmentCount: 0,
    outstandingDueDates: [],
    oldestDueDate: null,
  };
}

function matrixInstallmentBalance(
  installment: Pick<MatrixInstallment, "netAmount" | "paidAmount" | "paymentStatus">,
) {
  const netCents = toCents(installment.netAmount);
  const paidCents = toCents(installment.paidAmount);
  return installment.paymentStatus === "waived" || netCents <= paidCents ? 0n : netCents - paidCents;
}

function addMatrixInstallment(accumulator: MatrixAccumulator, installment: MatrixInstallment) {
  if (installment.paymentStatus === "cancelled") return;

  const netCents = toCents(installment.netAmount);
  const paidCents = toCents(installment.paidAmount);
  const balanceCents = matrixInstallmentBalance(installment);

  accumulator.assessedCents += toCents(installment.amount);
  accumulator.concessionCents += toCents(installment.concessionAmount);
  accumulator.netCents += netCents;
  accumulator.paidCents += paidCents;
  accumulator.balanceCents += balanceCents;
  accumulator.feeHeadIds.add(installment.feeHeadId);
  accumulator.activeInstallmentCount += 1;
  if (installment.paymentStatus === "waived") {
    accumulator.waivedInstallmentCount += 1;
  }
  if (balanceCents > 0n) {
    accumulator.outstandingDueDates.push(installment.dueDate);
    if (accumulator.oldestDueDate === null || installment.dueDate < accumulator.oldestDueDate) {
      accumulator.oldestDueDate = installment.dueDate;
    }
  }
}

function mergeMatrixAccumulator(target: MatrixAccumulator, source: MatrixAccumulator) {
  target.assessedCents += source.assessedCents;
  target.concessionCents += source.concessionCents;
  target.netCents += source.netCents;
  target.paidCents += source.paidCents;
  target.balanceCents += source.balanceCents;
  for (const feeHeadId of source.feeHeadIds) target.feeHeadIds.add(feeHeadId);
  target.activeInstallmentCount += source.activeInstallmentCount;
  target.waivedInstallmentCount += source.waivedInstallmentCount;
  target.outstandingDueDates.push(...source.outstandingDueDates);
  if (
    source.oldestDueDate !== null &&
    (target.oldestDueDate === null || source.oldestDueDate < target.oldestDueDate)
  ) {
    target.oldestDueDate = source.oldestDueDate;
  }
}

function matrixStates(accumulator: MatrixAccumulator, asOf: string) {
  let paymentState: "no_fee" | "unpaid" | "partial" | "paid" | "conceded";
  if (accumulator.activeInstallmentCount === 0 || accumulator.assessedCents === 0n) {
    paymentState = "no_fee";
  } else if (accumulator.netCents === 0n) {
    paymentState = "conceded";
  } else if (accumulator.balanceCents > 0n) {
    paymentState = accumulator.paidCents > 0n ? "partial" : "unpaid";
  } else if (accumulator.waivedInstallmentCount === accumulator.activeInstallmentCount) {
    paymentState = "conceded";
  } else {
    paymentState = "paid";
  }

  let timingState: "none" | "upcoming" | "due" | "overdue" = "none";
  if (accumulator.outstandingDueDates.length > 0) {
    if (accumulator.outstandingDueDates.some((dueDate) => dueDate < asOf)) {
      timingState = "overdue";
    } else if (accumulator.outstandingDueDates.some((dueDate) => dueDate === asOf)) {
      timingState = "due";
    } else {
      timingState = "upcoming";
    }
  }

  return {
    paymentState,
    timingState,
    oldestDueDate: accumulator.oldestDueDate,
  };
}

function matrixAmounts(accumulator: MatrixAccumulator, asOf: string) {
  return {
    assessedAmount: fromCents(accumulator.assessedCents),
    concessionAmount: fromCents(accumulator.concessionCents),
    netAmount: fromCents(accumulator.netCents),
    paidAmount: fromCents(accumulator.paidCents),
    balanceAmount: fromCents(accumulator.balanceCents),
    feeHeadCount: accumulator.feeHeadIds.size,
    ...matrixStates(accumulator, asOf),
  };
}

function emptyOpeningBalanceAccumulator(): MatrixOpeningBalanceAccumulator {
  return {
    amountCents: 0n,
    paidCents: 0n,
    balanceCents: 0n,
    originAcademicYearIds: new Set<string>(),
    rowCount: 0,
    waivedCount: 0,
  };
}

function addOpeningBalance(
  accumulator: MatrixOpeningBalanceAccumulator,
  row: MatrixOpeningBalanceRow,
) {
  const amountCents = toCents(row.amount);
  const paidCents = toCents(row.paidAmount);
  const balanceCents =
    row.status === "waived" || amountCents <= paidCents ? 0n : amountCents - paidCents;

  accumulator.amountCents += amountCents;
  accumulator.paidCents += paidCents;
  accumulator.balanceCents += balanceCents;
  if (row.originAcademicYearId) accumulator.originAcademicYearIds.add(row.originAcademicYearId);
  accumulator.rowCount += 1;
  if (row.status === "waived") accumulator.waivedCount += 1;
}

function mergeOpeningBalance(
  target: MatrixOpeningBalanceAccumulator,
  source: MatrixOpeningBalanceAccumulator,
) {
  target.amountCents += source.amountCents;
  target.paidCents += source.paidCents;
  target.balanceCents += source.balanceCents;
  for (const originId of source.originAcademicYearIds) {
    target.originAcademicYearIds.add(originId);
  }
  target.rowCount += source.rowCount;
  target.waivedCount += source.waivedCount;
}

function openingBalanceSummary(accumulator: MatrixOpeningBalanceAccumulator) {
  let status: "none" | "unpaid" | "partial" | "paid" | "waived" = "none";
  if (accumulator.rowCount > 0) {
    if (accumulator.waivedCount === accumulator.rowCount) {
      status = "waived";
    } else if (accumulator.balanceCents === 0n) {
      status = "paid";
    } else if (accumulator.paidCents > 0n) {
      status = "partial";
    } else {
      status = "unpaid";
    }
  }

  return {
    amount: fromCents(accumulator.amountCents),
    paid: fromCents(accumulator.paidCents),
    balance: fromCents(accumulator.balanceCents),
    status,
    originCount: accumulator.originAcademicYearIds.size,
  };
}

function matrixRowBalance(row: FeeMatrixOutput["rows"][number]) {
  return toCents(row.totals.balanceAmount) + toCents(row.openingBalance.balance);
}

function matrixRowMatchesView(row: FeeMatrixOutput["rows"][number], view: FeeMatrixInput["view"]) {
  switch (view) {
    case "all":
      return true;
    case "attention":
      return (
        row.generationState !== "generated" ||
        toCents(row.openingBalance.balance) > 0n ||
        (toCents(row.totals.balanceAmount) > 0n && row.timingState !== "upcoming")
      );
    case "unpaid":
      return row.paymentState === "unpaid";
    case "partial":
      return row.paymentState === "partial";
    case "overdue":
      return row.timingState === "overdue";
    case "paid":
      return ["paid", "conceded"].includes(row.paymentState);
    case "notGenerated":
      return row.generationState !== "generated";
  }
}

function matrixRowSort(
  left: FeeMatrixOutput["rows"][number],
  right: FeeMatrixOutput["rows"][number],
  sort: FeeMatrixInput["sort"],
) {
  if (sort === "balance") {
    const leftBalance = matrixRowBalance(left);
    const rightBalance = matrixRowBalance(right);
    if (leftBalance !== rightBalance) return leftBalance > rightBalance ? -1 : 1;
  }
  if (sort === "oldestDue") {
    if (left.oldestDueDate === null) return right.oldestDueDate === null ? 0 : 1;
    if (right.oldestDueDate === null) return -1;
    if (left.oldestDueDate !== right.oldestDueDate) {
      return left.oldestDueDate < right.oldestDueDate ? -1 : 1;
    }
  }
  const nameOrder = left.studentName.localeCompare(right.studentName);
  if (nameOrder !== 0) return nameOrder;
  const admissionOrder = left.admissionNumber.localeCompare(right.admissionNumber);
  return admissionOrder !== 0 ? admissionOrder : left.studentId.localeCompare(right.studentId);
}

export class FeesCollectionService {
  /**
   * THE COUNTER COLLECTION. See the file comment for the transaction's
   * ordering. `amount` is derived from the allocations; the only balance
   * refusal is exceeding one (paying ahead within generated installments is
   * v1 core — the Locked decision).
   */
  /**
   * A one-off charge, paid on the spot if asked. Both happen in one transaction,
   * so a payment that is refused leaves no charge behind. A retry with the same
   * reference finds the first payment and doesn't charge twice.
   */
  async addOneOffCharge(
    scope: DataScope,
    input: CreateOneOffChargeInput,
    actorId: string | null,
  ) {
    const { paid, ...charge } = input;
    if (!paid) {
      const due = await feesBillingService.createOneOffCharge(scope, charge);
      return { due, payment: null };
    }
    const schoolId = requireSchoolId(scope);
    if (paid.clientReference) {
      const [existing] = await db
        .select()
        .from(feePayments)
        .where(
          and(
            eq(feePayments.schoolId, schoolId),
            eq(feePayments.clientReference, paid.clientReference),
          ),
        );
      if (existing) {
        const [charged] = await db
          .select({ description: feeInstallments.description })
          .from(paymentAllocations)
          .innerJoin(feeInstallments, eq(feeInstallments.id, paymentAllocations.installmentId))
          .where(eq(paymentAllocations.paymentId, existing.id));
        if (
          existing.studentId !== input.studentId ||
          toCents(existing.amount) !== toCents(input.amount) ||
          charged?.description !== input.description
        ) {
          throw alreadySaved(existing);
        }
        return { due: null, payment: existing };
      }
    }
    return moneySave("charge and pay", requireSchoolId(scope), async (tx, touch) => {
      touch(input.studentId);
      // Paid on the spot: the receipt (fees.received) is the news, not the bill.
      const due = await feesBillingService.createOneOffCharge(scope, charge, tx, { notify: false });
      if (!due) throw new Error("Failed to add the charge.");
      const payment = await this.recordPayment(
        scope,
        {
          studentId: input.studentId,
          academicYearId: input.academicYearId,
          paymentDate: paid.paymentDate ?? todayInIst(),
          paymentMode: paid.paymentMode,
          transactionReference: paid.transactionReference,
          bankName: paid.bankName,
          chequeDate: paid.chequeDate,
          clientReference: paid.clientReference,
          allocations: [{ installmentId: due.id, amount: due.netAmount }],
        },
        actorId,
        { tx },
      );
      return { due, payment };
    });
  }

  async recordPayment(
    scope: DataScope,
    input: RecordPaymentInput,
    actorId: string | null,
    opts?: { mode?: "online_portal"; tx?: Tx; paper?: PaperPayment },
  ) {
    const schoolId = requireSchoolId(scope);
    const openingAllocations = input.openingBalanceAllocations ?? [];
    const discounts = input.discounts ?? [];
    const allocatedIds = input.allocations.map((a) => a.installmentId);
    if (new Set(allocatedIds).size !== allocatedIds.length) {
      throw refuse("BAD_REQUEST", "An installment can appear only once in a payment.");
    }
    if (new Set(discounts.map((d) => d.installmentId)).size !== discounts.length) {
      throw refuse("BAD_REQUEST", "An installment can be discounted only once in a payment.");
    }
    if (discounts.some((d) => toCents(d.amount) <= 0n)) {
      throw refuse("BAD_REQUEST", "A discount must be an amount above zero.");
    }
    const discountCents = discounts.reduce((acc, d) => acc + toCents(d.amount), 0n);
    if (discountCents > 0n && !input.discountReason?.trim()) {
      throw refuse("BAD_REQUEST", "Add a short reason for the discount.");
    }
    const installmentCents = input.allocations.reduce(
      (acc, a) => acc + toCents(a.amount),
      0n,
    );
    const openingCents = openingAllocations.reduce((acc, a) => acc + toCents(a.amount), 0n);
    const allocationCents = installmentCents + openingCents;
    if (allocationCents <= 0n) {
      throw refuse("BAD_REQUEST", "A payment must allocate a positive amount.");
    }
    if (openingAllocations.some((a) => toCents(a.amount) <= 0n)) {
      throw refuse("BAD_REQUEST", "Each opening balance allocation must be a positive amount.");
    }
    if (
      new Set(openingAllocations.map((a) => a.openingBalanceId)).size !==
      openingAllocations.length
    ) {
      throw refuse("BAD_REQUEST", "An opening balance can appear only once in a payment.");
    }

    // S1 (F4): the persisted mode is the wire mode unless the webhook's system
    // path overrides it internally.
    const wireMode = opts?.mode ?? input.paymentMode;
    const record = () => moneySave("payment", schoolId, async (tx, touch) => {
      touch(input.studentId);
      // Idempotency first — before the receipt sequence is touched, so a
      // replayed retry cannot even burn a number. S1 (F1): a hit is a
      // promise about a SPECIFIC payload — a reused key on a different
      // student or amount is a refusal, not a healthy 200.
      if (input.clientReference) {
        const [existing] = await tx
          .select()
          .from(feePayments)
          .where(
            and(
              eq(feePayments.schoolId, schoolId),
              eq(feePayments.clientReference, input.clientReference),
            ),
          );
        if (existing) {
          if (!(await this.paidTheSame(tx, existing, input, wireMode))) throw alreadySaved(existing);
          return existing;
        }
      }

      const [student] = await tx
        .select({ id: students.id })
        .from(students)
        .where(
          and(eq(students.id, input.studentId), eq(students.schoolId, schoolId)),
        );
      if (!student) {
        throw refuse("BAD_REQUEST", "Student not found in this school.");
      }

      const [session] = await tx
        .select({
          startDate: academicYears.startDate,
          endDate: academicYears.endDate,
          status: academicYears.status,
        })
        .from(academicYears)
        .where(
          and(eq(academicYears.id, input.academicYearId), eq(academicYears.schoolId, schoolId)),
        );
      if (!session) {
        throw refuse("BAD_REQUEST", "Academic year not found in this school.");
      }
      await assertSessionOpen(tx, input.academicYearId);

      // The installments, ROW-LOCKED IN DETERMINISTIC ID ORDER, then the
      // carried-forward balances the same way — every path takes installment
      // locks before opening-balance locks, so the order is global.
      const priced = await this.lockAndPrice(tx, scope, schoolId, input, Boolean(opts?.paper));
      const lateFeeCents = priced.lateFeeCents;
      if (input.expectedTotal && toCents(input.expectedTotal) !== allocationCents + lateFeeCents) {
        throw refuse(
          "CONFLICT",
          `The total is now ₹${fromCents(allocationCents + lateFeeCents)}${
            lateFeeCents > 0n ? `, with a late fee of ₹${fromCents(lateFeeCents)}` : ""
          }. Nothing was saved. Check the amount and save again.`,
        );
      }
      await this.lockOpeningBalances(tx, schoolId, input, openingAllocations);
      if (input.askIfRepeated) await this.askIfJustTaken(tx, input, allocationCents, lateFeeCents);
      if (opts?.paper) assertPaperDate(input.paymentDate, session);
      else assertMoneyDate("The payment date", input.paymentDate, session);

      // Claimed last, just before the insert (#11): the counter row is the one
      // lock every cashier of the school shares, so it is held for as short a
      // time as possible. Lock order stays global: dues, previous dues, counter.
      // Taking the number and locking the counter are one statement (created on
      // first use), so two concurrent cashiers serialize. The unique index on
      // fee_payments(school, receipt) is the backstop, not the mechanism.
      const [seq] = await tx
        .insert(receiptNumberSequences)
        .values({ schoolId, academicYearId: input.academicYearId, lastNumber: 1 })
        .onConflictDoUpdate({
          target: [receiptNumberSequences.schoolId, receiptNumberSequences.academicYearId],
          set: { lastNumber: sql`${receiptNumberSequences.lastNumber} + 1`, updatedAt: new Date() },
        })
        .returning({ lastNumber: receiptNumberSequences.lastNumber, prefix: receiptNumberSequences.prefix });
      if (!seq) {
        throw new Error("Failed to take a receipt number.");
      }
      // Named after the session's first month, not its free-text name: the
      // counter restarts each session, and two sessions never start in the same
      // month, so two receipts can never collide.
      const sessionCode = session.startDate.slice(2, 7).replace("-", "");
      const receiptNumber = `${seq.prefix}-${sessionCode}-${String(seq.lastNumber).padStart(5, "0")}`;


      // recordGatewayPayment inherits the same late-fee policy: online payments
      // pay it too, by design.
      const persistedMode = wireMode;
      // An old transfer or cheque reached the bank long ago, unless we're told it hasn't.
      const paymentStatus = (opts?.paper ? !opts.paper.waiting : IMMEDIATE_MODES.has(persistedMode)) ? "cleared" : "pending";

      const [payment] = await tx
        .insert(feePayments)
        .values({
          organizationId: scope.organizationId,
          schoolId,
          studentId: input.studentId,
          academicYearId: input.academicYearId,
          receiptNumber,
          amount: fromCents(allocationCents),
          lateFeeAmount: fromCents(lateFeeCents),
          discountAmount: fromCents(discountCents),
          paymentDate: input.paymentDate,
          paymentMode: persistedMode,
          transactionReference: input.transactionReference ?? null,
          bankName: input.bankName ?? null,
          chequeDate: input.chequeDate ?? null,
          paymentStatus,
          statusUpdatedAt: new Date(),
          statusUpdatedBy: actorId ?? null,
          statusReason: paymentStatus === "pending" ? "Awaiting confirmation" : null,
          remarks: input.remarks ?? null,
          paperReceiptNumber: opts?.paper?.number ?? null,
          collectedBy: actorId ?? null,
          clientReference: input.clientReference ?? null,
        })
        .returning();

      if (!payment) {
        throw new Error("Failed to record payment.");
      }

      const discountOf = new Map(discounts.map((d) => [d.installmentId, toCents(d.amount)]));
      const amountOf = new Map(input.allocations.map((a) => [a.installmentId, a.amount]));
      const touched = [...new Set([...amountOf.keys(), ...discountOf.keys()])];
      if (touched.length > 0) {
        await tx.insert(paymentAllocations).values(
          touched.map((installmentId) => ({
            organizationId: scope.organizationId,
            schoolId,
            paymentId: payment.id,
            installmentId,
            amountAllocated: amountOf.get(installmentId) ?? "0",
            lateFeeAmount: fromCents(priced.charges.get(installmentId) ?? 0n),
            lateFeeWaived: fromCents(priced.waived.get(installmentId) ?? 0n),
            discountAmount: fromCents(discountOf.get(installmentId) ?? 0n),
          })),
        );
      }

      // The discount reduces what the due asks for, then the money lands on it.
      for (const [installmentId, cents] of discountOf) {
        await tx
          .update(feeInstallments)
          .set({
            discountAmount: sql`${feeInstallments.discountAmount} + ${fromCents(cents)}::numeric`,
            netAmount: sql`${feeInstallments.netAmount} - ${fromCents(cents)}::numeric`,
          })
          .where(eq(feeInstallments.id, installmentId));
      }
      await this.recordLateFeeOnDues(tx, priced.charges, priced.waived, 1n);
      await this.applyToInstallments(tx, [
        ...input.allocations,
        ...discounts
          .filter((d) => !amountOf.has(d.installmentId))
          .map((d) => ({ installmentId: d.installmentId, amount: "0" })),
      ]);
      await this.applyToOpeningBalances(tx, openingAllocations);

      // The ledger: the installment principal, one row per carried-forward
      // portion, the discount, then the frozen late fee. Hard rule 3: inserts only.
      const line = {
        organizationId: scope.organizationId,
        schoolId,
        studentId: input.studentId,
        academicYearId: input.academicYearId,
        referenceId: payment.id,
        referenceTable: "fee_payments",
        receiptNumber,
        transactionDate: input.paymentDate,
        createdBy: actorId ?? null,
      };
      const lines: (typeof financialTransactions.$inferInsert)[] = [];
      if (installmentCents > 0n) {
        lines.push({
          ...line,
          transactionType: "fee_payment",
          direction: "credit",
          amount: fromCents(installmentCents),
          description: `Fee payment ${receiptNumber}`,
        });
      }
      // ADR-049: this row IS the payment ↔ opening-balance link (reference =
      // the balance, receipt number = the payment). It is append-only, which
      // is exactly the immutability payment_allocations promises.
      for (const a of openingAllocations) {
        lines.push({
          ...line,
          transactionType: "opening_balance_payment",
          direction: "credit",
          amount: fromCents(toCents(a.amount)),
          referenceId: a.openingBalanceId,
          referenceTable: "opening_balances",
          description: `Opening balance paid on ${receiptNumber}`,
        });
      }
      if (discountCents > 0n) {
        lines.push({
          ...line,
          transactionType: "concession_applied",
          direction: "debit",
          amount: fromCents(discountCents),
          description: `Discount on ${receiptNumber}: ${input.discountReason?.trim()}`,
        });
      }
      if (lateFeeCents > 0n) {
        lines.push({
          ...line,
          transactionType: "late_fee_charged",
          direction: "credit",
          amount: fromCents(lateFeeCents),
          description: `Late fee charged on ${receiptNumber}`,
        });
      }
      if (lines.length > 0) await tx.insert(financialTransactions).values(lines);

      // A cheque waits for clearPayment. Old receipts typed in at onboarding
      // are history, not news, so they alert no one.
      if (payment.paymentStatus === "cleared" && !opts?.paper && isRecentPayment(payment.paymentDate)) {
        await notifyFeeReceived(tx, payment);
      }

      return payment;
    }, opts?.tx);
    try {
      return await record();
    } catch (error) {
      // A double-tapped Save: both requests passed the idempotency check before
      // either saved. The second then waits on the dues' lock and finds them
      // paid, or hits the unique index. Either way it gets the payment the
      // first one made, as a replay would (R15), never an error the phone
      // would show (or retry into).
      if (!input.clientReference || opts?.tx) throw error;
      const [existing] = await db
        .select()
        .from(feePayments)
        .where(
          and(
            eq(feePayments.schoolId, schoolId),
            eq(feePayments.clientReference, input.clientReference),
          ),
        );
      if (existing) {
        if (!(await this.paidTheSame(db, existing, input, wireMode))) throw alreadySaved(existing);
        return existing;
      }
      if (isUniqueViolation(error)) return record();
      throw error;
    }
  }

  /**
   * A cashier whose page reloaded after a lost reply types the same payment
   * again, under a new reference. Paying the same amount twice in a row is
   * usually that, and sometimes meant, so it asks. The same with or without the
   * late fee: a late fee is charged once, so the first receipt can carry one the
   * second doesn't.
   */
  private async askIfJustTaken(tx: Tx, input: RecordPaymentInput, duesCents: bigint, lateFeeCents: bigint) {
    const total = sql<string>`(${feePayments.amount} + ${feePayments.lateFeeAmount})`;
    const [same] = await tx
      .select({
        receiptNumber: feePayments.receiptNumber,
        total: sql<string>`${total}::text`,
        minutes: sql<number>`floor(extract(epoch from clock_timestamp() - ${feePayments.createdAt}) / 60)::int`,
      })
      .from(feePayments)
      .where(
        and(
          eq(feePayments.studentId, input.studentId),
          eq(feePayments.academicYearId, input.academicYearId),
          inArray(feePayments.paymentStatus, ["pending", "cleared"]),
          or(eq(feePayments.amount, fromCents(duesCents)), sql`${total} = ${fromCents(duesCents + lateFeeCents)}::numeric`),
          sql`${feePayments.createdAt} > clock_timestamp() - interval '15 minutes'`,
        ),
      )
      .orderBy(desc(feePayments.createdAt))
      .limit(1);
    if (!same) return;
    const ago = same.minutes < 1 ? "just now" : `${same.minutes} min ago`;
    throw refuse("CONFLICT", `₹${same.total} was already taken from this student ${ago} (receipt ${same.receiptNumber}). Take it again?`);
  }

  /**
   * Whether a payment sent again with the same reference pays exactly what the
   * saved one paid. The amount alone isn't enough: when the reply is lost, the
   * next month often costs the same, and handing back the old receipt for it
   * would tell the desk that money was saved when it wasn't. The same goes for how
   * it was paid, its date and its discounts: corrected and pressed again, the desk
   * must hear that the first one is what was saved.
   */
  private async paidTheSame(
    runner: Tx | typeof db,
    existing: typeof feePayments.$inferSelect,
    input: RecordPaymentInput,
    mode: string,
  ): Promise<boolean> {
    if (
      existing.studentId !== input.studentId ||
      existing.academicYearId !== input.academicYearId ||
      existing.paymentMode !== mode ||
      existing.paymentDate !== input.paymentDate
    ) {
      return false;
    }
    const dues = await runner
      .select({
        id: paymentAllocations.installmentId,
        amount: paymentAllocations.amountAllocated,
        discount: paymentAllocations.discountAmount,
      })
      .from(paymentAllocations)
      .where(eq(paymentAllocations.paymentId, existing.id));
    const previous = await this.openingBalancePortions(runner, existing);
    const list = (rows: { id: string; amount: string }[]) =>
      rows
        .filter((r) => toCents(r.amount) > 0n)
        .map((r) => `${r.id}:${toCents(r.amount)}`)
        .sort()
        .join();
    return (
      list(dues) === list(input.allocations.map((a) => ({ id: a.installmentId, amount: a.amount }))) &&
      list(dues.map((d) => ({ id: d.id, amount: d.discount }))) ===
        list((input.discounts ?? []).map((d) => ({ id: d.installmentId, amount: d.amount }))) &&
      list(previous.map((p) => ({ id: p.openingBalanceId, amount: p.amount }))) ===
        list((input.openingBalanceAllocations ?? []).map((a) => ({ id: a.openingBalanceId, amount: a.amount })))
    );
  }

  /**
   * Locks the allocated dues in id order, re-checks every balance inside the
   * lock, and prices the late fee on those locked balances, never trusting the
   * client. All the student's dues in the session are locked, because a
   * per-month late fee has to see what other dues that month have been charged.
   */
  private async lockAndPrice(
    tx: Tx,
    scope: DataScope,
    schoolId: string,
    input: RecordPaymentInput,
    // Money on a paper receipt: what it says is what was taken, so nothing is added.
    paper = false,
  ): Promise<{ lateFeeCents: bigint; charges: Map<string, bigint>; waived: Map<string, bigint> }> {
    const discounts = input.discounts ?? [];
    const discountOf = new Map(discounts.map((d) => [d.installmentId, toCents(d.amount)]));
    const touchedIds = new Set([
      ...input.allocations.map((a) => a.installmentId),
      ...discountOf.keys(),
    ]);
    if (touchedIds.size === 0) {
      return { lateFeeCents: 0n, charges: new Map(), waived: new Map() };
    }

    const locked = await tx
      .select()
      .from(feeInstallments)
      .where(
        and(
          eq(feeInstallments.studentId, input.studentId),
          eq(feeInstallments.academicYearId, input.academicYearId),
          eq(feeInstallments.schoolId, schoolId),
        ),
      )
      .orderBy(asc(feeInstallments.id))
      .for("update");
    const byId = new Map(locked.map((row) => [row.id, row]));
    const amountOf = new Map(input.allocations.map((a) => [a.installmentId, toCents(a.amount)]));

    for (const id of touchedIds) {
      const due = byId.get(id);
      if (!due) {
        // Say why, without revealing anything about another branch's rows.
        const [elsewhere] = await tx
          .select({
            studentId: feeInstallments.studentId,
            academicYearId: feeInstallments.academicYearId,
          })
          .from(feeInstallments)
          .where(and(eq(feeInstallments.id, id), eq(feeInstallments.schoolId, schoolId)));
        if (!elsewhere) {
          throw refuse("BAD_REQUEST", "One of the installments does not exist in this school.");
        }
        throw refuse(
          "BAD_REQUEST",
          elsewhere.studentId !== input.studentId
            ? "Every allocated installment must belong to the paying student."
            : "Every allocated installment must belong to the payment's academic year.",
        );
      }
      if (due.paymentStatus === "waived" || due.paymentStatus === "cancelled") {
        throw refuse("CONFLICT", "One of these months was waived or cancelled, so it can't be paid. Check the dues and try again.");
      }
      const balance = toCents(due.netAmount) - toCents(due.paidAmount);
      const asked = (amountOf.get(id) ?? 0n) + (discountOf.get(id) ?? 0n);
      if (asked > balance) {
        throw refuse(
          "BAD_REQUEST",
          "One of these months has only ₹" +
            fromCents(balance) +
            " left to pay; it may have just been paid elsewhere. Check the dues and try again.",
        );
      }
    }

    const priced = paper ? new Map<string, bigint>() : await this.priceDues(locked, amountOf, input.paymentDate, scope, tx);
    if (input.waiveLateFee) {
      return { lateFeeCents: 0n, charges: new Map(), waived: priced };
    }
    const lateFeeCents = [...priced.values()].reduce((acc, cents) => acc + cents, 0n);
    return { lateFeeCents, charges: priced, waived: new Map() };
  }

  /** What late fee a payment would charge on each due. */
  private async priceDues(
    rows: (typeof feeInstallments.$inferSelect)[],
    amountOf: Map<string, bigint>,
    asOf: string,
    scope: DataScope,
    // Inside a payment, its own transaction: a second pool connection per
    // payment deadlocks the pool when every connection is a payment waiting.
    exec: Pick<typeof db, "select"> = db,
  ): Promise<Map<string, bigint>> {
    const paying = rows.filter((row) => (amountOf.get(row.id) ?? 0n) > 0n);
    if (!paying[0]) return new Map();
    // Still typing in what this class paid before: nobody is late yet (ADR-113).
    if (await isFeeHeld(exec, paying[0].studentId, paying[0].academicYearId)) return new Map();

    const assignmentId = rows.find((row) => row.studentFeeAssignmentId)?.studentFeeAssignmentId;
    let structureId: string | null = null;
    if (assignmentId) {
      const [assignment] = await exec
        .select({ feeStructureId: studentFeeAssignments.feeStructureId })
        .from(studentFeeAssignments)
        .where(eq(studentFeeAssignments.id, assignmentId));
      structureId = assignment?.feeStructureId ?? null;
    }
    const rules = await feesService.listActiveLateFeeRules([atSchoolLevel(scope)], exec);

    return priceLateFees(
      rows
        .filter((row) => row.paymentStatus !== "waived" && row.paymentStatus !== "cancelled")
        .map((row) => ({
          id: row.id,
          dueDate: row.dueDate,
          balanceCents: toCents(row.netAmount) - toCents(row.paidAmount),
          chargedCents: toCents(row.lateFeeCharged),
          waivedCents: toCents(row.lateFeeWaived),
          exempt: row.lateFeeExempt,
          beingPaid: (amountOf.get(row.id) ?? 0n) > 0n,
        })),
      rules.map((rule) => ({
        feeStructureId: rule.feeStructureId,
        gracePeriodDays: rule.gracePeriodDays ?? 0,
        calculationType: rule.calculationType,
        valueCents: toCents(rule.value),
        maxLateFeeCents: rule.maxLateFee ? toCents(rule.maxLateFee) : null,
        applyPer: rule.applyPer,
        effectiveFrom: rule.effectiveFrom,
        effectiveTo: rule.effectiveTo,
      })),
      structureId,
      asOf,
    );
  }

  /** Remembers late fee charged or forgiven on each due, so it is never repeated. */
  private async recordLateFeeOnDues(
    tx: Tx,
    charges: Map<string, bigint>,
    waived: Map<string, bigint>,
    sign: 1n | -1n,
  ) {
    const ids = new Set([...charges.keys(), ...waived.keys()]);
    for (const id of ids) {
      const charge = fromCents(sign * (charges.get(id) ?? 0n));
      const forgiven = fromCents(sign * (waived.get(id) ?? 0n));
      await tx
        .update(feeInstallments)
        .set({
          lateFeeCharged: sql`${feeInstallments.lateFeeCharged} + ${charge}::numeric`,
          lateFeeWaived: sql`${feeInstallments.lateFeeWaived} + ${forgiven}::numeric`,
        })
        .where(eq(feeInstallments.id, id));
    }
  }

  /**
   * What a payment would cost before it is recorded, so the parent hears the
   * full amount first. Nothing is written. The real charge is still worked out
   * under lock when the payment is recorded.
   */
  async quotePayment(scope: DataScope, input: QuotePaymentInput) {
    const schoolId = requireSchoolId(scope);
    const rows = await db
      .select()
      .from(feeInstallments)
      .where(
        and(
          eq(feeInstallments.studentId, input.studentId),
          eq(feeInstallments.academicYearId, input.academicYearId),
          eq(feeInstallments.schoolId, schoolId),
        ),
      );
    const amountOf = new Map(input.allocations.map((a) => [a.installmentId, toCents(a.amount)]));
    const priced = await this.priceDues(rows, amountOf, input.paymentDate, scope);
    const lateFeeCents = [...priced.values()].reduce((acc, cents) => acc + cents, 0n);
    return { lateFeeAmount: fromCents(lateFeeCents) };
  }

  /**
   * Adds each allocation to its installment's paid_amount and restates the
   * status. Caller holds the row locks; shared by record (adds) and the
   * transition operations' re-open path (negatives).
   */
  private async applyToInstallments(
    tx: Tx,
    deltas: { installmentId: string; amount: string }[],
  ) {
    if (deltas.length === 0) return;
    const add = sql.join(
      deltas.map((d) => sql`(${d.installmentId}::uuid, ${d.amount}::numeric)`),
      sql`, `,
    );
    const paid = sql`(${feeInstallments.paidAmount} + moved.amount)`;
    const updated = await tx
      .update(feeInstallments)
      .set({
        paidAmount: sql`greatest(${paid}, 0)`,
        // A due a discount covered whole has nothing left to ask for.
        paymentStatus: sql`(case
          when ${feeInstallments.netAmount} = 0 and ${feeInstallments.discountAmount} > 0 then 'paid'
          when ${paid} <= 0 then 'unpaid'
          when ${paid} >= ${feeInstallments.netAmount} then 'paid'
          else 'partial' end)::fee_installment_payment_status`,
      })
      .from(sql`(select id, sum(amount) as amount from (values ${add}) v(id, amount) group by id) moved`)
      .where(sql`${feeInstallments.id} = moved.id`)
      .returning({ id: feeInstallments.id });
    if (updated.length !== new Set(deltas.map((d) => d.installmentId)).size) {
      throw new Error("Installment vanished mid-transaction.");
    }
  }

  /**
   * Locks the carried-forward balances a payment pays, in id order, and
   * re-checks each inside the lock: same school, same student, the payment's
   * own year (the year the balance was carried INTO), not waived, and no
   * more than what is still owed.
   */
  private async lockOpeningBalances(
    tx: Tx,
    schoolId: string,
    input: Pick<RecordPaymentInput, "studentId" | "academicYearId">,
    allocations: { openingBalanceId: string; amount: string }[],
  ) {
    if (allocations.length === 0) return;
    const locked = await tx
      .select({
        id: openingBalances.id,
        studentId: openingBalances.studentId,
        academicYearId: openingBalances.academicYearId,
        amount: openingBalances.amount,
        paidAmount: openingBalances.paidAmount,
        status: openingBalances.status,
      })
      .from(openingBalances)
      .where(
        and(
          inArray(
            openingBalances.id,
            allocations.map((a) => a.openingBalanceId),
          ),
          eq(openingBalances.schoolId, schoolId),
        ),
      )
      .orderBy(asc(openingBalances.id))
      .for("update");

    const byId = new Map(locked.map((b) => [b.id, b]));
    for (const allocation of allocations) {
      const balance = byId.get(allocation.openingBalanceId);
      if (!balance) {
        throw refuse("BAD_REQUEST", "One of the opening balances does not exist in this school.");
      }
      if (balance.studentId !== input.studentId) {
        throw refuse("BAD_REQUEST", "Every opening balance paid must belong to the paying student.");
      }
      if (balance.academicYearId !== input.academicYearId) {
        throw refuse(
          "BAD_REQUEST",
          "An opening balance is paid in the academic year it was carried into.",
        );
      }
      if (balance.status === "waived" || balance.status === "cancelled") {
        throw refuse("CONFLICT", "These previous dues were waived or cancelled, so they can't be paid. Check the dues and try again.");
      }
      const owed = toCents(balance.amount) - toCents(balance.paidAmount);
      if (toCents(allocation.amount) > owed) {
        throw refuse(
          "BAD_REQUEST",
          "The previous dues have only ₹" +
            fromCents(owed < 0n ? 0n : owed) +
            " left to pay; they may have just been paid elsewhere. Check the dues and try again.",
        );
      }
    }
  }

  /**
   * The opening-balance sibling of `applyToInstallments`: adds each delta to
   * paid_amount (negatives re-open) and restates the status. Caller holds,
   * or here takes, the row lock.
   */
  private async applyToOpeningBalances(
    tx: Tx,
    deltas: { openingBalanceId: string; amount: string }[],
  ) {
    for (const delta of deltas) {
      const [balance] = await tx
        .select({ amount: openingBalances.amount, paidAmount: openingBalances.paidAmount })
        .from(openingBalances)
        .where(eq(openingBalances.id, delta.openingBalanceId))
        .for("update");
      if (!balance) {
        throw new Error("Opening balance vanished mid-transaction.");
      }
      const paid = toCents(balance.paidAmount) + toCents(delta.amount);
      const amount = toCents(balance.amount);
      const status = paid <= 0n ? "unpaid" : paid >= amount ? "paid" : "partial";
      await tx
        .update(openingBalances)
        .set({ paidAmount: fromCents(paid < 0n ? 0n : paid), status })
        .where(eq(openingBalances.id, delta.openingBalanceId));
    }
  }

  /**
   * What a payment still holds on each line it paid: installment allocations
   * (due date, then id) followed by carried-forward portions (ledger order),
   * less everything earlier refunds took back. Refunds always walk the lines
   * greedily in this order, so replaying their SUM reproduces every earlier
   * walk exactly — the answer does not depend on how the refunds were split.
   */
  /**
   * What a payment still holds on each line after refunds. `"cash"` takes every
   * refund off (what can still be refunded or reversed); `"dues"` takes off only
   * refunds that reopened dues, so it is what the payment still has on them.
   */
  private async heldLines(
    tx: Tx,
    payment: { id: string; schoolId: string; academicYearId: string; receiptNumber: string },
    which: "cash" | "dues" = "cash",
  ): Promise<HeldLine[]> {
    const allocations = await tx
      .select({
        installmentId: paymentAllocations.installmentId,
        amountAllocated: paymentAllocations.amountAllocated,
      })
      .from(paymentAllocations)
      .innerJoin(feeInstallments, eq(feeInstallments.id, paymentAllocations.installmentId))
      .where(eq(paymentAllocations.paymentId, payment.id))
      // Newest first: part of a receipt given back un-pays the months furthest
      // ahead, not the ones already past (and late). The integrity check (R9)
      // walks the same order.
      .orderBy(desc(feeInstallments.dueDate), desc(paymentAllocations.installmentId));
    const portions = await this.openingBalancePortions(tx, payment);
    // Id order, the same global order recording takes, so these can't deadlock.
    if (allocations.length > 0) {
      await tx
        .select({ id: feeInstallments.id })
        .from(feeInstallments)
        .where(
          inArray(
            feeInstallments.id,
            allocations.map((a) => a.installmentId),
          ),
        )
        .orderBy(asc(feeInstallments.id))
        .for("update");
    }
    const lines: HeldLine[] = [
      ...allocations.map((a) => ({
        kind: "installment" as const,
        id: a.installmentId,
        heldCents: toCents(a.amountAllocated),
      })),
      ...portions.map((p) => ({
        kind: "opening_balance" as const,
        id: p.openingBalanceId,
        heldCents: toCents(p.amount),
      })),
    ];
    const prior = await tx
      .select({ refundAmount: feeRefunds.refundAmount })
      .from(feeRefunds)
      .where(
        and(
          eq(feeRefunds.originalPaymentId, payment.id),
          which === "dues" ? eq(feeRefunds.reopensDues, true) : undefined,
        ),
      );
    takeFromLines(
      lines,
      prior.reduce((acc, r) => acc + toCents(r.refundAmount), 0n),
    );
    return lines;
  }

  /**
   * The fee records whose dues a payment paid, and all the student's dues,
   * locked before anything changes: undoing the payment works their concessions
   * out again, which can touch any of them.
   */
  private async lockRecordsOf(tx: Tx, paymentId: string): Promise<string[]> {
    const rows = await tx
      .selectDistinct({ id: feeInstallments.studentFeeAssignmentId })
      .from(paymentAllocations)
      .innerJoin(feeInstallments, eq(feeInstallments.id, paymentAllocations.installmentId))
      .where(eq(paymentAllocations.paymentId, paymentId))
      .orderBy(asc(feeInstallments.studentFeeAssignmentId));
    const ids = rows.flatMap((r) => (r.id ? [r.id] : []));
    for (const id of ids) {
      await lockFeeRecord(tx, id);
      await lockDuesOf(tx, id);
    }
    return ids;
  }

  /** Re-opens each line by the given amount (installment or opening balance). */
  private async reopenLines(tx: Tx, takes: { line: HeldLine; cents: bigint }[]) {
    const open = takes.filter((t) => t.cents > 0n);
    await this.applyToInstallments(
      tx,
      open
        .filter((t) => t.line.kind === "installment")
        .map((t) => ({ installmentId: t.line.id, amount: `-${fromCents(t.cents)}` })),
    );
    await this.applyToOpeningBalances(
      tx,
      open
        .filter((t) => t.line.kind === "opening_balance")
        .map((t) => ({ openingBalanceId: t.line.id, amount: `-${fromCents(t.cents)}` })),
    );
  }

  /**
   * The carried-forward portions of a payment, read from their
   * `opening_balance_payment` ledger rows (ADR-049) — the receipt number is
   * unique per school, so (school, year, receipt) names exactly one payment.
   */
  private async openingBalancePortions(
    runner: Tx | typeof db,
    payment: { schoolId: string; academicYearId: string; receiptNumber: string },
  ) {
    const rows = await runner
      .select({
        openingBalanceId: financialTransactions.referenceId,
        amount: financialTransactions.amount,
      })
      .from(financialTransactions)
      .where(
        and(
          eq(financialTransactions.schoolId, payment.schoolId),
          eq(financialTransactions.academicYearId, payment.academicYearId),
          eq(financialTransactions.receiptNumber, payment.receiptNumber),
          eq(financialTransactions.transactionType, "opening_balance_payment"),
          eq(financialTransactions.referenceTable, "opening_balances"),
        ),
      )
      .orderBy(asc(financialTransactions.createdAt), asc(financialTransactions.id));
    return rows.flatMap((r) =>
      r.openingBalanceId ? [{ openingBalanceId: r.openingBalanceId, amount: r.amount }] : [],
    );
  }

  /**
   * The common skeleton of bounce/reverse/cancel: validate the current
   * status, flip it with the audit triple, and re-open the installments the
   * payment's allocations had reduced (the allocations themselves stay —
   * history), plus any opening-balance portions. `transactionType` decides
   * which offsetting debits are written: every transition mirrors the credits
   * the payment wrote (principal still held AND frozen late fee, ADR-049).
   */
  private async transitionPayment(
    scope: DataScope,
    input: PaymentTransitionInput,
    actorId: string,
    opts: {
      from: ("pending" | "cleared")[];
      to: "bounced" | "reversed" | "cancelled";
      transactionType: "cheque_bounce_charge" | "fee_refund" | "payment_cancelled";
    },
  ) {
    const schoolId = requireSchoolId(scope);

    return moneySave(opts.to, schoolId, async (tx, touch) => {
      const [payment] = await tx
        .select()
        .from(feePayments)
        .where(
          and(
            eq(feePayments.id, input.paymentId),
            scopeWhere(atSchoolLevel(scope), PAYMENT_SCOPE),
          ),
        )
        .for("update");
      if (payment) touch(payment.studentId);
      if (!payment) {
        throw refuse("NOT_FOUND", "Payment not found in this school.");
      }
      if (!opts.from.includes(payment.paymentStatus as "pending" | "cleared")) {
        throw refuse(
          "CONFLICT",
          payment.paymentStatus === opts.to
            ? `This payment is already ${opts.to}.`
            : `This payment is ${payment.paymentStatus}, so it can't be ${opts.to}.`,
        );
      }
      // Before anything else, so closing the session can't happen in between.
      await lockSessionRow(tx, payment.academicYearId);
      const records = await this.lockRecordsOf(tx, payment.id);

      // Re-open what the payment STILL HOLDS on each line — a partial refund
      // already took its share back, and must not be re-opened twice.
      const lines = await this.heldLines(tx, payment);
      const heldCents = lines.reduce((acc, l) => acc + l.heldCents, 0n);
      const { lateFeeLeftCents, refundedCents } = await this.refundPosition(tx, payment, heldCents);
      if (opts.to === "bounced" && refundedCents > 0n) {
        // The cheque never paid, yet cash already went back. No offset can show
        // that honestly, so a person has to settle it first.
        throw refuse(
          "CONFLICT",
          "This payment already has a refund against it, so it can't be marked bounced. Recover the refund first, then reverse the payment.",
        );
      }
      if (opts.to === "reversed" && refundedCents > 0n) {
        // "Money back only" gave cash back while the dues stayed paid. Reversing
        // would owe the whole receipt again, though part of it is already back
        // with the family, so a person has to settle that by hand.
        const [moneyBackOnly] = await tx
          .select({ id: feeRefunds.id })
          .from(feeRefunds)
          .where(and(eq(feeRefunds.originalPaymentId, payment.id), eq(feeRefunds.reopensDues, false)))
          .limit(1);
        if (moneyBackOnly) {
          throw refuse(
            "CONFLICT",
            "Part of this receipt was already given back as money back only, so it can't be reversed. Record what is still owed as previous dues instead.",
          );
        }
      }
      if (heldCents === 0n && lateFeeLeftCents === 0n && opts.to !== "cancelled") {
        throw refuse(
          "CONFLICT",
          `This payment has been fully refunded; there is nothing left to mark ${opts.to}.`,
        );
      }
      const discountsBack = await this.undoPaymentOnDues(tx, payment, actorId);
      const onDues = await this.heldLines(tx, payment, "dues");
      await this.reopenLines(
        tx,
        onDues.map((l) => ({ line: l, cents: l.heldCents })),
      );
      const away = await cancelReopenedForTimeAway(
        tx,
        [
          ...new Set([
            ...onDues.filter((l) => l.kind === "installment" && l.heldCents > 0n).map((l) => l.id),
            ...discountsBack.keys(),
          ]),
        ],
      );
      // A closed session's receipt: what is owed again goes to the running
      // session as previous dues linked to it (decision 11).
      await feesSessionService.owedAgainAfterClose(
        tx,
        payment,
        // The cash that fell through, and the discount that went with it.
        onDues.filter((l) => !away.has(l.id)).reduce((acc, l) => acc + l.heldCents, 0n) +
          [...discountsBack].filter(([id]) => !away.has(id)).reduce((acc, [, cents]) => acc + cents, 0n),
        opts.to === "bounced" ? "Cheque bounced" : opts.to === "reversed" ? "Payment reversed" : "Payment cancelled",
        actorId,
      );
      for (const id of records) await feesBillingService.settleConcessions(tx, id);

      const [updated] = await tx
        .update(feePayments)
        .set({
          paymentStatus: opts.to,
          statusUpdatedAt: new Date(),
          statusUpdatedBy: actorId,
          statusReason: input.reason,
        })
        .where(eq(feePayments.id, payment.id))
        .returning();

      if (!updated) {
        throw new Error("Failed to update the payment.");
      }

      if (heldCents > 0n) {
        await tx.insert(financialTransactions).values({
          organizationId: scope.organizationId,
          schoolId,
          studentId: payment.studentId,
          academicYearId: payment.academicYearId,
          transactionType: opts.transactionType,
          direction: "debit",
          // The principal less what refunds already debited (gap 17).
          amount: fromCents(heldCents),
          referenceId: payment.id,
          referenceTable: "fee_payments",
          receiptNumber: payment.receiptNumber,
          description: `${input.reason} (${payment.receiptNumber})`,
          transactionDate: todayInIst(),
          createdBy: actorId,
        });
      }
      // ADR-049: the late fee frozen on this payment never arrived (bounce,
      // cancel) or went back with it (reversal) — offset its credit too, as
      // its own row so each debit mirrors one credit.
      if (toCents(payment.discountAmount) > 0n) {
        await tx.insert(financialTransactions).values({
          organizationId: scope.organizationId,
          schoolId,
          studentId: payment.studentId,
          academicYearId: payment.academicYearId,
          transactionType: "concession_applied",
          direction: "credit",
          amount: payment.discountAmount,
          referenceId: payment.id,
          referenceTable: "fee_payments",
          receiptNumber: payment.receiptNumber,
          description: `Discount undone: ${input.reason} (${payment.receiptNumber})`,
          transactionDate: todayInIst(),
          createdBy: actorId,
        });
      }
      if (lateFeeLeftCents > 0n) {
        await tx.insert(financialTransactions).values({
          organizationId: scope.organizationId,
          schoolId,
          studentId: payment.studentId,
          academicYearId: payment.academicYearId,
          transactionType: opts.transactionType,
          direction: "debit",
          amount: fromCents(lateFeeLeftCents),
          referenceId: payment.id,
          referenceTable: "fee_payments",
          receiptNumber: payment.receiptNumber,
          description: `Late fee reversed: ${input.reason} (${payment.receiptNumber})`,
          transactionDate: todayInIst(),
          createdBy: actorId,
        });
      }

      // A bounced cheque is news whether or not it had cleared. A reversal is
      // only news for a receipt the family was told about (a cleared one); a
      // cancelled pending payment was never announced, so it says nothing.
      if (opts.to === "bounced") {
        await notificationService.emit(tx, {
          kind: "fees.bounced",
          organizationId: payment.organizationId,
          schoolId: payment.schoolId,
          studentId: payment.studentId,
          sourceId: payment.id,
          dedupeKey: `fees.bounced:${payment.id}`,
        });
      } else if (opts.to === "reversed" && payment.paymentStatus === "cleared") {
        await notificationService.emit(tx, {
          kind: "fees.refunded",
          organizationId: payment.organizationId,
          schoolId: payment.schoolId,
          studentId: payment.studentId,
          sourceId: payment.id,
          params: { mode: "reversed" },
          dedupeKey: `fees.reversed:${payment.id}`,
        });
      }

      return updated;
    });
  }

  /**
   * What refunds have taken from a payment so far. A refund takes the principal
   * first and only then the late fee, so what is left of the late fee follows
   * from the total.
   */
  private async refundPosition(
    tx: Tx,
    payment: { id: string; lateFeeAmount: string },
    heldCents: bigint,
  ) {
    const prior = await tx
      .select({ refundAmount: feeRefunds.refundAmount })
      .from(feeRefunds)
      .where(eq(feeRefunds.originalPaymentId, payment.id));
    const refundedCents = prior.reduce((acc, r) => acc + toCents(r.refundAmount), 0n);
    const [paid] = await tx
      .select({ amount: feePayments.amount })
      .from(feePayments)
      .where(eq(feePayments.id, payment.id));
    const principalCents = toCents(paid?.amount ?? "0");
    const lateRefunded = refundedCents > principalCents ? refundedCents - principalCents : 0n;
    const lateFeeLeftCents = toCents(payment.lateFeeAmount) - lateRefunded;
    return { refundedCents, lateFeeLeftCents, refundableCents: heldCents + lateFeeLeftCents };
  }

  /**
   * Takes back what this payment did to its dues besides the money: the late fee
   * it charged or forgave, and any discount. Then the due can be charged again
   * if it is paid later.
   *
   * Taking a discount back raises what the due asks for, so its status is worked
   * out again here: a due the discount settled with no cash has no line for
   * `reopenLines` to reopen, and would stay "paid" with nothing paid. Returns
   * the discount owed again on each due that is still live. Late fee an earlier
   * refund already gave back (`giveBackLateFee`) is not taken off a second time.
   */
  private async undoPaymentOnDues(tx: Tx, payment: { id: string }, actorId: string | null): Promise<Map<string, bigint>> {
    const discountsBack = new Map<string, bigint>();
    const allocations = await tx
      .select({
        installmentId: paymentAllocations.installmentId,
        lateFeeAmount: paymentAllocations.lateFeeAmount,
        lateFeeWaived: paymentAllocations.lateFeeWaived,
        discountAmount: paymentAllocations.discountAmount,
      })
      .from(paymentAllocations)
      .where(eq(paymentAllocations.paymentId, payment.id));
    const charges = await this.lateFeeHeld(tx, payment.id, await this.lateFeeRefunded(tx, payment.id));
    const waived = new Map<string, bigint>();
    for (const row of allocations) {
      waived.set(row.installmentId, toCents(row.lateFeeWaived));
      const discount = toCents(row.discountAmount);
      if (discount > 0n) {
        const [due] = await tx
          .update(feeInstallments)
          .set({
            discountAmount: sql`${feeInstallments.discountAmount} - ${fromCents(discount)}::numeric`,
            netAmount: sql`${feeInstallments.netAmount} + ${fromCents(discount)}::numeric`,
            paymentStatus: sql`case
              when ${feeInstallments.paymentStatus} in ('waived', 'cancelled') then ${feeInstallments.paymentStatus}
              when ${feeInstallments.paidAmount} <= 0 then 'unpaid'::fee_installment_payment_status
              when ${feeInstallments.paidAmount} >= ${feeInstallments.netAmount} + ${fromCents(discount)}::numeric then 'paid'::fee_installment_payment_status
              else 'partial'::fee_installment_payment_status
            end`,
          })
          .where(eq(feeInstallments.id, row.installmentId))
          .returning();
        // The waiver now lets off the discount too.
        if (due?.paymentStatus === "waived") await this.postWaiver(tx, due, discount, due.description ?? "Fee waiver", actorId);
        if (due && due.paymentStatus !== "waived" && due.paymentStatus !== "cancelled") {
          discountsBack.set(row.installmentId, discount);
        }
      }
    }
    await this.recordLateFeeOnDues(tx, charges, waived, -1n);
    return discountsBack;
  }

  /**
   * Late fee that refunds reopening dues have given back on a payment. A refund
   * takes the fees first, so it is whatever went beyond them.
   */
  private async lateFeeRefunded(tx: Tx, paymentId: string): Promise<bigint> {
    const [payment] = await tx
      .select({ amount: feePayments.amount })
      .from(feePayments)
      .where(eq(feePayments.id, paymentId));
    const [back] = await tx
      .select({ total: sql<string>`coalesce(sum(${feeRefunds.refundAmount}), 0)::text` })
      .from(feeRefunds)
      .where(and(eq(feeRefunds.originalPaymentId, paymentId), eq(feeRefunds.reopensDues, true)));
    const over = toCents(back?.total ?? "0") - toCents(payment?.amount ?? "0");
    return over > 0n ? over : 0n;
  }

  /** What late fee a payment still holds on each due, after `refunded` went back. */
  private async lateFeeHeld(tx: Tx, paymentId: string, refunded: bigint): Promise<Map<string, bigint>> {
    const rows = await tx
      .select({
        installmentId: paymentAllocations.installmentId,
        lateFeeAmount: paymentAllocations.lateFeeAmount,
      })
      .from(paymentAllocations)
      .where(eq(paymentAllocations.paymentId, paymentId))
      .orderBy(asc(paymentAllocations.installmentId));
    const held = new Map<string, bigint>();
    let left = refunded;
    for (const row of rows) {
      const charged = toCents(row.lateFeeAmount);
      const take = charged < left ? charged : left;
      left -= take;
      held.set(row.installmentId, charged - take);
    }
    return held;
  }

  /** A pending (or, at some schools, cleared) payment confirms: money arrived. */
  async clearPayment(scope: DataScope, input: PaymentTransitionInput, actorId: string) {
    const schoolId = requireSchoolId(scope);

    return moneySave("clear a payment", schoolId, async (tx, touch) => {
      const [payment] = await tx
        .select()
        .from(feePayments)
        .where(
          and(
            eq(feePayments.id, input.paymentId),
            scopeWhere(atSchoolLevel(scope), PAYMENT_SCOPE),
          ),
        )
        .for("update");
      if (payment) touch(payment.studentId);
      if (!payment) {
        throw refuse("NOT_FOUND", "Payment not found in this school.");
      }
      if (payment.paymentStatus !== "pending") {
        throw refuse(
          "CONFLICT",
          payment.paymentStatus === "cleared"
            ? "This payment is already cleared."
            : `This payment is ${payment.paymentStatus}, so it can't be cleared.`,
        );
      }

      const [updated] = await tx
        .update(feePayments)
        .set({
          paymentStatus: "cleared",
          statusUpdatedAt: new Date(),
          statusUpdatedBy: actorId,
          statusReason: input.reason,
        })
        .where(eq(feePayments.id, payment.id))
        .returning();

      if (!updated) {
        throw new Error("Failed to clear the payment.");
      }
      // Clearing is the news here, so no payment-date check: a cheque handed
      // in a week ago that clears today is money that arrived today.
      await notifyFeeReceived(tx, updated);
      return updated;
    });
  }

  /** A bounced cheque: money is NOT arriving; balances re-open, ledger debit. */
  async bouncePayment(scope: DataScope, input: PaymentTransitionInput, actorId: string) {
    return this.transitionPayment(scope, input, actorId, {
      from: ["pending", "cleared"],
      to: "bounced",
      transactionType: "cheque_bounce_charge",
    });
  }

  /** A reversal (UPI dispute, duplicate entry): balances re-open, ledger debit. */
  async reversePayment(scope: DataScope, input: PaymentTransitionInput, actorId: string) {
    return this.transitionPayment(scope, input, actorId, {
      from: ["cleared"],
      to: "reversed",
      transactionType: "fee_refund",
    });
  }

  /**
   * A pending payment withdrawn before confirmation. No money moved, but
   * recordPayment credited it at entry, so the credits are offset with
   * `payment_cancelled` debits (gap 15, ADR-049) and it nets to zero cash.
   */
  async cancelPayment(scope: DataScope, input: PaymentTransitionInput, actorId: string) {
    return this.transitionPayment(scope, input, actorId, {
      from: ["pending"],
      to: "cancelled",
      transactionType: "payment_cancelled",
    });
  }

  /**
   * A refund against a CLEARED payment, validated against what that payment
   * actually contributed minus what earlier refunds already took back. The
   * re-open walks the allocations oldest-first until the refund amount is
   * consumed — deterministic, and the allocation rows themselves stay as
   * history. Writes its own `fee_refund` ledger row.
   */
  async recordRefund(scope: DataScope, input: RecordRefundInput, actorId: string) {
    const schoolId = requireSchoolId(scope);
    const refundCents = toCents(input.refundAmount);

    return moneySave("refund", schoolId, async (tx, touch) => {
      const [payment] = await tx
        .select()
        .from(feePayments)
        .where(
          and(
            eq(feePayments.id, input.originalPaymentId),
            eq(feePayments.schoolId, schoolId),
          ),
        )
        .for("update");
      if (payment) touch(payment.studentId);
      if (!payment) {
        throw refuse("NOT_FOUND", "Payment not found in this school.");
      }
      if (payment.paymentStatus !== "cleared") {
        throw refuse(
          "CONFLICT",
          `Only a cleared payment can be refunded; this one is ${payment.paymentStatus}.`,
        );
      }
      if (input.refundDate > todayInIst()) {
        throw refuse("BAD_REQUEST", "The refund date can't be in the future.");
      }
      if (input.refundDate < payment.paymentDate) {
        throw refuse("BAD_REQUEST", "The refund date can't be before the payment date.");
      }
      if (refundCents <= 0n) {
        throw refuse("BAD_REQUEST", "Enter a refund amount above zero.");
      }

      // The session row before the dues, the order every other fee write takes.
      const session = await lockSessionRow(tx, payment.academicYearId);
      const records = await this.lockRecordsOf(tx, payment.id);
      const lines = await this.heldLines(tx, payment);
      const heldCents = lines.reduce((acc, l) => acc + l.heldCents, 0n);
      const { refundableCents, refundedCents } = await this.refundPosition(tx, payment, heldCents);
      // The screen says how much had already gone back when it was opened. If
      // more has since, this is a second press after a lost reply, or another
      // desk's refund: giving it again would pay the family twice.
      if (input.alreadyRefunded != null && toCents(input.alreadyRefunded) !== refundedCents) {
        throw refuse(
          "CONFLICT",
          `₹${fromCents(refundedCents)} has already been refunded on ${payment.receiptNumber}. Check it before refunding more.`,
        );
      }
      if (refundCents > refundableCents) {
        throw refuse(
          "BAD_REQUEST",
          `The refund exceeds what this payment still holds. Refundable: ${fromCents(refundableCents)}.`,
        );
      }

      const closed = session?.status === "closed";
      const reopensDues = input.reopensDues ?? true;
      if (!reopensDues && !closed) {
        throw refuse(
          "BAD_REQUEST",
          "\"Money back only\" is for a closed session. In an open session the dues it came off are owed again; cancel or waive them if they shouldn't be.",
        );
      }
      if (reopensDues) {
        // Take the refund back off the lines in the same deterministic order
        // the earlier refunds used (gap 16): installments by due date, then
        // carried-forward portions.
        const onDues = await this.heldLines(tx, payment, "dues");
        const onDuesCents = onDues.reduce((acc, l) => acc + l.heldCents, 0n);
        const takes = takeFromLines(onDues, refundCents);
        await this.reopenLines(tx, takes);
        // Late fee given back is no longer charged: the due is owed again, and if
        // it is paid late again its late fee is asked for again.
        if (refundCents > onDuesCents) {
          const already = await this.lateFeeRefunded(tx, payment.id);
          const before = await this.lateFeeHeld(tx, payment.id, already);
          const after = await this.lateFeeHeld(tx, payment.id, already + refundCents - onDuesCents);
          await this.recordLateFeeOnDues(
            tx,
            new Map([...before].map(([id, cents]) => [id, cents - (after.get(id) ?? 0n)])),
            new Map(),
            -1n,
          );
        }
        const away = await cancelReopenedForTimeAway(
          tx,
          takes.filter((t) => t.line.kind === "installment" && t.cents > 0n).map((t) => t.line.id),
        );
        await feesSessionService.owedAgainAfterClose(
          tx,
          payment,
          takes.filter((t) => !away.has(t.line.id)).reduce((acc, t) => acc + t.cents, 0n),
          "Refunded and owed again",
          actorId,
        );
        for (const id of records) await feesBillingService.settleConcessions(tx, id);
      }

      const [refund] = await tx
        .insert(feeRefunds)
        .values({
          organizationId: scope.organizationId,
          schoolId,
          studentId: payment.studentId,
          academicYearId: payment.academicYearId,
          originalPaymentId: payment.id,
          refundAmount: input.refundAmount,
          refundDate: input.refundDate,
          refundMode: input.refundMode,
          transactionReference: input.transactionReference ?? null,
          reason: input.reason,
          reopensDues,
          status: "processed",
          approvedBy: actorId,
          processedBy: actorId,
        })
        .returning();

      if (!refund) {
        throw new Error("Failed to record refund.");
      }

      await tx.insert(financialTransactions).values({
        organizationId: scope.organizationId,
        schoolId,
        studentId: payment.studentId,
        academicYearId: payment.academicYearId,
        transactionType: "fee_refund",
        direction: "debit",
        amount: input.refundAmount,
        referenceId: refund.id,
        referenceTable: "fee_refunds",
        receiptNumber: payment.receiptNumber,
        description: `Refund against ${payment.receiptNumber}: ${input.reason}`,
        transactionDate: input.refundDate,
        createdBy: actorId,
      });

      // Keyed on the refund (a payment can be refunded in parts); it opens
      // the original receipt, which shows the refunds against it.
      await notificationService.emit(tx, {
        kind: "fees.refunded",
        organizationId: payment.organizationId,
        schoolId: payment.schoolId,
        studentId: payment.studentId,
        sourceId: payment.id,
        params: { mode: "refund" },
        dedupeKey: `fees.refunded:${refund.id}`,
      });

      return refund;
    });
  }

  /**
   * The school lets the family off what is left of a due. A never-paid one is
   * marked waived. A part-paid one is settled at what was paid: the rest is
   * taken off it (`forgivenAmount`), so if that payment later falls through only
   * the paid part is owed again. Either way the ledger gets its `waiver_applied`
   * row. `fee_waiver:approve` gates the router.
   */
  async waiveInstallment(scope: DataScope, installmentId: string, actorId: string) {
    const schoolId = requireSchoolId(scope);

    return moneySave("waive", schoolId, async (tx, touch) => {
      const [due] = await tx
        .select()
        .from(feeInstallments)
        .where(and(eq(feeInstallments.id, installmentId), scopeWhere(atSchoolLevel(scope), INSTALLMENT_SCOPE)))
        .for("update");
      if (!due) throw refuse("NOT_FOUND", "Installment not found in this school.");
      touch(due.studentId);
      const rest = toCents(due.netAmount) - toCents(due.paidAmount);
      if (due.paymentStatus === "waived") throw refuse("CONFLICT", "This due is already waived.");
      if (due.paymentStatus === "cancelled") throw refuse("CONFLICT", "This due was cancelled, so there is nothing to waive.");
      if (rest <= 0n) throw refuse("CONFLICT", "There is nothing left to waive on this due.");
      await assertSessionOpen(tx, due.academicYearId);

      const [updated] = await tx
        .update(feeInstallments)
        .set(
          toCents(due.paidAmount) === 0n
            ? { paymentStatus: "waived" }
            : {
                paymentStatus: "paid",
                netAmount: due.paidAmount,
                discountAmount: fromCents(toCents(due.discountAmount) + rest),
                forgivenAmount: fromCents(toCents(due.forgivenAmount) + rest),
              },
        )
        .where(eq(feeInstallments.id, due.id))
        .returning();
      if (!updated) throw new Error("Failed to waive the installment.");
      await this.postWaiver(tx, due, rest, due.description ?? "Fee waiver", actorId);

      // Tidying an old session's dues is not news to the family.
      const [year] = await tx
        .select({ isCurrent: academicYears.isCurrent })
        .from(academicYears)
        .where(eq(academicYears.id, due.academicYearId));
      if (year?.isCurrent) {
        await notificationService.emit(tx, {
          kind: "fees.concession",
          organizationId: due.organizationId,
          schoolId: due.schoolId,
          studentId: due.studentId,
          sourceId: due.id,
          dedupeKey: `fees.waived:${due.id}`,
        });
      }

      return updated;
    });
  }

  /** Undoes a waiver given by mistake: what was let off is owed again, with a note saying why. */
  async undoWaiver(scope: DataScope, installmentId: string, note: string, actorId: string) {
    const schoolId = requireSchoolId(scope);
    const why = note.trim();
    if (why.length < 3) throw refuse("BAD_REQUEST", "Say why this is owed again.");

    return moneySave("undo a waiver", schoolId, async (tx, touch) => {
      const [found] = await tx
        .select({ recordId: feeInstallments.studentFeeAssignmentId, academicYearId: feeInstallments.academicYearId })
        .from(feeInstallments)
        .where(and(eq(feeInstallments.id, installmentId), scopeWhere(atSchoolLevel(scope), INSTALLMENT_SCOPE)));
      if (!found) throw refuse("NOT_FOUND", "Installment not found in this school.");
      await assertSessionOpen(tx, found.academicYearId);
      if (found.recordId) {
        await lockFeeRecord(tx, found.recordId);
        await lockDuesOf(tx, found.recordId);
      }
      const [due] = await tx.select().from(feeInstallments).where(eq(feeInstallments.id, installmentId)).for("update");
      if (!due) throw refuse("NOT_FOUND", "Installment not found in this school.");
      touch(due.studentId);

      const forgiven = toCents(due.forgivenAmount);
      const whole = due.paymentStatus === "waived" ? toCents(due.netAmount) : 0n;
      if (due.paymentStatus === "cancelled" || (due.paymentStatus !== "waived" && forgiven === 0n)) {
        throw refuse("CONFLICT", "Nothing is waived on this due.");
      }
      const paid = toCents(due.paidAmount);
      const [updated] = await tx
        .update(feeInstallments)
        .set({
          paymentStatus: paid === 0n ? "unpaid" : "partial",
          netAmount: fromCents(toCents(due.netAmount) + forgiven),
          discountAmount: fromCents(toCents(due.discountAmount) - forgiven),
          forgivenAmount: "0",
        })
        .where(eq(feeInstallments.id, due.id))
        .returning();
      if (!updated) throw new Error("Failed to undo the waiver.");
      await this.postWaiver(tx, due, -(whole + forgiven), `Waiver undone: ${why}`, actorId);
      const away = await cancelReopenedForTimeAway(tx, [due.id]);
      if (away.size > 0) {
        throw refuse("CONFLICT", "This isn't owed any more: the student was away for all of it, stopped the service, or has moved to another fee plan.");
      }
      // A concession given while it was waived didn't reach it.
      if (due.studentFeeAssignmentId && !due.periodKey.startsWith("one:")) {
        await feesBillingService.recomputeAssignmentConcessions(scope, due.studentFeeAssignmentId, tx);
      }
      const [now] = await tx.select().from(feeInstallments).where(eq(feeInstallments.id, due.id));
      return now ?? updated;
    });
  }

  /** The ledger's side of a waiver: let off (positive) or owed again (negative). */
  private async postWaiver(
    tx: Tx,
    due: typeof feeInstallments.$inferSelect,
    cents: bigint,
    description: string,
    actorId: string | null,
  ) {
    if (cents === 0n) return;
    await tx.insert(financialTransactions).values({
      organizationId: due.organizationId,
      schoolId: due.schoolId,
      studentId: due.studentId,
      academicYearId: due.academicYearId,
      transactionType: "waiver_applied",
      direction: cents > 0n ? "debit" : "credit",
      amount: fromCents(cents > 0n ? cents : -cents),
      referenceId: due.id,
      referenceTable: "fee_installments",
      description: description.slice(0, 500),
      transactionDate: todayInIst(),
      createdBy: actorId,
    });
  }

  /**
   * THE ADR-009 SYSTEM PATH. The caller is the webhook route, which has
   * already verified the HMAC signature over the raw body — that signature,
   * not a session, is the authorization, and this method is only reachable
   * from that seam. The gateway's order id is the idempotency key; the
   * allocation is server-side, oldest-due first; a total exceeding the
   * student's outstanding balances is REFUSED (surplus is the recorded
   * deferral, never a silent wallet).
   */
  async recordGatewayPayment(input: GatewayPaymentInput) {
    const schoolId = await this.schoolOfStudent(input.organizationId, input.studentId);
    if (!schoolId) {
      throw refuse("NOT_FOUND", "Student not found.");
    }

    // A replayed notification gets the original receipt. This has to come before
    // allocation: once the first one has paid the dues, there is nothing left to
    // allocate and the replay would be refused.
    const [replayed] = await db
      .select()
      .from(feePayments)
      .where(
        and(
          eq(feePayments.schoolId, schoolId),
          eq(feePayments.clientReference, input.gatewayOrderId),
        ),
      );
    if (replayed) {
      // The same order number for somebody else, or another amount, is not this payment.
      const taken = toCents(replayed.amount) + toCents(replayed.lateFeeAmount);
      if (replayed.studentId !== input.studentId || replayed.paymentMode !== "online_portal" || taken !== toCents(input.amount)) {
        throw alreadySaved(replayed);
      }
      return replayed;
    }

    const systemScope: DataScope = {
      organizationId: input.organizationId,
      schoolId,
      classId: null,
      sectionId: null,
    };

    // The student's open installments, then the pure allocator decides where
    // the money goes. recordPayment re-locks and re-checks everything.
    const installments = await db
      .select({
        id: feeInstallments.id,
        dueDate: feeInstallments.dueDate,
        netAmount: feeInstallments.netAmount,
        paidAmount: feeInstallments.paidAmount,
      })
      .from(feeInstallments)
      .where(
        and(
          eq(feeInstallments.studentId, input.studentId),
          eq(feeInstallments.schoolId, schoolId),
          inArray(feeInstallments.paymentStatus, ["unpaid", "partial"]),
        ),
      );

    const allocations = allocateOldestFirst(
      toCents(input.amount),
      installments.map((i) => ({
        installmentId: i.id,
        dueDate: i.dueDate,
        balanceCents: toCents(i.netAmount) - toCents(i.paidAmount),
      })),
    );
    if (!allocations || allocations.length === 0) {
      throw refuse(
        "CONFLICT",
        "The payment exceeds the student's outstanding dues, which the portal does not accept.",
      );
    }

    const [firstAllocation] = allocations;
    if (!firstAllocation) {
      throw new Error("No allocation could be computed for this payment.");
    }
    const [yearRow] = await db
      .select({ academicYearId: feeInstallments.academicYearId })
      .from(feeInstallments)
      .where(eq(feeInstallments.id, firstAllocation.installmentId));
    if (!yearRow) {
      throw new Error("The allocated installment no longer exists.");
    }

    return this.recordPayment(
      systemScope,
      {
        studentId: input.studentId,
        academicYearId: yearRow.academicYearId,
        paymentDate: input.paymentDate,
        // Dummy wire mode; the persisted mode comes from opts below and is what
        // the ledger sees.
        paymentMode: "upi",
        allocations: allocations.map((a) => ({
          installmentId: a.installmentId,
          amount: fromCents(a.amountCents),
        })),
        clientReference: input.gatewayOrderId,
        // What the bank sent is all that came in. A late fee on top would be money
        // the books have and the school doesn't, so that is refused, not added.
        expectedTotal: input.amount,
        remarks: "Portal payment (gateway webhook)",
      },
      null, // the system context is not a user row (ADR-009)
      { mode: "online_portal" },
    );
  }

  private async schoolOfStudent(
    organizationId: string,
    studentId: string,
  ): Promise<string | null> {
    const [row] = await db
      .select({ schoolId: students.schoolId })
      .from(students)
      .where(
        and(eq(students.id, studentId), eq(students.organizationId, organizationId)),
      );
    return row?.schoolId ?? null;
  }

  async listMatrix(
    scopes: DataScope[],
    input: FeeMatrixInput,
    includeHistory: boolean,
  ): Promise<FeeMatrixOutput | null> {
    const [year] = await db
      .select({
        id: academicYears.id,
        name: academicYears.name,
        startDate: academicYears.startDate,
        endDate: academicYears.endDate,
      })
      .from(academicYears)
      .where(
        and(
          eq(academicYears.id, input.academicYearId),
          scopeWhere(scopes.map(atSchoolLevel), MATRIX_YEAR_SCOPE),
          yearVisibilityWhere(includeHistory),
        ),
      );

    if (!year) return null;

    const search = input.search?.trim();
    const searchWhere = search
      ? or(
          ilike(students.firstName, `%${escapeLike(search)}%`),
          ilike(students.middleName, `%${escapeLike(search)}%`),
          ilike(students.lastName, `%${escapeLike(search)}%`),
          ilike(students.admissionNumber, `%${escapeLike(search)}%`),
        )
      : undefined;

    const cohort = await db
      .select({
        enrollmentId: studentEnrollments.id,
        enrollmentStatus: studentEnrollments.enrollmentStatus,
        studentId: students.id,
        admissionNumber: students.admissionNumber,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        classId: studentEnrollments.classId,
        className: classes.name,
        sectionId: studentEnrollments.sectionId,
        sectionName: sections.name,
        rollNumber: studentEnrollments.rollNumber,
        assignmentId: studentFeeAssignments.id,
        assignmentStatus: studentFeeAssignments.status,
      })
      .from(studentEnrollments)
      .innerJoin(
        academicYears,
        and(
          eq(academicYears.id, studentEnrollments.academicYearId),
          eq(academicYears.organizationId, studentEnrollments.organizationId),
          eq(academicYears.schoolId, studentEnrollments.schoolId),
        ),
      )
      .innerJoin(
        students,
        and(
          eq(students.id, studentEnrollments.studentId),
          eq(students.organizationId, studentEnrollments.organizationId),
          eq(students.schoolId, studentEnrollments.schoolId),
        ),
      )
      .innerJoin(
        classes,
        and(
          eq(classes.id, studentEnrollments.classId),
          eq(classes.organizationId, studentEnrollments.organizationId),
          eq(classes.schoolId, studentEnrollments.schoolId),
        ),
      )
      .leftJoin(
        sections,
        and(
          eq(sections.id, studentEnrollments.sectionId),
          eq(sections.organizationId, studentEnrollments.organizationId),
          eq(sections.schoolId, studentEnrollments.schoolId),
          eq(sections.classId, studentEnrollments.classId),
          eq(sections.academicYearId, year.id),
        ),
      )
      .leftJoin(
        studentFeeAssignments,
        and(
          eq(studentFeeAssignments.enrollmentId, studentEnrollments.id),
          eq(studentFeeAssignments.studentId, studentEnrollments.studentId),
          eq(studentFeeAssignments.academicYearId, year.id),
          eq(studentFeeAssignments.organizationId, studentEnrollments.organizationId),
          eq(studentFeeAssignments.schoolId, studentEnrollments.schoolId),
        ),
      )
      .where(
        and(
          eq(studentEnrollments.academicYearId, year.id),
          input.classId ? eq(studentEnrollments.classId, input.classId) : undefined,
          input.sectionId ? eq(studentEnrollments.sectionId, input.sectionId) : undefined,
          searchWhere,
          scopeWhere(scopes, MATRIX_ENROLLMENT_SCOPE),
          scopeWhere(scopes.map(atSchoolLevel), MATRIX_STUDENT_SCOPE),
          yearVisibilityWhere(includeHistory),
        ),
      )
      .orderBy(asc(students.lastName), asc(students.firstName), asc(students.id));

    const studentIds = cohort.map((row) => row.studentId);
    const installmentRows = studentIds.length
      ? await db
          .select({
            studentId: feeInstallments.studentId,
            feeHeadId: feeInstallments.feeHeadId,
            amount: feeInstallments.amount,
            concessionAmount: feeInstallments.concessionAmount,
            netAmount: feeInstallments.netAmount,
            paidAmount: feeInstallments.paidAmount,
            dueDate: feeInstallments.dueDate,
            paymentStatus: feeInstallments.paymentStatus,
          })
          .from(feeInstallments)
          .where(
            and(
              eq(feeInstallments.academicYearId, year.id),
              inArray(feeInstallments.studentId, studentIds),
              scopeWhere(scopes.map(atSchoolLevel), INSTALLMENT_SCOPE),
            ),
          )
          .orderBy(asc(feeInstallments.dueDate), asc(feeInstallments.id))
      : [];

    const openingRows = studentIds.length
      ? await db
          .select({
            studentId: openingBalances.studentId,
            amount: openingBalances.amount,
            paidAmount: openingBalances.paidAmount,
            status: openingBalances.status,
            originAcademicYearId: openingBalances.originAcademicYearId,
          })
          .from(openingBalances)
          .where(
            and(
              eq(openingBalances.academicYearId, year.id),
              ne(openingBalances.status, "cancelled"),
              inArray(openingBalances.studentId, studentIds),
              scopeWhere(scopes.map(atSchoolLevel), MATRIX_OPENING_BALANCE_SCOPE),
            ),
          )
          .orderBy(asc(openingBalances.createdAt))
      : [];

    // Gap 13: the late fee frozen on the year's payments that still stand —
    // pending or cleared, the same payments whose principal paidAmount
    // counts. Bounced/reversed/cancelled ones are offset in the ledger.
    const lateFeeRows = studentIds.length
      ? await db
          .select({
            studentId: feePayments.studentId,
            lateFee: sql<string>`coalesce(sum(${feePayments.lateFeeAmount}), 0)::text`,
          })
          .from(feePayments)
          .where(
            and(
              eq(feePayments.academicYearId, year.id),
              inArray(feePayments.studentId, studentIds),
              inArray(feePayments.paymentStatus, ["pending", "cleared"]),
              scopeWhere(scopes.map(atSchoolLevel), PAYMENT_SCOPE),
            ),
          )
          .groupBy(feePayments.studentId)
      : [];
    const lateFeeCentsByStudent = new Map(
      lateFeeRows.map((r) => [r.studentId, toCents(r.lateFee)]),
    );
    let cohortLateFeeCents = 0n;

    const installmentsByStudent = new Map<string, MatrixInstallment[]>();
    for (const installment of installmentRows) {
      const rows = installmentsByStudent.get(installment.studentId) ?? [];
      rows.push(installment);
      installmentsByStudent.set(installment.studentId, rows);
    }

    const openingByStudent = new Map<string, MatrixOpeningBalanceRow[]>();
    for (const row of openingRows) {
      const rows = openingByStudent.get(row.studentId) ?? [];
      rows.push(row);
      openingByStudent.set(row.studentId, rows);
    }

    const monthNames = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const months = monthsBetween(year.startDate, year.endDate).map((month) => {
      const firstDate = isoOf(month.year, month.month, 1);
      const lastDate = isoOf(month.year, month.month, daysInMonth(month.year, month.month));
      return {
        key: `${month.year}-${String(month.month).padStart(2, "0")}`,
        year: month.year,
        month: month.month,
        label: `${monthNames[month.month - 1]} ${month.year}`,
        startDate: firstDate < year.startDate ? year.startDate : firstDate,
        endDate: lastDate > year.endDate ? year.endDate : lastDate,
      };
    });
    const monthAccumulators = new Map<string, MatrixAccumulator>(
      months.map((month) => [month.key, emptyMatrixAccumulator()]),
      );
    const monthStudentCounts = new Map<string, number>();
    const monthOutstandingCounts = new Map<string, number>();
    const asOf = new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
    const cohortAccumulator = emptyMatrixAccumulator();
    const cohortOpeningAccumulator = emptyOpeningBalanceAccumulator();
    const computedRows: FeeMatrixOutput["rows"] = [];

    const monthEnd = endOfMonthIso(asOf);
    let cohortDueNowCents = 0n;
    for (const cohortRow of cohort) {
      const studentInstallments = installmentsByStudent.get(cohortRow.studentId) ?? [];
      const rowAccumulator = emptyMatrixAccumulator();
      let rowDueNowCents = 0n;
      const cellAccumulators = new Map<string, MatrixAccumulator>(
        months.map((month) => [month.key, emptyMatrixAccumulator()]),
      );

      for (const installment of studentInstallments) {
        addMatrixInstallment(rowAccumulator, installment);
        if (installment.paymentStatus !== "cancelled" && installment.dueDate <= monthEnd) {
          rowDueNowCents += matrixInstallmentBalance(installment);
        }
        const month = installment.dueDate.slice(0, 7);
        const cellAccumulator = cellAccumulators.get(month);
        if (cellAccumulator) addMatrixInstallment(cellAccumulator, installment);
      }

      const rowOpeningAccumulator = emptyOpeningBalanceAccumulator();
      for (const openingRow of openingByStudent.get(cohortRow.studentId) ?? []) {
        addOpeningBalance(rowOpeningAccumulator, openingRow);
      }

      const lateFeeCents = lateFeeCentsByStudent.get(cohortRow.studentId) ?? 0n;
      cohortLateFeeCents += lateFeeCents;
      cohortDueNowCents += rowDueNowCents;
      const totals = {
        ...matrixAmounts(rowAccumulator, asOf),
        dueNowAmount: fromCents(rowDueNowCents),
        lateFeePaidAmount: fromCents(lateFeeCents),
      };
      const assignmentState: FeeMatrixOutput["rows"][number]["assignmentState"] =
        cohortRow.assignmentId === null ? "unassigned" : (cohortRow.assignmentStatus ?? "active");
      const generationState: FeeMatrixOutput["rows"][number]["generationState"] =
        cohortRow.assignmentId === null
          ? "not_assigned"
          : "generated";
      const row: FeeMatrixOutput["rows"][number] = {
        enrollmentStatus: cohortRow.enrollmentStatus,
        studentId: cohortRow.studentId,
        admissionNumber: cohortRow.admissionNumber,
        studentName: [cohortRow.firstName, cohortRow.middleName, cohortRow.lastName]
          .filter((part): part is string => Boolean(part))
          .join(" "),
        classId: cohortRow.classId,
        className: cohortRow.className,
        sectionId: cohortRow.sectionId,
        sectionName: cohortRow.sectionName,
        rollNumber: cohortRow.rollNumber,
        assignmentId: cohortRow.assignmentId,
        assignmentState,
        generationState,
        generatedInstallmentCount: studentInstallments.length,
        cells: months.map((month) => {
          const cell = matrixAmounts(
            cellAccumulators.get(month.key) ?? emptyMatrixAccumulator(),
            asOf,
          );
          return { ...cell, month: month.key };
        }),
        totals,
        openingBalance: openingBalanceSummary(rowOpeningAccumulator),
        paymentState: totals.paymentState,
        timingState: totals.timingState,
        oldestDueDate: totals.oldestDueDate,
      };

      // Someone who left stays listed only while they owe. Their paid amounts
      // still count towards the totals below.
      const stillListed =
        (ENROLLED_STATUSES as readonly string[]).includes(cohortRow.enrollmentStatus) ||
        matrixRowBalance(row) > 0n;
      if (stillListed) computedRows.push(row);
      mergeMatrixAccumulator(cohortAccumulator, rowAccumulator);
      mergeOpeningBalance(cohortOpeningAccumulator, rowOpeningAccumulator);
      for (const month of months) {
        const cellAccumulator = cellAccumulators.get(month.key);
        if (!cellAccumulator || cellAccumulator.activeInstallmentCount === 0) continue;
        const cohortMonth = monthAccumulators.get(month.key);
        if (!cohortMonth) continue;
        mergeMatrixAccumulator(cohortMonth, cellAccumulator);
        monthStudentCounts.set(month.key, (monthStudentCounts.get(month.key) ?? 0) + 1);
        if (cellAccumulator.balanceCents > 0n) {
          monthOutstandingCounts.set(month.key, (monthOutstandingCounts.get(month.key) ?? 0) + 1);
        }
      }
    }

    const cohortAmounts = matrixAmounts(cohortAccumulator, asOf);
    const cohortTotals = {
      ...cohortAmounts,
      dueNowAmount: fromCents(cohortDueNowCents),
      lateFeePaidAmount: fromCents(cohortLateFeeCents),
      studentCount: computedRows.length,
      assignedCount: computedRows.filter((row) => row.assignmentId !== null).length,
      notGeneratedCount: computedRows.filter((row) => row.generationState !== "generated").length,
      outstandingStudentCount: computedRows.filter((row) => matrixRowBalance(row) > 0n).length,
      openingBalance: openingBalanceSummary(cohortOpeningAccumulator),
    };
    const monthSummaries = months.map((month) => {
      const accumulator = monthAccumulators.get(month.key) ?? emptyMatrixAccumulator();
      const amounts = matrixAmounts(accumulator, asOf);
      return {
        month: month.key,
        studentCount: monthStudentCounts.get(month.key) ?? 0,
        outstandingStudentCount: monthOutstandingCounts.get(month.key) ?? 0,
        assessedAmount: amounts.assessedAmount,
        concessionAmount: amounts.concessionAmount,
        netAmount: amounts.netAmount,
        paidAmount: amounts.paidAmount,
        balanceAmount: amounts.balanceAmount,
        feeHeadCount: amounts.feeHeadCount,
        oldestDueDate: amounts.oldestDueDate,
      };
    });

    const view = input.view ?? "all";
    const filteredRows = computedRows.filter((row) => matrixRowMatchesView(row, view));
    filteredRows.sort((left, right) => matrixRowSort(left, right, input.sort ?? "student"));
    const page = input.page ?? 1;
    const pageSize = input.pageSize ?? 50;
    const total = filteredRows.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
    const start = (page - 1) * pageSize;
    const pageInfo = {
      page,
      pageSize,
      total,
      totalPages,
      hasPreviousPage: page > 1 && total > 0,
      hasNextPage: start + pageSize < total,
    };

    return {
      academicYear: {
        id: year.id,
        name: year.name,
        startDate: year.startDate,
        endDate: year.endDate,
      },
      months,
      rows: filteredRows.slice(start, start + pageSize),
      cohortTotals,
      monthSummaries,
      pageInfo,
    };
  }

  async getMatrixCell(
    scopes: DataScope[],
    input: FeeMatrixCellInput,
    includeHistory: boolean,
  ): Promise<FeeMatrixCellOutput | null> {
    const [year] = await db
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(
        and(
          eq(academicYears.id, input.academicYearId),
          scopeWhere(scopes.map(atSchoolLevel), MATRIX_YEAR_SCOPE),
          yearVisibilityWhere(includeHistory),
        ),
      );

    if (!year) return null;

    const [enrollment] = await db
      .select({ studentId: studentEnrollments.studentId })
      .from(studentEnrollments)
      .innerJoin(
        academicYears,
        and(
          eq(academicYears.id, studentEnrollments.academicYearId),
          eq(academicYears.organizationId, studentEnrollments.organizationId),
          eq(academicYears.schoolId, studentEnrollments.schoolId),
        ),
      )
      .innerJoin(
        students,
        and(
          eq(students.id, studentEnrollments.studentId),
          eq(students.organizationId, studentEnrollments.organizationId),
          eq(students.schoolId, studentEnrollments.schoolId),
        ),
      )
      .where(
        and(
          eq(studentEnrollments.academicYearId, input.academicYearId),
          eq(studentEnrollments.studentId, input.studentId),
          scopeWhere(scopes, MATRIX_ENROLLMENT_SCOPE),
          scopeWhere(scopes.map(atSchoolLevel), MATRIX_STUDENT_SCOPE),
          yearVisibilityWhere(includeHistory),
        ),
      );

    if (!enrollment) return null;

    const monthStart = `${input.month}-01`;
    const yearNumber = Number.parseInt(input.month.slice(0, 4), 10);
    const monthNumber = Number.parseInt(input.month.slice(5, 7), 10);
    const nextMonth =
      monthNumber === 12 ? isoOf(yearNumber + 1, 1, 1) : isoOf(yearNumber, monthNumber + 1, 1);
    const installmentRows = await db
      .select({
        id: feeInstallments.id,
        studentId: feeInstallments.studentId,
        description: feeInstallments.description,
        feeHeadId: feeInstallments.feeHeadId,
        feeHeadName: feeHeads.name,
        dueDate: feeInstallments.dueDate,
        amount: feeInstallments.amount,
        concessionAmount: feeInstallments.concessionAmount,
        netAmount: feeInstallments.netAmount,
        paidAmount: feeInstallments.paidAmount,
        paymentStatus: feeInstallments.paymentStatus,
      })
      .from(feeInstallments)
      .innerJoin(
        feeHeads,
        and(
          eq(feeHeads.id, feeInstallments.feeHeadId),
          eq(feeHeads.organizationId, feeInstallments.organizationId),
          eq(feeHeads.schoolId, feeInstallments.schoolId),
        ),
      )
      .where(
        and(
          eq(feeInstallments.academicYearId, input.academicYearId),
          eq(feeInstallments.studentId, input.studentId),
          sql`${feeInstallments.dueDate} >= ${monthStart}`,
          sql`${feeInstallments.dueDate} < ${nextMonth}`,
          inArray(feeInstallments.paymentStatus, ["unpaid", "partial", "paid", "waived"]),
          scopeWhere(scopes.map(atSchoolLevel), INSTALLMENT_SCOPE),
        ),
      )
      .orderBy(asc(feeInstallments.dueDate), asc(feeInstallments.id));

    const accumulator = emptyMatrixAccumulator();
    const installments = installmentRows.flatMap((installment) => {
      if (installment.paymentStatus === "cancelled") return [];
      addMatrixInstallment(accumulator, installment);
      return [
        {
          id: installment.id,
          description: installment.description,
          feeHeadId: installment.feeHeadId,
          feeHeadName: installment.feeHeadName,
          dueDate: installment.dueDate,
          amount: fromCents(toCents(installment.amount)),
          concessionAmount: fromCents(toCents(installment.concessionAmount)),
          netAmount: fromCents(toCents(installment.netAmount)),
          paidAmount: fromCents(toCents(installment.paidAmount)),
          balanceAmount: fromCents(matrixInstallmentBalance(installment)),
          paymentStatus: installment.paymentStatus,
        },
      ];
    });
    const asOf = new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);

    return {
      studentId: input.studentId,
      month: input.month,
      ...matrixAmounts(accumulator, asOf),
      installments,
    };
  }

  // -------------------------------------------------------------------------
  // Reads
  // -------------------------------------------------------------------------

  /** The accountant's due list — open installments for a year, or a student. */
  async listDues(
    scopes: DataScope[],
    academicYearId: string,
    filters: { studentId?: string; dueOnOrBefore?: string },
  ) {
    return db
      .select()
      .from(feeInstallments)
      .where(
        and(
          scopeWhere(scopes.map(atSchoolLevel), INSTALLMENT_SCOPE),
          eq(feeInstallments.academicYearId, academicYearId),
          filters.studentId ? eq(feeInstallments.studentId, filters.studentId) : undefined,
          filters.dueOnOrBefore
            ? sql`${feeInstallments.dueDate} <= ${filters.dueOnOrBefore}`
            : undefined,
          inArray(feeInstallments.paymentStatus, ["unpaid", "partial"]),
          // A due a concession covers whole has nothing left to collect.
          sql`${feeInstallments.netAmount} > ${feeInstallments.paidAmount}`,
        ),
      )
      .orderBy(asc(feeInstallments.dueDate));
  }

  /** A session's payments; or, with `academicYearId` null, one day's across sessions. */
  async listPayments(
    scopes: DataScope[],
    academicYearId: string | null,
    studentId?: string,
    paymentDate?: string,
  ): Promise<FeePaymentListRow[]> {
    const rows = await db
      .select({
        payment: feePayments,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        admissionNumber: students.admissionNumber,
        className: classes.name,
        sectionName: sections.name,
      })
      .from(feePayments)
      .innerJoin(
        students,
        and(eq(students.id, feePayments.studentId), eq(students.schoolId, feePayments.schoolId)),
      )
      .leftJoin(
        studentEnrollments,
        and(
          eq(studentEnrollments.studentId, feePayments.studentId),
          eq(studentEnrollments.academicYearId, feePayments.academicYearId),
          eq(studentEnrollments.schoolId, feePayments.schoolId),
        ),
      )
      .leftJoin(classes, eq(classes.id, studentEnrollments.classId))
      .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
      .where(
        and(
          scopeWhere(scopes.map(atSchoolLevel), PAYMENT_SCOPE),
          academicYearId ? eq(feePayments.academicYearId, academicYearId) : undefined,
          studentId ? eq(feePayments.studentId, studentId) : undefined,
          paymentDate ? eq(feePayments.paymentDate, paymentDate) : undefined,
        ),
      )
      .orderBy(asc(feePayments.paymentDate), asc(feePayments.createdAt));
    return rows.map((r) => ({
      ...r.payment,
      studentName: fullName(r),
      admissionNumber: r.admissionNumber,
      className: r.className,
      sectionName: r.sectionName,
    }));
  }

  /**
   * A payment with its allocations — the receipt's backing detail. Every
   * line is labelled here (fee head, description, due date; origin year for
   * a carried-forward portion) so a receipt never depends on a client cache.
   */
  async getPaymentDetail(scope: DataScope, paymentId: string): Promise<PaymentDetailOutput | null> {
    const [payment] = await db
      .select()
      .from(feePayments)
      .where(
        and(
          eq(feePayments.id, paymentId),
          scopeWhere(atSchoolLevel(scope), PAYMENT_SCOPE),
        ),
      );
    if (!payment) return null;

    const allocations = await db
      .select({
        installmentId: paymentAllocations.installmentId,
        amountAllocated: paymentAllocations.amountAllocated,
        feeHeadId: feeInstallments.feeHeadId,
        feeHeadName: feeHeads.name,
        description: feeInstallments.description,
        periodKey: feeInstallments.periodKey,
        dueDate: feeInstallments.dueDate,
        lateFeeAmount: paymentAllocations.lateFeeAmount,
        discountAmount: paymentAllocations.discountAmount,
      })
      .from(paymentAllocations)
      .innerJoin(
        feeInstallments,
        and(
          eq(feeInstallments.id, paymentAllocations.installmentId),
          eq(feeInstallments.schoolId, paymentAllocations.schoolId),
        ),
      )
      .innerJoin(
        feeHeads,
        and(
          eq(feeHeads.id, feeInstallments.feeHeadId),
          eq(feeHeads.schoolId, feeInstallments.schoolId),
        ),
      )
      .where(eq(paymentAllocations.paymentId, payment.id))
      .orderBy(
        asc(feeInstallments.dueDate),
        asc(feeHeads.name),
        asc(feeInstallments.periodKey),
      );

    const portions = await this.openingBalancePortions(db, payment);
    const balanceRows = portions.length
      ? await db
          .select({
            id: openingBalances.id,
            description: openingBalances.description,
            originAcademicYearId: openingBalances.originAcademicYearId,
            originAcademicYearName: academicYears.name,
          })
          .from(openingBalances)
          .leftJoin(academicYears, eq(academicYears.id, openingBalances.originAcademicYearId))
          .where(
            and(
              inArray(
                openingBalances.id,
                portions.map((p) => p.openingBalanceId),
              ),
              eq(openingBalances.schoolId, payment.schoolId),
            ),
          )
      : [];
    const balanceById = new Map(balanceRows.map((b) => [b.id, b]));
    const openingBalanceAllocations = portions.flatMap((p) => {
      const balance = balanceById.get(p.openingBalanceId);
      if (!balance) return [];
      return [
        {
          openingBalanceId: p.openingBalanceId,
          amountAllocated: p.amount,
          description: balance.description,
          originAcademicYearId: balance.originAcademicYearId,
          originAcademicYearName: balance.originAcademicYearName,
        },
      ];
    });

    return { payment, allocations, openingBalanceAllocations };
  }

  /**
   * THE LEDGER READ (hard rule 3's reason for existing): the single table
   * accountants query, per year, optionally per student. Append-only, so
   * there is no "history" question here — every row is history. Each row
   * carries its `cashEffect` (ADR-049) so Money in/out never counts a
   * receivable, and its student label so the list needs no lookup.
   */
  async listLedger(
    scopes: DataScope[],
    academicYearId: string,
    studentId?: string,
  ): Promise<FinancialTransactionListRow[]> {
    const rows = await db
      .select({
        row: financialTransactions,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        admissionNumber: students.admissionNumber,
        className: classes.name,
        sectionName: sections.name,
      })
      .from(financialTransactions)
      .leftJoin(
        students,
        and(
          eq(students.id, financialTransactions.studentId),
          eq(students.schoolId, financialTransactions.schoolId),
        ),
      )
      .leftJoin(
        studentEnrollments,
        and(
          eq(studentEnrollments.studentId, financialTransactions.studentId),
          eq(studentEnrollments.academicYearId, financialTransactions.academicYearId),
          eq(studentEnrollments.schoolId, financialTransactions.schoolId),
        ),
      )
      .leftJoin(classes, eq(classes.id, studentEnrollments.classId))
      .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
      .where(
        and(
          scopeWhere(scopes.map(atSchoolLevel), LEDGER_SCOPE),
          eq(financialTransactions.academicYearId, academicYearId),
          studentId ? eq(financialTransactions.studentId, studentId) : undefined,
        ),
      )
      .orderBy(asc(financialTransactions.transactionDate), asc(financialTransactions.createdAt));
    return rows.map((r) => ({
      ...r.row,
      cashEffect: ledgerCashEffect(r.row),
      studentName: r.firstName === null ? null : fullName({ ...r, firstName: r.firstName }),
      admissionNumber: r.admissionNumber,
      className: r.className,
      sectionName: r.sectionName,
    }));
  }

  /** Assignments feed the dues screen's student selector. */
  async getAssignmentForStudent(scope: DataScope, studentId: string, academicYearId: string) {
    const [assignment] = await db
      .select()
      .from(studentFeeAssignments)
      .where(
        and(
          eq(studentFeeAssignments.studentId, studentId),
          eq(studentFeeAssignments.academicYearId, academicYearId),
          scopeWhere(atSchoolLevel(scope), {
            organizationId: studentFeeAssignments.organizationId,
            schoolId: studentFeeAssignments.schoolId,
          }),
        ),
      );
    return assignment ?? null;
  }
}

export const feesCollectionService = new FeesCollectionService();

type NotifyTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Paid today or in the two days before (India time). */
function isRecentPayment(paymentDate: string): boolean {
  const cutoff = new Date(`${todayInIst()}T00:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - 2);
  return paymentDate >= cutoff.toISOString().slice(0, 10);
}

/** The parent's "payment received". The key makes a cleared cheque and its own record notify once. */
async function notifyFeeReceived(
  tx: NotifyTx,
  payment: { id: string; organizationId: string; schoolId: string; studentId: string },
) {
  await notificationService.emit(tx, {
    kind: "fees.received",
    organizationId: payment.organizationId,
    schoolId: payment.schoolId,
    studentId: payment.studentId,
    // The family receipt screen (/family/payment/[id]) reads a payment id.
    sourceId: payment.id,
    dedupeKey: `fees.received:${payment.id}`,
  });
}
