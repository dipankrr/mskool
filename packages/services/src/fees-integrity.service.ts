import { getRedis } from "@repo/authz";
import { db } from "@repo/db";
import {
  feeInstallments,
  feePayments,
  feeRefunds,
  financialTransactions,
  openingBalances,
  paymentAllocations,
  studentEnrollments,
  studentFeeAssignments,
  terms,
} from "@repo/db/schema";
import { and, asc, desc, eq, inArray, sql, type AnyColumn } from "drizzle-orm";
import { LEFT_STATUSES, todayInIst } from "./enrollment-status";
import { awayRangesOf } from "./fees-billing.service";
import { periodSpanOf, toCents, wholeInsideAway } from "./fees-maths";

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
/** Rows by a key. A school has tens of thousands of payment lines: never search them per payment. */
function groupBy<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const list = out.get(key);
    if (list) list.push(row);
    else out.set(key, [row]);
  }
  return out;
}

/**
 * `in` for a list as long as a school's payments: one array value, since a
 * statement takes at most 65,535 separate ones.
 */
function anyOf(column: AnyColumn, values: string[]) {
  return sql`${column} = any(${sql.param(values)}::${sql.raw(column.getSQLType() === "uuid" ? "uuid" : "text")}[])`;
}

/** Ledger types that change what is owed, not cash. */
const NON_CASH = new Set(["concession_applied", "waiver_applied", "opening_balance"]);

type Filter = { schoolId: string; studentIds?: string[] };
type Exec = Pick<typeof db, "select" | "selectDistinct">;

/**
 * A period as dates: a month, a quarter or half-year from its first month, a
 * term. Once-a-year and one-off charges have no span here (R1 is about
 * recurring periods). The same helper billing uses, so the check can't drift
 * from it; unclamped, since overlap doesn't depend on the session's edges.
 */
const UNBOUNDED = { startDate: "0000-01-01", endDate: "9999-12-31" };
function spanOf(
  periodKey: string,
  termSpans: Map<string, { start: string; end: string }>,
): { start: string; end: string } | null {
  if (periodKey === "once") return null;
  if (periodKey.startsWith("term:")) return termSpans.get(periodKey.slice(5)) ?? null;
  const span = periodSpanOf(periodKey, UNBOUNDED, new Map());
  return span ? { start: span.startDate, end: span.endDate } : null;
}

