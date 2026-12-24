import type { FeeEdit, FeeEditWarning } from "@repo/contracts";
import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  feeHeads,
  feeInstallments,
  feeLinePeriods,
  feeStructureLines,
  feeStructures,
  studentEnrollments,
  studentFeeAssignments,
  studentOptionalFeeSubscriptions,
  students,
} from "@repo/db/schema";
import { and, eq, inArray, isNotNull, lt, ne, notInArray, sql } from "drizzle-orm";
import { atSchoolLevel, requireSchoolId } from "./academic.service";
import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import { billedFromPlan, feesBillingService } from "./fees-billing.service";
import { concessionKey, fromCents, priceLateFees, toCents, type LateFeeRuleLike } from "./fees-maths";
import { feesService } from "./fees.service";
import { refuse } from "./service-error";

/** Thrown to undo the trial edit once it has been read. */
class Undo extends Error {
  constructor(readonly warning: FeeEditWarning) {
    super("undo");
  }
}
const NOTHING: FeeEditWarning = { students: 0, amount: "0.00", names: [] };

/**
 * WHAT AN EDIT WOULD DO TO FAMILIES' FEES, before it is saved. Some edits look
 * harmless and move money: a corrected admission date can add the annual fee,
 * and dropping a late fee rule forgives every late fee still owed. This only
 * reads; the screen shows the answer and asks.
 */
export class FeesWarningService {
  async before(scope: DataScope, edit: FeeEdit): Promise<FeeEditWarning> {
    const schoolId = requireSchoolId(scope);
    switch (edit.kind) {
      case "admission_date":
        return this.admissionDate(schoolId, edit);
      case "late_fee_rule":
        return this.lateFeeRule(scope, schoolId, edit.ruleIds);
      case "retire_fee":
        return this.retireFee(schoolId, edit.feeHeadId);
      case "drop_months":
        return this.dropMonths(schoolId, edit);
    }
  }

  /** Fees the student doesn't have now and would get with this admission date. */
  private async admissionDate(schoolId: string, edit: Extract<FeeEdit, { kind: "admission_date" }>): Promise<FeeEditWarning> {
    const records = await db
      .select({ record: studentFeeAssignments })
      .from(studentFeeAssignments)
      .innerJoin(academicYears, eq(academicYears.id, studentFeeAssignments.academicYearId))
      .where(
        and(
          eq(studentFeeAssignments.studentId, edit.studentId),
          eq(studentFeeAssignments.schoolId, schoolId),
          eq(studentFeeAssignments.status, "active"),
          eq(academicYears.status, "active"),
        ),
      );
    if (records.length === 0) return NOTHING;
    try {
      await db.transaction(async (tx) => {
        const before = new Set<string>();
        for (const { record } of records) {
          for (const d of await feesBillingService.planFor(tx, record)) before.add(concessionKey(d.feeHeadId, d.periodKey));
        }
        await tx.update(students).set({ admissionDate: edit.admissionDate }).where(eq(students.id, edit.studentId));
        const added = [];
        for (const { record } of records) added.push(...(await feesBillingService.planFor(tx, record)));
        const more = added.filter((d) => !before.has(concessionKey(d.feeHeadId, d.periodKey)));
        const heads = more.length
          ? await tx
              .select({ name: feeHeads.name })
              .from(feeHeads)
              .where(inArray(feeHeads.id, [...new Set(more.map((d) => d.feeHeadId))]))
          : [];
        throw new Undo({
          students: more.length > 0 ? 1 : 0,
          amount: fromCents(more.reduce((total, d) => total + d.amountCents, 0n)),
          names: heads.map((h) => h.name),
        });
      });
    } catch (error) {
      if (error instanceof Undo) return error.warning;
      throw error;
    }
    return NOTHING;
  }

