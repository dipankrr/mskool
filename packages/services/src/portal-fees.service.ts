import { db } from "@repo/db";
import {
  academicYears,
  feeHeads,
  feeInstallments,
  feePayments,
  feeRefunds,
  financialTransactions,
  openingBalances,
  paymentAllocations,
} from "@repo/db/schema";
import type { DataScope } from "@repo/authz";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { feeDocumentsService } from "./fee-documents.service";
import { feesCollectionService } from "./fees-collection.service";
import { feesDashboardService } from "./fees-dashboard.service";
import { isFeeHeld } from "./fees-hold";
import { fromCents, toCents } from "./fees-maths";
import { todayInIst } from "./enrollment-status";
import { resolvePortalChild, type PortalChild } from "./portal-child";
import { refuse } from "./service-error";

/**
 * The family fee reads (ADR-062): `portalFees.summary`, `.payment`,
 * `.receipt` and `.statement`. Read-only mirrors of the admin student fee
 * page and the printed documents (ADR-058, ADR-059), reshaped so a family
 * never receives staff columns: no collector, no staff remarks or reversal
 * reasons on screen, no concession reasons (owner F2), no structure choices.
 *
 * The staff services take a `DataScope`; here it is built from the CHILD's
 * school, never from the session, and every payment id is checked against
 * the child before anything is read.
 */

function childScope(child: PortalChild): DataScope {
  return {
    organizationId: child.organizationId,
    schoolId: child.schoolId,
    classId: null,
    sectionId: null,
  };
}

function groupBy<T, R>(rows: T[], key: (row: T) => string, pick: (row: T) => R): Map<string, R[]> {
  const groups = new Map<string, R[]>();
  for (const row of rows) {
    const list = groups.get(key(row));
    if (list) list.push(pick(row));
    else groups.set(key(row), [pick(row)]);
  }
  return groups;
}

const PAYMENT_NOT_FOUND = "Payment not found.";

class PortalFeesService {
  async summary(
    ownedStudentIds: readonly string[],
    input: { studentId: string; academicYearId?: string },
  ) {
    const child = await resolvePortalChild(ownedStudentIds, input.studentId, input.academicYearId);
    const scope = childScope(child);

    const [settling, summary, payments, heads] = await Promise.all([
      isFeeHeld(db, child.studentId, child.academicYearId),
      feesDashboardService.studentSummary(
        [scope],
        {
          organizationId: child.organizationId,
          academicYearId: child.academicYearId,
          studentId: child.studentId,
        },
        true,
      ),
      this.payments(child),
      db
        .select({ id: feeHeads.id, name: feeHeads.name })
        .from(feeHeads)
        .where(eq(feeHeads.schoolId, child.schoolId)),
    ]);
    if (!summary) throw refuse("NOT_FOUND", "Student not found.");
    const headName = new Map(heads.map((h) => [h.id, h.name]));
    const thisMonth = todayInIst().slice(0, 7);

    const student = {
        id: child.studentId,
        name: summary.student.name,
        className: summary.student.className,
        sectionName: summary.student.sectionName,
        rollNumber: summary.student.rollNumber,
      };
    const academicYear = { id: child.academicYearId, name: child.year.name, isCurrent: child.year.isCurrent };
    if (settling) {
      // No amount leaves the server: until the school presses Finished, any
      // figure here would ask a family for money it has already paid (ADR-113).
      const none = "0.00";
      return {
        student,
        academicYear,
        feeAssigned: summary.feeRecord != null,
        settling,
        totals: { dueNow: none, lateFeeNow: none, thisMonth: none, overdue: none, previousDues: none, later: none, paid: none, concession: none, discount: none },
        months: [],
        dues: [],
        previousDues: [],
        concessions: [],
        payments,
      };
    }
    // Priced by the counter's own rule, so the family brings what the office will ask for.
    const today = todayInIst();
    const late = summary.dues.filter((d) => (d.paymentStatus === "unpaid" || d.paymentStatus === "partial") && d.dueDate < today);
    const lateFee = late.length
      ? await feesCollectionService.quotePayment(scope, {
          studentId: child.studentId,
          academicYearId: child.academicYearId,
          paymentDate: today,
          allocations: late.map((d) => ({ installmentId: d.id, amount: fromCents(toCents(d.netAmount) - toCents(d.paidAmount)) })),
        })
      : null;
    return {
      student,
      academicYear,
      settling,
      feeAssigned: summary.feeRecord != null,
      // A school that bills monthly hasn't made the coming months' dues, but the
      // family still owes a year's fee. What is planned counts as still to come,
      // the same as at a school that made every due up front: without it, paying
      // April read as "Session paid, no fee is left".
      totals: { ...summary.totals, lateFeeNow: lateFee?.lateFeeAmount ?? "0.00", later: fromCents(toCents(summary.totals.later) + toCents(summary.totals.notBilled)) },
      months: summary.months.map(({ planned, ...month }) => {
        // A month gone by that was never billed isn't "coming": it stays as it is.
        if (toCents(planned) === 0n || month.month < thisMonth) {
          return { ...month, state: month.state === "planned" ? ("none" as const) : month.state };
        }
        return {
          ...month,
          net: fromCents(toCents(month.net) + toCents(planned)),
          balance: fromCents(toCents(month.balance) + toCents(planned)),
          state: month.state === "due" ? month.state : ("upcoming" as const),
        };
      }),
      dues: summary.dues.map((due) => {
        const open = due.paymentStatus === "unpaid" || due.paymentStatus === "partial";
        return {
          id: due.id,
          feeHeadName: headName.get(due.feeHeadId) ?? "Fee",
          description: due.description,
          periodKey: due.periodKey,
          dueDate: due.dueDate,
          amount: due.amount,
          concessionAmount: due.concessionAmount,
          discountAmount: due.discountAmount,
          lateFeeAmount: due.lateFeeCharged,
          netAmount: due.netAmount,
          paidAmount: due.paidAmount,
          balance: open ? fromCents(toCents(due.netAmount) - toCents(due.paidAmount)) : "0.00",
          status: due.paymentStatus,
        };
      }),
      previousDues: summary.previousDues.map((row) => {
        const open = row.status === "unpaid" || row.status === "partial";
        return {
          id: row.id,
          label: row.description,
          amount: row.amount,
          paidAmount: row.paidAmount,
          balance: open ? fromCents(toCents(row.amount) - toCents(row.paidAmount)) : "0.00",
          status: row.status,
        };
      }),
      // F2: the type and the amount, never the reason staff typed.
      concessions: summary.concessions.map((c) => ({
        concessionType: c.concessionType,
        amount: c.concessionAmount,
      })),
      payments,
    };
  }

