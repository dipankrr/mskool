import { atSchoolLevel, requireSchoolId, yearVisibilityWhere } from "./academic.service";
import { whatsappDigits } from "@repo/contracts/whatsapp";
import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import { feesBillingService, firstPlanOf, onOnePlan, onSeveralPlans, takenBeforeDay } from "./fees-billing.service";
import { feeHeldSql, isFeeHeld } from "./fees-hold";
import {
  concessionKey,
  concessionShares,
  coverNewDues,
  daysInMonth,
  fromCents,
  isoOf,
  monthKey,
  monthsBetween,
  nextDay,
  parseIso,
  toCents,
} from "./fees-maths";
import { storageService } from "./storage.service";
import { escapeLike, scopeWhere, type DataScope, type ScopeColumns } from "@repo/authz";
import type {
  FeeDashboardInput,
  FeeDashboardListInput,
  FeeDashboardListOutput,
  FeeDashboardOutput,
  FeeDeskOverview,
  FeeLedgerSearch,
  FeeLedgerSearchInput,
  FeeReceiptSearch,
  FeeReceiptSearchInput,
  FeeSetupDesk,
  FeeSetupStatus,
  FeeStudentSummary,
  FeeStudentSummaryInput,
  FeeYearMonthState,
  HomeFees,
  ImageRef,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  feeConcessions,
  feeHeads,
  feeInstallments,
  feeLinePeriods,
  feePayments,
  feeRefunds,
  feeSessionSettings,
  feeStructureLines,
  feeStructureSections,
  feeStructures,
  financialTransactions,
  guardians,
  openingBalances,
  paymentAllocations,
  schools,
  sections,
  studentEnrollments,
  studentFeeAssignments,
  studentGuardians,
  studentOptionalFeeSubscriptions,
  studentPhotos,
  students,
  user,
} from "@repo/db/schema";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, ne, or, sql, ilike, type AnyColumn, type SQL } from "drizzle-orm";

/**
 * THE FEES DASHBOARD READS. Each figure has one definition, worked out in the
 * database, so the screens never add money up themselves and two screens can
 * never disagree. These replace loading a whole school's dues into memory.
 *
 * "Up to now" means up to the end of this calendar month: a month's fee is owed
 * from the day the month starts, even if its due date is later in the month.
 */

const INSTALLMENT_SCOPE: ScopeColumns = {
  organizationId: feeInstallments.organizationId,
  schoolId: feeInstallments.schoolId,
};
const OPENING_SCOPE: ScopeColumns = {
  organizationId: openingBalances.organizationId,
  schoolId: openingBalances.schoolId,
};
const PAYMENT_SCOPE: ScopeColumns = {
  organizationId: feePayments.organizationId,
  schoolId: feePayments.schoolId,
};
const REFUND_SCOPE: ScopeColumns = {
  organizationId: feeRefunds.organizationId,
  schoolId: feeRefunds.schoolId,
};
const ENROLLMENT_SCOPE: ScopeColumns = {
  organizationId: studentEnrollments.organizationId,
  schoolId: studentEnrollments.schoolId,
  classId: studentEnrollments.classId,
  sectionId: studentEnrollments.sectionId,
};
const ASSIGNMENT_SCOPE: ScopeColumns = {
  organizationId: studentFeeAssignments.organizationId,
  schoolId: studentFeeAssignments.schoolId,
};
const YEAR_SCOPE: ScopeColumns = {
  organizationId: academicYears.organizationId,
  schoolId: academicYears.schoolId,
};
const HEAD_SCOPE: ScopeColumns = {
  organizationId: feeHeads.organizationId,
  schoolId: feeHeads.schoolId,
};
const STRUCTURE_SCOPE: ScopeColumns = {
  organizationId: feeStructures.organizationId,
  schoolId: feeStructures.schoolId,
};

const MONTH_LABELS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function labelOf(key: string): string {
  const { year, month } = parseIso(`${key}-01`);
  return `${MONTH_LABELS[month - 1] ?? ""} ${year}`;
}

function endOfMonthOf(key: string): string {
  const { year, month } = parseIso(`${key}-01`);
  return isoOf(year, month, daysInMonth(year, month));
}

/** Waived and cancelled dues are not owed, and a due covered whole has no balance. */
const OPEN_DUE = sql`${feeInstallments.paymentStatus} IN ('unpaid', 'partial')`;
const BALANCE = sql`(${feeInstallments.netAmount} - ${feeInstallments.paidAmount})`;
/**
 * The month a due charges for (decision 5), as "YYYY-MM": a monthly due's own
 * month, a quarter's or half-year's first month, otherwise its due date's
 * month. A due created late is dated the day it was made so it isn't late
 * at once, but it still belongs to the month it charges for. Due dates decide
 * only what is late.
 */
export const FEE_MONTH = sql<string>`(case
  when ${feeInstallments.periodYear} is not null then ${feeInstallments.periodYear}::text || '-' || lpad(${feeInstallments.periodMonth}::text, 2, '0')
  when ${feeInstallments.periodKey} ~ '^[qh]:[0-9]{4}-[0-9]{2}$' then substr(${feeInstallments.periodKey}, 3)
  else to_char(${feeInstallments.dueDate}, 'YYYY-MM') end)`;

/** The same month for a due already loaded. */
function feeMonthOf(due: { periodYear: number | null; periodMonth: number | null; periodKey: string; dueDate: string }) {
  if (due.periodYear !== null && due.periodMonth !== null) {
    return `${due.periodYear}-${String(due.periodMonth).padStart(2, "0")}`;
  }
  const match = /^[qh]:(\d{4}-\d{2})$/.exec(due.periodKey);
  return match?.[1] ?? due.dueDate.slice(0, 7);
}

/**
 * The months the school has billed. One family paying ahead has dues in every
 * month, and that is not the school billing them: a month still to come counts
 * only when at least half the usual number of students have a due in it.
 */
export function billedMonths(rows: { month: string; students: number }[], thisMonth: string): Set<string> {
  const most = (list: { students: number }[]) => Math.max(0, ...list.map((row) => row.students));
  const usual = most(rows.filter((row) => row.month <= thisMonth)) || most(rows);
  return new Set(rows.filter((row) => row.students > 0 && (row.month <= thisMonth || row.students * 2 >= usual)).map((row) => row.month));
}
const OPENING_OPEN = sql`${openingBalances.status} IN ('unpaid', 'partial')`;
const OPENING_BALANCE = sql`(${openingBalances.amount} - ${openingBalances.paidAmount})`;

/**
 * The month a session's "due now" runs to: this month, kept inside the
 * session's dates, so a past session is read at its last month and a future
 * one at its first.
 */
export function dueNowAnchorMonth(session: { startDate: string; endDate: string }): string {
  const today = todayInIst();
  const clamped =
    today < session.startDate ? session.startDate : today > session.endDate ? session.endDate : today;
  const { year, month } = parseIso(clamped);
  return monthKey(year, month);
}

/**
 * One student's "due now" in one session, as SQL on their id: the dashboard
 * list's `dueNow` (open dues up to the end of `monthEnd`'s month plus the open
 * previous-dues balance), and the oldest of those dues' due dates. For other
 * lists that show or filter on the same figure, so they can never disagree
 * with the Fees screens. `monthEnd` comes from `dueNowMonthEnd`.
 */
export function dueNowSql(
  studentId: SQL | AnyColumn,
  academicYearId: string,
  monthEnd: string,
): { amount: SQL<string>; oldestDueDate: SQL<string | null> } {
  const dues = sql`${feeInstallments.studentId} = ${studentId}
    AND ${feeInstallments.academicYearId} = ${academicYearId}
    AND ${OPEN_DUE}
    AND ${feeInstallments.dueDate} <= ${monthEnd}`;
  return {
    amount: sql<string>`(
      (SELECT coalesce(sum(${BALANCE}), 0) FROM ${feeInstallments} WHERE ${dues})
      + (SELECT coalesce(sum(${OPENING_BALANCE}), 0) FROM ${openingBalances}
          WHERE ${openingBalances.studentId} = ${studentId}
            AND ${openingBalances.academicYearId} = ${academicYearId}
            AND ${OPENING_OPEN})
    )`,
    oldestDueDate: sql<string | null>`(
      SELECT min(${feeInstallments.dueDate})::text FROM ${feeInstallments}
       WHERE ${dues} AND ${BALANCE} > 0
    )`,
  };
}

/** The last day of the month `dueNowAnchorMonth` picks. */
export function dueNowMonthEnd(session: { startDate: string; endDate: string }): string {
  return endOfMonthOf(dueNowAnchorMonth(session));
}

export class FeesDashboardService {
  async sessionOf(
    scopes: DataScope[],
    academicYearId: string,
    includeHistory: boolean,
  ) {
    const [year] = await db
      .select({
        id: academicYears.id,
        schoolId: academicYears.schoolId,
        startDate: academicYears.startDate,
        endDate: academicYears.endDate,
        status: academicYears.status,
      })
      .from(academicYears)
      .where(
        and(
          eq(academicYears.id, academicYearId),
          scopeWhere(scopes.map(atSchoolLevel), YEAR_SCOPE),
          yearVisibilityWhere(includeHistory),
        ),
      );
    return year ?? null;
  }

  /** This month inside the session; a session that ended reads as its last month. */
  private anchorMonth(session: { startDate: string; endDate: string }): string {
    return dueNowAnchorMonth(session);
  }

  /**
   * While automatic is paused, how many dues should exist by now but don't. Null
   * when it isn't paused. It follows the same rules as the generator: enrolled
   * students, from their start date, and new-students-only lines for new students.
   */
  private async pausedDues(
    session: { id: string; schoolId: string },
    monthEnd: string,
  ): Promise<{ missingDues: number } | null> {
    const [school] = await db
      .select({ mode: schools.feeGenerationMode })
      .from(schools)
      .where(eq(schools.id, session.schoolId));
    if (school?.mode !== "monthly_manual") return null;
    return { missingDues: await this.countMissingDues(session, monthEnd) };
  }

  /**
   * Dues that should exist by `until` and don't. `sure` leaves out students who
   * were away or paused: their missing months may be months they don't owe.
   */
  async countMissingDues(
    session: { id: string; schoolId: string },
    until: string,
    sure = false,
  ): Promise<number> {
    const [year] = await db
      .select({ startDate: academicYears.startDate, onMskoolFrom: academicYears.onMskoolFrom, billFromStart: feeSessionSettings.billFromStart, taken: feeSessionSettings.takenBeforeMskool })
      .from(academicYears)
      .leftJoin(
        feeSessionSettings,
        and(eq(feeSessionSettings.academicYearId, academicYears.id), eq(feeSessionSettings.schoolId, session.schoolId)),
      )
      .where(eq(academicYears.id, session.id));
    const taken = year?.taken ?? [];
    // Fees collected before mskool are never billed to a student who was there by
    // then: `takenBeforeFor` and `wasHereBefore` in the billing engine, as SQL.
    const from = year ? takenBeforeDay(year) : "";
    const typedOn = sql`(${studentEnrollments.createdAt} at time zone 'Asia/Kolkata')::date`;
    const known = sql`coalesce(${students.admissionDate}, case when ${studentEnrollments.enrollmentDate} = ${typedOn} then null else ${studentEnrollments.enrollmentDate} end)`;
    const alreadyTaken = taken.length
      ? sql`(
          ${inArray(feeStructureLines.feeHeadId, taken)}
          and ${feeLinePeriods.startDate} < ${from}
          and case
            when ${known} is not null then ${known} < ${from}
            when ${studentEnrollments.enrollmentDate} < ${from} then true
            else ${studentEnrollments.isNewAdmission} is false or (${studentEnrollments.createdAt} > ${feeStructures.billingStartedAt}) is not true
          end
        ) is not true`
      : undefined;
    const missing = (moved: boolean) => db
      .select({ count: sql<number>`count(*)::int` })
      .from(studentFeeAssignments)
      .innerJoin(studentEnrollments, eq(studentEnrollments.id, studentFeeAssignments.enrollmentId))
      .innerJoin(
        feeStructureLines,
        moved ? eq(feeStructureLines.schoolId, studentFeeAssignments.schoolId) : eq(feeStructureLines.feeStructureId, studentFeeAssignments.feeStructureId),
      )
      .innerJoin(feeLinePeriods, eq(feeLinePeriods.feeStructureLineId, feeStructureLines.id))
      .innerJoin(students, eq(students.id, studentFeeAssignments.studentId))
      .innerJoin(feeStructures, eq(feeStructures.id, firstPlanOf))
      .where(
        and(
          moved ? onSeveralPlans : onOnePlan,
          eq(studentFeeAssignments.academicYearId, session.id),
          eq(studentFeeAssignments.status, "active"),
          alreadyTaken,
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
          sql`${feeLinePeriods.dueDate} <= ${until}`,
          sure
            ? sql`${studentEnrollments.leavingHistory} = '[]'::jsonb and ${studentFeeAssignments.pauses} = '[]'::jsonb`
            : undefined,
          sql`${feeLinePeriods.endDate} >= ${studentFeeAssignments.feeEffectiveFrom}`,
          or(eq(feeStructureLines.whoPays, "everyone"), eq(studentFeeAssignments.isNewStudent, true)),
          sql`not exists (
            select 1 from ${feeInstallments}
            where ${feeInstallments.studentFeeAssignmentId} = ${studentFeeAssignments.id}
              and ${feeInstallments.feeHeadId} = ${feeStructureLines.feeHeadId}
              and ${feeInstallments.periodKey} = ${feeLinePeriods.periodKey}
          )`,
        ),
      );
    const [one] = await missing(false);
    const [several] = await missing(true);
    return (one?.count ?? 0) + (several?.count ?? 0);
  }

