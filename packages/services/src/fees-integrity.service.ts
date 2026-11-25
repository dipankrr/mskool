import { db } from "@repo/db";
import {
  feeInstallments,
  feePayments,
  feeRefunds,
  financialTransactions,
  openingBalances,
  paymentAllocations,
  terms,
} from "@repo/db/schema";
import { and, asc, eq, inArray } from "drizzle-orm";
import { monthsBetween, toCents } from "./fees-maths";

/**
 * THE FEE RULES AS CHECKS (`docs/design/fee-rules.md`).
 *
 * Each check reads stored rows only and returns the rows that break a rule, so
 * the same code backs the random-sequence test and the daily production check.
 * A clean school returns an empty list. Nothing here writes.
 */
export interface FeeRuleBreak {
  /** The rule's number on the rules page, e.g. "R1". */
  rule: string;
  studentId: string | null;
  message: string;
}

const LIVE = new Set(["unpaid", "partial", "paid"]);
const STANDING = new Set(["pending", "cleared"]);
/** Ledger types that change what is owed, not cash. */
const NON_CASH = new Set(["concession_applied", "waiver_applied", "opening_balance"]);

type Filter = { schoolId: string; studentIds?: string[] };

/** "2026-04" → the month; "q:2026-04" → three; "h:" → six; a term → its months. */
function monthsOf(
  periodKey: string,
  termMonths: Map<string, string[]>,
): string[] {
  if (/^\d{4}-\d{2}$/.test(periodKey)) return [periodKey];
  const match = /^(q|h):(\d{4})-(\d{2})$/.exec(periodKey);
  if (match) {
    const size = match[1] === "q" ? 3 : 6;
    let year = Number(match[2]);
    let month = Number(match[3]);
    const out: string[] = [];
    for (let i = 0; i < size; i++) {
      out.push(`${year}-${String(month).padStart(2, "0")}`);
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
    return out;
  }
  if (periodKey.startsWith("term:")) return termMonths.get(periodKey.slice(5)) ?? [];
  return [];
}

export class FeesIntegrityService {
  /** Every check, for one school (optionally only some students). */
  async check(filter: Filter): Promise<FeeRuleBreak[]> {
    const dues = await this.loadDues(filter);
    const payments = await this.loadPayments(filter);
    const balances = await this.loadBalances(filter);
    return [
      ...(await this.oneChargePerMonth(dues)),
      ...this.duesAddUp(dues),
      ...(await this.paidMatchesRecords(filter, dues, balances, payments)),
      ...(await this.paymentsAddUp(payments)),
      ...(await this.ledgerCashAgrees(filter, payments)),
    ];
  }

  private async loadDues(filter: Filter) {
    return db
      .select()
      .from(feeInstallments)
      .where(
        and(
          eq(feeInstallments.schoolId, filter.schoolId),
          filter.studentIds ? inArray(feeInstallments.studentId, filter.studentIds) : undefined,
        ),
      );
  }

  private async loadPayments(filter: Filter) {
    return db
      .select()
      .from(feePayments)
      .where(
        and(
          eq(feePayments.schoolId, filter.schoolId),
          filter.studentIds ? inArray(feePayments.studentId, filter.studentIds) : undefined,
        ),
      );
  }

  private async loadBalances(filter: Filter) {
    return db
      .select()
      .from(openingBalances)
      .where(
        and(
          eq(openingBalances.schoolId, filter.schoolId),
          filter.studentIds ? inArray(openingBalances.studentId, filter.studentIds) : undefined,
        ),
      );
  }

  /** R1: never two live dues of one fee type covering the same month. */
  private async oneChargePerMonth(dues: (typeof feeInstallments.$inferSelect)[]) {
    const out: FeeRuleBreak[] = [];
    const termIds = [
      ...new Set(dues.filter((d) => d.periodKey.startsWith("term:")).map((d) => d.periodKey.slice(5))),
    ];
    const termMonths = new Map<string, string[]>();
    if (termIds.length > 0) {
      const rows = await db
        .select({ id: terms.id, startDate: terms.startDate, endDate: terms.endDate })
        .from(terms)
        .where(inArray(terms.id, termIds));
      for (const row of rows) {
        termMonths.set(
          row.id,
          monthsBetween(row.startDate, row.endDate).map(
            (m) => `${m.year}-${String(m.month).padStart(2, "0")}`,
          ),
        );
      }
    }
    const seen = new Map<string, string>();
    for (const due of dues) {
      if (!LIVE.has(due.paymentStatus)) continue;
      const owner = due.studentFeeAssignmentId ?? `student:${due.studentId}:${due.academicYearId}`;
      for (const month of monthsOf(due.periodKey, termMonths)) {
        const key = `${owner}|${due.feeHeadId}|${month}`;
        const other = seen.get(key);
        if (other && other !== due.periodKey) {
          out.push({
            rule: "R1",
            studentId: due.studentId,
            message: `Two live dues of one fee cover ${month}: ${other} and ${due.periodKey}.`,
          });
        } else {
          seen.set(key, due.periodKey);
        }
      }
    }
    return out;
  }

  /** R7, R10, R18: a due's own numbers. */
  private duesAddUp(dues: (typeof feeInstallments.$inferSelect)[]) {
    const out: FeeRuleBreak[] = [];
    for (const due of dues) {
      const amount = toCents(due.amount);
      const net = toCents(due.netAmount);
      const paid = toCents(due.paidAmount);
      if (net !== amount - toCents(due.concessionAmount) - toCents(due.discountAmount) || net < 0n) {
        out.push({ rule: "R7", studentId: due.studentId, message: `Due ${due.periodKey} net is wrong.` });
      }
      if (LIVE.has(due.paymentStatus) && paid > net) {
        out.push({ rule: "R10", studentId: due.studentId, message: `Due ${due.periodKey} is overpaid.` });
      }
      if (!LIVE.has(due.paymentStatus) && paid !== 0n) {
        out.push({
          rule: "R18",
          studentId: due.studentId,
          message: `Due ${due.periodKey} is ${due.paymentStatus} but has money on it.`,
        });
      }
      const expected =
        paid === 0n ? "unpaid" : paid >= net ? "paid" : "partial";
      if (LIVE.has(due.paymentStatus) && due.paymentStatus !== expected && !(net === 0n && paid === 0n)) {
        out.push({
          rule: "R10",
          studentId: due.studentId,
          message: `Due ${due.periodKey} says ${due.paymentStatus}, its money says ${expected}.`,
        });
      }
    }
    return out;
  }

  /**
   * R9: what each due and previous-dues entry shows as paid equals what standing
   * payments put on it, after refunds. Refunds come off a payment's lines in a
   * fixed order (dues by date, then previous dues), the same order the service
   * uses, so the split can be worked out again from stored rows.
   */
  private async paidMatchesRecords(
    filter: Filter,
    dues: (typeof feeInstallments.$inferSelect)[],
    balances: (typeof openingBalances.$inferSelect)[],
    payments: (typeof feePayments.$inferSelect)[],
  ) {
    const out: FeeRuleBreak[] = [];
    if (payments.length === 0 && dues.every((d) => toCents(d.paidAmount) === 0n)) return out;

    const ids = payments.map((p) => p.id);
    const allocations =
      ids.length === 0
        ? []
        : await db
            .select({
              paymentId: paymentAllocations.paymentId,
              installmentId: paymentAllocations.installmentId,
              amount: paymentAllocations.amountAllocated,
              dueDate: feeInstallments.dueDate,
            })
            .from(paymentAllocations)
            .innerJoin(feeInstallments, eq(feeInstallments.id, paymentAllocations.installmentId))
            .where(inArray(paymentAllocations.paymentId, ids))
            .orderBy(asc(feeInstallments.dueDate), asc(paymentAllocations.installmentId));
    const refunds =
      ids.length === 0
        ? []
        : await db
            .select({
              paymentId: feeRefunds.originalPaymentId,
              amount: feeRefunds.refundAmount,
              reopensDues: feeRefunds.reopensDues,
            })
            .from(feeRefunds)
            .where(inArray(feeRefunds.originalPaymentId, ids));
    const portions = await db
      .select({
        receiptNumber: financialTransactions.receiptNumber,
        academicYearId: financialTransactions.academicYearId,
        balanceId: financialTransactions.referenceId,
        amount: financialTransactions.amount,
      })
      .from(financialTransactions)
      .where(
        and(
          eq(financialTransactions.schoolId, filter.schoolId),
          eq(financialTransactions.transactionType, "opening_balance_payment"),
          filter.studentIds ? inArray(financialTransactions.studentId, filter.studentIds) : undefined,
        ),
      )
      .orderBy(asc(financialTransactions.createdAt), asc(financialTransactions.id));

    const expectedDue = new Map<string, bigint>();
    const expectedBalance = new Map<string, bigint>();
    for (const payment of payments) {
      const lines: { kind: "due" | "balance"; id: string; held: bigint }[] = [
        ...allocations
          .filter((a) => a.paymentId === payment.id)
          .map((a) => ({ kind: "due" as const, id: a.installmentId, held: toCents(a.amount) })),
        ...portions
          .filter(
            (p) =>
              p.receiptNumber === payment.receiptNumber &&
              p.academicYearId === payment.academicYearId &&
              p.balanceId,
          )
          .map((p) => ({ kind: "balance" as const, id: p.balanceId as string, held: toCents(p.amount) })),
      ];
      let refunded = refunds
        .filter((r) => r.paymentId === payment.id && r.reopensDues)
        .reduce((acc, r) => acc + toCents(r.amount), 0n);
      for (const line of lines) {
        if (refunded <= 0n) break;
        const take = line.held < refunded ? line.held : refunded;
        line.held -= take;
        refunded -= take;
      }
      if (!STANDING.has(payment.paymentStatus)) continue;
      for (const line of lines) {
        const map = line.kind === "due" ? expectedDue : expectedBalance;
        map.set(line.id, (map.get(line.id) ?? 0n) + line.held);
      }
    }

    for (const due of dues) {
      const want = expectedDue.get(due.id) ?? 0n;
      if (toCents(due.paidAmount) !== want) {
        out.push({
          rule: "R9",
          studentId: due.studentId,
          message: `Due ${due.periodKey} shows ${due.paidAmount} paid; its payments say ${Number(want) / 100}.`,
        });
      }
    }
    for (const balance of balances) {
      const want = expectedBalance.get(balance.id) ?? 0n;
      if (toCents(balance.paidAmount) !== want) {
        out.push({
          rule: "R9",
          studentId: balance.studentId,
          message: `Previous dues ${balance.id} show ${balance.paidAmount} paid; payments say ${Number(want) / 100}.`,
        });
      }
    }
    return out;
  }

  /** R11: a payment's amount and late fee are the sums of its lines. */
  private async paymentsAddUp(payments: (typeof feePayments.$inferSelect)[]) {
    const out: FeeRuleBreak[] = [];
    if (payments.length === 0) return out;
    const allocations = await db
      .select({
        paymentId: paymentAllocations.paymentId,
        amount: paymentAllocations.amountAllocated,
        lateFee: paymentAllocations.lateFeeAmount,
      })
      .from(paymentAllocations)
      .where(
        inArray(
          paymentAllocations.paymentId,
          payments.map((p) => p.id),
        ),
      );
    const portions = await db
      .select({
        receiptNumber: financialTransactions.receiptNumber,
        schoolId: financialTransactions.schoolId,
        amount: financialTransactions.amount,
      })
      .from(financialTransactions)
      .where(
        and(
          inArray(
            financialTransactions.receiptNumber,
            payments.map((p) => p.receiptNumber),
          ),
          eq(financialTransactions.transactionType, "opening_balance_payment"),
        ),
      );
    for (const payment of payments) {
      const mine = allocations.filter((a) => a.paymentId === payment.id);
      const principal =
        mine.reduce((acc, a) => acc + toCents(a.amount), 0n) +
        portions
          .filter((p) => p.receiptNumber === payment.receiptNumber && p.schoolId === payment.schoolId)
          .reduce((acc, p) => acc + toCents(p.amount), 0n);
      if (principal !== toCents(payment.amount)) {
        out.push({
          rule: "R11",
          studentId: payment.studentId,
          message: `Receipt ${payment.receiptNumber} is ${payment.amount}; its lines add to ${Number(principal) / 100}.`,
        });
      }
      const late = mine.reduce((acc, a) => acc + toCents(a.lateFee), 0n);
      if (late !== toCents(payment.lateFeeAmount)) {
        out.push({
          rule: "R11",
          studentId: payment.studentId,
          message: `Receipt ${payment.receiptNumber} late fee ${payment.lateFeeAmount}; its lines add to ${Number(late) / 100}.`,
        });
      }
    }
    return out;
  }

  /**
   * R20: the ledger's cash for each receipt is what the receipt took in less its
   * refunds while it stands, and nothing once it has been undone.
   */
  private async ledgerCashAgrees(filter: Filter, payments: (typeof feePayments.$inferSelect)[]) {
    const out: FeeRuleBreak[] = [];
    if (payments.length === 0) return out;
    const rows = await db
      .select({
        receiptNumber: financialTransactions.receiptNumber,
        type: financialTransactions.transactionType,
        direction: financialTransactions.direction,
        amount: financialTransactions.amount,
      })
      .from(financialTransactions)
      .where(
        and(
          eq(financialTransactions.schoolId, filter.schoolId),
          inArray(
            financialTransactions.receiptNumber,
            payments.map((p) => p.receiptNumber),
          ),
        ),
      );
    const refunds = await db
      .select({ paymentId: feeRefunds.originalPaymentId, amount: feeRefunds.refundAmount })
      .from(feeRefunds)
      .where(
        inArray(
          feeRefunds.originalPaymentId,
          payments.map((p) => p.id),
        ),
      );
    for (const payment of payments) {
      const cash = rows
        .filter((r) => r.receiptNumber === payment.receiptNumber && !NON_CASH.has(r.type))
        .reduce((acc, r) => acc + (r.direction === "credit" ? 1n : -1n) * toCents(r.amount), 0n);
      const refunded = refunds
        .filter((r) => r.paymentId === payment.id)
        .reduce((acc, r) => acc + toCents(r.amount), 0n);
      const want = STANDING.has(payment.paymentStatus)
        ? toCents(payment.amount) + toCents(payment.lateFeeAmount) - refunded
        : 0n;
      if (cash !== want) {
        out.push({
          rule: "R20",
          studentId: payment.studentId,
          message: `Receipt ${payment.receiptNumber} (${payment.paymentStatus}): ledger cash ${Number(cash) / 100}, should be ${Number(want) / 100}.`,
        });
      }
    }
    return out;
  }

  /** Every school with any dues or payments, for the daily check. */
  async schoolsToCheck(): Promise<string[]> {
    const rows = await db
      .selectDistinct({ schoolId: feeInstallments.schoolId })
      .from(feeInstallments);
    const paid = await db.selectDistinct({ schoolId: feePayments.schoolId }).from(feePayments);
    return [...new Set([...rows, ...paid].map((r) => r.schoolId))];
  }

  /** The daily check across every school. Returns the breaks, worst first. */
  async checkAll(): Promise<{ schools: number; breaks: (FeeRuleBreak & { schoolId: string })[] }> {
    const schoolIds = await this.schoolsToCheck();
    const breaks: (FeeRuleBreak & { schoolId: string })[] = [];
    for (const schoolId of schoolIds) {
      for (const b of await this.check({ schoolId })) breaks.push({ ...b, schoolId });
    }
    return { schools: schoolIds.length, breaks };
  }
}

export const feesIntegrityService = new FeesIntegrityService();