  /**
   * Every payment this session, newest first, bounced and cancelled included
   * (F3), each with what it paid for: the fee card stamps a month with the day
   * it was paid. Four queries for any number of payments.
   */
  private async payments(child: PortalChild) {
    const rows = await db
      .select({
        id: feePayments.id,
        receiptNumber: feePayments.receiptNumber,
        paymentDate: feePayments.paymentDate,
        paymentMode: feePayments.paymentMode,
        amount: feePayments.amount,
        lateFeeAmount: feePayments.lateFeeAmount,
        status: feePayments.paymentStatus,
      })
      .from(feePayments)
      .where(
        and(
          eq(feePayments.studentId, child.studentId),
          eq(feePayments.schoolId, child.schoolId),
          eq(feePayments.academicYearId, child.academicYearId),
        ),
      )
      .orderBy(desc(feePayments.paymentDate), desc(feePayments.createdAt));
    const ids = rows.map((r) => r.id);
    const [refunded, allocations, previousDues] = await Promise.all([
      this.refundedOf(child, ids),
      this.allocationsOf(child, ids),
      this.previousDuesOf(child, rows.map((r) => r.receiptNumber)),
    ]);
    return rows.map((r) => ({
      ...r,
      allocations: allocations.get(r.id) ?? [],
      previousDues: previousDues.get(r.receiptNumber) ?? [],
      totalAmount: fromCents(toCents(r.amount) + toCents(r.lateFeeAmount)),
      refundedAmount: refunded.get(r.id) ?? "0.00",
    }));
  }