  /** Late fees owed today that nobody would be asked for once these rules are gone. */
  private async lateFeeRule(scope: DataScope, schoolId: string, ruleIds: string[]): Promise<FeeEditWarning> {
    const today = todayInIst();
    const rules = await feesService.listActiveLateFeeRules([atSchoolLevel(scope)]);
    if (!rules.some((r) => ruleIds.includes(r.id))) return NOTHING;
    const like = (rows: typeof rules): LateFeeRuleLike[] =>
      rows.map((r) => ({
        feeStructureId: r.feeStructureId,
        gracePeriodDays: r.gracePeriodDays ?? 0,
        calculationType: r.calculationType,
        valueCents: toCents(r.value),
        maxLateFeeCents: r.maxLateFee ? toCents(r.maxLateFee) : null,
        applyPer: r.applyPer,
        effectiveFrom: r.effectiveFrom,
        effectiveTo: r.effectiveTo,
      }));
    const now = like(rules);
    const then = like(rules.filter((r) => !ruleIds.includes(r.id)));
    // Paid dues too: what their month was already charged counts against the rest.
    const rows = await db
      .select({ due: feeInstallments, structureId: studentFeeAssignments.feeStructureId })
      .from(feeInstallments)
      .innerJoin(academicYears, eq(academicYears.id, feeInstallments.academicYearId))
      .leftJoin(studentFeeAssignments, eq(studentFeeAssignments.id, feeInstallments.studentFeeAssignmentId))
      .where(
        and(
          eq(feeInstallments.schoolId, schoolId),
          ne(academicYears.status, "closed"),
          lt(feeInstallments.dueDate, today),
          inArray(feeInstallments.paymentStatus, ["unpaid", "partial", "paid"]),
        ),
      );
    const byStudent = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = `${row.due.studentId}:${row.due.academicYearId}`;
      const list = byStudent.get(key);
      if (list) list.push(row);
      else byStudent.set(key, [row]);
    }
    let lost = 0n;
    let count = 0;
    for (const mine of byStudent.values()) {
      const dues = mine.map(({ due }) => ({
        id: due.id,
        dueDate: due.dueDate,
        balanceCents: toCents(due.netAmount) - toCents(due.paidAmount),
        chargedCents: toCents(due.lateFeeCharged),
        waivedCents: toCents(due.lateFeeWaived),
        exempt: due.lateFeeExempt,
        beingPaid: toCents(due.netAmount) > toCents(due.paidAmount),
      }));
      const plan = mine.find((r) => r.structureId)?.structureId ?? null;
      const total = (with_: LateFeeRuleLike[]) =>
        [...priceLateFees(dues, with_, plan, today).values()].reduce((a, b) => a + b, 0n);
      const gap = total(now) - total(then);
      if (gap > 0n) {
        lost += gap;
        count += 1;
      }
    }
    return { students: count, amount: fromCents(lost), names: [] };
  }

  /** Retiring only hides a fee type from new use: plans and services that have it keep charging. */
  private async retireFee(schoolId: string, feeHeadId: string): Promise<FeeEditWarning> {
    const plans = await db
      .selectDistinct({ id: feeStructures.id, name: feeStructures.name })
      .from(feeStructureLines)
      .innerJoin(feeStructures, eq(feeStructures.id, feeStructureLines.feeStructureId))
      .innerJoin(academicYears, eq(academicYears.id, feeStructures.academicYearId))
      .where(
        and(
          eq(feeStructureLines.feeHeadId, feeHeadId),
          eq(feeStructures.schoolId, schoolId),
          eq(feeStructures.isActive, true),
          eq(academicYears.status, "active"),
        ),
      );
    const billed = new Set<string>();
    for (const plan of plans) {
      const rows = await db
        .select({ studentId: studentFeeAssignments.studentId })
        .from(studentFeeAssignments)
        .innerJoin(studentEnrollments, eq(studentEnrollments.id, studentFeeAssignments.enrollmentId))
        .where(
          and(
            billedFromPlan(plan.id),
            eq(studentFeeAssignments.status, "active"),
            inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
          ),
        );
      for (const row of rows) billed.add(row.studentId);
    }
    const services = await db
      .select({ studentId: studentOptionalFeeSubscriptions.studentId })
      .from(studentOptionalFeeSubscriptions)
      .innerJoin(academicYears, eq(academicYears.id, studentOptionalFeeSubscriptions.academicYearId))
      .where(
        and(
          eq(studentOptionalFeeSubscriptions.feeHeadId, feeHeadId),
          eq(studentOptionalFeeSubscriptions.schoolId, schoolId),
          eq(studentOptionalFeeSubscriptions.status, "active"),
          eq(academicYears.status, "active"),
        ),
      );
    for (const row of services) billed.add(row.studentId);
    return { students: billed.size, amount: "0.00", names: plans.map((p) => p.name) };
  }

  /** Dues already made for months about to be taken off a fee: they stay owed. */
  private async dropMonths(schoolId: string, edit: Extract<FeeEdit, { kind: "drop_months" }>): Promise<FeeEditWarning> {
    const [line] = await db
      .select({ feeStructureId: feeStructureLines.feeStructureId, feeHeadId: feeStructureLines.feeHeadId })
      .from(feeStructureLines)
      .where(and(eq(feeStructureLines.id, edit.lineId), eq(feeStructureLines.schoolId, schoolId)));
    if (!line) throw refuse("NOT_FOUND", "Fee line not found in this school.");
    const rows = await db
      .select({
        label: feeLinePeriods.label,
        startDate: feeLinePeriods.startDate,
        students: sql<string[]>`array_agg(${feeInstallments.studentId})`,
        owed: sql<string>`sum(${feeInstallments.netAmount} - ${feeInstallments.paidAmount})::text`,
      })
      .from(feeInstallments)
      .innerJoin(studentFeeAssignments, eq(studentFeeAssignments.id, feeInstallments.studentFeeAssignmentId))
      .innerJoin(
        feeLinePeriods,
        and(eq(feeLinePeriods.feeStructureLineId, edit.lineId), eq(feeLinePeriods.periodKey, feeInstallments.periodKey)),
      )
      .where(
        and(
          billedFromPlan(line.feeStructureId),
          eq(feeInstallments.feeHeadId, line.feeHeadId),
          isNotNull(feeInstallments.studentFeeAssignmentId),
          inArray(feeInstallments.paymentStatus, ["unpaid", "partial"]),
          edit.keep.length > 0 ? notInArray(feeInstallments.periodKey, edit.keep) : undefined,
        ),
      )
      .groupBy(feeLinePeriods.label, feeLinePeriods.startDate)
      .orderBy(feeLinePeriods.startDate);
    return {
      students: new Set(rows.flatMap((r) => r.students)).size,
      amount: fromCents(rows.reduce((total, r) => total + toCents(r.owed), 0n)),
      names: rows.map((r) => r.label),
    };
  }
}

export const feesWarningService = new FeesWarningService();
