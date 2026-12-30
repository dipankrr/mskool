import type { DataScope } from "@repo/authz";
import type { OldFeeBoard, OldFeeSaveInput, OldFeeSaveOutput, OldFeeSheet, OldFeeStartInput, OldFeeStartOutput } from "@repo/contracts";
import {
  emptyOldFeeRow,
  hasOldFees,
  isUntouched,
  markedOn,
  monthlyOff,
  OLD_DUE_KEY,
  oldFeeCells,
  oldFeeDues,
  oldFeeIssues,
  receiptTotal,
  type OldFeeIssue,
  type OldFeeReceipt,
  type OldFeeRow,
  type OldFeeStudent,
} from "@repo/contracts/old-fees";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  feeHeads,
  feeInstallments,
  feeOldClasses,
  feeOldRows,
  feePayments,
  feeSessionSettings,
  feeStructureLines,
  feeStructures,
  openingBalances,
  sections,
  studentEnrollments,
  studentFeeAssignments,
  students,
  user,
} from "@repo/db/schema";
import { and, asc, desc, eq, exists, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import { assertSessionOpen, feesBillingService, type SheetEnrollment, type SheetStudent } from "./fees-billing.service";
import { earliestPaperDay, feesCollectionService } from "./fees-collection.service";
import { moneySave, type Touch } from "./fees-guard";
import { endOfMonthIso, fromCents, toCents } from "./fees-maths";
import { feesService } from "./fees.service";

import { istDate } from "./notify/time";
import { refuse } from "./service-error";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = Tx | typeof db;
type RowRecord = typeof feeOldRows.$inferSelect;
type Year = { id: string; name: string; startDate: string; endDate: string; onMskoolFrom: string | null; status: string; billFromStart: boolean | null };

/** One request saves for this long, then says how many are left. */
const SAVE_FOR_MS = 20_000;
/** Payments that count as received: a bounced, reversed or cancelled one is not. */
const TAKEN = ["pending", "cleared"] as const;

const keyOf = (feeHeadId: string, periodKey: string) => `${feeHeadId}:${periodKey}`;
const paiseOf = (amount: string) => Number(toCents(amount));
const rupeesOf = (paise: number) => fromCents(BigInt(paise));
const asRow = (values: unknown): OldFeeRow => ({ ...emptyOldFeeRow(), ...(values as Partial<OldFeeRow>) });
const dayBefore = (day: string) => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
const nameOf = (s: { firstName: string; middleName: string | null; lastName: string | null }) =>
  [s.firstName, s.middleName, s.lastName].filter(Boolean).join(" ");

/** What stops a student's row being saved, for the person who has to fix it. */
function inWords(issue: OldFeeIssue): string {
  switch (issue.code) {
    case "new_unknown":
      return "Say whether this student is new this session.";
    case "over":
      return `More is marked than the fee${issue.label ? ` for ${issue.label}` : ""}. The fee is ₹${rupeesOf(issue.was ?? 0)}.`;
    case "gone":
      return `Money is marked on a fee this student no longer has${issue.label ? `: ${issue.label}` : ""}.`;
    case "date_future":
      return "A receipt's date is in the future.";
    case "date_early":
      return "A receipt's date is too long before this session.";
    case "cheque_details":
      return "A cheque that hasn't cleared needs its number and bank.";
    case "free_paid":
      return "This student is marked as paying no fees, but has a payment.";
    case "other_name":
      return "Say what the other amount was for.";
    default:
      return "Check this student's row.";
  }
}

/**
 * FEES ALREADY PAID (ADR-113).
 *
 * A school that joins mskool has already taken fees on paper. If billing simply
 * started, every family would owe everything until somebody typed it all in. So
 * the office fills one sheet per class first. It is only notes. Start billing then
 * makes each student's dues, old due and old payments together, in one
 * transaction: a student is either as before or completely in.
 */
class FeesOldService {
  private async yearOf(exec: Executor, schoolId: string, academicYearId: string): Promise<Year> {
    const [year] = await exec
      .select({
        id: academicYears.id,
        name: academicYears.name,
        startDate: academicYears.startDate,
        endDate: academicYears.endDate,
        onMskoolFrom: academicYears.onMskoolFrom,
        status: academicYears.status,
        billFromStart: feeSessionSettings.billFromStart,
      })
      .from(academicYears)
      .leftJoin(
        feeSessionSettings,
        and(eq(feeSessionSettings.academicYearId, academicYears.id), eq(feeSessionSettings.schoolId, academicYears.schoolId)),
      )
      .where(and(eq(academicYears.id, academicYearId), eq(academicYears.schoolId, schoolId)));
    if (!year) throw refuse("NOT_FOUND", "Session not found in this school.");
    return year;
  }

  private async classOf(schoolId: string, classId: string) {
    const [row] = await db
      .select({ id: classes.id, name: classes.name })
      .from(classes)
      .where(and(eq(classes.id, classId), eq(classes.schoolId, schoolId)));
    if (!row) throw refuse("NOT_FOUND", "Class not found in this school.");
    return row;
  }

  /** Everyone studying in the class, or one enrollment, with what decides their fees. */
  private enrolled(exec: Executor, schoolId: string, where: { academicYearId: string; classId: string } | { enrollmentId: string }) {
    return exec
      .select({
        id: studentEnrollments.id,
        organizationId: studentEnrollments.organizationId,
        studentId: studentEnrollments.studentId,
        academicYearId: studentEnrollments.academicYearId,
        classId: studentEnrollments.classId,
        sectionId: studentEnrollments.sectionId,
        enrollmentDate: studentEnrollments.enrollmentDate,
        createdAt: studentEnrollments.createdAt,
        isNewAdmission: studentEnrollments.isNewAdmission,
        rollNumber: studentEnrollments.rollNumber,
        admissionDate: students.admissionDate,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        admissionNumber: students.admissionNumber,
      })
      .from(studentEnrollments)
      .innerJoin(students, eq(students.id, studentEnrollments.studentId))
      .where(
        and(
          eq(studentEnrollments.schoolId, schoolId),
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
          "enrollmentId" in where
            ? eq(studentEnrollments.id, where.enrollmentId)
            : and(eq(studentEnrollments.academicYearId, where.academicYearId), eq(studentEnrollments.classId, where.classId)),
        ),
      )
      .orderBy(asc(students.firstName), asc(students.lastName));
  }

  /** What the shared rules need to know about each student. */
  private async factsOf(exec: Executor, schoolId: string, academicYearId: string, list: SheetEnrollment[]) {
    const ids = list.map((e) => e.studentId);
    const [sheet, heads, old] = await Promise.all([
      feesBillingService.sheetDues(exec, schoolId, academicYearId, list),
      exec.select({ id: feeHeads.id, name: feeHeads.name }).from(feeHeads).where(eq(feeHeads.schoolId, schoolId)),
      ids.length === 0
        ? []
        : exec
            .select()
            .from(openingBalances)
            .where(and(eq(openingBalances.academicYearId, academicYearId), inArray(openingBalances.studentId, ids), inArray(openingBalances.status, ["unpaid", "partial", "paid"]))),
    ]);
    const headName = new Map(heads.map((h) => [h.id, h.name]));
    const monthEnd = endOfMonthIso(todayInIst());
    const facts = new Map<string, OldFeeStudent>();
    for (const [studentId, s] of sheet) {
      const mine = old.filter((o) => o.studentId === studentId);
      facts.set(studentId, {
        newUnknown: s.newUnknown,
        isNew: s.isNew,
        billed: s.assignment !== null,
        dues: s.dues
          .map((d) => ({
            key: keyOf(d.feeHeadId, d.periodKey),
            headId: d.feeHeadId,
            head: headName.get(d.feeHeadId) ?? "Fee",
            label: d.description,
            month: d.monthly ? d.periodKey : null,
            dueDate: d.dueDate,
            net: paiseOf(d.netAmount),
            paid: paiseOf(d.paidAmount),
            closed: d.status === "waived" || d.status === "cancelled",
            service: d.service,
            ahead: d.dueDate > monthEnd,
            only: d.only,
          }))
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.head.localeCompare(b.head)),
        oldDueInApp: mine.length === 0 ? null : mine.reduce((sum, o) => sum + paiseOf(o.amount) - paiseOf(o.paidAmount), 0),
      });
    }
    return { sheet, facts };
  }

  private async plannedClasses(schoolId: string, academicYearId: string, exec: Executor = db) {
    const plans = await exec
      .select({ classId: feeStructures.classId, startedAt: feeStructures.billingStartedAt })
      .from(feeStructures)
      .where(
        and(
          eq(feeStructures.schoolId, schoolId),
          eq(feeStructures.academicYearId, academicYearId),
          eq(feeStructures.isActive, true),
          exists(db.select({ one: sql`1` }).from(feeStructureLines).where(eq(feeStructureLines.feeStructureId, feeStructures.id))),
        ),
      );
    return {
      has: new Set(plans.map((p) => p.classId)),
      billing: new Set(plans.filter((p) => p.startedAt).map((p) => p.classId)),
    };
  }

  private stateOf(
    classId: string,
    plans: { has: Set<string>; billing: Set<string> },
    mark: { startedAt: Date | null; finishedAt: Date | null } | undefined,
  ): OldFeeSheet["state"] {
    if (!plans.has.has(classId)) return "no_plan";
    if (mark?.startedAt) return mark.finishedAt ? "finished" : "started";
    return plans.billing.has(classId) ? "billing" : "filling";
  }

  /**
   * One lock per class sheet. Typing shares it; starting and finishing take it
   * alone. So a row is either in before the class starts or finishes, and counted
   * there, or it is refused: never saved behind it, where nobody would see it.
   */
  private async lockSheet(tx: Tx, academicYearId: string, classId: string, how: "typing" | "changing") {
    const key = sql`hashtextextended(${`fee-sheet:${academicYearId}:${classId}`}, 0)`;
    await tx.execute(how === "typing" ? sql`select pg_advisory_xact_lock_shared(${key})` : sql`select pg_advisory_xact_lock(${key})`);
  }

  /** Where the class stands now. Refuses a sheet that takes no more rows. */
  private async openState(exec: Executor, schoolId: string, academicYearId: string, classId: string) {
    const plans = await this.plannedClasses(schoolId, academicYearId, exec);
    const [mark] = await exec
      .select()
      .from(feeOldClasses)
      .where(and(eq(feeOldClasses.academicYearId, academicYearId), eq(feeOldClasses.classId, classId)));
    const state = this.stateOf(classId, plans, mark);
    if (state === "finished" || state === "billing") {
      throw refuse("CONFLICT", "This class's sheet is closed. Open it again to add earlier payments.");
    }
    // A class already billing can be completed while its session is closing: its
    // old payments still have to go in. One not started yet can't start then.
    await assertSessionOpen(exec, academicYearId, state === "started" ? "write" : "bill");
    return { state, plans };
  }

  /** Whether any student of the session has a fee record. */
  private async anyBilled(exec: Executor, schoolId: string, academicYearId: string) {
    const [one] = await exec
      .select({ id: studentFeeAssignments.id })
      .from(studentFeeAssignments)
      .where(and(eq(studentFeeAssignments.schoolId, schoolId), eq(studentFeeAssignments.academicYearId, academicYearId)))
      .limit(1);
    return Boolean(one);
  }

  async board(scope: DataScope, academicYearId: string): Promise<OldFeeBoard> {
    const schoolId = requireSchoolId(scope);
    const year = await this.yearOf(db, schoolId, academicYearId);
    const [classRows, kids, rows, marks, plans, billed, paid] = await Promise.all([
      db
        .select({ id: classes.id, name: classes.name })
        .from(classes)
        .where(and(eq(classes.schoolId, schoolId), eq(classes.isActive, true)))
        .orderBy(asc(classes.numericOrder), asc(classes.name)),
      db
        .select({ studentId: studentEnrollments.studentId, classId: studentEnrollments.classId })
        .from(studentEnrollments)
        .where(
          and(
            eq(studentEnrollments.schoolId, schoolId),
            eq(studentEnrollments.academicYearId, academicYearId),
            inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
          ),
        ),
      db
        .select({ studentId: feeOldRows.studentId, values: feeOldRows.values, saveError: feeOldRows.saveError, at: feeOldRows.updatedAt, by: user.name })
        .from(feeOldRows)
        .leftJoin(user, eq(user.id, feeOldRows.updatedBy))
        .where(and(eq(feeOldRows.schoolId, schoolId), eq(feeOldRows.academicYearId, academicYearId))),
      db.select().from(feeOldClasses).where(and(eq(feeOldClasses.schoolId, schoolId), eq(feeOldClasses.academicYearId, academicYearId))),
      this.plannedClasses(schoolId, academicYearId),
      db
        .select({ studentId: studentFeeAssignments.studentId })
        .from(studentFeeAssignments)
        .where(and(eq(studentFeeAssignments.schoolId, schoolId), eq(studentFeeAssignments.academicYearId, academicYearId))),
      db
        .select({ studentId: feePayments.studentId, amount: sql<string>`sum(${feePayments.amount} + ${feePayments.lateFeeAmount})` })
        .from(feePayments)
        .where(and(eq(feePayments.schoolId, schoolId), eq(feePayments.academicYearId, academicYearId), inArray(feePayments.paymentStatus, [...TAKEN])))
        .groupBy(feePayments.studentId),
    ]);
    const paidBy = new Map(paid.map((p) => [p.studentId, paiseOf(p.amount)]));
    const rowOf = new Map(rows.map((r) => [r.studentId, r]));
    const billedIds = new Set(billed.map((b) => b.studentId));
    const markOf = new Map(marks.map((m) => [m.classId, m]));

    return {
      session: {
        id: year.id,
        name: year.name,
        startDate: year.startDate,
        joinedOn: year.onMskoolFrom && year.onMskoolFrom > year.startDate ? year.onMskoolFrom : null,
        closed: year.status === "closed",
      },
      billFromStart: year.billFromStart,
      canChangeFrom: billed.length === 0,
      classes: classRows.map((c) => {
        const mine = kids.filter((k) => k.classId === c.id);
        const have = mine.flatMap((k) => rowOf.get(k.studentId) ?? []).map((r) => ({ ...r, row: asRow(r.values) }));
        const last = have.reduce<(typeof have)[number] | null>((a, b) => (!a || b.at > a.at ? b : a), null);
        const filled = have.filter((r) => hasOldFees(r.row));
        return {
          classId: c.id,
          name: c.name,
          state: this.stateOf(c.id, plans, markOf.get(c.id)),
          students: mine.length,
          looked: mine.filter((k) => billedIds.has(k.studentId) || have.some((r) => r.studentId === k.studentId && !isUntouched(r.row))).length,
          // On the sheet, and in mskool already.
          received:
            filled.reduce((sum, r) => sum + r.row.receipts.reduce((n, x) => n + receiptTotal(x), 0), 0) +
            mine.reduce((sum, k) => sum + (paidBy.get(k.studentId) ?? 0), 0),
          waiting: filled.length,
          failed: have.filter((r) => r.saveError).length,
          billed: mine.filter((k) => billedIds.has(k.studentId)).length,
          lastEdit: last ? { at: last.at.toISOString(), by: last.by } : null,
        };
      }),
    };
  }

  async sheet(scope: DataScope, input: { academicYearId: string; classId: string }, canLetOff: boolean): Promise<OldFeeSheet> {
    const schoolId = requireSchoolId(scope);
    const [year, cls, kids, plans, [mark], sectionRows] = await Promise.all([
      this.yearOf(db, schoolId, input.academicYearId),
      this.classOf(schoolId, input.classId),
      this.enrolled(db, schoolId, input),
      this.plannedClasses(schoolId, input.academicYearId),
      db.select().from(feeOldClasses).where(and(eq(feeOldClasses.academicYearId, input.academicYearId), eq(feeOldClasses.classId, input.classId))),
      db
        .select({ id: sections.id, name: sections.name })
        .from(sections)
        .where(and(eq(sections.schoolId, schoolId), eq(sections.academicYearId, input.academicYearId), eq(sections.classId, input.classId)))
        .orderBy(asc(sections.name)),
    ]);
    const ids = kids.map((k) => k.studentId);
    const [{ sheet, facts }, rows, payments] = await Promise.all([
      this.factsOf(db, schoolId, input.academicYearId, kids),
      ids.length ? db.select().from(feeOldRows).where(and(eq(feeOldRows.academicYearId, input.academicYearId), inArray(feeOldRows.studentId, ids))) : [],
      ids.length
        ? db
            .select()
            .from(feePayments)
            .where(and(eq(feePayments.schoolId, schoolId), eq(feePayments.academicYearId, input.academicYearId), inArray(feePayments.studentId, ids), inArray(feePayments.paymentStatus, [...TAKEN])))
            .orderBy(desc(feePayments.paymentDate), desc(feePayments.receiptNumber))
        : [],
    ]);
    const rowOf = new Map(rows.map((r) => [r.studentId, r]));
    return {
      session: {
        id: year.id,
        name: year.name,
        startDate: year.startDate,
        endDate: year.endDate,
        joinedOn: year.onMskoolFrom && year.onMskoolFrom > year.startDate ? year.onMskoolFrom : null,
        closed: year.status === "closed",
      },
      today: todayInIst(),
      earliest: earliestPaperDay(year),
      billFromStart: year.billFromStart,
      className: cls.name,
      state: this.stateOf(input.classId, plans, mark),
      registerTotal: mark?.registerTotal == null ? null : paiseOf(mark.registerTotal),
      canLetOff,
      sections: sectionRows,
      students: kids.map((k) => {
        const row = rowOf.get(k.studentId);
        return {
          studentId: k.studentId,
          name: nameOf(k),
          admissionNumber: k.admissionNumber,
          rollNumber: k.rollNumber == null ? null : String(k.rollNumber),
          sectionId: k.sectionId,
          noPlan: !sheet.get(k.studentId)?.planId,
          facts: facts.get(k.studentId)!,
          row: row ? asRow(row.values) : null,
          version: row?.version ?? 0,
          saveError: row?.saveError ?? null,
          saved: payments
            .filter((p) => p.studentId === k.studentId)
            .map((p) => ({
              id: p.id,
              receiptNumber: p.receiptNumber,
              paperNumber: p.paperReceiptNumber,
              date: p.paymentDate,
              mode: p.paymentMode,
              amount: paiseOf(p.amount) + paiseOf(p.lateFeeAmount),
              status: p.paymentStatus,
            })),
        };
      }),
    };
  }

  /**
   * Keeps what was typed. Each row carries the version it was made from: if
   * somebody else saved that student in between, theirs stays and comes back.
   */
  async save(scope: DataScope, input: OldFeeSaveInput, actorId: string, canLetOff: boolean): Promise<OldFeeSaveOutput> {
    const schoolId = requireSchoolId(scope);
    const kids = new Map((await this.enrolled(db, schoolId, input)).map((k) => [k.studentId, k]));

    const out: OldFeeSaveOutput = { saved: [], conflicts: [] };
    // One order for everybody, so two saves of one class can't wait on each other.
    for (const item of [...input.rows].sort((a, b) => a.studentId.localeCompare(b.studentId))) {
      const kid = kids.get(item.studentId);
      if (!kid) throw refuse("CONFLICT", "One of these students is no longer in this class. Open the sheet again.");
      await db.transaction(async (tx) => {
        await this.lockSheet(tx, input.academicYearId, input.classId, "typing");
        await this.openState(tx, schoolId, input.academicYearId, input.classId);
        const [now] = await tx
          .select({ row: feeOldRows, by: user.name })
          .from(feeOldRows)
          .leftJoin(user, eq(user.id, feeOldRows.updatedBy))
          .where(and(eq(feeOldRows.studentId, item.studentId), eq(feeOldRows.academicYearId, input.academicYearId)))
          .for("update", { of: feeOldRows });
        const conflict = (row: RowRecord, by: string | null) =>
          out.conflicts.push({ studentId: item.studentId, version: row.version, row: asRow(row.values), by });
        if (now && now.row.version !== item.version) return void conflict(now.row, now.by);
        if (!canLetOff) {
          const before = now ? asRow(now.row.values) : emptyOldFeeRow();
          const more =
            (item.row.free !== null && item.row.free !== before.free) ||
            Object.entries(item.row.off).some(([key, how]) => before.off[key] !== how);
          if (more) throw refuse("CONFLICT", "You can't let fees off. Ask someone who can give concessions.");
        }
        const values = item.row as unknown as Record<string, unknown>;
        if (now) {
          await tx
            .update(feeOldRows)
            .set({ values, version: now.row.version + 1, saveError: null, updatedBy: actorId })
            .where(eq(feeOldRows.id, now.row.id));
          out.saved.push({ studentId: item.studentId, version: now.row.version + 1 });
          return;
        }
        const [made] = await tx
          .insert(feeOldRows)
          .values({
            organizationId: kid.organizationId,
            schoolId,
            academicYearId: input.academicYearId,
            studentId: item.studentId,
            values,
            updatedBy: actorId,
          })
          .onConflictDoNothing()
          .returning({ version: feeOldRows.version });
        if (made) return void out.saved.push({ studentId: item.studentId, version: made.version });
        const [first] = await tx
          .select({ row: feeOldRows, by: user.name })
          .from(feeOldRows)
          .leftJoin(user, eq(user.id, feeOldRows.updatedBy))
          .where(and(eq(feeOldRows.studentId, item.studentId), eq(feeOldRows.academicYearId, input.academicYearId)));
        if (first) conflict(first.row, first.by);
      });
    }
    return out;
  }

  /**
   * "Bring in fees from when?" It decides which months are owed at all. Once anyone
   * is billed it can only go back to the session's start, for a school that said
   * "nobody has paid" too soon: that adds the months between and changes no bill.
   * The other way would take bills away, so it is refused.
   */
  async setFrom(scope: DataScope, input: { academicYearId: string; billFromStart: boolean }, actorId: string) {
    const schoolId = requireSchoolId(scope);
    return moneySave("bring in fees from the session's start", schoolId, async (tx, touch) => {
      await assertSessionOpen(tx, input.academicYearId, "bill");
      const year = await this.yearOf(tx, schoolId, input.academicYearId);
      if (year.billFromStart === input.billFromStart) return { ok: true, students: 0 };
      const billed = await this.anyBilled(tx, schoolId, input.academicYearId);
      // Not answered yet already counts from the day it joined, so saying so changes nothing.
      if (billed && year.billFromStart === true) {
        throw refuse("CONFLICT", "Billing has started, so this can't change any more: students are already billed from the other day.");
      }
      await tx
        .insert(feeSessionSettings)
        .values({ organizationId: scope.organizationId, schoolId, academicYearId: input.academicYearId, billFromStart: input.billFromStart })
        .onConflictDoUpdate({
          target: [feeSessionSettings.schoolId, feeSessionSettings.academicYearId],
          set: { billFromStart: input.billFromStart, updatedAt: new Date() },
        });
      if (!billed || !input.billFromStart) return { ok: true, students: 0 };

      const moved = await feesBillingService.startEarlier(tx, touch, scope, year);
      // Their families wait again until Finished: what they paid on paper isn't in yet.
      const now = new Date();
      if (moved.classIds.length > 0) {
        await tx
          .insert(feeOldClasses)
          .values(
            moved.classIds.map((classId) => ({
              organizationId: scope.organizationId,
              schoolId,
              academicYearId: input.academicYearId,
              classId,
              startedAt: now,
              startedBy: actorId,
            })),
          )
          .onConflictDoUpdate({
            target: [feeOldClasses.academicYearId, feeOldClasses.classId],
            set: { startedAt: now, startedBy: actorId, finishedAt: null, finishedBy: null, updatedAt: now },
          });
      }
      return { ok: true, students: moved.students };
    });
  }

  async setRegister(scope: DataScope, input: { academicYearId: string; classId: string; total: number | null }) {
    const schoolId = requireSchoolId(scope);
    await this.yearOf(db, schoolId, input.academicYearId);
    await this.classOf(schoolId, input.classId);
    const registerTotal = input.total === null ? null : rupeesOf(input.total);
    await db
      .insert(feeOldClasses)
      .values({ organizationId: scope.organizationId, schoolId, academicYearId: input.academicYearId, classId: input.classId, registerTotal })
      .onConflictDoUpdate({ target: [feeOldClasses.academicYearId, feeOldClasses.classId], set: { registerTotal, updatedAt: new Date() } });
    return { ok: true };
  }

  /**
   * START BILLING, or save more old payments once it has started. As many students
   * as fit in one request; the caller asks again until none are left. Stopping
   * half-way (a lost connection, a closed tab) leaves whole students done and whole
   * students waiting, and pressing again carries on: nobody is saved twice, because
   * the row is emptied in the same transaction that makes it real.
   */
  async start(scope: DataScope, input: OldFeeStartInput, actorId: string): Promise<OldFeeStartOutput> {
    const schoolId = requireSchoolId(scope);
    const until = Date.now() + SAVE_FOR_MS;
    const year = await this.yearOf(db, schoolId, input.academicYearId);
    await this.classOf(schoolId, input.classId);
    const { state, plans } = await this.openState(db, schoolId, year.id, input.classId);
    if (!plans.has.has(input.classId)) throw refuse("CONFLICT", "This class has no fee plan yet. Make one first.");

    const kids = await this.enrolled(db, schoolId, input);
    const nameById = new Map(kids.map((k) => [k.studentId, nameOf(k)]));
    if (state === "filling") {
      // Nothing is made until every row can be: a class started by half would
      // leave the rest to be billed by the monthly job without their payments.
      if (year.onMskoolFrom && year.onMskoolFrom > year.startDate && year.billFromStart === null) {
        throw refuse("CONFLICT", "Say from when fees are brought in before billing starts.");
      }
      const { facts } = await this.factsOf(db, schoolId, year.id, kids);
      const rows = await this.rowsOf(db, year.id, kids.map((k) => k.studentId));
      const dates = { today: todayInIst(), earliest: earliestPaperDay(year) };
      const stuck = kids.filter((k) =>
        oldFeeIssues(facts.get(k.studentId)!, rows.get(k.studentId)?.row ?? emptyOldFeeRow(), dates).some((i) => i.blocks),
      );
      if (stuck[0]) {
        throw refuse(
          "CONFLICT",
          `${stuck.length === 1 ? `${nameOf(stuck[0])} needs` : `${stuck.length} students need`} checking before billing can start. Nothing was billed.`,
        );
      }
      await db.transaction(async (tx) => {
        await this.lockSheet(tx, year.id, input.classId, "changing");
        await this.classStarted(tx, year.id, input.classId, actorId, { always: true });
      });
    }

    const failed: OldFeeStartOutput["failed"] = [];
    const fail = async (studentId: string, reason: string) => {
      failed.push({ studentId, name: nameById.get(studentId) ?? "", reason });
      await db
        .update(feeOldRows)
        .set({ saveError: reason })
        .where(and(eq(feeOldRows.studentId, studentId), eq(feeOldRows.academicYearId, year.id)));
    };

    const billed = await feesBillingService.billFromSheet(scope, { academicYearId: year.id, classId: input.classId }, actorId, { skip: input.skip, until });
    if (billed.refusal) throw refuse("CONFLICT", billed.refusal);
    for (const r of billed.refused) if (nameById.has(r.studentId)) await fail(r.studentId, r.reason);
    let done = billed.billedCount;

    // Rows of students who were billed before this: added after Start, or admitted since.
    if (!billed.more) {
      const skip = new Set([...input.skip, ...failed.map((f) => f.studentId)]);
      const rows = await this.rowsOf(db, year.id, kids.map((k) => k.studentId));
      for (const kid of kids) {
        const waiting = rows.get(kid.studentId);
        if (!waiting || skip.has(kid.studentId) || !hasOldFees(waiting.row)) continue;
        if (Date.now() > until) break;
        try {
          await moneySave("save old payments", schoolId, async (tx, touch) => {
            const sheet = await this.lockRow(tx, kid.studentId, year.id);
            if (sheet) await this.saveRow(tx, touch, scope, sheet, actorId);
          });
          done += 1;
        } catch (error) {
          if (!(error instanceof Error && error.name === "ServiceRefusal")) console.error("[fees] old payments not saved:", error);
          await fail(
            kid.studentId,
            error instanceof Error && error.name === "ServiceRefusal" ? error.message : "Something went wrong for this student. Try again.",
          );
        }
      }
    }
    const skip = new Set([...input.skip, ...failed.map((f) => f.studentId)]);
    return { done, left: await this.leftIn(schoolId, year.id, kids.filter((k) => !skip.has(k.studentId)).map((k) => k.studentId)), failed };
  }

  /** Students with no fee record yet, or with a row not saved yet. */
  private async leftIn(schoolId: string, academicYearId: string, studentIds: string[]): Promise<number> {
    if (studentIds.length === 0) return 0;
    const [billed, rows] = await Promise.all([
      db
        .select({ studentId: studentFeeAssignments.studentId })
        .from(studentFeeAssignments)
        .where(and(eq(studentFeeAssignments.schoolId, schoolId), eq(studentFeeAssignments.academicYearId, academicYearId), inArray(studentFeeAssignments.studentId, studentIds))),
      this.rowsOf(db, academicYearId, studentIds),
    ]);
    const have = new Set(billed.map((b) => b.studentId));
    return studentIds.filter((id) => !have.has(id) || (rows.has(id) && hasOldFees(rows.get(id)!.row))).length;
  }

  private async rowsOf(exec: Executor, academicYearId: string, studentIds: string[]) {
    if (studentIds.length === 0) return new Map<string, { record: RowRecord; row: OldFeeRow }>();
    const rows = await exec
      .select()
      .from(feeOldRows)
      .where(and(eq(feeOldRows.academicYearId, academicYearId), inArray(feeOldRows.studentId, studentIds)));
    return new Map(rows.map((r) => [r.studentId, { record: r, row: asRow(r.values) }]));
  }

  /**
   * Billing is starting for a class by whichever button. One with old payments
   * waiting in its sheet goes on hold until Finished; one without is billed as ever.
   * Call it in the transaction that marks the plan as billing.
   */
  async classStarted(tx: Tx, academicYearId: string, classId: string, actorId: string | null, opts: { always?: boolean } = {}) {
    if (!opts.always) await this.lockSheet(tx, academicYearId, classId, "changing");
    const [cls] = await tx.select({ organizationId: classes.organizationId, schoolId: classes.schoolId }).from(classes).where(eq(classes.id, classId));
    if (!cls) return;
    if (!opts.always) {
      const kids = await this.enrolled(tx, cls.schoolId, { academicYearId, classId });
      const rows = await this.rowsOf(tx, academicYearId, kids.map((k) => k.studentId));
      if (![...rows.values()].some((r) => hasOldFees(r.row))) return;
    }
    const startedAt = new Date();
    await tx
      .insert(feeOldClasses)
      .values({ ...cls, academicYearId, classId, startedAt, startedBy: actorId })
      .onConflictDoUpdate({
        target: [feeOldClasses.academicYearId, feeOldClasses.classId],
        set: { startedAt, startedBy: actorId, updatedAt: startedAt },
        setWhere: isNull(feeOldClasses.startedAt),
      });
  }

  /**
   * A student moved to another class before what they paid on paper was all in. If
   * the new class bills already, its sheet opens again: otherwise nothing would say
   * those payments wait to be saved, and the family would be asked for them again.
   */
  async movedClass(tx: Tx, move: { organizationId: string; schoolId: string; studentId: string; academicYearId: string; from: string; to: string }, actorId: string | null) {
    const [record] = await tx
      .select({ values: feeOldRows.values })
      .from(feeOldRows)
      .where(and(eq(feeOldRows.studentId, move.studentId), eq(feeOldRows.academicYearId, move.academicYearId)));
    const marks = await tx
      .select()
      .from(feeOldClasses)
      .where(and(eq(feeOldClasses.academicYearId, move.academicYearId), inArray(feeOldClasses.classId, [move.from, move.to])));
    const open = (classId: string) => marks.some((m) => m.classId === classId && m.startedAt && !m.finishedAt);
    if (open(move.to) || !((record && hasOldFees(asRow(record.values))) || open(move.from))) return;
    const [billing] = await tx
      .select({ id: feeStructures.id })
      .from(feeStructures)
      .where(
        and(
          eq(feeStructures.academicYearId, move.academicYearId),
          eq(feeStructures.classId, move.to),
          eq(feeStructures.isActive, true),
          isNotNull(feeStructures.billingStartedAt),
        ),
      )
      .limit(1);
    // Not billing yet: the sheet is open, and they are on it.
    if (!billing) return;
    const now = new Date();
    await tx
      .insert(feeOldClasses)
      .values({ organizationId: move.organizationId, schoolId: move.schoolId, academicYearId: move.academicYearId, classId: move.to, startedAt: now, startedBy: actorId })
      .onConflictDoUpdate({
        target: [feeOldClasses.academicYearId, feeOldClasses.classId],
        set: { startedAt: now, startedBy: actorId, finishedAt: null, finishedBy: null, updatedAt: now },
      });
  }

  /** Opens a class's sheet again, for payments found later. Its families wait again until Finished. */
  async reopen(scope: DataScope, input: { academicYearId: string; classId: string }, actorId: string) {
    const schoolId = requireSchoolId(scope);
    await assertSessionOpen(db, input.academicYearId);
    await this.classOf(schoolId, input.classId);
    const plans = await this.plannedClasses(schoolId, input.academicYearId);
    if (!plans.billing.has(input.classId)) throw refuse("CONFLICT", "Billing hasn't started for this class, so its sheet is already open.");
    const now = new Date();
    await db
      .insert(feeOldClasses)
      .values({ organizationId: scope.organizationId, schoolId, academicYearId: input.academicYearId, classId: input.classId, startedAt: now, startedBy: actorId })
      .onConflictDoUpdate({
        target: [feeOldClasses.academicYearId, feeOldClasses.classId],
        // `startedAt` moves too: Finished gives families fresh dates only for
        // what fell due while they couldn't see it.
        set: { startedAt: now, startedBy: actorId, finishedAt: null, finishedBy: null, updatedAt: now },
        setWhere: isNotNull(feeOldClasses.finishedAt),
      });
    return { ok: true };
  }

  /**
   * FINISHED: everything paid before is in, so what is left is really due.
   * Families see their amounts from now, and what fell due while they couldn't is
   * due today, not late.
   */
  async finish(scope: DataScope, input: { academicYearId: string; classId: string }, actorId: string) {
    const schoolId = requireSchoolId(scope);
    return moneySave("finish old payments", schoolId, async (tx, touch) => {
      await this.lockSheet(tx, input.academicYearId, input.classId, "changing");
      // Not "bill": a session that is closing must still be able to finish its sheets.
      await assertSessionOpen(tx, input.academicYearId);
      const [mark] = await tx
        .select()
        .from(feeOldClasses)
        .where(and(eq(feeOldClasses.schoolId, schoolId), eq(feeOldClasses.academicYearId, input.academicYearId), eq(feeOldClasses.classId, input.classId)))
        .for("update");
      if (!mark?.startedAt) throw refuse("CONFLICT", "Billing hasn't started for this class yet.");
      if (mark.finishedAt) return { ok: true };
      const kids = await this.enrolled(tx, schoolId, input);
      const ids = kids.map((k) => k.studentId);
      const rows = await this.rowsOf(tx, input.academicYearId, ids);
      const waiting = [...rows.values()].filter((r) => hasOldFees(r.row)).length;
      if (waiting > 0) {
        throw refuse("CONFLICT", `${waiting} ${waiting === 1 ? "student has" : "students have"} payments that aren't saved yet. Save them first.`);
      }
      const today = todayInIst();
      if (ids.length > 0) {
        const late = await tx
          .select({ id: feeInstallments.id })
          .from(feeInstallments)
          .where(
            and(
              eq(feeInstallments.academicYearId, input.academicYearId),
              inArray(feeInstallments.studentId, ids),
              inArray(feeInstallments.paymentStatus, ["unpaid", "partial"]),
              lt(feeInstallments.dueDate, today),
              gte(feeInstallments.dueDate, istDate(mark.startedAt)),
            ),
          )
          .orderBy(asc(feeInstallments.id))
          .for("update");
        if (late.length > 0) {
          touch(...ids);
          await tx.update(feeInstallments).set({ dueDate: today }).where(inArray(feeInstallments.id, late.map((d) => d.id)));
        }
      }
      await tx
        .update(feeOldClasses)
        .set({ finishedAt: new Date(), finishedBy: actorId })
        .where(and(eq(feeOldClasses.academicYearId, input.academicYearId), eq(feeOldClasses.classId, input.classId)));
      return { ok: true };
    });
  }

  // -------------------------------------------------------------------------
  // Making one row real. Called by billing, in the student's own transaction.
  // -------------------------------------------------------------------------

  private async lockRow(tx: Tx, studentId: string, academicYearId: string): Promise<RowRecord | null> {
    const [record] = await tx
      .select()
      .from(feeOldRows)
      .where(and(eq(feeOldRows.studentId, studentId), eq(feeOldRows.academicYearId, academicYearId)))
      .for("update");
    return record && hasOldFees(asRow(record.values)) ? record : null;
  }

  /**
   * Of these students, the ones the sheet has something to say about before they are
   * billed (`beforeBilling`). They can't be billed along with others. `lock` keeps
   * their rows as read until the transaction ends.
   */
  async needOwnSave(
    exec: Executor,
    academicYearId: string,
    kids: { studentId: string; isNewAdmission: boolean | null }[],
    opts: { lock?: boolean } = {},
  ): Promise<Set<string>> {
    if (kids.length === 0) return new Set();
    const read = exec
      .select()
      .from(feeOldRows)
      .where(and(eq(feeOldRows.academicYearId, academicYearId), inArray(feeOldRows.studentId, kids.map((k) => k.studentId))))
      .orderBy(asc(feeOldRows.studentId));
    const records = await (opts.lock ? read.for("update") : read);
    const newOf = new Map(kids.map((k) => [k.studentId, k.isNewAdmission]));
    return new Set(
      records
        .filter((record) => {
          const row = asRow(record.values);
          return hasOldFees(row) || (row.isNew !== null && row.isNew !== newOf.get(record.studentId));
        })
        .map((record) => record.studentId),
    );
  }

  /**
   * Before a student is billed: what the sheet says about "new?" decides whether
   * they pay admission, so it goes on their record first. Returns the row to save
   * once the dues exist, or null when there is nothing on it.
   */
  async beforeBilling(tx: Tx, scope: DataScope, enrollmentId: string): Promise<RowRecord | null> {
    const [e] = await tx
      .select({ studentId: studentEnrollments.studentId, academicYearId: studentEnrollments.academicYearId, isNewAdmission: studentEnrollments.isNewAdmission })
      .from(studentEnrollments)
      .where(and(eq(studentEnrollments.id, enrollmentId), eq(studentEnrollments.schoolId, requireSchoolId(scope))));
    if (!e) return null;
    const [record] = await tx
      .select()
      .from(feeOldRows)
      .where(and(eq(feeOldRows.studentId, e.studentId), eq(feeOldRows.academicYearId, e.academicYearId)))
      .for("update");
    if (!record) return null;
    const row = asRow(record.values);
    if (row.isNew !== null && row.isNew !== e.isNewAdmission) {
      await tx.update(studentEnrollments).set({ isNewAdmission: row.isNew }).where(eq(studentEnrollments.id, enrollmentId));
    } else if (row.isNew === null && e.isNewAdmission === null && hasOldFees(row)) {
      const kids = await this.enrolled(tx, requireSchoolId(scope), { enrollmentId });
      const { facts } = await this.factsOf(tx, requireSchoolId(scope), e.academicYearId, kids);
      const mine = facts.get(e.studentId);
      if (mine?.newUnknown && mine.dues.some((d) => d.only !== null)) {
        throw refuse("CONFLICT", "Old payments are waiting in this class's sheet. Say there whether this student is new, then start billing.");
      }
    }
    return hasOldFees(row) ? record : null;
  }

  /** The row becomes real: concession, old due, charges and payments, then it is emptied. */
  async saveRow(tx: Tx, touch: Touch, scope: DataScope, record: RowRecord, actorId: string | null) {
    const schoolId = requireSchoolId(scope);
    const { studentId, academicYearId } = record;
    touch(studentId);
    const row = asRow(record.values);
    const year = await this.yearOf(tx, schoolId, academicYearId);
    const [assignment] = await tx
      .select({ id: studentFeeAssignments.id, enrollmentId: studentFeeAssignments.enrollmentId })
      .from(studentFeeAssignments)
      .where(and(eq(studentFeeAssignments.studentId, studentId), eq(studentFeeAssignments.academicYearId, academicYearId)));
    if (!assignment) throw refuse("CONFLICT", "This student isn't billed yet.");
    const kids = await this.enrolled(tx, schoolId, { enrollmentId: assignment.enrollmentId });
    if (kids.length === 0) throw refuse("CONFLICT", "This student has left, so nothing was saved.");

    const read = async () => {
      const { sheet, facts } = await this.factsOf(tx, schoolId, academicYearId, kids);
      return { dues: sheet.get(studentId) as SheetStudent, facts: facts.get(studentId) as OldFeeStudent };
    };
    let now = await read();
    const [stop] = oldFeeIssues(now.facts, row, { today: todayInIst(), earliest: earliestPaperDay(year) }).filter((i) => i.blocks);
    if (stop) throw refuse("CONFLICT", inWords(stop));

    // Months paid ahead need their dues now; the rest come on their own day.
    const madeOf = (s: SheetStudent) => new Map(s.dues.flatMap((d) => (d.id ? [[keyOf(d.feeHeadId, d.periodKey), d.id] as const] : [])));
    const paidFor = [...new Set(row.receipts.flatMap((r) => Object.keys(r.items).filter((k) => (r.items[k] ?? 0) > 0 && k !== OLD_DUE_KEY)))];
    const missing = now.facts.dues.filter((d) => paidFor.includes(d.key) && !madeOf(now.dues).has(d.key));
    if (missing.length > 0) {
      const through = missing.reduce((far, d) => (d.dueDate > far ? d.dueDate : far), missing[0]!.dueDate);
      await feesBillingService.generateInstallments(scope, assignment.id, tx, {
        through,
        // Only what was paid: April's exam fee isn't owed in March because April's tuition was.
        only: (d) => paidFor.includes(keyOf(d.feeHeadId, d.periodKey)),
      });
      now = await read();
    }
    const dueId = madeOf(now.dues);
    const cells = oldFeeCells(now.facts, row);

    // Concessions before money: they only touch a due nobody has paid on.
    if (row.free) {
      const words = { rte: "RTE: pays no fees", staff: "Staff child: pays no fees", other: "Pays no fees" }[row.free];
      await feesService.createConcession(
        scope,
        assignment.id,
        {
          concessionType: row.free === "rte" ? "rte_waiver" : row.free === "staff" ? "staff_ward" : "other",
          calculationType: "percentage",
          value: "100.00",
          reason: words,
          validFrom: year.startDate,
          validTo: year.endDate,
          feeHeadId: null,
        },
        actorId,
        { tx, quiet: true },
      );
    } else {
      const dues = oldFeeDues(now.facts, row);
      const monthly = monthlyOff(dues, row);
      for (const headId of new Set(dues.filter((d) => monthly.has(d.key)).map((d) => d.headId))) {
        const mine = dues.filter((d) => d.headId === headId && monthly.has(d.key));
        const shares = new Map(mine.map((d) => [d.key, BigInt(monthly.get(d.key)!)]));
        await feesService.createConcession(
          scope,
          assignment.id,
          {
            concessionType: "management_discount",
            calculationType: "flat",
            value: fromCents([...shares.values()].reduce((a, b) => a + b, 0n)),
            reason: `Pays less every month, from ${mine[0]!.label}`,
            validFrom: mine[0]!.dueDate,
            validTo: year.endDate,
            feeHeadId: headId,
          },
          actorId,
          { tx, quiet: true, shares },
        );
      }
    }

    // Last year's due: what is still unpaid, plus what the receipts paid of it.
    const oldPaid = markedOn(row, OLD_DUE_KEY);
    if (now.facts.oldDueInApp === null && row.oldDue + oldPaid > 0) {
      await feesBillingService.createOpeningBalance(
        scope,
        { studentId, academicYearId, amount: rupeesOf(row.oldDue + oldPaid), description: "Due from before mskool" },
        actorId,
        tx,
      );
    }
    const balances = oldPaid
      ? (
          await tx
            .select()
            .from(openingBalances)
            .where(and(eq(openingBalances.studentId, studentId), eq(openingBalances.academicYearId, academicYearId), inArray(openingBalances.status, ["unpaid", "partial", "paid"])))
            .orderBy(asc(openingBalances.id))
        ).map((b) => ({ id: b.id, left: paiseOf(b.amount) - paiseOf(b.paidAmount) }))
      : [];

    // Money let off once comes off with the last receipt that paid that fee.
    const receipts = row.receipts.filter((r) => receiptTotal(r) > 0).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
    const lastOn = new Map<string, OldFeeReceipt>();
    for (const r of receipts) for (const [key, amount] of Object.entries(r.items)) if (amount > 0) lastOn.set(key, r);
    const once = row.free ? [] : cells.filter((c) => c.off > 0 && row.off[c.due.key] === "once");

    for (const r of receipts) {
      const allocations = Object.entries(r.items)
        .filter(([key, amount]) => amount > 0 && key !== OLD_DUE_KEY)
        .map(([key, amount]) => {
          const id = dueId.get(key);
          if (!id) throw refuse("CONFLICT", "A fee this receipt paid is no longer on the student's plan. Check the row and save again.");
          return { installmentId: id, amount: rupeesOf(amount) };
        });
      const date = r.date ?? this.unknownDay(year);
      if (r.other && r.other.amount > 0) {
        const due = await feesBillingService.createOneOffCharge(
          scope,
          {
            studentId,
            academicYearId,
            description: r.other.what.trim(),
            amount: rupeesOf(r.other.amount),
            dueDate: date < year.startDate ? year.startDate : date > year.endDate ? year.endDate : date,
          },
          tx,
          { notify: false, alreadyPaid: true },
        );
        if (!due) throw new Error("The other charge was not made.");
        allocations.push({ installmentId: due.id, amount: rupeesOf(r.other.amount) });
      }
      const opening: { openingBalanceId: string; amount: string }[] = [];
      let old = r.items[OLD_DUE_KEY] ?? 0;
      for (const b of balances) {
        const put = Math.min(old, b.left);
        if (put <= 0) continue;
        opening.push({ openingBalanceId: b.id, amount: rupeesOf(put) });
        b.left -= put;
        old -= put;
      }
      if (old > 0) throw refuse("CONFLICT", "More is marked on last year's due than it was.");
      const discounts = once
        .filter((c) => lastOn.get(c.due.key) === r)
        .map((c) => ({ installmentId: dueId.get(c.due.key)!, amount: rupeesOf(c.off) }));
      await feesCollectionService.recordPayment(
        scope,
        {
          studentId,
          academicYearId,
          paymentDate: date,
          paymentMode: r.mode,
          allocations,
          openingBalanceAllocations: opening.length ? opening : undefined,
          discounts: discounts.length ? discounts : undefined,
          discountReason: discounts.length ? "Let off before mskool" : undefined,
          transactionReference: r.chequeNo?.trim() || undefined,
          bankName: r.bank?.trim() || undefined,
          remarks: r.date ? "Paid before mskool" : "Paid before mskool. The day isn't known.",
          clientReference: `old:${studentId}:${academicYearId}:${r.id}`,
        },
        actorId,
        { tx, paper: { number: r.number?.trim() || null, waiting: r.mode === "cheque" && r.waiting === true } },
      );
    }

    // Emptied here, in the same transaction: this is what makes "press it again" safe.
    await tx
      .update(feeOldRows)
      .set({ values: emptyOldFeeRow() as unknown as Record<string, unknown>, version: record.version + 1, saveError: null, updatedBy: actorId })
      .where(eq(feeOldRows.id, record.id));
  }

  /** A receipt with no date counts on the day before the school joined: it was certainly paid by then. */
  private unknownDay(year: Year): string {
    const before = dayBefore(year.onMskoolFrom ?? year.startDate);
    // Set up before the session starts: yesterday, so it isn't in today's cash.
    const yesterday = dayBefore(todayInIst());
    return before < yesterday ? before : yesterday;
  }
}

export const feesOldService = new FeesOldService();