  /** What each payment paid for, as `getPaymentDetail` lists it for one. */
  private async allocationsOf(child: PortalChild, paymentIds: string[]) {
    if (paymentIds.length === 0) return new Map<string, never[]>();
    const rows = await db
      .select({
        paymentId: paymentAllocations.paymentId,
        feeHeadName: feeHeads.name,
        description: feeInstallments.description,
        periodKey: feeInstallments.periodKey,
        dueDate: feeInstallments.dueDate,
        amount: paymentAllocations.amountAllocated,
        lateFeeAmount: paymentAllocations.lateFeeAmount,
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
        and(eq(feeHeads.id, feeInstallments.feeHeadId), eq(feeHeads.schoolId, feeInstallments.schoolId)),
      )
      .where(
        and(
          eq(paymentAllocations.schoolId, child.schoolId),
          inArray(paymentAllocations.paymentId, paymentIds),
        ),
      )
      .orderBy(asc(feeInstallments.dueDate), asc(feeHeads.name), asc(feeInstallments.periodKey));
    return groupBy(rows, (r) => r.paymentId, ({ paymentId: _paymentId, ...row }) => row);
  }

  /** The last sessions' dues each receipt paid, from its ledger rows (ADR-049). */
  private async previousDuesOf(child: PortalChild, receiptNumbers: string[]) {
    if (receiptNumbers.length === 0) return new Map<string, never[]>();
    const rows = await db
      .select({
        receiptNumber: financialTransactions.receiptNumber,
        label: openingBalances.description,
        originAcademicYearName: academicYears.name,
        amount: financialTransactions.amount,
      })
      .from(financialTransactions)
      .innerJoin(
        openingBalances,
        and(
          eq(openingBalances.id, financialTransactions.referenceId),
          eq(openingBalances.schoolId, financialTransactions.schoolId),
        ),
      )
      .leftJoin(academicYears, eq(academicYears.id, openingBalances.originAcademicYearId))
      .where(
        and(
          eq(financialTransactions.schoolId, child.schoolId),
          eq(financialTransactions.academicYearId, child.academicYearId),
          inArray(financialTransactions.receiptNumber, receiptNumbers),
          eq(financialTransactions.transactionType, "opening_balance_payment"),
          eq(financialTransactions.referenceTable, "opening_balances"),
        ),
      )
      .orderBy(asc(financialTransactions.createdAt), asc(financialTransactions.id));
    return groupBy(rows, (r) => r.receiptNumber ?? "", ({ receiptNumber: _receiptNumber, ...row }) => row);
  }

  private async refundedOf(child: PortalChild, paymentIds: string[]) {
    if (paymentIds.length === 0) return new Map<string, string>();
    const rows = await db
      .select({
        paymentId: feeRefunds.originalPaymentId,
        total: sql<string>`coalesce(sum(${feeRefunds.refundAmount}), 0)::numeric(12,2)::text`,
      })
      .from(feeRefunds)
      .where(
        and(
          eq(feeRefunds.schoolId, child.schoolId),
          inArray(feeRefunds.originalPaymentId, paymentIds),
        ),
      )
      .groupBy(feeRefunds.originalPaymentId);
    return new Map(rows.map((r) => [r.paymentId, r.total]));
  }

  /**
   * The payment must be this child's, in the child's school. Any other id,
   * including another child's payment in the same school, is NOT_FOUND.
   */
  private async ownedPayment(
    ownedStudentIds: readonly string[],
    input: { studentId: string; paymentId: string },
  ) {
    const child = await resolvePortalChild(ownedStudentIds, input.studentId);
    const [payment] = await db
      .select({ id: feePayments.id, academicYearId: feePayments.academicYearId })
      .from(feePayments)
      .where(
        and(
          eq(feePayments.id, input.paymentId),
          eq(feePayments.studentId, child.studentId),
          eq(feePayments.schoolId, child.schoolId),
        ),
      );
    if (!payment) throw refuse("NOT_FOUND", PAYMENT_NOT_FOUND);
    return child;
  }

  async payment(
    ownedStudentIds: readonly string[],
    input: { studentId: string; paymentId: string },
  ) {
    const child = await this.ownedPayment(ownedStudentIds, input);
    const detail = await feesCollectionService.getPaymentDetail(childScope(child), input.paymentId);
    if (!detail) throw refuse("NOT_FOUND", PAYMENT_NOT_FOUND);
    const { payment, allocations, openingBalanceAllocations } = detail;
    const refunded = await this.refundedOf(child, [payment.id]);

    return {
      id: payment.id,
      receiptNumber: payment.receiptNumber,
      paymentDate: payment.paymentDate,
      paymentMode: payment.paymentMode,
      amount: payment.amount,
      lateFeeAmount: payment.lateFeeAmount,
      totalAmount: fromCents(toCents(payment.amount) + toCents(payment.lateFeeAmount)),
      status: payment.paymentStatus,
      refundedAmount: refunded.get(payment.id) ?? "0.00",
      allocations: allocations.map((a) => ({
        feeHeadName: a.feeHeadName,
        description: a.description,
        periodKey: a.periodKey,
        dueDate: a.dueDate,
        amount: a.amountAllocated,
        lateFeeAmount: a.lateFeeAmount,
      })),
      previousDues: openingBalanceAllocations.map((a) => ({
        label: a.description,
        originAcademicYearName: a.originAcademicYearName,
        amount: a.amountAllocated,
      })),
    };
  }

  /** The printed receipt the counter hands over (ADR-059), same HTML. */
  async receipt(
    ownedStudentIds: readonly string[],
    input: { studentId: string; paymentId: string },
  ) {
    const child = await this.ownedPayment(ownedStudentIds, input);
    const document = await feeDocumentsService.receipt(childScope(child), input.paymentId, undefined, {
      forFamily: true,
    });
    if (!document) throw refuse("NOT_FOUND", PAYMENT_NOT_FOUND);
    return document;
  }

  /** The year's fee statement (owner F4). */
  async statement(
    ownedStudentIds: readonly string[],
    input: { studentId: string; academicYearId?: string },
  ) {
    const child = await resolvePortalChild(ownedStudentIds, input.studentId, input.academicYearId);
    // A statement is nothing but amounts, and until Finished they are wrong (ADR-113).
    if (await isFeeHeld(db, child.studentId, child.academicYearId)) {
      throw refuse("CONFLICT", "Your school is adding earlier payments. The statement will be ready when it's done.");
    }
    const document = await feeDocumentsService.statement(
      childScope(child),
      { academicYearId: child.academicYearId, studentId: child.studentId },
      true,
    );
    if (!document) throw refuse("NOT_FOUND", "Student not found.");
    return document;
  }
}

export const portalFeesService = new PortalFeesService();