export class FeesIntegrityService {
  /** Every check, for one school (optionally only some students). */
  async check(filter: Filter): Promise<FeeRuleBreak[]> {
    // One snapshot: a payment saved halfway through the reads would otherwise
    // show up in some tables and not others, and look like a broken rule.
    return db.transaction(
      async (x) => {
        const dues = await this.loadDues(x, filter);
        const payments = await this.loadPayments(x, filter);
        const balances = await this.loadBalances(x, filter);
        return [
          ...(await this.oneChargePerMonth(x, dues)),
          ...this.duesAddUp(dues),
          ...(await this.paidMatchesRecords(x, filter, dues, balances, payments)),
          ...(await this.paymentsAddUp(x, payments)),
          ...(await this.ledgerCashAgrees(x, filter, payments)),
          ...(await this.givenOffAgrees(x, filter, dues, payments)),
          ...(await this.nothingForTimeAway(x, dues)),
        ];
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
  }

  private async loadDues(x: Exec, filter: Filter) {
    return x
      .select()
      .from(feeInstallments)
      .where(
        and(
          eq(feeInstallments.schoolId, filter.schoolId),
          filter.studentIds ? inArray(feeInstallments.studentId, filter.studentIds) : undefined,
        ),
      );
  }

  private async loadPayments(x: Exec, filter: Filter) {
    return x
      .select()
      .from(feePayments)
      .where(
        and(
          eq(feePayments.schoolId, filter.schoolId),
          filter.studentIds ? inArray(feePayments.studentId, filter.studentIds) : undefined,
        ),
      );
  }

  private async loadBalances(x: Exec, filter: Filter) {
    return x
      .select()
      .from(openingBalances)
      .where(
        and(
          eq(openingBalances.schoolId, filter.schoolId),
          filter.studentIds ? inArray(openingBalances.studentId, filter.studentIds) : undefined,
        ),
      );
  }

  /**
   * R1: never two live dues of one fee type covering the same days. By dates,
   * not months: two terms that meet mid-October both touch October, rightly.
   */
  private async termSpans(x: Exec, dues: { periodKey: string }[]) {
    const termIds = [
      ...new Set(dues.filter((d) => d.periodKey.startsWith("term:")).map((d) => d.periodKey.slice(5))),
    ];
    const termSpans = new Map<string, { start: string; end: string }>();
    if (termIds.length > 0) {
      const rows = await x
        .select({ id: terms.id, startDate: terms.startDate, endDate: terms.endDate })
        .from(terms)
        .where(inArray(terms.id, termIds));
      for (const row of rows) termSpans.set(row.id, { start: row.startDate, end: row.endDate });
    }
    return termSpans;
  }

  private async oneChargePerMonth(x: Exec, dues: (typeof feeInstallments.$inferSelect)[]) {
    const out: FeeRuleBreak[] = [];
    const termSpans = await this.termSpans(x, dues);
    const groups = new Map<string, { periodKey: string; start: string; end: string; studentId: string }[]>();
    for (const due of dues) {
      if (!LIVE.has(due.paymentStatus)) continue;
      const span = spanOf(due.periodKey, termSpans);
      if (!span) continue;
      const owner = due.studentFeeAssignmentId ?? `student:${due.studentId}:${due.academicYearId}`;
      const key = `${owner}|${due.feeHeadId}`;
      groups.set(key, [...(groups.get(key) ?? []), { periodKey: due.periodKey, ...span, studentId: due.studentId }]);
    }
    for (const spans of groups.values()) {
      spans.sort((a, b) => a.start.localeCompare(b.start));
      // The span reaching furthest so far: a half-year can overlap more than
      // the period right after it.
      let reach = spans[0];
      for (const cur of spans.slice(1)) {
        if (reach && reach.periodKey !== cur.periodKey && cur.start <= reach.end) {
          out.push({
            rule: "R1",
            studentId: cur.studentId,
            message: `Two live dues of one fee cover the same days: ${reach.periodKey} and ${cur.periodKey}.`,
          });
        }
        if (!reach || cur.end > reach.end) reach = cur;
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
   * fixed order (dues newest first, then previous dues), the same order the service
   * uses, so the split can be worked out again from stored rows.
   */
  private async paidMatchesRecords(
    x: Exec,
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
        : await x
            .select({
              paymentId: paymentAllocations.paymentId,
              installmentId: paymentAllocations.installmentId,
              amount: paymentAllocations.amountAllocated,
              dueDate: feeInstallments.dueDate,
            })
            .from(paymentAllocations)
            .innerJoin(feeInstallments, eq(feeInstallments.id, paymentAllocations.installmentId))
            .where(anyOf(paymentAllocations.paymentId, ids))
            .orderBy(desc(feeInstallments.dueDate), desc(paymentAllocations.installmentId));
    const refunds =
      ids.length === 0
        ? []
        : await x
            .select({
              paymentId: feeRefunds.originalPaymentId,
              amount: feeRefunds.refundAmount,
              reopensDues: feeRefunds.reopensDues,
            })
            .from(feeRefunds)
            .where(anyOf(feeRefunds.originalPaymentId, ids));
    const portions = await x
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

    const allocationsOf = groupBy(allocations, (a) => a.paymentId);
    const portionsOf = groupBy(portions, (p) => `${p.receiptNumber}|${p.academicYearId}`);
    const refundsOf = groupBy(refunds, (r) => r.paymentId);
    const expectedDue = new Map<string, bigint>();
    const expectedBalance = new Map<string, bigint>();
    for (const payment of payments) {
      const lines: { kind: "due" | "balance"; id: string; held: bigint }[] = [
        ...(allocationsOf.get(payment.id) ?? [])
          .map((a) => ({ kind: "due" as const, id: a.installmentId, held: toCents(a.amount) })),
        ...(portionsOf.get(`${payment.receiptNumber}|${payment.academicYearId}`) ?? [])
          .filter((p) => p.balanceId)
          .map((p) => ({ kind: "balance" as const, id: p.balanceId as string, held: toCents(p.amount) })),
      ];
      let refunded = (refundsOf.get(payment.id) ?? [])
        .filter((r) => r.reopensDues)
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
  private async paymentsAddUp(x: Exec, payments: (typeof feePayments.$inferSelect)[]) {
    const out: FeeRuleBreak[] = [];
    if (payments.length === 0) return out;
    const allocations = await x
      .select({
        paymentId: paymentAllocations.paymentId,
        amount: paymentAllocations.amountAllocated,
        lateFee: paymentAllocations.lateFeeAmount,
      })
      .from(paymentAllocations)
      .where(
        anyOf(
          paymentAllocations.paymentId,
          payments.map((p) => p.id),
        ),
      );
    const portions = await x
      .select({
        receiptNumber: financialTransactions.receiptNumber,
        schoolId: financialTransactions.schoolId,
        amount: financialTransactions.amount,
      })
      .from(financialTransactions)
      .where(
        and(
          anyOf(
            financialTransactions.receiptNumber,
            payments.map((p) => p.receiptNumber),
          ),
          eq(financialTransactions.transactionType, "opening_balance_payment"),
        ),
      );
    const allocationsOf = groupBy(allocations, (a) => a.paymentId);
    const portionsOf = groupBy(portions, (p) => `${p.receiptNumber}|${p.schoolId}`);
    for (const payment of payments) {
      const mine = allocationsOf.get(payment.id) ?? [];
      const principal =
        mine.reduce((acc, a) => acc + toCents(a.amount), 0n) +
        (portionsOf.get(`${payment.receiptNumber}|${payment.schoolId}`) ?? [])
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
  private async ledgerCashAgrees(x: Exec, filter: Filter, payments: (typeof feePayments.$inferSelect)[]) {
    const out: FeeRuleBreak[] = [];
    if (payments.length === 0) return out;
    const rows = await x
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
          anyOf(
            financialTransactions.receiptNumber,
            payments.map((p) => p.receiptNumber),
          ),
        ),
      );
    const refunds = await x
      .select({ paymentId: feeRefunds.originalPaymentId, amount: feeRefunds.refundAmount })
      .from(feeRefunds)
      .where(
        anyOf(
          feeRefunds.originalPaymentId,
          payments.map((p) => p.id),
        ),
      );
    const rowsOf = groupBy(rows, (r) => r.receiptNumber ?? "");
    const refundsOf = groupBy(refunds, (r) => r.paymentId);
    for (const payment of payments) {
      const cash = (rowsOf.get(payment.receiptNumber) ?? [])
        .filter((r) => !NON_CASH.has(r.type))
        .reduce((acc, r) => acc + (r.direction === "credit" ? 1n : -1n) * toCents(r.amount), 0n);
      const refunded = (refundsOf.get(payment.id) ?? [])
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

  /**
   * R31: what was given off adds up three ways. A due's discount is what standing
   * receipts gave it (plus what was written off for time away); and the ledger's
   * discounts, concessions and waivers are what receipts and dues say.
   */
  private async givenOffAgrees(
    x: Exec,
    filter: Filter,
    dues: (typeof feeInstallments.$inferSelect)[],
    payments: (typeof feePayments.$inferSelect)[],
  ) {
    const out: FeeRuleBreak[] = [];
    const add = (map: Map<string, bigint>, key: string, cents: bigint) => map.set(key, (map.get(key) ?? 0n) + cents);

    const standing = new Set(payments.filter((p) => STANDING.has(p.paymentStatus)).map((p) => p.id));
    const onDue = new Map<string, bigint>();
    if (standing.size > 0) {
      const rows = await x
        .select({
          installmentId: paymentAllocations.installmentId,
          paymentId: paymentAllocations.paymentId,
          discount: paymentAllocations.discountAmount,
        })
        .from(paymentAllocations)
        .where(eq(paymentAllocations.schoolId, filter.schoolId));
      for (const row of rows) if (standing.has(row.paymentId)) add(onDue, row.installmentId, toCents(row.discount));
    }
    for (const due of dues) {
      const given = toCents(due.discountAmount) - toCents(due.awayWrittenOff);
      if (given !== (onDue.get(due.id) ?? 0n)) {
        out.push({
          rule: "R31",
          studentId: due.studentId,
          message: `Due ${due.periodKey} has ${Number(given) / 100} off; its receipts gave ${Number(onDue.get(due.id) ?? 0n) / 100}.`,
        });
      }
    }

    const discounts = new Map<string, bigint>();
    for (const p of payments) if (standing.has(p.id)) add(discounts, p.studentId, toCents(p.discountAmount));
    const concessions = new Map<string, bigint>();
    const waivers = new Map<string, bigint>();
    for (const due of dues) {
      if (due.paymentStatus !== "cancelled" && due.studentFeeAssignmentId) {
        add(concessions, due.studentId, toCents(due.concessionAmount));
      }
      add(waivers, due.studentId, toCents(due.awayWrittenOff));
      if (due.paymentStatus === "waived") add(waivers, due.studentId, toCents(due.netAmount));
    }
    const ledger = await x
      .select({
        studentId: financialTransactions.studentId,
        type: financialTransactions.transactionType,
        table: financialTransactions.referenceTable,
        direction: financialTransactions.direction,
        amount: financialTransactions.amount,
      })
      .from(financialTransactions)
      .where(
        and(
          eq(financialTransactions.schoolId, filter.schoolId),
          inArray(financialTransactions.transactionType, ["concession_applied", "waiver_applied"]),
          filter.studentIds ? inArray(financialTransactions.studentId, filter.studentIds) : undefined,
        ),
      );
    const posted = { discounts: new Map<string, bigint>(), concessions: new Map<string, bigint>(), waivers: new Map<string, bigint>() };
    for (const row of ledger) {
      if (!row.studentId) continue;
      const kind =
        row.type === "waiver_applied" ? "waivers" : row.table === "student_fee_assignments" ? "concessions" : "discounts";
      add(posted[kind], row.studentId, (row.direction === "debit" ? 1n : -1n) * toCents(row.amount));
    }
    for (const [kind, want] of [
      ["discounts", discounts],
      ["concessions", concessions],
      ["waivers", waivers],
    ] as const) {
      for (const studentId of new Set([...want.keys(), ...posted[kind].keys()])) {
        const a = posted[kind].get(studentId) ?? 0n;
        const b = want.get(studentId) ?? 0n;
        if (a !== b) {
          out.push({
            rule: "R31",
            studentId,
            message: `The ledger has ${Number(a) / 100} of ${kind}; the fees say ${Number(b) / 100}.`,
          });
        }
      }
    }
    return out;
  }

  /** R3: nothing is owed for a period the student was wholly away for, or has left before. */
  private async nothingForTimeAway(x: Exec, dues: (typeof feeInstallments.$inferSelect)[]) {
    const out: FeeRuleBreak[] = [];
    const open = dues.filter(
      (d) =>
        (d.paymentStatus === "unpaid" || d.paymentStatus === "partial") &&
        d.studentFeeAssignmentId !== null &&
        toCents(d.netAmount) > toCents(d.paidAmount),
    );
    const ids = [...new Set(open.map((d) => d.studentFeeAssignmentId as string))];
    if (ids.length === 0) return out;
    const records = await x
      .select({
        id: studentFeeAssignments.id,
        pauses: studentFeeAssignments.pauses,
        status: studentEnrollments.enrollmentStatus,
        leftOn: studentEnrollments.leftOn,
        leavingHistory: studentEnrollments.leavingHistory,
      })
      .from(studentFeeAssignments)
      .innerJoin(studentEnrollments, eq(studentEnrollments.id, studentFeeAssignments.enrollmentId))
      .where(anyOf(studentFeeAssignments.id, ids));
    const awayOf = new Map(
      records.map((r) => {
        const away = awayRangesOf(r.leavingHistory, r.pauses);
        if (r.leftOn && (LEFT_STATUSES as readonly string[]).includes(r.status)) away.push({ from: r.leftOn, to: null });
        return [r.id, away] as const;
      }),
    );
    const termSpans = await this.termSpans(x, open);
    for (const due of open) {
      const away = awayOf.get(due.studentFeeAssignmentId as string) ?? [];
      const span = away.length > 0 ? spanOf(due.periodKey, termSpans) : null;
      if (span && wholeInsideAway({ startDate: span.start, endDate: span.end }, away)) {
        out.push({ rule: "R3", studentId: due.studentId, message: `Due ${due.periodKey} is owed for time away.` });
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

  /**
   * `checkAll`, the first time it is asked each day (India), else null: the
   * fees job runs hourly and reading every school's money that often is waste.
   * If Redis can't say, it checks. A check that fails gives the day back.
   */
  async checkAllDaily() {
    const key = `fees-check:day:${todayInIst()}`;
    let claimed = false;
    try {
      claimed = (await getRedis().set(key, "1", "EX", 2 * 86_400, "NX")) === "OK";
      if (!claimed) return null;
    } catch {
      // Not knowing is no reason to skip a money check.
    }
    try {
      return await this.checkAll();
    } catch (error) {
      if (claimed) await getRedis().del(key).catch(() => undefined);
      throw error;
    }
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