  /** What the Fee setup screen needs to say what's done and what's waiting. */
  async setupStatus(scope: DataScope, academicYearId: string): Promise<FeeSetupStatus> {
    const schoolId = requireSchoolId(scope);
    const [classRows, structureRows, lineCounts, links, enrolled, assigned, previous] =
      await Promise.all([
        db
          .select({ id: classes.id, name: classes.name })
          .from(classes)
          .where(and(eq(classes.schoolId, schoolId), eq(classes.isActive, true)))
          .orderBy(asc(classes.numericOrder)),
        db
          .select({
            id: feeStructures.id,
            name: feeStructures.name,
            classId: feeStructures.classId,
            className: classes.name,
            startedAt: feeStructures.billingStartedAt,
          })
          .from(feeStructures)
          .innerJoin(classes, eq(classes.id, feeStructures.classId))
          .where(
            and(
              eq(feeStructures.schoolId, schoolId),
              eq(feeStructures.academicYearId, academicYearId),
              eq(feeStructures.isActive, true),
            ),
          )
          .orderBy(asc(classes.numericOrder), asc(feeStructures.name)),
        db
          .select({
            feeStructureId: feeStructureLines.feeStructureId,
            count: sql<number>`count(*)::int`,
          })
          .from(feeStructureLines)
          .where(eq(feeStructureLines.schoolId, schoolId))
          .groupBy(feeStructureLines.feeStructureId),
        db
          .select({
            feeStructureId: feeStructureSections.feeStructureId,
            sectionId: feeStructureSections.sectionId,
          })
          .from(feeStructureSections)
          .innerJoin(feeStructures, eq(feeStructures.id, feeStructureSections.feeStructureId))
          .where(
            and(
              eq(feeStructures.schoolId, schoolId),
              eq(feeStructures.academicYearId, academicYearId),
            ),
          ),
        db
          .select({
            studentId: studentEnrollments.studentId,
            classId: studentEnrollments.classId,
            sectionId: studentEnrollments.sectionId,
          })
          .from(studentEnrollments)
          .where(
            and(
              eq(studentEnrollments.schoolId, schoolId),
              eq(studentEnrollments.academicYearId, academicYearId),
              inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
            ),
          ),
        db
          .select({ studentId: studentFeeAssignments.studentId })
          .from(studentFeeAssignments)
          .where(
            and(
              eq(studentFeeAssignments.schoolId, schoolId),
              eq(studentFeeAssignments.academicYearId, academicYearId),
            ),
          ),
        db
          .select({ count: sql<number>`count(distinct ${openingBalances.studentId})::int` })
          .from(openingBalances)
          .where(
            and(
              eq(openingBalances.schoolId, schoolId),
              eq(openingBalances.academicYearId, academicYearId),
              ne(openingBalances.status, "cancelled"),
            ),
          ),
      ]);

    const lineCountOf = new Map(lineCounts.map((row) => [row.feeStructureId, row.count]));
    const billed = new Set(assigned.map((row) => row.studentId));
    const sectionsOf = new Map<string, Set<string>>();
    for (const link of links) {
      const set = sectionsOf.get(link.feeStructureId) ?? new Set<string>();
      set.add(link.sectionId);
      sectionsOf.set(link.feeStructureId, set);
    }
    const linkedInClass = new Map<string, Set<string>>();
    for (const row of structureRows) {
      const set = linkedInClass.get(row.classId) ?? new Set<string>();
      for (const sectionId of sectionsOf.get(row.id) ?? []) set.add(sectionId);
      linkedInClass.set(row.classId, set);
    }

    return {
      classes: classRows.map((row) => ({
        id: row.id,
        name: row.name,
        hasStructure: structureRows.some((structure) => structure.classId === row.id),
        billedStudents: enrolled.filter(
          (student) => student.classId === row.id && billed.has(student.studentId),
        ).length,
      })),
      structures: structureRows.map((row) => {
        const own = sectionsOf.get(row.id);
        const linked = linkedInClass.get(row.classId) ?? new Set<string>();
        // A structure with sections bills those; one without bills the rest of its class.
        const waitingStudents = enrolled.filter(
          (student) =>
            student.classId === row.classId &&
            !billed.has(student.studentId) &&
            (own
              ? Boolean(student.sectionId && own.has(student.sectionId))
              : !student.sectionId || !linked.has(student.sectionId)),
        ).length;
        return {
          id: row.id,
          name: row.name,
          className: row.className,
          started: row.startedAt !== null,
          lineCount: lineCountOf.get(row.id) ?? 0,
          waitingStudents,
        };
      }),
      previousDuesStudents: previous[0]?.count ?? 0,
    };
  }

  /** The web Receipts desk: one filtered page of a session's payments. */
  async receipts(scopes: DataScope[], input: FeeReceiptSearchInput, includeHistory: boolean): Promise<FeeReceiptSearch | null> {
    const session = await this.sessionOf(scopes, input.academicYearId, includeHistory);
    if (!session) return null;
    const paymentScope = scopeWhere(scopes.map(atSchoolLevel), PAYMENT_SCOPE);
    const nameSql = sql`concat_ws(' ', ${students.firstName}, ${students.middleName}, ${students.lastName})`;
    const term = input.search?.trim();
    const like = term ? `%${escapeLike(term)}%` : null;

    // Everything but the status tab: the tab counts are taken over this.
    const base = and(
      eq(feePayments.academicYearId, session.id),
      paymentScope,
      input.from ? sql`${feePayments.paymentDate} >= ${input.from}` : undefined,
      input.to ? sql`${feePayments.paymentDate} <= ${input.to}` : undefined,
      input.mode ? eq(feePayments.paymentMode, input.mode) : undefined,
      input.modes?.length ? inArray(feePayments.paymentMode, input.modes) : undefined,
      like
        ? or(
            ilike(feePayments.receiptNumber, like),
            ilike(feePayments.transactionReference, like),
            ilike(students.admissionNumber, like),
            sql`${nameSql} ilike ${like}`,
          )
        : undefined,
    );
    const UNDONE = sql`${feePayments.paymentStatus} in ('bounced', 'reversed', 'cancelled')`;
    const COUNTED = sql`${feePayments.paymentStatus} in ('cleared', 'pending')`;
    const statusWhere =
      input.status === "pending"
        ? eq(feePayments.paymentStatus, "pending")
        : input.status === "cleared"
          ? eq(feePayments.paymentStatus, "cleared")
          : input.status === "undone"
            ? UNDONE
            : undefined;
    const enrolled = and(
      eq(studentEnrollments.studentId, feePayments.studentId),
      eq(studentEnrollments.academicYearId, feePayments.academicYearId),
    );

    const [[counts], modeRows, dayRows, rows] = await Promise.all([
      db
        .select({
          all: sql<number>`count(*)::int`,
          pending: sql<number>`(count(*) filter (where ${feePayments.paymentStatus} = 'pending'))::int`,
          cleared: sql<number>`(count(*) filter (where ${feePayments.paymentStatus} = 'cleared'))::int`,
          undone: sql<number>`(count(*) filter (where ${UNDONE}))::int`,
          taken: sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${COUNTED}), 0)::text`,
          pendingAmount: sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${feePayments.paymentStatus} = 'pending'), 0)::text`,
        })
        .from(feePayments)
        .innerJoin(students, eq(students.id, feePayments.studentId))
        .where(base),
      db
        .select({
          mode: feePayments.paymentMode,
          amount: sql<string>`coalesce(sum(${feePayments.totalAmount}), 0)::text`,
          receipts: sql<number>`count(*)::int`,
        })
        .from(feePayments)
        .innerJoin(students, eq(students.id, feePayments.studentId))
        .where(and(base, COUNTED))
        .groupBy(feePayments.paymentMode)
        .orderBy(desc(sql`sum(${feePayments.totalAmount})`)),
      input.days
        ? db
            .select({
              date: feePayments.paymentDate,
              mode: feePayments.paymentMode,
              cleared: sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${feePayments.paymentStatus} = 'cleared'), 0)::text`,
              lateFees: sql<string>`coalesce(sum(${feePayments.lateFeeAmount}) filter (where ${feePayments.paymentStatus} = 'cleared'), 0)::text`,
              pending: sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${feePayments.paymentStatus} = 'pending'), 0)::text`,
              undone: sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${UNDONE}), 0)::text`,
            })
            .from(feePayments)
            .innerJoin(students, eq(students.id, feePayments.studentId))
            .where(base)
            .groupBy(feePayments.paymentDate, feePayments.paymentMode)
            .orderBy(desc(feePayments.paymentDate))
        : [],
      db
        .select({
          id: feePayments.id,
          receiptNumber: feePayments.receiptNumber,
          paymentDate: feePayments.paymentDate,
          createdAt: feePayments.createdAt,
          studentId: students.id,
          firstName: students.firstName,
          middleName: students.middleName,
          lastName: students.lastName,
          admissionNumber: students.admissionNumber,
          className: classes.name,
          sectionName: sections.name,
          amount: feePayments.amount,
          lateFeeAmount: feePayments.lateFeeAmount,
          discountAmount: feePayments.discountAmount,
          totalAmount: feePayments.totalAmount,
          mode: feePayments.paymentMode,
          reference: feePayments.transactionReference,
          bankName: feePayments.bankName,
          chequeDate: feePayments.chequeDate,
          status: feePayments.paymentStatus,
          statusReason: feePayments.statusReason,
          remarks: feePayments.remarks,
          collectedByName: user.name,
        })
        .from(feePayments)
        .innerJoin(students, eq(students.id, feePayments.studentId))
        .leftJoin(studentEnrollments, enrolled)
        .leftJoin(classes, eq(classes.id, studentEnrollments.classId))
        .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
        .leftJoin(user, eq(user.id, feePayments.collectedBy))
        .where(and(base, statusWhere))
        .orderBy(desc(feePayments.paymentDate), desc(feePayments.createdAt))
        .limit(input.pageSize)
        .offset(((input.cursor ?? input.page) - 1) * input.pageSize),
    ]);

    const ids = rows.map((row) => row.id);
    const [faces, refundRows, covered, previous, [refundTotal]] = await Promise.all([
      this.facesOf(input.organizationId, rows.map((row) => row.studentId)),
      ids.length
        ? db
            .select({ paymentId: feeRefunds.originalPaymentId, total: sql<string>`coalesce(sum(${feeRefunds.refundAmount}), 0)::text` })
            .from(feeRefunds)
            .where(and(inArray(feeRefunds.originalPaymentId, ids), scopeWhere(scopes.map(atSchoolLevel), REFUND_SCOPE)))
            .groupBy(feeRefunds.originalPaymentId)
        : [],
      ids.length
        ? db
            .selectDistinct({ paymentId: paymentAllocations.paymentId, month: FEE_MONTH })
            .from(paymentAllocations)
            .innerJoin(feeInstallments, eq(feeInstallments.id, paymentAllocations.installmentId))
            .where(inArray(paymentAllocations.paymentId, ids))
        : [],
      ids.length
        ? db
            .selectDistinct({ receiptNumber: financialTransactions.receiptNumber })
            .from(financialTransactions)
            .where(
              and(
                eq(financialTransactions.academicYearId, session.id),
                eq(financialTransactions.transactionType, "opening_balance_payment"),
                inArray(
                  financialTransactions.receiptNumber,
                  rows.map((row) => row.receiptNumber),
                ),
              ),
            )
        : [],
      db
        .select({ total: sql<string>`coalesce(sum(${feeRefunds.refundAmount}), 0)::text` })
        .from(feeRefunds)
        .innerJoin(feePayments, eq(feePayments.id, feeRefunds.originalPaymentId))
        .innerJoin(students, eq(students.id, feePayments.studentId))
        // Beside "Taken", which leaves undone receipts out: so do their refunds.
        .where(and(base, eq(feePayments.paymentStatus, "cleared"), scopeWhere(scopes.map(atSchoolLevel), REFUND_SCOPE))),
    ]);
    const refundedOf = new Map(refundRows.map((row) => [row.paymentId, row.total]));
    const monthsOf = new Map<string, string[]>();
    for (const row of covered) monthsOf.set(row.paymentId, [...(monthsOf.get(row.paymentId) ?? []), row.month]);
    const paidPrevious = new Set(previous.map((row) => row.receiptNumber));
    const tabs = counts ?? { all: 0, pending: 0, cleared: 0, undone: 0, taken: "0", pendingAmount: "0" };
    const total = input.status === "pending" ? tabs.pending : input.status === "cleared" ? tabs.cleared : input.status === "undone" ? tabs.undone : tabs.all;

    return {
      rows: rows.map((row) => ({
        id: row.id,
        receiptNumber: row.receiptNumber,
        paymentDate: String(row.paymentDate),
        createdAt: row.createdAt,
        studentId: row.studentId,
        studentName: [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" "),
        photo: faces.get(row.studentId) ?? null,
        admissionNumber: row.admissionNumber,
        className: row.className,
        sectionName: row.sectionName,
        amount: normal(row.amount),
        lateFeeAmount: normal(row.lateFeeAmount),
        discountAmount: normal(row.discountAmount),
        totalAmount: normal(row.totalAmount),
        refundedAmount: normal(refundedOf.get(row.id)),
        mode: row.mode,
        reference: row.reference,
        bankName: row.bankName,
        chequeDate: row.chequeDate ? String(row.chequeDate) : null,
        status: row.status,
        statusReason: row.statusReason,
        remarks: row.remarks,
        collectedByName: row.collectedByName,
        coverMonths: (monthsOf.get(row.id) ?? []).sort(),
        coversPrevious: paidPrevious.has(row.receiptNumber),
      })),
      total,
      tabs: { all: tabs.all, pending: tabs.pending, cleared: tabs.cleared, undone: tabs.undone },
      taken: normal(tabs.taken),
      pendingAmount: normal(tabs.pendingAmount),
      refunded: normal(refundTotal?.total),
      byMode: modeRows.map((row) => ({ mode: row.mode, amount: normal(row.amount), receipts: row.receipts })),
      byDay: dayRows.map((row) => ({
        date: String(row.date),
        mode: row.mode,
        cleared: normal(row.cleared),
        lateFees: normal(row.lateFees),
        pending: normal(row.pending),
        undone: normal(row.undone),
      })),
    };
  }

  /** Photos of students a read already found inside the caller's scope (ADR-063). */
  private async facesOf(organizationId: string, studentIds: string[]): Promise<Map<string, ImageRef>> {
    const ids = [...new Set(studentIds)];
    if (ids.length === 0) return new Map();
    const rows = await db
      .select({ studentId: studentPhotos.studentId, objectId: studentPhotos.objectId })
      .from(studentPhotos)
      .where(inArray(studentPhotos.studentId, ids));
    const images = await storageService.imageRefs(organizationId, rows.map((row) => row.objectId));
    return new Map(rows.flatMap((row) => (images.has(row.objectId) ? [[row.studentId, images.get(row.objectId)!] as const] : [])));
  }

  /** The web Ledger desk: one filtered page of the session's money book. */
  async ledger(scopes: DataScope[], input: FeeLedgerSearchInput, includeHistory: boolean): Promise<FeeLedgerSearch | null> {
    const session = await this.sessionOf(scopes, input.academicYearId, includeHistory);
    if (!session) return null;
    const ledgerScope = scopeWhere(scopes.map(atSchoolLevel), {
      organizationId: financialTransactions.organizationId,
      schoolId: financialTransactions.schoolId,
    });
    const nameSql = sql`concat_ws(' ', ${students.firstName}, ${students.middleName}, ${students.lastName})`;
    const term = input.search?.trim();
    const like = term ? `%${escapeLike(term)}%` : null;
    const NON_CASH = sql`${financialTransactions.transactionType} in ('opening_balance', 'concession_applied', 'waiver_applied')`;
    const base = and(
      eq(financialTransactions.academicYearId, session.id),
      ledgerScope,
      input.from ? sql`${financialTransactions.transactionDate} >= ${input.from}` : undefined,
      input.to ? sql`${financialTransactions.transactionDate} <= ${input.to}` : undefined,
      input.studentId ? eq(financialTransactions.studentId, input.studentId) : undefined,
      input.types?.length ? inArray(financialTransactions.transactionType, input.types) : undefined,
      like
        ? or(
            ilike(financialTransactions.receiptNumber, like),
            ilike(financialTransactions.description, like),
            ilike(students.admissionNumber, like),
            sql`${nameSql} ilike ${like}`,
          )
        : undefined,
    );
    const kindWhere = input.kind === "cash" ? sql`not ${NON_CASH}` : input.kind === "adjust" ? NON_CASH : undefined;
    const enrolled = and(
      eq(studentEnrollments.studentId, financialTransactions.studentId),
      eq(studentEnrollments.academicYearId, financialTransactions.academicYearId),
    );
    const IN = sql`not ${NON_CASH} and ${financialTransactions.direction} = 'credit'`;
    const OUT = sql`not ${NON_CASH} and ${financialTransactions.direction} = 'debit'`;

    const [[sums], adjustRows, dayRows, dayTypeRows, [count], rows] = await Promise.all([
      db
        .select({
          moneyIn: sql<string>`coalesce(sum(${financialTransactions.amount}) filter (where ${IN}), 0)::text`,
          moneyOut: sql<string>`coalesce(sum(${financialTransactions.amount}) filter (where ${OUT}), 0)::text`,
        })
        .from(financialTransactions)
        .leftJoin(students, eq(students.id, financialTransactions.studentId))
        .where(base),
      db
        .select({
          type: financialTransactions.transactionType,
          direction: financialTransactions.direction,
          amount: sql<string>`coalesce(sum(${financialTransactions.amount}), 0)::text`,
          rows: sql<number>`count(*)::int`,
        })
        .from(financialTransactions)
        .leftJoin(students, eq(students.id, financialTransactions.studentId))
        .where(and(base, NON_CASH))
        .groupBy(financialTransactions.transactionType, financialTransactions.direction),
      db
        .select({
          date: financialTransactions.transactionDate,
          moneyIn: sql<string>`coalesce(sum(${financialTransactions.amount}) filter (where ${IN}), 0)::text`,
          moneyOut: sql<string>`coalesce(sum(${financialTransactions.amount}) filter (where ${OUT}), 0)::text`,
        })
        .from(financialTransactions)
        .leftJoin(students, eq(students.id, financialTransactions.studentId))
        .where(and(base, sql`not ${NON_CASH}`))
        .groupBy(financialTransactions.transactionDate)
        .orderBy(asc(financialTransactions.transactionDate)),
      input.days
        ? db
            .select({
              date: financialTransactions.transactionDate,
              type: financialTransactions.transactionType,
              direction: financialTransactions.direction,
              amount: sql<string>`coalesce(sum(${financialTransactions.amount}), 0)::text`,
              rows: sql<number>`count(*)::int`,
            })
            .from(financialTransactions)
            .leftJoin(students, eq(students.id, financialTransactions.studentId))
            .where(and(base, kindWhere))
            .groupBy(financialTransactions.transactionDate, financialTransactions.transactionType, financialTransactions.direction)
            .orderBy(desc(financialTransactions.transactionDate), asc(financialTransactions.transactionType))
        : [],
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(financialTransactions)
        .leftJoin(students, eq(students.id, financialTransactions.studentId))
        .where(and(base, kindWhere)),
      db
        .select({
          id: financialTransactions.id,
          date: financialTransactions.transactionDate,
          createdAt: financialTransactions.createdAt,
          type: financialTransactions.transactionType,
          direction: financialTransactions.direction,
          amount: financialTransactions.amount,
          receiptNumber: financialTransactions.receiptNumber,
          description: financialTransactions.description,
          feeHeadName: feeHeads.name,
          studentId: students.id,
          firstName: students.firstName,
          middleName: students.middleName,
          lastName: students.lastName,
          className: classes.name,
          sectionName: sections.name,
        })
        .from(financialTransactions)
        .leftJoin(students, eq(students.id, financialTransactions.studentId))
        .leftJoin(feeHeads, eq(feeHeads.id, financialTransactions.feeHeadId))
        .leftJoin(studentEnrollments, enrolled)
        .leftJoin(classes, eq(classes.id, studentEnrollments.classId))
        .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
        .where(and(base, kindWhere))
        .orderBy(desc(financialTransactions.transactionDate), desc(financialTransactions.createdAt))
        .limit(input.pageSize)
        .offset(((input.cursor ?? input.page) - 1) * input.pageSize),
    ]);

    const receiptNumbers = [...new Set(rows.flatMap((row) => row.receiptNumber ?? []))];
    const payments = receiptNumbers.length
      ? await db
          .select({ id: feePayments.id, receiptNumber: feePayments.receiptNumber })
          .from(feePayments)
          .where(
            and(
              eq(feePayments.academicYearId, session.id),
              scopeWhere(scopes.map(atSchoolLevel), PAYMENT_SCOPE),
              inArray(feePayments.receiptNumber, receiptNumbers),
            ),
          )
      : [];
    const paymentOf = new Map(payments.map((row) => [row.receiptNumber, row.id]));

    const nonCash = new Set(["opening_balance", "concession_applied", "waiver_applied"]);
    const effect = (type: string, direction: "credit" | "debit") =>
      nonCash.has(type) ? ("none" as const) : direction === "credit" ? ("in" as const) : ("out" as const);
    return {
      rows: rows.map((row) => ({
        id: row.id,
        date: String(row.date),
        createdAt: row.createdAt,
        type: row.type,
        cashEffect: effect(row.type, row.direction),
        direction: row.direction,
        amount: normal(row.amount),
        receiptNumber: row.receiptNumber,
        paymentId: row.receiptNumber ? (paymentOf.get(row.receiptNumber) ?? null) : null,
        description: row.description,
        feeHeadName: row.feeHeadName,
        studentId: row.studentId,
        studentName: row.firstName === null ? null : [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" "),
        className: row.className,
        sectionName: row.sectionName,
      })),
      total: count?.n ?? 0,
      moneyIn: normal(sums?.moneyIn),
      moneyOut: normal(sums?.moneyOut),
      adjustments: adjustRows.map((row) => ({ type: row.type, direction: row.direction, amount: normal(row.amount), rows: row.rows })),
      byDay: dayRows.map((row) => ({ date: String(row.date), moneyIn: normal(row.moneyIn), moneyOut: normal(row.moneyOut) })),
      dayTypes: dayTypeRows.map((row) => ({
        date: String(row.date),
        type: row.type,
        cashEffect: effect(row.type, row.direction),
        direction: row.direction,
        amount: normal(row.amount),
        rows: row.rows,
      })),
    };
  }

  /** The web Fee setup desk's extra read (see `feeSetupDeskSchema`). */
  async setupDesk(scope: DataScope, academicYearId: string): Promise<FeeSetupDesk> {
    const schoolId = requireSchoolId(scope);
    const name = (row: { firstName: string; middleName: string | null; lastName: string | null }) =>
      [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" ");

    const [sectionRows, enrolled, structureRows, links, billedRows, totals, headStructures, serviceRows, previousRows, monthRows] =
      await Promise.all([
        db
          .select({ id: sections.id, name: sections.name, classId: sections.classId })
          .from(sections)
          .innerJoin(classes, eq(classes.id, sections.classId))
          .where(and(eq(classes.schoolId, schoolId), eq(sections.academicYearId, academicYearId)))
          .orderBy(asc(sections.name)),
        db
          .select({ classId: studentEnrollments.classId, count: sql<number>`count(*)::int` })
          .from(studentEnrollments)
          .where(
            and(
              eq(studentEnrollments.schoolId, schoolId),
              eq(studentEnrollments.academicYearId, academicYearId),
              inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
            ),
          )
          .groupBy(studentEnrollments.classId),
        db
          .select({ id: feeStructures.id, classId: feeStructures.classId, startedAt: feeStructures.billingStartedAt })
          .from(feeStructures)
          .where(
            and(
              eq(feeStructures.schoolId, schoolId),
              eq(feeStructures.academicYearId, academicYearId),
              eq(feeStructures.isActive, true),
            ),
          ),
        db
          .select({ feeStructureId: feeStructureSections.feeStructureId, sectionId: feeStructureSections.sectionId })
          .from(feeStructureSections)
          .innerJoin(feeStructures, eq(feeStructures.id, feeStructureSections.feeStructureId))
          .where(and(eq(feeStructures.schoolId, schoolId), eq(feeStructures.academicYearId, academicYearId))),
        db
          .select({ feeStructureId: studentFeeAssignments.feeStructureId, count: sql<number>`count(*)::int` })
          .from(studentFeeAssignments)
          .where(
            and(
              eq(studentFeeAssignments.schoolId, schoolId),
              eq(studentFeeAssignments.academicYearId, academicYearId),
              ne(studentFeeAssignments.status, "cancelled"),
            ),
          )
          .groupBy(studentFeeAssignments.feeStructureId),
        db
          .select({
            feeStructureId: feeStructureLines.feeStructureId,
            everyone: sql<string>`coalesce(sum(${feeLinePeriods.amount}) filter (where ${feeStructureLines.whoPays} = 'everyone'), 0)::numeric(14,2)::text`,
            newOnly: sql<string>`coalesce(sum(${feeLinePeriods.amount}) filter (where ${feeStructureLines.whoPays} = 'new_students'), 0)::numeric(14,2)::text`,
          })
          .from(feeStructureLines)
          .innerJoin(feeLinePeriods, eq(feeLinePeriods.feeStructureLineId, feeStructureLines.id))
          .innerJoin(feeStructures, eq(feeStructures.id, feeStructureLines.feeStructureId))
          .where(and(eq(feeStructures.schoolId, schoolId), eq(feeStructures.academicYearId, academicYearId)))
          .groupBy(feeStructureLines.feeStructureId),
        db
          .select({ feeHeadId: feeStructureLines.feeHeadId, count: sql<number>`count(distinct ${feeStructureLines.feeStructureId})::int` })
          .from(feeStructureLines)
          .innerJoin(feeStructures, eq(feeStructures.id, feeStructureLines.feeStructureId))
          .where(
            and(
              eq(feeStructures.schoolId, schoolId),
              eq(feeStructures.academicYearId, academicYearId),
              eq(feeStructures.isActive, true),
            ),
          )
          .groupBy(feeStructureLines.feeHeadId),
        db
          .select({
            id: studentOptionalFeeSubscriptions.id,
            studentId: students.id,
            firstName: students.firstName,
            middleName: students.middleName,
            lastName: students.lastName,
            className: classes.name,
            sectionName: sections.name,
            feeHeadId: feeHeads.id,
            headName: feeHeads.name,
            serviceDetail: studentOptionalFeeSubscriptions.serviceDetail,
            monthlyAmount: studentOptionalFeeSubscriptions.monthlyAmount,
            subscribedFrom: studentOptionalFeeSubscriptions.subscribedFrom,
            subscribedTo: studentOptionalFeeSubscriptions.subscribedTo,
          })
          .from(studentOptionalFeeSubscriptions)
          .innerJoin(students, eq(students.id, studentOptionalFeeSubscriptions.studentId))
          .innerJoin(feeHeads, eq(feeHeads.id, studentOptionalFeeSubscriptions.feeHeadId))
          .leftJoin(
            studentEnrollments,
            and(
              eq(studentEnrollments.studentId, studentOptionalFeeSubscriptions.studentId),
              eq(studentEnrollments.academicYearId, academicYearId),
            ),
          )
          .leftJoin(classes, eq(classes.id, studentEnrollments.classId))
          .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
          .where(
            and(
              eq(studentOptionalFeeSubscriptions.schoolId, schoolId),
              eq(studentOptionalFeeSubscriptions.academicYearId, academicYearId),
              eq(studentOptionalFeeSubscriptions.status, "active"),
            ),
          )
          .orderBy(asc(feeHeads.name), asc(students.firstName)),
        db
          .select({
            id: openingBalances.id,
            studentId: students.id,
            firstName: students.firstName,
            middleName: students.middleName,
            lastName: students.lastName,
            className: classes.name,
            sectionName: sections.name,
            fromSession: academicYears.name,
            description: openingBalances.description,
            amount: openingBalances.amount,
            paid: openingBalances.paidAmount,
            balance: openingBalances.balanceAmount,
            status: openingBalances.status,
          })
          .from(openingBalances)
          .innerJoin(students, eq(students.id, openingBalances.studentId))
          .leftJoin(academicYears, eq(academicYears.id, openingBalances.originAcademicYearId))
          .leftJoin(
            studentEnrollments,
            and(
              eq(studentEnrollments.studentId, openingBalances.studentId),
              eq(studentEnrollments.academicYearId, academicYearId),
            ),
          )
          .leftJoin(classes, eq(classes.id, studentEnrollments.classId))
          .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
          .where(
            and(
              eq(openingBalances.schoolId, schoolId),
              eq(openingBalances.academicYearId, academicYearId),
              ne(openingBalances.status, "cancelled"),
            ),
          )
          .orderBy(desc(openingBalances.balanceAmount), asc(students.firstName)),
        db
          .select({ month: FEE_MONTH, students: sql<number>`count(distinct ${feeInstallments.studentId})::int` })
          .from(feeInstallments)
          .where(
            and(
              eq(feeInstallments.schoolId, schoolId),
              eq(feeInstallments.academicYearId, academicYearId),
              ne(feeInstallments.paymentStatus, "cancelled"),
            ),
          )
          .groupBy(FEE_MONTH),
      ]);

    const faces = await this.facesOf(scope.organizationId, serviceRows.map((row) => row.studentId));
    const serviceCount = new Map<string, number>();
    for (const row of serviceRows) serviceCount.set(row.feeHeadId, (serviceCount.get(row.feeHeadId) ?? 0) + 1);
    const headIds = new Set([...headStructures.map((row) => row.feeHeadId), ...serviceCount.keys()]);
    const totalOf = new Map(totals.map((row) => [row.feeStructureId, row]));
    const made = billedMonths(monthRows, todayInIst().slice(0, 7));
    const billedOf = new Map(billedRows.map((row) => [row.feeStructureId, row.count]));
    const studentsOf = new Map(enrolled.map((row) => [row.classId, row.count]));
    const classIds = [...new Set([...sectionRows.map((row) => row.classId), ...studentsOf.keys()])];

    return {
      classes: classIds.map((id) => ({
        id,
        students: studentsOf.get(id) ?? 0,
        sections: sectionRows.filter((row) => row.classId === id).map((row) => ({ id: row.id, name: row.name })),
      })),
      structures: structureRows.map((row) => ({
        id: row.id,
        classId: row.classId,
        sectionIds: links.filter((link) => link.feeStructureId === row.id).map((link) => link.sectionId),
        startedAt: row.startedAt,
        billedStudents: billedOf.get(row.id) ?? 0,
        yearTotal: totalOf.get(row.id)?.everyone ?? "0.00",
        newStudentExtra: totalOf.get(row.id)?.newOnly ?? "0.00",
      })),
      headUse: [...headIds].map((feeHeadId) => ({
        feeHeadId,
        structures: headStructures.find((row) => row.feeHeadId === feeHeadId)?.count ?? 0,
        services: serviceCount.get(feeHeadId) ?? 0,
      })),
      services: serviceRows.map((row) => ({
        id: row.id,
        studentId: row.studentId,
        studentName: name(row),
        photo: faces.get(row.studentId) ?? null,
        className: row.className,
        sectionName: row.sectionName,
        feeHeadId: row.feeHeadId,
        headName: row.headName,
        serviceDetail: row.serviceDetail,
        monthlyAmount: row.monthlyAmount,
        subscribedFrom: String(row.subscribedFrom),
        subscribedTo: row.subscribedTo ? String(row.subscribedTo) : null,
      })),
      previous: previousRows.map((row) => ({
        id: row.id,
        studentId: row.studentId,
        studentName: name(row),
        className: row.className,
        sectionName: row.sectionName,
        fromSession: row.fromSession,
        description: row.description,
        amount: row.amount,
        paid: row.paid,
        balance: row.balance ?? "0.00",
        status: row.status,
      })),
      months: monthRows.map((row) => ({ month: row.month, students: row.students, made: made.has(row.month) })).sort((a, b) => a.month.localeCompare(b.month)),
    };
  }

  async overview(
    scopes: DataScope[],
    input: FeeDashboardInput,
    includeHistory: boolean,
  ): Promise<FeeDashboardOutput | null> {
    const session = await this.sessionOf(scopes, input.academicYearId, includeHistory);
    if (!session) return null;

    const month = this.anchorMonth(session);
    const monthStart = `${month}-01`;
    const monthEnd = endOfMonthOf(month);
    const today = todayInIst();
    const dueScope = scopeWhere(scopes.map(atSchoolLevel), INSTALLMENT_SCOPE);

    const paymentScope = scopeWhere(scopes.map(atSchoolLevel), PAYMENT_SCOPE);

    // Nothing here depends on anything else here, and the database is a network
    // trip away, so they go together, in two groups to leave the pool some room.
    const [[dues], [previous], [withDue], [billed], [notBilled], paused] = await Promise.all([
      db
        .select({
          dueThisMonth: sql<string>`coalesce(sum(${BALANCE}) filter (where ${OPEN_DUE} and ${FEE_MONTH} = ${month}), 0)::text`,
          billedThisMonth: sql<string>`coalesce(sum(${feeInstallments.netAmount}) filter (where ${feeInstallments.paymentStatus} <> 'waived' and ${FEE_MONTH} = ${month}), 0)::text`,
          paidOnThisMonth: sql<string>`coalesce(sum(${feeInstallments.paidAmount}) filter (where ${feeInstallments.paymentStatus} <> 'waived' and ${FEE_MONTH} = ${month}), 0)::text`,
          upToNow: sql<string>`coalesce(sum(${BALANCE}) filter (where ${OPEN_DUE} and ${feeInstallments.dueDate} <= ${monthEnd}), 0)::text`,
          later: sql<string>`coalesce(sum(${BALANCE}) filter (where ${OPEN_DUE} and ${feeInstallments.dueDate} > ${monthEnd}), 0)::text`,
        })
        .from(feeInstallments)
        .where(
          and(
            eq(feeInstallments.academicYearId, session.id),
            ne(feeInstallments.paymentStatus, "cancelled"),
            dueScope,
          ),
        ),
      db
        .select({ balance: sql<string>`coalesce(sum(${OPENING_BALANCE}), 0)::text` })
        .from(openingBalances)
        .where(
          and(
            eq(openingBalances.academicYearId, session.id),
            OPENING_OPEN,
            scopeWhere(scopes.map(atSchoolLevel), OPENING_SCOPE),
          ),
        ),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(
          sql`(
            select ${feeInstallments.studentId} as student_id from ${feeInstallments}
            where ${feeInstallments.academicYearId} = ${session.id}
              and ${OPEN_DUE} and ${BALANCE} > 0 and ${feeInstallments.dueDate} <= ${monthEnd}
              and ${dueScope}
            union
            select ${openingBalances.studentId} from ${openingBalances}
            where ${openingBalances.academicYearId} = ${session.id}
              and ${OPENING_OPEN} and ${OPENING_BALANCE} > 0
              and ${scopeWhere(scopes.map(atSchoolLevel), OPENING_SCOPE)}
          ) as owing`,
        ),
      // Everyone who could owe: billed, or carrying previous dues with no fee record.
      // Counting only the billed could print "3 of 2".
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(
          sql`(
            select ${studentFeeAssignments.studentId} as student_id from ${studentFeeAssignments}
            where ${studentFeeAssignments.academicYearId} = ${session.id}
              and ${studentFeeAssignments.status} = 'active'
              and ${scopeWhere(scopes.map(atSchoolLevel), ASSIGNMENT_SCOPE)}
            union
            select ${openingBalances.studentId} from ${openingBalances}
            where ${openingBalances.academicYearId} = ${session.id}
              and ${OPENING_OPEN} and ${OPENING_BALANCE} > 0
              and ${scopeWhere(scopes.map(atSchoolLevel), OPENING_SCOPE)}
          ) as counted`,
        ),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(studentEnrollments)
        .leftJoin(
          studentFeeAssignments,
          eq(studentFeeAssignments.enrollmentId, studentEnrollments.id),
        )
        .where(
          and(
            eq(studentEnrollments.academicYearId, session.id),
            inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
            sql`${studentFeeAssignments.id} IS NULL`,
            scopeWhere(scopes, ENROLLMENT_SCOPE),
          ),
        ),
      this.pausedDues(session, monthEnd),
    ]);

    const [[cash], [refunds], trendRows, [heads], [structures]] = await Promise.all([
      db
        .select({
          month: sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${feePayments.paymentStatus} = 'cleared' and ${feePayments.paymentDate} between ${monthStart} and ${monthEnd}), 0)::text`,
          today: sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${feePayments.paymentStatus} in ('cleared', 'pending') and ${feePayments.paymentDate} = ${today}), 0)::text`,
          receiptsToday: sql<number>`(count(*) filter (where ${feePayments.paymentStatus} in ('cleared', 'pending') and ${feePayments.paymentDate} = ${today}))::int`,
          pendingCount: sql<number>`(count(*) filter (where ${feePayments.paymentStatus} = 'pending'))::int`,
          pendingAmount: sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${feePayments.paymentStatus} = 'pending'), 0)::text`,
        })
        .from(feePayments)
        .where(and(eq(feePayments.academicYearId, session.id), paymentScope)),
      db
        .select({
          total: sql<string>`coalesce(sum(${feeRefunds.refundAmount}) filter (where ${feeRefunds.refundDate} between ${monthStart} and ${monthEnd}), 0)::text`,
        })
        .from(feeRefunds)
        // Only refunds on receipts still counted above: one refunded in part and
        // then reversed is out of the total already.
        .innerJoin(feePayments, eq(feePayments.id, feeRefunds.originalPaymentId))
        .where(
          and(
            eq(feePayments.paymentStatus, "cleared"),
            eq(feeRefunds.academicYearId, session.id),
            scopeWhere(scopes.map(atSchoolLevel), REFUND_SCOPE),
          ),
        ),
      db
        .select({
          month: FEE_MONTH,
          balance: sql<string>`coalesce(sum(${BALANCE}) filter (where ${OPEN_DUE}), 0)::text`,
        })
        .from(feeInstallments)
        .where(
          and(
            eq(feeInstallments.academicYearId, session.id),
            ne(feeInstallments.paymentStatus, "cancelled"),
            dueScope,
          ),
        )
        .groupBy(FEE_MONTH),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(feeHeads)
        .where(
          and(
            eq(feeHeads.isActive, true),
            eq(feeHeads.isSystem, false),
            scopeWhere(scopes.map(atSchoolLevel), HEAD_SCOPE),
          ),
        ),
      db
        .select({
          total: sql<number>`count(*)::int`,
          notStarted: sql<number>`(count(*) filter (where ${feeStructures.billingStartedAt} is null))::int`,
        })
        .from(feeStructures)
        .where(
          and(
            eq(feeStructures.academicYearId, session.id),
            eq(feeStructures.isActive, true),
            scopeWhere(scopes.map(atSchoolLevel), STRUCTURE_SCOPE),
          ),
        ),
    ]);

    const sessionMonths = monthsBetween(session.startDate, session.endDate).map((m) =>
      monthKey(m.year, m.month),
    );
    const anchorIndex = sessionMonths.indexOf(month);
    const trendMonths = sessionMonths.slice(Math.max(0, anchorIndex - 5), anchorIndex + 1);
    const trendOf = new Map(trendRows.map((row) => [row.month, row.balance]));

    const upToNow = toCents(normal(dues?.upToNow));
    const previousCents = toCents(normal(previous?.balance));
    const collected = toCents(normal(cash?.month)) - toCents(normal(refunds?.total));

    return {
      month,
      monthLabel: labelOf(month),
      dueThisMonth: normal(dues?.dueThisMonth),
      billedThisMonth: normal(dues?.billedThisMonth),
      paidOnThisMonth: normal(dues?.paidOnThisMonth),
      collectedThisMonth: fromCents(collected > 0n ? collected : 0n),
      collectedToday: normal(cash?.today),
      receiptsToday: cash?.receiptsToday ?? 0,
      allTimeDue: fromCents(upToNow + previousCents),
      laterThisSession: normal(dues?.later),
      studentsWithDue: withDue?.count ?? 0,
      studentsBilled: billed?.count ?? 0,
      studentsNotBilled: notBilled?.count ?? 0,
      paused,
      pending: { count: cash?.pendingCount ?? 0, amount: normal(cash?.pendingAmount) },
      trend: trendMonths.map((key) => ({
        month: key,
        label: (MONTH_LABELS[parseIso(`${key}-01`).month - 1] ?? "").slice(0, 3),
        balance: normal(trendOf.get(key)),
      })),
      setup: {
        hasFeeTypes: (heads?.count ?? 0) > 0,
        structures: structures?.total ?? 0,
        structuresNotStarted: structures?.notStarted ?? 0,
      },
    };
  }

  /**
   * The web desk's overview extras (see `feeDeskOverviewSchema`). Cash is
   * counted by payment date, cleared or waiting to clear, as the counter sees it.
   */
  async desk(
    scopes: DataScope[],
    input: FeeDashboardInput,
    includeHistory: boolean,
  ): Promise<FeeDeskOverview | null> {
    const session = await this.sessionOf(scopes, input.academicYearId, includeHistory);
    if (!session) return null;

    const month = this.anchorMonth(session);
    const monthEnd = endOfMonthOf(month);
    const today = todayInIst();
    const dueScope = scopeWhere(scopes.map(atSchoolLevel), INSTALLMENT_SCOPE);
    const paymentScope = scopeWhere(scopes.map(atSchoolLevel), PAYMENT_SCOPE);
    const COUNTED_PAY = sql`${feePayments.paymentStatus} in ('cleared', 'pending')`;
    const STILL_OWED = sql`(${OPENING_OPEN} and ${OPENING_BALANCE} > 0)`;

    // The last fourteen days, day by day.
    const from = shiftIso(today, -13);

    // Each class: who owes, how much, and how much of what's billed is paid.
    const perStudent = db
      .select({
        studentId: feeInstallments.studentId,
        upToNow: sql<string>`coalesce(sum(${BALANCE}) filter (where ${OPEN_DUE} and ${feeInstallments.dueDate} <= ${monthEnd}), 0)`.as("up_to_now"),
        billed: sql<string>`coalesce(sum(${feeInstallments.netAmount}) filter (where ${feeInstallments.paymentStatus} not in ('waived', 'cancelled')), 0)`.as("billed"),
        paid: sql<string>`coalesce(sum(${feeInstallments.paidAmount}) filter (where ${feeInstallments.paymentStatus} not in ('waived', 'cancelled')), 0)`.as("paid"),
        oldest: sql<string | null>`min(${feeInstallments.dueDate}) filter (where ${OPEN_DUE} and ${BALANCE} > 0 and ${feeInstallments.dueDate} <= ${monthEnd})`.as("oldest"),
      })
      .from(feeInstallments)
      .where(eq(feeInstallments.academicYearId, session.id))
      .groupBy(feeInstallments.studentId)
      .as("per_student");
    const carried = db
      .select({
        studentId: openingBalances.studentId,
        balance: sql<string>`coalesce(sum(${OPENING_BALANCE}) filter (where ${OPENING_OPEN}), 0)`.as("carried"),
      })
      .from(openingBalances)
      .where(eq(openingBalances.academicYearId, session.id))
      .groupBy(openingBalances.studentId)
      .as("carried_in");
    const owedNow = sql`(coalesce(${perStudent.upToNow}, 0) + coalesce(${carried.balance}, 0))`;
    const schoolId = scopes.find((scope) => scope.schoolId)?.schoolId ?? null;

    // Last month's pace is taken to the same day of the month.
    const sessionMonths = monthsBetween(session.startDate, session.endDate).map((m) => monthKey(m.year, m.month));
    const anchorAt = sessionMonths.indexOf(month);
    const prevMonth = anchorAt > 0 ? sessionMonths[anchorAt - 1]! : null;
    const sameDay = prevMonth
      ? `${prevMonth}-${String(Math.min(Number(today.slice(8, 10)), Number(endOfMonthOf(prevMonth).slice(8, 10)))).padStart(2, "0")}`
      : null;

    // Independent reads go together: the database is a network trip away.
    const [[counter], dayRows, byModeRows, recentRows, monthRows] = await Promise.all([
      db
        .select({
          last: sql<string | null>`max(${feePayments.createdAt}) filter (where ${COUNTED_PAY} and ${feePayments.paymentDate} = ${today})`,
          paidBySameDay: sameDay
            ? sql<string>`coalesce(sum(${feePayments.totalAmount}) filter (where ${COUNTED_PAY} and ${feePayments.paymentDate} between ${`${prevMonth}-01`} and ${sameDay}), 0)::text`
            : sql<string>`'0'`,
          pendingOldest: sql<string | null>`min(${feePayments.paymentDate}) filter (where ${feePayments.paymentStatus} = 'pending')`,
        })
        .from(feePayments)
        .where(and(eq(feePayments.academicYearId, session.id), paymentScope)),
      db
        .select({
          date: feePayments.paymentDate,
          amount: sql<string>`coalesce(sum(${feePayments.totalAmount}), 0)::text`,
          receipts: sql<number>`count(*)::int`,
        })
        .from(feePayments)
        .where(
          and(
            eq(feePayments.academicYearId, session.id),
            COUNTED_PAY,
            sql`${feePayments.paymentDate} between ${from} and ${today}`,
            paymentScope,
          ),
        )
        .groupBy(feePayments.paymentDate),
      // Today at the counter.
      db
        .select({ mode: feePayments.paymentMode, amount: sql<string>`coalesce(sum(${feePayments.totalAmount}), 0)::text` })
        .from(feePayments)
        .where(and(eq(feePayments.academicYearId, session.id), COUNTED_PAY, eq(feePayments.paymentDate, today), paymentScope))
        .groupBy(feePayments.paymentMode),
      db
        .select({
          id: feePayments.id,
          receiptNumber: feePayments.receiptNumber,
          studentId: feePayments.studentId,
          firstName: students.firstName,
          middleName: students.middleName,
          lastName: students.lastName,
          className: classes.name,
          sectionName: sections.name,
          amount: sql<string>`${feePayments.totalAmount}::text`,
          mode: feePayments.paymentMode,
          status: feePayments.paymentStatus,
          at: feePayments.createdAt,
        })
        .from(feePayments)
        .innerJoin(students, eq(students.id, feePayments.studentId))
        .leftJoin(
          studentEnrollments,
          and(eq(studentEnrollments.studentId, feePayments.studentId), eq(studentEnrollments.academicYearId, session.id)),
        )
        .leftJoin(classes, eq(classes.id, studentEnrollments.classId))
        .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
        .where(and(eq(feePayments.academicYearId, session.id), eq(feePayments.paymentDate, today), paymentScope))
        .orderBy(desc(feePayments.createdAt))
        .limit(6),
      // The session month by month: billed, paid, still owed.
      db
        .select({
          month: FEE_MONTH,
          students: sql<number>`count(distinct ${feeInstallments.studentId})::int`,
          billed: sql<string>`coalesce(sum(${feeInstallments.netAmount}) filter (where ${feeInstallments.paymentStatus} <> 'waived'), 0)::text`,
          paid: sql<string>`coalesce(sum(${feeInstallments.paidAmount}) filter (where ${feeInstallments.paymentStatus} <> 'waived'), 0)::text`,
          owed: sql<string>`coalesce(sum(${BALANCE}) filter (where ${OPEN_DUE}), 0)::text`,
        })
        .from(feeInstallments)
        .where(and(eq(feeInstallments.academicYearId, session.id), ne(feeInstallments.paymentStatus, "cancelled"), dueScope))
        .groupBy(FEE_MONTH),
    ]);

    const recentIds = recentRows.map((row) => row.id);

    const [[prev], classRows, planned, [school], covered, previousPaid] = await Promise.all([
      db
        .select({
          amount: sql<string>`coalesce(sum(${OPENING_BALANCE}) filter (where ${STILL_OWED}), 0)::text`,
          paid: sql<string>`coalesce(sum(${openingBalances.paidAmount}), 0)::text`,
          students: sql<number>`(count(distinct ${openingBalances.studentId}) filter (where ${STILL_OWED}))::int`,
          fromSession: sql<string | null>`min(${academicYears.name}) filter (where ${STILL_OWED})`,
        })
        .from(openingBalances)
        .leftJoin(academicYears, eq(academicYears.id, openingBalances.originAcademicYearId))
        .where(
          and(
            eq(openingBalances.academicYearId, session.id),
            sql`${openingBalances.status} not in ('waived', 'cancelled')`,
            scopeWhere(scopes.map(atSchoolLevel), OPENING_SCOPE),
          ),
        ),
      db
        .select({
          classId: classes.id,
          className: classes.name,
          students: sql<number>`(count(*) filter (where ${inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES])}))::int`,
          left: sql<number>`(count(*) filter (where not ${inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES])}))::int`,
          owe: sql<number>`(count(*) filter (where ${owedNow} > 0))::int`,
          owed: sql<string>`coalesce(sum(${owedNow}), 0)::numeric(14,2)::text`,
          billed: sql<string>`coalesce(sum(${perStudent.billed}), 0)::numeric(14,2)::text`,
          paid: sql<string>`coalesce(sum(${perStudent.paid}), 0)::numeric(14,2)::text`,
          oldest: sql<string | null>`min(${perStudent.oldest})`,
        })
        .from(studentEnrollments)
        .innerJoin(classes, eq(classes.id, studentEnrollments.classId))
        .leftJoin(perStudent, eq(perStudent.studentId, studentEnrollments.studentId))
        .leftJoin(carried, eq(carried.studentId, studentEnrollments.studentId))
        .where(
          and(
            eq(studentEnrollments.academicYearId, session.id),
            // Students who left still owe what they were billed, so they stay in their class's row.
            // Old dues count too: a school joining part-way may bill a leaver nothing else.
            or(
              inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
              sql`${perStudent.billed} is not null`,
              sql`${carried.balance} > 0`,
            ),
            scopeWhere(scopes, ENROLLMENT_SCOPE),
          ),
        )
        .groupBy(classes.id, classes.name)
        .orderBy(sql`coalesce(sum(${owedNow}), 0) desc`, asc(classes.name)),
      db
        .selectDistinct({ classId: feeStructures.classId })
        .from(feeStructures)
        .where(
          and(
            eq(feeStructures.academicYearId, session.id),
            eq(feeStructures.isActive, true),
            scopeWhere(scopes.map(atSchoolLevel), STRUCTURE_SCOPE),
          ),
        ),
      schoolId
        ? db.select({ mode: schools.feeGenerationMode }).from(schools).where(eq(schools.id, schoolId))
        : [],
      recentIds.length
        ? db
            .selectDistinct({ paymentId: paymentAllocations.paymentId, month: FEE_MONTH })
            .from(paymentAllocations)
            .innerJoin(feeInstallments, eq(feeInstallments.id, paymentAllocations.installmentId))
            .where(inArray(paymentAllocations.paymentId, recentIds))
        : [],
      recentRows.length
        ? db
            .selectDistinct({ receiptNumber: financialTransactions.receiptNumber })
            .from(financialTransactions)
            .where(
              and(
                eq(financialTransactions.academicYearId, session.id),
                eq(financialTransactions.transactionType, "opening_balance_payment"),
                inArray(
                  financialTransactions.receiptNumber,
                  recentRows.map((row) => row.receiptNumber),
                ),
              ),
            )
        : [],
    ]);

    const dayOf = new Map(dayRows.map((row) => [row.date, row]));
    const daily = Array.from({ length: 14 }, (_, i) => {
      const date = shiftIso(from, i);
      const row = dayOf.get(date);
      return { date, amount: normal(row?.amount), receipts: row?.receipts ?? 0 };
    });

    const monthOf = new Map(monthRows.map((row) => [row.month, row]));
    const made = billedMonths(monthRows, month);
    const byMonth = sessionMonths.map((key) => {
      const row = monthOf.get(key);
      return {
        month: key,
        label: (MONTH_LABELS[Number(key.slice(5, 7)) - 1] ?? "").slice(0, 3),
        billed: normal(row?.billed),
        paid: normal(row?.paid),
        owed: normal(row?.owed),
        made: made.has(key),
      };
    });

    const lastMonth: FeeDeskOverview["lastMonth"] = prevMonth
      ? {
          label: (MONTH_LABELS[Number(prevMonth.slice(5, 7)) - 1] ?? "").slice(0, 3),
          billed: normal(monthOf.get(prevMonth)?.billed),
          collectedBySameDay: normal(counter?.paidBySameDay),
        }
      : null;

    const paidPrev = new Set(previousPaid.map((row) => row.receiptNumber));
    const hasPlan = new Set(planned.map((row) => row.classId));

    return {
      daily,
      lastReceiptAt: counter?.last ? new Date(counter.last) : null,
      lastMonth,
      byMonth,
      previous: {
        amount: normal(prev?.amount),
        paid: normal(prev?.paid),
        students: prev?.students ?? 0,
        fromSession: prev?.fromSession ?? null,
      },
      today: {
        byMode: byModeRows.map((row) => ({ mode: row.mode, amount: normal(row.amount) })).sort((a, b) => Number(toCents(b.amount) - toCents(a.amount))),
        recent: recentRows.map((row) => ({
          id: row.id,
          receiptNumber: row.receiptNumber,
          studentId: row.studentId,
          studentName: [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" "),
          className: row.className,
          sectionName: row.sectionName,
          amount: normal(row.amount),
          mode: row.mode,
          status: row.status,
          at: row.at,
          coverMonths: covered.filter((c) => c.paymentId === row.id).map((c) => c.month).sort(),
          coversPrevious: paidPrev.has(row.receiptNumber),
        })),
      },
      byClass: classRows.map((row) => ({ ...row, owed: normal(row.owed), billed: normal(row.billed), paid: normal(row.paid) })),
      pendingOldest: counter?.pendingOldest ?? null,
      classesWithoutPlan: classRows.filter((row) => !hasPlan.has(row.classId)).map((row) => ({ id: row.classId, name: row.className })),
      generationMode: school?.mode === "monthly_manual" ? "monthly_manual" : "monthly_auto",
    };
  }

  /**
   * What the web Home adds (ADR-106): this month against last month by day,
   * the session's due dates, and this month's fee per section and class. Money
   * is counted as `collectedThisMonth` is: cleared, less refunds, so the
   * month's days add up to that figure.
   */
  async home(scopes: DataScope[], input: FeeDashboardInput, includeHistory: boolean): Promise<HomeFees | null> {
    const session = await this.sessionOf(scopes, input.academicYearId, includeHistory);
    if (!session) return null;
    const month = this.anchorMonth(session);
    const monthEnd = endOfMonthOf(month);
    const sessionMonths = monthsBetween(session.startDate, session.endDate).map((m) => monthKey(m.year, m.month));
    const previousMonth = sessionMonths[sessionMonths.indexOf(month) - 1] ?? null;
    const counted = and(
      eq(feeInstallments.academicYearId, session.id),
      sql`${feeInstallments.paymentStatus} not in ('waived', 'cancelled')`,
    );
    const enrolled = and(eq(studentEnrollments.studentId, feeInstallments.studentId), eq(studentEnrollments.academicYearId, session.id));

    const from = `${previousMonth ?? month}-01`;
    const [taken, refunded, dueDates, sectionRows, classRows] = await Promise.all([
      db
        .select({ date: feePayments.paymentDate, amount: sql<string>`sum(${feePayments.totalAmount})::text` })
        .from(feePayments)
        .where(
          and(
            eq(feePayments.academicYearId, session.id),
            eq(feePayments.paymentStatus, "cleared"),
            sql`${feePayments.paymentDate} between ${from} and ${monthEnd}`,
            scopeWhere(scopes.map(atSchoolLevel), PAYMENT_SCOPE),
          ),
        )
        .groupBy(feePayments.paymentDate),
      db
        .select({ date: feeRefunds.refundDate, amount: sql<string>`sum(${feeRefunds.refundAmount})::text` })
        .from(feeRefunds)
        .innerJoin(feePayments, eq(feePayments.id, feeRefunds.originalPaymentId))
        .where(
          and(
            eq(feePayments.paymentStatus, "cleared"),
            eq(feeRefunds.academicYearId, session.id),
            sql`${feeRefunds.refundDate} between ${from} and ${monthEnd}`,
            scopeWhere(scopes.map(atSchoolLevel), REFUND_SCOPE),
          ),
        )
        .groupBy(feeRefunds.refundDate),
      db
        .select({
          date: feeInstallments.dueDate,
          amount: sql<string>`sum(${feeInstallments.netAmount})::text`,
          students: sql<number>`count(distinct ${feeInstallments.studentId})::int`,
        })
        .from(feeInstallments)
        .where(and(counted, scopeWhere(scopes.map(atSchoolLevel), INSTALLMENT_SCOPE)))
        .groupBy(feeInstallments.dueDate)
        .orderBy(asc(feeInstallments.dueDate)),
      db
        .select({
          sectionId: studentEnrollments.sectionId,
          billed: sql<string>`sum(${feeInstallments.netAmount})::text`,
          paid: sql<string>`sum(${feeInstallments.paidAmount})::text`,
        })
        .from(feeInstallments)
        .innerJoin(studentEnrollments, enrolled)
        .where(and(counted, sql`${FEE_MONTH} = ${month}`, isNotNull(studentEnrollments.sectionId), scopeWhere(scopes, ENROLLMENT_SCOPE)))
        .groupBy(studentEnrollments.sectionId),
      db
        .select({ classId: studentEnrollments.classId, thisMonth: sql<string>`sum(${BALANCE})::text` })
        .from(feeInstallments)
        .innerJoin(studentEnrollments, enrolled)
        .where(
          and(
            eq(feeInstallments.academicYearId, session.id),
            OPEN_DUE,
            sql`${FEE_MONTH} = ${month}`,
            lte(feeInstallments.dueDate, monthEnd),
            scopeWhere(scopes, ENROLLMENT_SCOPE),
          ),
        )
        .groupBy(studentEnrollments.classId),
    ]);

    const days = new Map<string, bigint>();
    for (const d of taken) days.set(d.date, toCents(normal(d.amount)));
    for (const d of refunded) days.set(d.date, (days.get(d.date) ?? 0n) - toCents(normal(d.amount)));

    return {
      month,
      previousMonth,
      daily: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, cents]) => ({ date, amount: fromCents(cents) })),
      dueDates: dueDates.map((d) => ({ ...d, amount: normal(d.amount) })),
      sections: sectionRows.map((r) => ({ sectionId: r.sectionId!, billed: normal(r.billed), paid: normal(r.paid) })),
      classes: classRows.map((r) => ({ classId: r.classId, thisMonth: normal(r.thisMonth) })),
    };
  }

  async list(
    scopes: DataScope[],
    input: Omit<FeeDashboardListInput, "view"> & Partial<Pick<FeeDashboardListInput, "view">>,
    includeHistory: boolean,
  ): Promise<FeeDashboardListOutput | null> {
    const session = await this.sessionOf(scopes, input.academicYearId, includeHistory);
    if (!session) return null;

    const month = this.anchorMonth(session);
    const monthStart = `${month}-01`;
    const monthEnd = endOfMonthOf(month);

    const dues = db
      .select({
        studentId: feeInstallments.studentId,
        upToNow:
          sql<string>`coalesce(sum(${BALANCE}) filter (where ${OPEN_DUE} and ${feeInstallments.dueDate} <= ${monthEnd}), 0)`.as(
            "up_to_now",
          ),
        thisMonth:
          sql<string>`coalesce(sum(${BALANCE}) filter (where ${OPEN_DUE} and ${feeInstallments.dueDate} between ${monthStart} and ${monthEnd}), 0)`.as(
            "this_month",
          ),
        overdue:
          sql<string>`coalesce(sum(${BALANCE}) filter (where ${OPEN_DUE} and ${feeInstallments.dueDate} < ${monthStart}), 0)`.as(
            "overdue",
          ),
        later:
          sql<string>`coalesce(sum(${BALANCE}) filter (where ${OPEN_DUE} and ${feeInstallments.dueDate} > ${monthEnd}), 0)`.as(
            "later",
          ),
        overdueMonths:
          sql<number>`count(distinct to_char(${feeInstallments.dueDate}, 'YYYY-MM')) filter (where ${OPEN_DUE} and ${BALANCE} > 0 and ${feeInstallments.dueDate} < ${monthStart})`.as(
            "overdue_months",
          ),
        oldest:
          sql<string | null>`min(${feeInstallments.dueDate}) filter (where ${OPEN_DUE} and ${BALANCE} > 0 and ${feeInstallments.dueDate} <= ${monthEnd})`.as(
            "oldest",
          ),
        forMonth: (input.month && input.month !== "previous"
          ? sql<string>`coalesce(sum(${BALANCE}) filter (where ${OPEN_DUE} and ${FEE_MONTH} = ${input.month}), 0)`
          : sql<string>`0`
        ).as("for_month"),
      })
      .from(feeInstallments)
      .where(eq(feeInstallments.academicYearId, session.id))
      .groupBy(feeInstallments.studentId)
      .as("dues");

    const opening = db
      .select({
        studentId: openingBalances.studentId,
        balance:
          sql<string>`coalesce(sum(${OPENING_BALANCE}) filter (where ${OPENING_OPEN}), 0)`.as(
            "opening_balance",
          ),
      })
      .from(openingBalances)
      .where(eq(openingBalances.academicYearId, session.id))
      .groupBy(openingBalances.studentId)
      .as("opening");

    const dueNow = sql`(coalesce(${dues.upToNow}, 0) + coalesce(${opening.balance}, 0))`;
    const billedFlag = sql`${studentFeeAssignments.id} IS NOT NULL`;
    // What is owed for the chosen month, counted as `desk().byMonth` counts it.
    const monthDue = !input.month
      ? null
      : input.month === "previous"
        ? sql`coalesce(${opening.balance}, 0)`
        : sql`coalesce(${dues.forMonth}, 0)`;
    // The money the list is about: one month's, or everything owed by now.
    const listedDue = monthDue ?? dueNow;

    const showWhere =
      input.show === "owes"
        ? // A month still to come can be owed while nothing is due now.
          monthDue
          ? undefined
          : sql`${dueNow} > 0`
        : input.show === "paid"
          ? sql`${billedFlag} AND ${dueNow} = 0`
          : input.show === "not_billed"
            ? sql`${studentFeeAssignments.id} IS NULL`
            : undefined;

    // How late someone is: last session's dues count as four months or more.
    const bucket = sql`(case
      when coalesce(${opening.balance}, 0) > 0 or coalesce(${dues.overdueMonths}, 0) >= 4 then 'four_plus'
      when coalesce(${dues.overdueMonths}, 0) >= 2 then 'two_three'
      when coalesce(${dues.overdueMonths}, 0) = 1 then 'one'
      else 'this_month' end)`;
    const lateWhere = input.late ? sql`${dueNow} > 0 AND ${bucket} = ${input.late}` : undefined;

    const search = input.search?.trim();
    // The counter finds a family by the parent's phone too: any four or more digits.
    const digits = search?.replace(/\D/g, "") ?? "";
    const filtered = and(
      eq(studentEnrollments.academicYearId, session.id),
      input.classId ? eq(studentEnrollments.classId, input.classId) : undefined,
      input.sectionId ? eq(studentEnrollments.sectionId, input.sectionId) : undefined,
      search
        ? or(
            ilike(
              sql`concat_ws(' ', ${students.firstName}, ${students.middleName}, ${students.lastName})`,
              `%${escapeLike(search)}%`,
            ),
            ilike(sql`concat_ws(' ', ${students.firstName}, ${students.lastName})`, `%${escapeLike(search)}%`),
            ilike(students.admissionNumber, `%${escapeLike(search)}%`),
            digits.length >= 4
              ? sql`exists (select 1 from ${studentGuardians} sg join ${guardians} g on g.id = sg.guardian_id
                  where sg.student_id = ${students.id} and sg.ended_on is null
                  and regexp_replace(g.phone, '\\D', '', 'g') like ${`%${digits}%`})`
              : undefined,
          )
        : undefined,
      scopeWhere(scopes, ENROLLMENT_SCOPE),
    );
    // Someone who left only stays on the list while they owe.
    const baseWhere = and(
      filtered,
      or(
        inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
        sql`${dueNow} > 0`,
      ),
    );
    // Owing for the chosen month keeps a leaver too, even when that month is still to come.
    const where = and(monthDue ? and(filtered, sql`${monthDue} > 0`) : baseWhere, showWhere, lateWhere);

    // Roll numbers are text: whole numbers in number order, then the rest, then none.
    const roll = sql`nullif(btrim(${studentEnrollments.rollNumber}), '')`;
    // The id settles every tie, so pages never repeat or skip a student.
    const order = {
      oldest: [sql`${dues.oldest} ASC NULLS LAST`, desc(listedDue), asc(students.firstName)],
      highest: [desc(listedDue), asc(students.firstName)],
      name: [asc(students.firstName), asc(students.lastName)],
      class: [
        asc(classes.numericOrder),
        asc(classes.name),
        sql`${sections.name} ASC NULLS LAST`,
        sql`(case when ${roll} ~ '^[0-9]+$' then ${roll}::numeric end) ASC NULLS LAST`,
        sql`${roll} ASC NULLS LAST`,
        asc(students.firstName),
      ],
    }[input.sort];
    const page = input.cursor ?? input.page;

    const base = () =>
      db
        .select({
          studentId: students.id,
          firstName: students.firstName,
          middleName: students.middleName,
          lastName: students.lastName,
          admissionNumber: students.admissionNumber,
          className: classes.name,
          sectionName: sections.name,
          rollNumber: studentEnrollments.rollNumber,
          enrollmentStatus: studentEnrollments.enrollmentStatus,
          billed: sql<boolean>`${billedFlag}`,
          held: feeHeldSql(sql`${studentEnrollments.classId}`, sql`${studentEnrollments.academicYearId}`),
          dueNow: sql<string>`${dueNow}::numeric(12,2)::text`,
          thisMonth: sql<string>`coalesce(${dues.thisMonth}, 0)::numeric(12,2)::text`,
          overdue: sql<string>`coalesce(${dues.overdue}, 0)::numeric(12,2)::text`,
          previousDues: sql<string>`coalesce(${opening.balance}, 0)::numeric(12,2)::text`,
          later: sql<string>`coalesce(${dues.later}, 0)::numeric(12,2)::text`,
          overdueMonths: sql<number>`coalesce(${dues.overdueMonths}, 0)::int`,
          oldestDueDate: sql<string | null>`${dues.oldest}`,
          monthDue: sql<string>`${monthDue ?? sql`0`}::numeric(12,2)::text`,
        })
        .from(studentEnrollments)
        .innerJoin(students, eq(students.id, studentEnrollments.studentId))
        .innerJoin(classes, eq(classes.id, studentEnrollments.classId))
        .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
        .leftJoin(
          studentFeeAssignments,
          eq(studentFeeAssignments.enrollmentId, studentEnrollments.id),
        )
        .leftJoin(dues, eq(dues.studentId, studentEnrollments.studentId))
        .leftJoin(opening, eq(opening.studentId, studentEnrollments.studentId))
        .where(where);

    const [[counted], [tabs], agingRows, rows] = await Promise.all([
      db
        .select({
          total: sql<number>`count(*)::int`,
          totalDue: sql<string>`coalesce(sum(${listedDue}), 0)::numeric(14,2)::text`,
        })
        .from(studentEnrollments)
        .innerJoin(students, eq(students.id, studentEnrollments.studentId))
        .leftJoin(
          studentFeeAssignments,
          eq(studentFeeAssignments.enrollmentId, studentEnrollments.id),
        )
        .leftJoin(dues, eq(dues.studentId, studentEnrollments.studentId))
        .leftJoin(opening, eq(opening.studentId, studentEnrollments.studentId))
        .where(where),
      db
        .select({
          owes: sql<number>`(count(*) filter (where ${dueNow} > 0))::int`,
          paid: sql<number>`(count(*) filter (where ${billedFlag} and ${dueNow} = 0))::int`,
          notBilled: sql<number>`(count(*) filter (where ${studentFeeAssignments.id} is null))::int`,
          all: sql<number>`count(*)::int`,
        })
        .from(studentEnrollments)
        .innerJoin(students, eq(students.id, studentEnrollments.studentId))
        .leftJoin(studentFeeAssignments, eq(studentFeeAssignments.enrollmentId, studentEnrollments.id))
        .leftJoin(dues, eq(dues.studentId, studentEnrollments.studentId))
        .leftJoin(opening, eq(opening.studentId, studentEnrollments.studentId))
        .where(baseWhere),
      db
        .select({
          key: sql<string>`${bucket}`,
          students: sql<number>`count(*)::int`,
          amount: sql<string>`coalesce(sum(${dueNow}), 0)::numeric(14,2)::text`,
        })
        .from(studentEnrollments)
        .innerJoin(students, eq(students.id, studentEnrollments.studentId))
        .leftJoin(studentFeeAssignments, eq(studentFeeAssignments.enrollmentId, studentEnrollments.id))
        .leftJoin(dues, eq(dues.studentId, studentEnrollments.studentId))
        .leftJoin(opening, eq(opening.studentId, studentEnrollments.studentId))
        .where(and(baseWhere, sql`${dueNow} > 0`))
        .groupBy(sql`1`),
      base()
        .orderBy(...order, asc(students.id))
        .limit(input.pageSize)
        .offset((page - 1) * input.pageSize),
    ]);

    const AGING = ["this_month", "one", "two_three", "four_plus"] as const;
    const aging = AGING.map((key) => {
      const row = agingRows.find((r) => r.key === key);
      return { key, students: row?.students ?? 0, amount: row?.amount ?? "0.00" };
    });

    const [lastPayments, parentRows, year] = await Promise.all([
      rows.length
        ? db
            .select({
              studentId: feePayments.studentId,
              date: sql<string>`max(${feePayments.paymentDate})`,
              amount: sql<string>`(array_agg(${feePayments.totalAmount} order by ${feePayments.paymentDate} desc, ${feePayments.createdAt} desc))[1]::text`,
            })
            .from(feePayments)
            .where(
              and(
                eq(feePayments.academicYearId, session.id),
                inArray(
                  feePayments.studentId,
                  rows.map((row) => row.studentId),
                ),
                inArray(feePayments.paymentStatus, ["pending", "cleared"]),
                scopeWhere(scopes.map(atSchoolLevel), PAYMENT_SCOPE),
              ),
            )
            .groupBy(feePayments.studentId)
        : [],
      // The main parent per student: primary first, then the earliest added.
      rows.length
        ? db
            .select({
              studentId: studentGuardians.studentId,
              firstName: guardians.firstName,
              lastName: guardians.lastName,
              phone: guardians.phone,
              whatsappPhone: guardians.whatsappPhone,
              isPrimary: studentGuardians.isPrimary,
            })
            .from(studentGuardians)
            .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
            .where(
              and(
                inArray(
                  studentGuardians.studentId,
                  rows.map((row) => row.studentId),
                ),
                isNull(studentGuardians.endedOn),
              ),
            )
            .orderBy(desc(studentGuardians.isPrimary), asc(studentGuardians.createdAt))
        : [],
      input.view === "year"
        ? this.yearMonths(
            scopes,
            session,
            month,
            rows.map((row) => row.studentId),
          )
        : null,
    ]);

    const lastOf = new Map(lastPayments.map((row) => [row.studentId, row]));

    const parentOf = new Map<string, (typeof parentRows)[number]>();
    for (const row of parentRows) if (!parentOf.has(row.studentId)) parentOf.set(row.studentId, row);

    const total = counted?.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / input.pageSize));
    return {
      rows: rows.map((row) => ({
        studentId: row.studentId,
        studentName: [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" "),
        admissionNumber: row.admissionNumber,
        className: row.className,
        sectionName: row.sectionName,
        rollNumber: row.rollNumber,
        enrollmentStatus: row.enrollmentStatus,
        billed: row.billed,
        held: row.held,
        dueNow: row.dueNow,
        thisMonth: row.thisMonth,
        overdue: row.overdue,
        previousDues: row.previousDues,
        later: row.later,
        overdueMonths: row.overdueMonths,
        oldestDueDate: row.oldestDueDate,
        lastPaymentDate: lastOf.get(row.studentId)?.date ?? null,
        lastPaymentAmount: lastOf.get(row.studentId)?.amount ?? null,
        parentName: (() => {
          const parent = parentOf.get(row.studentId);
          return parent ? [parent.firstName, parent.lastName].filter(Boolean).join(" ") : null;
        })(),
        parentPhone: parentOf.get(row.studentId)?.phone ?? null,
        parentWhatsapp: (() => {
          const parent = parentOf.get(row.studentId);
          return parent ? whatsappDigits(parent) : null;
        })(),
        ...(monthDue ? { monthDue: row.monthDue } : {}),
        ...(year
          ? { monthStates: year.statesOf(row.studentId), monthPaid: year.paidOf(row.studentId) }
          : {}),
      })),
      total,
      totalDue: counted?.totalDue ?? "0.00",
      page,
      totalPages,
      nextCursor: page < totalPages ? page + 1 : null,
      tabs: tabs ?? { owes: 0, paid: 0, notBilled: 0, all: 0 },
      aging,
      ...(year ? { months: year.months } : {}),
    };
  }

  /**
   * The year view's months, for the students on one page. A month's state uses
   * the same rules as the student page: waived and cancelled dues don't count,
   * and a month up to `current` is owed now. Only dues that exist are read, so
   * a month whose dues aren't created yet is empty.
   */
  private async yearMonths(
    scopes: DataScope[],
    session: { id: string; startDate: string; endDate: string },
    current: string,
    studentIds: string[],
  ) {
    const COUNTED = sql`${feeInstallments.paymentStatus} NOT IN ('cancelled', 'waived')`;
    const [withDues, perMonth] = await Promise.all([
      db
        .selectDistinct({ key: FEE_MONTH })
        .from(feeInstallments)
        .where(
          and(
            eq(feeInstallments.academicYearId, session.id),
            COUNTED,
            scopeWhere(scopes.map(atSchoolLevel), INSTALLMENT_SCOPE),
          ),
        ),
      studentIds.length
        ? db
            .select({
              studentId: feeInstallments.studentId,
              key: FEE_MONTH,
              paid: sql<string>`coalesce(sum(${feeInstallments.paidAmount}), 0)::text`,
              balance: sql<string>`coalesce(sum(greatest(${BALANCE}, 0)) filter (where ${OPEN_DUE}), 0)::text`,
            })
            .from(feeInstallments)
            .where(
              and(
                eq(feeInstallments.academicYearId, session.id),
                inArray(feeInstallments.studentId, studentIds),
                COUNTED,
                scopeWhere(scopes.map(atSchoolLevel), INSTALLMENT_SCOPE),
              ),
            )
            .groupBy(feeInstallments.studentId, FEE_MONTH)
        : Promise.resolve([]),
    ]);

    const hasDues = new Set(withDues.map((row) => row.key));
    const months = monthsBetween(session.startDate, session.endDate)
      .map((m) => ({
        key: monthKey(m.year, m.month),
        label: (MONTH_LABELS[m.month - 1] ?? "").slice(0, 3),
      }))
      // A month up to now with no dues anywhere is a month without fees. Later
      // months stay, because their dues may simply not be created yet.
      .filter((m) => m.key > current || hasDues.has(m.key))
      .map((m) => ({ ...m, current: m.key === current }));

    const byStudent = new Map<string, Map<string, { paid: bigint; balance: bigint }>>();
    for (const row of perMonth) {
      const entries = byStudent.get(row.studentId) ?? new Map();
      entries.set(row.key, { paid: toCents(row.paid), balance: toCents(row.balance) });
      byStudent.set(row.studentId, entries);
    }

    const statesOf = (studentId: string): FeeYearMonthState[] =>
      months.map(({ key }) => {
        const entry = byStudent.get(studentId)?.get(key);
        if (!entry) return "none";
        if (entry.balance === 0n) return "paid";
        if (entry.paid > 0n) return "partial";
        return key > current ? "upcoming" : "due";
      });

    // Whole percent paid of what the month asks for after concessions. A part
    // paid month never rounds to 0 or 100, so its box always shows both colours.
    const paidOf = (studentId: string): number[] =>
      months.map(({ key }) => {
        const entry = byStudent.get(studentId)?.get(key);
        if (!entry) return 0;
        const owed = entry.paid + entry.balance;
        if (owed === 0n || entry.balance === 0n) return entry.paid > 0n || owed === 0n ? 100 : 0;
        const percent = Number((entry.paid * 100n) / owed);
        return entry.paid > 0n ? Math.min(99, Math.max(1, percent)) : 0;
      });

    return { months, statesOf, paidOf };
  }

  /** Everything the student fee page shows, in one call. */
  async studentSummary(
    scopes: DataScope[],
    input: FeeStudentSummaryInput,
    includeHistory: boolean,
  ): Promise<FeeStudentSummary | null> {
    const session = await this.sessionOf(scopes, input.academicYearId, includeHistory);
    if (!session) return null;

    const [enrollment] = await db
      .select({
        studentId: students.id,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        admissionNumber: students.admissionNumber,
        className: classes.name,
        classId: studentEnrollments.classId,
        sectionName: sections.name,
        rollNumber: studentEnrollments.rollNumber,
        enrollmentId: studentEnrollments.id,
        enrollmentStatus: studentEnrollments.enrollmentStatus,
      })
      .from(studentEnrollments)
      .innerJoin(students, eq(students.id, studentEnrollments.studentId))
      .innerJoin(classes, eq(classes.id, studentEnrollments.classId))
      .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
      .where(
        and(
          eq(studentEnrollments.studentId, input.studentId),
          eq(studentEnrollments.academicYearId, session.id),
          scopeWhere(scopes, ENROLLMENT_SCOPE),
        ),
      );
    if (!enrollment) return null;

    const month = this.anchorMonth(session);
    const monthEnd = endOfMonthOf(month);
    // Each query is a round trip to the database, so what can run side by side does.
    const recordRead = db
      .select({
        id: studentFeeAssignments.id,
        status: studentFeeAssignments.status,
        structureId: studentFeeAssignments.feeStructureId,
        structureName: feeStructures.name,
        effectiveFrom: studentFeeAssignments.feeEffectiveFrom,
        isNewStudent: studentFeeAssignments.isNewStudent,
      })
      .from(studentFeeAssignments)
      .innerJoin(feeStructures, eq(feeStructures.id, studentFeeAssignments.feeStructureId))
      .where(
        and(
          eq(studentFeeAssignments.enrollmentId, enrollment.enrollmentId),
          scopeWhere(scopes.map(atSchoolLevel), ASSIGNMENT_SCOPE),
        ),
      );

    const dueRead = db
      .select({ due: feeInstallments, feeHeadName: feeHeads.name })
      .from(feeInstallments)
      .innerJoin(feeHeads, eq(feeHeads.id, feeInstallments.feeHeadId))
      .where(
        and(
          eq(feeInstallments.studentId, input.studentId),
          eq(feeInstallments.academicYearId, session.id),
          scopeWhere(scopes.map(atSchoolLevel), INSTALLMENT_SCOPE),
        ),
      )
      .orderBy(asc(feeInstallments.dueDate), asc(feeHeads.name), asc(feeInstallments.periodKey));
    const previousRead = db
      .select()
      .from(openingBalances)
      .where(
        and(
          eq(openingBalances.studentId, input.studentId),
          eq(openingBalances.academicYearId, session.id),
          ne(openingBalances.status, "cancelled"),
          scopeWhere(scopes.map(atSchoolLevel), OPENING_SCOPE),
        ),
      )
      .orderBy(asc(openingBalances.createdAt));

    const paymentRead = db
      .select()
      .from(feePayments)
      .where(
        and(
          eq(feePayments.studentId, input.studentId),
          eq(feePayments.academicYearId, session.id),
          scopeWhere(scopes.map(atSchoolLevel), PAYMENT_SCOPE),
        ),
      )
      .orderBy(desc(feePayments.paymentDate), desc(feePayments.createdAt));
    const [[record], dueRows, previousDues, allPayments, siblings, held] = await Promise.all([
      recordRead,
      dueRead,
      previousRead,
      paymentRead,
      this.siblingsOf(scopes, input.studentId, session.id, monthEnd),
      isFeeHeld(db, enrollment.studentId, session.id),
    ]);

    const withHead = dueRows.map((row) => ({ ...row.due, feeHeadName: row.feeHeadName }));
    const dues = withHead.filter((due) => due.paymentStatus !== "cancelled");
    // Only a hand cancel can be charged again; left/paused cancels follow the student.
    const cancelledDues = withHead
      .filter((due) => due.paymentStatus === "cancelled" && due.cancelReason === "staff")
      .sort((a, b) => (b.cancelledAt?.getTime() ?? 0) - (a.cancelledAt?.getTime() ?? 0));

    const paymentIds = allPayments.map((payment) => payment.id);
    // A receipt keeps its full amount for ever, so the history says what came
    // back. Without it, "paid so far" can't be squared with the receipts.
    const refundRead = paymentIds.length
      ? db
          .select({
            paymentId: feeRefunds.originalPaymentId,
            total: sql<string>`coalesce(sum(${feeRefunds.refundAmount}), 0)::text`,
            moneyBack: sql<string>`coalesce(sum(${feeRefunds.refundAmount}) filter (where not ${feeRefunds.reopensDues}), 0)::text`,
          })
          .from(feeRefunds)
          .where(
            and(
              inArray(feeRefunds.originalPaymentId, paymentIds),
              scopeWhere(scopes.map(atSchoolLevel), REFUND_SCOPE),
            ),
          )
          .groupBy(feeRefunds.originalPaymentId)
      : [];

    // Which fee months each receipt paid for, and whether some went to last session.
    const coveredRead = paymentIds.length
      ? db
          .selectDistinct({ paymentId: paymentAllocations.paymentId, month: FEE_MONTH })
          .from(paymentAllocations)
          .innerJoin(feeInstallments, eq(feeInstallments.id, paymentAllocations.installmentId))
          .where(inArray(paymentAllocations.paymentId, paymentIds))
      : [];
    const receiptNumbers = allPayments.map((payment) => payment.receiptNumber);
    const previousReceiptRead = receiptNumbers.length
      ? db
          .selectDistinct({ receiptNumber: financialTransactions.receiptNumber })
          .from(financialTransactions)
          .where(
            and(
              eq(financialTransactions.academicYearId, session.id),
              eq(financialTransactions.studentId, input.studentId),
              eq(financialTransactions.transactionType, "opening_balance_payment"),
              inArray(financialTransactions.receiptNumber, receiptNumbers),
            ),
          )
      : [];
    const concessionRead = record
      ? db
          .select({
            id: feeConcessions.id,
            concessionType: feeConcessions.concessionType,
            calculationType: feeConcessions.calculationType,
            value: feeConcessions.value,
            concessionAmount: feeConcessions.concessionAmount,
            reason: feeConcessions.reason,
            feeHeadName: feeHeads.name,
            validFrom: feeConcessions.validFrom,
            validTo: feeConcessions.validTo,
            createdAt: feeConcessions.createdAt,
            createdByName: user.name,
          })
          .from(feeConcessions)
          .leftJoin(feeHeads, eq(feeHeads.id, feeConcessions.feeHeadId))
          .leftJoin(user, eq(user.id, feeConcessions.createdBy))
          .where(
            and(
              eq(feeConcessions.studentFeeAssignmentId, record.id),
              eq(feeConcessions.status, "active"),
            ),
          )
          .orderBy(asc(feeConcessions.createdAt))
      : [];

    const choiceRead = record
      ? []
      : db
          .select({ id: feeStructures.id, name: feeStructures.name })
          .from(feeStructures)
          .where(
            and(
              eq(feeStructures.academicYearId, session.id),
              eq(feeStructures.classId, enrollment.classId),
              eq(feeStructures.isActive, true),
              scopeWhere(scopes.map(atSchoolLevel), STRUCTURE_SCOPE),
            ),
          )
          .orderBy(asc(feeStructures.name));

    const [refunded, covered, previousReceipts, concessions, structureChoices, unbilled] = await Promise.all([
      refundRead,
      coveredRead,
      previousReceiptRead,
      concessionRead,
      choiceRead,
      record ? this.unbilledOf(record.id, withHead, enrollment.enrollmentStatus, session.status) : [],
    ]);
    const refundedOf = new Map(refunded.map((row) => [row.paymentId, row.total]));
    const moneyBackOf = new Map(refunded.map((row) => [row.paymentId, row.moneyBack]));
    const monthsOf = new Map<string, string[]>();
    for (const row of covered) {
      const list = monthsOf.get(row.paymentId) ?? [];
      list.push(row.month);
      monthsOf.set(row.paymentId, list);
    }
    const paidPrevious = new Set(previousReceipts.map((row) => row.receiptNumber));
    const recentPayments = allPayments.slice(0, 5);

    const monthStart = `${month}-01`;
    let thisMonth = 0n;
    let overdue = 0n;
    let later = 0n;
    let paid = 0n;
    let concession = 0n;
    let discount = 0n;
    const perMonth = new Map<string, { net: bigint; paid: bigint; balance: bigint }>();

    for (const due of dues) {
      const open = due.paymentStatus === "unpaid" || due.paymentStatus === "partial";
      const balance = open ? toCents(due.netAmount) - toCents(due.paidAmount) : 0n;
      if (due.dueDate < monthStart) overdue += balance;
      else if (due.dueDate <= monthEnd) thisMonth += balance;
      else later += balance;
      paid += toCents(due.paidAmount);
      concession += toCents(due.concessionAmount);
      discount += toCents(due.discountAmount);
      if (due.paymentStatus === "waived") continue;
      const key = feeMonthOf(due);
      const entry = perMonth.get(key) ?? { net: 0n, paid: 0n, balance: 0n };
      entry.net += toCents(due.netAmount);
      entry.paid += toCents(due.paidAmount);
      entry.balance += balance;
      perMonth.set(key, entry);
    }
    const plannedOf = new Map<string, bigint>();
    let notBilled = 0n;
    for (const due of unbilled) {
      plannedOf.set(due.month, (plannedOf.get(due.month) ?? 0n) + due.netCents);
      notBilled += due.netCents;
    }
    const previousCents = previousDues.reduce(
      (acc, row) =>
        row.status === "unpaid" || row.status === "partial"
          ? acc + toCents(row.amount) - toCents(row.paidAmount)
          : acc,
      0n,
    );

    return {
      student: {
        id: enrollment.studentId,
        name: [enrollment.firstName, enrollment.middleName, enrollment.lastName]
          .filter(Boolean)
          .join(" "),
        admissionNumber: enrollment.admissionNumber,
        className: enrollment.className,
        sectionName: enrollment.sectionName,
        rollNumber: enrollment.rollNumber,
        enrollmentId: enrollment.enrollmentId,
        enrollmentStatus: enrollment.enrollmentStatus,
      },
      held,
      feeRecord: record ?? null,
      structureChoices,
      totals: {
        dueNow: fromCents(thisMonth + overdue + previousCents),
        thisMonth: fromCents(thisMonth),
        overdue: fromCents(overdue),
        previousDues: fromCents(previousCents),
        later: fromCents(later),
        notBilled: fromCents(notBilled),
        paid: fromCents(paid),
        concession: fromCents(concession),
        discount: fromCents(discount),
      },
      months: monthsBetween(session.startDate, session.endDate).map((m) => {
        const key = monthKey(m.year, m.month);
        const entry = perMonth.get(key);
        const planned = plannedOf.get(key) ?? 0n;
        const state = !entry
          ? planned > 0n
            ? ("planned" as const)
            : ("none" as const)
          : entry.balance === 0n
            ? ("paid" as const)
            : key < month
              ? ("overdue" as const)
              : key === month
                ? ("due" as const)
                : ("upcoming" as const);
        return {
          month: key,
          label: (MONTH_LABELS[m.month - 1] ?? "").slice(0, 3),
          net: fromCents(entry?.net ?? 0n),
          paid: fromCents(entry?.paid ?? 0n),
          balance: fromCents(entry?.balance ?? 0n),
          planned: fromCents(planned),
          state,
        };
      }),
      dues,
      cancelledDues,
      previousDues,
      concessions,
      recentPayments: recentPayments.map((payment) => ({
        ...payment,
        refundedAmount: normal(refundedOf.get(payment.id)),
      })),
      siblings,
      payments: allPayments.map((payment) => ({
        ...payment,
        refundedAmount: normal(refundedOf.get(payment.id)),
        moneyBackAmount: normal(moneyBackOf.get(payment.id)),
        coverMonths: (monthsOf.get(payment.id) ?? []).sort(),
        coversPrevious: paidPrevious.has(payment.receiptNumber),
      })),
    };
  }
  /**
   * The plan's dues not billed yet, each priced the way billing will price it
   * (the same plan and the same concession split as `generateInstallments`),
   * so the page can show the whole session and not only the months billed so
   * far. A student who left, a paused or stopped record, or a closed session
   * gets nothing new, so has nothing here. A period with any due, even a
   * cancelled one, is taken.
   */
  private async unbilledOf(
    assignmentId: string,
    raised: { studentFeeAssignmentId: string | null; feeHeadId: string; periodKey: string; amount: string }[],
    enrollmentStatus: string,
    sessionStatus: string,
  ): Promise<{ month: string; netCents: bigint }[]> {
    if (sessionStatus === "closed") return [];
    if (!(ENROLLED_STATUSES as readonly string[]).includes(enrollmentStatus)) return [];
    const [assignment] = await db
      .select()
      .from(studentFeeAssignments)
      .where(eq(studentFeeAssignments.id, assignmentId));
    if (!assignment || assignment.status !== "active") return [];

    const plan = await feesBillingService.planFor(db, assignment);
    const own = raised.filter((row) => row.studentFeeAssignmentId === assignmentId);
    const amounts = new Map(plan.map((d) => [concessionKey(d.feeHeadId, d.periodKey), d.amountCents]));
    for (const row of own) amounts.set(concessionKey(row.feeHeadId, row.periodKey), toCents(row.amount));
    const taken = new Set(own.map((row) => concessionKey(row.feeHeadId, row.periodKey)));
    const shares = concessionShares(
      coverNewDues(await feesBillingService.concessionRulesOf(db, assignmentId), plan, taken),
      [...amounts.entries()].map(([key, amountCents]) => ({ key, amountCents })),
    );
    return plan
      .filter((d) => !taken.has(concessionKey(d.feeHeadId, d.periodKey)))
      .map((d) => ({
        month: feeMonthOf(d),
        netCents: d.amountCents - (shares.get(concessionKey(d.feeHeadId, d.periodKey)) ?? 0n),
      }));
  }

  /**
   * Other children in this session who share a live parent record with this
   * one, each with what they owe now (dues up to this month plus last
   * session's). The counter offers to collect for them next.
   */
  private async siblingsOf(scopes: DataScope[], studentId: string, yearId: string, monthEnd: string) {
    const mine = db
      .select({ guardianId: studentGuardians.guardianId })
      .from(studentGuardians)
      .where(and(eq(studentGuardians.studentId, studentId), isNull(studentGuardians.endedOn)));
    const rows = await db
      .select({
        id: students.id,
        firstName: students.firstName,
        middleName: students.middleName,
        lastName: students.lastName,
        className: classes.name,
        sectionName: sections.name,
        parentFirst: guardians.firstName,
        parentLast: guardians.lastName,
      })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .innerJoin(students, eq(students.id, studentGuardians.studentId))
      .innerJoin(
        studentEnrollments,
        and(eq(studentEnrollments.studentId, students.id), eq(studentEnrollments.academicYearId, yearId)),
      )
      .innerJoin(classes, eq(classes.id, studentEnrollments.classId))
      .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
      .where(
        and(
          inArray(studentGuardians.guardianId, mine),
          isNull(studentGuardians.endedOn),
          ne(studentGuardians.studentId, studentId),
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
          scopeWhere(scopes, ENROLLMENT_SCOPE),
        ),
      )
      .orderBy(asc(classes.name), asc(students.firstName));
    const seen = new Map<string, (typeof rows)[number]>();
    for (const row of rows) if (!seen.has(row.id)) seen.set(row.id, row);
    const ids = [...seen.keys()];
    if (ids.length === 0) return [];
    const owed = await db
      .select({
        studentId: feeInstallments.studentId,
        total: sql<string>`coalesce(sum(${feeInstallments.netAmount} - ${feeInstallments.paidAmount}), 0)::text`,
      })
      .from(feeInstallments)
      .where(
        and(
          inArray(feeInstallments.studentId, ids),
          eq(feeInstallments.academicYearId, yearId),
          inArray(feeInstallments.paymentStatus, ["unpaid", "partial"]),
          lte(feeInstallments.dueDate, monthEnd),
          scopeWhere(scopes.map(atSchoolLevel), INSTALLMENT_SCOPE),
        ),
      )
      .groupBy(feeInstallments.studentId);
    const carried = await db
      .select({
        studentId: openingBalances.studentId,
        total: sql<string>`coalesce(sum(${OPENING_BALANCE}), 0)::text`,
      })
      .from(openingBalances)
      .where(
        and(
          inArray(openingBalances.studentId, ids),
          eq(openingBalances.academicYearId, yearId),
          OPENING_OPEN,
          scopeWhere(scopes.map(atSchoolLevel), OPENING_SCOPE),
        ),
      )
      .groupBy(openingBalances.studentId);
    const dueOf = new Map<string, bigint>();
    for (const row of [...owed, ...carried]) {
      dueOf.set(row.studentId, (dueOf.get(row.studentId) ?? 0n) + toCents(row.total));
    }
    return [...seen.values()].map((row) => ({
      id: row.id,
      name: [row.firstName, row.middleName, row.lastName].filter(Boolean).join(" "),
      className: row.className,
      sectionName: row.sectionName,
      parentName: [row.parentFirst, row.parentLast].filter(Boolean).join(" "),
      dueNow: fromCents(dueOf.get(row.id) ?? 0n),
    }));
  }
}

/** `2026-12-07` moved by `days`, as an ISO date. */
function shiftIso(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Postgres prints `0` for a zero sum; the contract's money reads `0.00`. */
function normal(value: string | null | undefined): string {
  return fromCents(toCents(value ?? "0"));
}

export const feesDashboardService = new FeesDashboardService();
