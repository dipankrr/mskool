import { moneySave, type Touch } from "./fees-guard";
import { feesOldService } from "./fees-old.service";
import { atSchoolLevel, requireSchoolId } from "./academic.service";
import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import {
  awayRangesOf,
  concessionKey,
  coveredPeriodsFor,
  concessionShares,
  coverNewDues,
  dueDateIn,
  endOfMonthIso,
  fromCents,
  monthKey,
  monthsBetween,
  periodSpanOf,
  feeStartOf,
  feesFirstDay,
  daysLateOf,
  knownJoinDate,
  nextDay,
  pickStructure,
  dueDescription,
  planDues,
  toCents,
  wholeInsideAway,
  type ConcessionRule,
  type LineFrequency,
  type PlannedDue,
  type ScheduleRow,
  wasHereBefore,
  type JoinFacts,
} from "./fees-maths";
import { inHalves } from "./in-halves";
import { refuse } from "./service-error";
import { notificationService } from "./notify/notification.service";
import { scopeWhere, type DataScope, type ScopeColumns } from "@repo/authz";
import type {
  AssignFeeStructureInput,
  BillClassInput,
  BillClassOutput,
  CreateOneOffChargeInput,
  CreateOpeningBalanceInput,
  StartFeeDuesRunInput,
  VoidOpeningBalanceInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  feeConcessions,
  feeDuesRuns,
  feeHeads,
  feeInstallments,
  feePayments,
  paymentAllocations,
  feeLinePeriods,
  feeSessionSettings,
  feeStructureLines,
  feeStructureSections,
  feeStructures,
  financialTransactions,
  openingBalances,
  receiptNumberSequences,
  schools,
  sections,
  studentEnrollments,
  studentFeeAssignments,
  studentOptionalFeeSubscriptions,
  students,
  terms,
} from "@repo/db/schema";
import { and, asc, desc, eq, exists, getTableColumns, gt, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { getRedis } from "@repo/authz";

/**
 * FEES: the billing engine.
 *
 *   A fee line's schedule (`fee_line_periods`) says what is charged and when.
 *   Billing gives a student a fee record, which names their structure and the
 *   date billing starts from. The generator turns that into dues, creating
 *   only what is missing, as far ahead as the school's timing setting says.
 *
 * A created due never changes because of a structure edit: it carries its own
 * amount. The MATHS is pure, in `fees-maths.ts`, and unit-tested there; the
 * methods here load facts and call it. Idempotency is the generator's own (ON
 * CONFLICT DO NOTHING on assignment, head and period).
 *
 * Money arithmetic is BigInt paise end to end (hard rule 4).
 */

const ASSIGNMENT_SCOPE: ScopeColumns = {
  organizationId: studentFeeAssignments.organizationId,
  schoolId: studentFeeAssignments.schoolId,
};
const OPENING_BALANCE_SCOPE: ScopeColumns = {
  organizationId: openingBalances.organizationId,
  schoolId: openingBalances.schoolId,
};
const INSTALLMENT_SCOPE: ScopeColumns = {
  organizationId: feeInstallments.organizationId,
  schoolId: feeInstallments.schoolId,
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** The pool or an open transaction. */
type Executor = typeof db | Tx;

/** Enrollment states that mean the student has left the class for the year. */
const NOT_ENROLLED_REASONS: Record<string, string> = {
  transferred_out: "Not enrolled: transferred out.",
  withdrawn: "Not enrolled: withdrawn.",
  expelled: "Not enrolled: expelled.",
  graduated: "Not enrolled: graduated.",
};

/** Postgres unique_violation, wherever drizzle nested it in the cause chain. */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth++) {
    if ((current as { code?: unknown }).code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** Redis lease for the monthly sweep (ADR-051), as the homework sweeper. */
const FEES_SWEEP_LEASE_KEY = "lock:fees-monthly-sweep";
const FEES_SWEEP_LEASE_TTL_MS = 10 * 60_000;
/** Students a whole-school run looks at in one go, and bills in one go. */
const DUES_READ_GROUP = 500;
const DUES_GROUP = 100;
/** Students of a class billed in one save. Small enough that a dropped connection loses little. */
const BILL_GROUP = 25;
/** A run still "running" after this was cut off by a restart. */
const DUES_RUN_STALE_MS = 30 * 60_000;

export type FeeGenerationMode = "monthly_auto" | "monthly_manual";

type AssignmentRow = typeof studentFeeAssignments.$inferSelect;
interface MissingDues {
  through: string | null;
  rows: (typeof feeInstallments.$inferInsert)[];
  /** Concession id, and the new dues it reaches that it didn't list. */
  covers: [string, string[]][];
}

type JoinRow = { admissionDate: string | null; enrollmentDate: string; createdAt: Date; isNewAdmission: boolean | null };
type FirstDay = { startDate: string; onMskoolFrom: string | null; billFromStart: boolean | null } | undefined;
/** `earlier`: at this school in another session. `billedBefore`: the school billed one. */
type PastFacts = { earlier: boolean; billedBefore: boolean };

export type SheetEnrollment = JoinRow & {
  id: string;
  organizationId: string;
  studentId: string;
  classId: string;
  sectionId: string | null;
};
export type SheetStudent = {
  assignment: AssignmentRow | null;
  planId: string | null;
  newUnknown: boolean;
  isNew: boolean;
  dues: {
    id: string | null;
    feeHeadId: string;
    periodKey: string;
    description: string;
    dueDate: string;
    netAmount: string;
    paidAmount: string;
    status: string;
    monthly: boolean;
    service: boolean;
    only: "new" | "old" | null;
  }[];
};

function joinFacts(e: JoinRow, startedAt: Date | null): JoinFacts {
  return {
    admissionDate: e.admissionDate,
    enrollmentDate: e.enrollmentDate,
    typedOn: istDateOf(e.createdAt),
    isNewAdmission: e.isNewAdmission,
    admittedAfterStart: Boolean(startedAt && e.createdAt > startedAt),
  };
}

/**
 * From which day a student is billed, and whether they are new this session.
 *
 * Staff's answer at admission wins; the rest is only the guess (decision 13).
 * New means no earlier enrollment at this school. In the school's first billed
 * session everyone looks that way, so there it also takes being admitted after
 * Start billing: the students already there are not new just because the app is.
 * Next April they have an earlier enrollment anyway.
 *
 * A school that joined part-way (ADR-087) adds classes after Start billing too, so
 * in its first billed session a student who was there before its first day on
 * mskool is not new either, and one known to have come after it is.
 */
function decideBilling(e: JoinRow, startedAt: Date | null, year: FirstDay, past: PastFacts) {
  const first = year ? feesFirstDay(year) : null;
  const joined = joinFacts(e, startedAt);
  const guess = past.earlier
    ? false
    : !past.billedBefore && first
      ? !wasHereBefore(first, joined)
      : joined.admittedAfterStart || past.billedBefore;
  return {
    effectiveFrom: feeStartOf(first ?? year?.startDate ?? e.enrollmentDate, first, joined),
    isNewStudent: e.isNewAdmission ?? guess,
  };
}

/** A family pays admission from about this long before the session. */
const ADMISSION_SEASON_DAYS = 183;

/**
 * Whether "new or not" would only be guessed, so the sheet has to ask. Admitted on
 * 28 December for a session from 1 January is a new student, though the guess
 * says they were there before it began.
 */
function newIsAGuess(e: JoinRow, year: FirstDay, past: PastFacts): boolean {
  if (e.isNewAdmission !== null || past.earlier || !year) return false;
  const known = knownJoinDate(joinFacts(e, null));
  if (!known) return true;
  return known < year.startDate && daysLateOf(known, year.startDate) <= ADMISSION_SEASON_DAYS;
}

/**
 * Refuses a fee write in a closed session (fee rules R22). Reads stay open, and
 * so do bounce, reverse and refund: money that went wrong has to be recorded
 * whenever it is found out, whichever session it belonged to.
 *
 * `"bill"` is for anything that creates or reprices dues. A session that is
 * closing (the next one is running) still collects and corrects its old fees,
 * but bills nothing new.
 *
 * Inside a transaction the session row is share-locked until commit, so a write
 * and closing the session can't overlap: closing waits for the write (and then
 * carries forward what it did), or the write waits for closing (and is refused).
 */
export async function assertSessionOpen(
  exec: Executor,
  academicYearId: string,
  mode: "write" | "bill" = "write",
) {
  const year = await lockSessionRow(exec, academicYearId);
  if (year?.status === "closed") {
    throw refuse(
      "CONFLICT",
      "This session is closed. Fees can be viewed, but nothing new can be collected, billed or changed.",
    );
  }
  if (mode === "bill" && year?.status === "closing") {
    throw refuse(
      "CONFLICT",
      "This session is closing. Its fees can still be collected, but nothing new can be billed in it.",
    );
  }
}

/**
 * Reads a session's status and share-locks its row until the transaction ends.
 * Every fee write takes it; closing a session takes the row for update, so the
 * two serialize (fee rules R22).
 */
export async function lockSessionRow(exec: Executor, academicYearId: string) {
  const [year] = await exec
    .select({ status: academicYears.status, name: academicYears.name })
    .from(academicYears)
    .where(eq(academicYears.id, academicYearId))
    .for("share");
  return year;
}

/**
 * One change at a time to what a student is billed. The dues run, leaving,
 * rejoining, pausing, concessions and services all read a fee record and then
 * write its dues; without this, the hourly run could create months for a student
 * being marked left in the same second. Take it before reading the record. It
 * doesn't block payments, which lock the dues themselves.
 */
export async function lockFeeRecord(exec: Executor, assignmentId: string) {
  await exec
    .select({ id: studentFeeAssignments.id })
    .from(studentFeeAssignments)
    .where(eq(studentFeeAssignments.id, assignmentId))
    .for("no key update");
}

/**
 * Locks every due of a fee record's student in its session at once, in id
 * order: exactly the rows, and the order, saving a payment locks (one-off
 * charges too). Locking them a few at a time (one due, then the rest to work
 * out concessions) blocks against a payment, and the database fails one of the
 * two. Take it right after the fee record, before touching any due.
 */
export async function lockDuesOf(exec: Executor, assignmentId: string) {
  await exec
    .select({ id: feeInstallments.id })
    .from(feeInstallments)
    .innerJoin(
      studentFeeAssignments,
      and(
        eq(studentFeeAssignments.studentId, feeInstallments.studentId),
        eq(studentFeeAssignments.academicYearId, feeInstallments.academicYearId),
      ),
    )
    .where(eq(studentFeeAssignments.id, assignmentId))
    .orderBy(asc(feeInstallments.id))
    .for("update", { of: feeInstallments });
}

export type DueCancelReason =
  | "staff"
  | "left"
  | "paused"
  | "record_cancelled"
  | "service_stopped"
  | "not_new"
  | "moved";

/** Records billed from this plan, now or for part of the session. */
export const billedFromPlan = (feeStructureId: string) =>
  or(
    eq(studentFeeAssignments.feeStructureId, feeStructureId),
    sql`${studentFeeAssignments.plans} @> ${JSON.stringify([{ feeStructureId }])}::jsonb`,
  );

/**
 * Which plan line and period belong to a record, for set-based reads. Almost
 * every record has one plan all session, and that join is plain and fast; the
 * few that moved part-way are read by the dates each plan covers. The rule is
 * `rowsOfPlans`, as SQL.
 */
export const onOnePlan = sql`${studentFeeAssignments.plans} = '[]'::jsonb`;
export const onSeveralPlans = sql`exists (
  select 1 from jsonb_array_elements(${studentFeeAssignments.plans}) as span
  where span->>'feeStructureId' = ${feeStructureLines.feeStructureId}::text
    and case when ${feeStructureLines.frequency} = 'once'
      then not (span->'skipHeads' ? ${feeStructureLines.feeHeadId}::text)
      else (span->>'from' is null or ${feeLinePeriods.startDate} >= (span->>'from')::date)
        and (span->>'until' is null or ${feeLinePeriods.startDate} < (span->>'until')::date)
    end
)`;
/** The plan whose Start billing brought the student in: a later move doesn't change when they came. */
export const firstPlanOf = sql`coalesce((${studentFeeAssignments.planMoves}->0->>'fromStructureId')::uuid, ${studentFeeAssignments.feeStructureId})`;

/** The schedule rows a record is billed from, out of the rows of all its plans. */
export function rowsOfPlans<T extends { feeStructureId: string; feeHeadId: string; frequency: string; startDate: string }>(
  assignment: Pick<AssignmentRow, "plans" | "feeStructureId">,
  rows: T[],
): T[] {
  if (assignment.plans.length === 0) return rows.filter((r) => r.feeStructureId === assignment.feeStructureId);
  // In the order they were on them, so the first plan with a one-time fee prices it.
  const picked = assignment.plans.flatMap((span) =>
    rows.filter(
      (row) =>
        span.feeStructureId === row.feeStructureId &&
        (row.frequency === "once"
          ? !span.skipHeads.includes(row.feeHeadId)
          : (!span.from || row.startDate >= span.from) && (!span.until || row.startDate < span.until)),
    ),
  );
  return [...new Set(picked)];
}

/**
 * The date of a due that wasn't owed for a while and is again: it can't be late
 * for that time, so it is due today (or the session's last day). Undone the same
 * day it was cancelled, it keeps the date it had.
 */
export function dueDateOnReturn(academicYearId: string) {
  const today = todayInIst();
  return sql`case when (${feeInstallments.cancelledAt} at time zone 'Asia/Kolkata')::date >= ${today}::date then ${feeInstallments.dueDate}
    else greatest(${feeInstallments.dueDate}, least(${today}::date, (select ${academicYears.endDate} from ${academicYears} where ${academicYears.id} = ${academicYearId}))) end`;
}

/** A due's period as dates, for every due of one assignment. */
export async function periodSpans(
  exec: Executor,
  academicYearId: string,
  dues: { id: string; periodKey: string }[],
) {
  const [session] = await exec
    .select({ startDate: academicYears.startDate, endDate: academicYears.endDate })
    .from(academicYears)
    .where(eq(academicYears.id, academicYearId));
  const termIds = dues.filter((d) => d.periodKey.startsWith("term:")).map((d) => d.periodKey.slice(5));
  const termRows =
    termIds.length === 0
      ? []
      : await exec
          .select({ id: terms.id, startDate: terms.startDate, endDate: terms.endDate })
          .from(terms)
          .where(inArray(terms.id, termIds));
  const termSpans = new Map(termRows.map((t) => [t.id, t]));
  const out = new Map<string, { startDate: string; endDate: string }>();
  if (!session) return out;
  for (const due of dues) {
    const span = periodSpanOf(due.periodKey, session, termSpans);
    if (span) out.set(due.id, span);
  }
  return out;
}

/**
 * Concessions in the ledger, as they land on billed months. A fee record's
 * concession is worked out on each due as it is billed and moves when a due is
 * repriced, cancelled or opened again, so instead of a row per change this
 * compares what the record's live dues carry (every due except cancelled ones)
 * with what its `concession_applied` rows already say, and writes one row for
 * the difference: a debit when more came off, a credit when some was taken
 * back. The ledger stays append-only, and the comparison makes it impossible to
 * count a change twice. Counter discounts keep their own rows (they reference
 * the payment), so they are not part of this sum.
 *
 * Call it, inside the same transaction, after anything that changes a due's
 * concession or cancels or reopens a due. A per-record advisory lock keeps two
 * writers from both posting the same difference.
 */
export async function syncConcessionLedger(
  exec: Executor,
  assignmentId: string,
  actorId?: string | null,
): Promise<void> {
  await syncConcessionLedgers(exec, [assignmentId], actorId);
}

/** `syncConcessionLedger` for many records, locked in id order. */
async function syncConcessionLedgers(
  exec: Executor,
  assignmentIds: string[],
  actorId?: string | null,
): Promise<void> {
  if (assignmentIds.length === 0) return;
  const run = async (tx: Executor) => {
    const keys = [...new Set(assignmentIds)].sort().map((id) => "concession-ledger:" + id);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(k, 0)) from unnest(${sql.param(keys)}::text[]) k`);
    const records = await tx
      .select({
        id: studentFeeAssignments.id,
        organizationId: studentFeeAssignments.organizationId,
        schoolId: studentFeeAssignments.schoolId,
        studentId: studentFeeAssignments.studentId,
        academicYearId: studentFeeAssignments.academicYearId,
      })
      .from(studentFeeAssignments)
      .where(inArray(studentFeeAssignments.id, assignmentIds));
    if (records.length === 0) return;
    const onDues = await tx
      .select({
        id: feeInstallments.studentFeeAssignmentId,
        total: sql<string>`coalesce(sum(${feeInstallments.concessionAmount}), 0)::text`,
      })
      .from(feeInstallments)
      .where(
        and(
          inArray(feeInstallments.studentFeeAssignmentId, assignmentIds),
          ne(feeInstallments.paymentStatus, "cancelled"),
        ),
      )
      .groupBy(feeInstallments.studentFeeAssignmentId);
    const posted = await tx
      .select({
        id: financialTransactions.referenceId,
        total: sql<string>`coalesce(sum(case when ${financialTransactions.direction} = 'debit' then ${financialTransactions.amount} else -${financialTransactions.amount} end), 0)::text`,
      })
      .from(financialTransactions)
      .where(
        and(
          // Student and session first: that's what the ledger is indexed by.
          inArray(financialTransactions.studentId, records.map((r) => r.studentId)),
          inArray(financialTransactions.academicYearId, [...new Set(records.map((r) => r.academicYearId))]),
          eq(financialTransactions.transactionType, "concession_applied"),
          eq(financialTransactions.referenceTable, "student_fee_assignments"),
          inArray(financialTransactions.referenceId, assignmentIds),
        ),
      )
      .groupBy(financialTransactions.referenceId);
    const onDuesOf = new Map(onDues.map((r) => [r.id, toCents(r.total)]));
    const postedOf = new Map(posted.map((r) => [r.id, toCents(r.total)]));
    const rows = records.flatMap((record) => {
      const gap = (onDuesOf.get(record.id) ?? 0n) - (postedOf.get(record.id) ?? 0n);
      if (gap === 0n) return [];
      return [
        {
          organizationId: record.organizationId,
          schoolId: record.schoolId,
          studentId: record.studentId,
          academicYearId: record.academicYearId,
          transactionType: "concession_applied" as const,
          direction: gap > 0n ? ("debit" as const) : ("credit" as const),
          amount: fromCents(gap > 0n ? gap : -gap),
          referenceId: record.id,
          referenceTable: "student_fee_assignments",
          description: gap > 0n ? "Concession on billed months" : "Concession taken back",
          transactionDate: todayInIst(),
          createdBy: actorId ?? null,
        },
      ];
    });
    if (rows.length > 0) await tx.insert(financialTransactions).values(rows);
  };
  if (exec === db) await db.transaction(run);
  else await run(exec);
}

/**
 * Cancels an assignment's never-paid dues whose period starts after `after`,
 * saying why. One-off charges are never touched (decision 6). A period this
 * absence joins up with an earlier one to cover whole goes too: paused until the
 * 28th, then marked left from the 21st, the student was never back that month.
 */
async function cancelDuesStartingAfter(
  exec: Executor,
  assignment: { id: string; academicYearId: string },
  after: string,
  reason: DueCancelReason,
  feeHeadId?: string,
) {
  // Locked before they are read: a cashier taking money for one of these months
  // right now either finishes first (and the month is no longer unpaid, so it
  // isn't cancelled) or finds it cancelled and is refused.
  await lockDuesOf(exec, assignment.id);
  const open = await exec
    .select({ id: feeInstallments.id, periodKey: feeInstallments.periodKey })
    .from(feeInstallments)
    .where(
      and(
        eq(feeInstallments.studentFeeAssignmentId, assignment.id),
        eq(feeInstallments.paymentStatus, "unpaid"),
        eq(feeInstallments.paidAmount, "0"),
        feeHeadId ? eq(feeInstallments.feeHeadId, feeHeadId) : undefined,
      ),
    );
  const spans = await periodSpans(exec, assignment.academicYearId, open);
  const away = reason === "service_stopped" ? [] : await awayNow(exec, assignment.id);
  const gone = (d: { id: string; periodKey: string }, span: { startDate: string; endDate: string } | undefined) =>
    span !== undefined && (span.startDate > after || (d.periodKey !== "once" && wholeInsideAway(span, away)));
  const ids = open.filter((d) => gone(d, spans.get(d.id))).map((d) => d.id);
  if (ids.length > 0) {
    await exec
      .update(feeInstallments)
      .set({ paymentStatus: "cancelled", cancelReason: reason, cancelledAt: new Date() })
      .where(inArray(feeInstallments.id, ids));
  }
  // Time away: a period ahead that is already part paid isn't cancelled (money
  // is on it), but the rest of it isn't owed either.
  if (reason === "left" || reason === "paused" || reason === "record_cancelled") {
    const partial = await exec
      .select()
      .from(feeInstallments)
      .where(
        and(
          eq(feeInstallments.studentFeeAssignmentId, assignment.id),
          eq(feeInstallments.paymentStatus, "partial"),
          feeHeadId ? eq(feeInstallments.feeHeadId, feeHeadId) : undefined,
        ),
      );
    const partialSpans = await periodSpans(exec, assignment.academicYearId, partial);
    for (const due of partial) {
      if (gone(due, partialSpans.get(due.id))) await writeOffAway(exec, due, reason);
    }
  }
  if (ids.length > 0) await syncConcessionLedger(exec, assignment.id);
  return ids.length;
}

/** Writes off the unpaid rest of a part-paid due the student is wholly away for. */
async function writeOffAway(
  exec: Executor,
  due: typeof feeInstallments.$inferSelect,
  reason: DueCancelReason,
) {
  const rest = toCents(due.netAmount) - toCents(due.paidAmount);
  if (rest <= 0n) return;
  await exec
    .update(feeInstallments)
    .set({
      discountAmount: sql`${feeInstallments.discountAmount} + ${fromCents(rest)}::numeric`,
      awayWrittenOff: sql`${feeInstallments.awayWrittenOff} + ${fromCents(rest)}::numeric`,
      netAmount: due.paidAmount,
      paymentStatus: "paid",
    })
    .where(eq(feeInstallments.id, due.id));
  await exec.insert(financialTransactions).values({
    organizationId: due.organizationId,
    schoolId: due.schoolId,
    studentId: due.studentId,
    academicYearId: due.academicYearId,
    transactionType: "waiver_applied",
    direction: "debit",
    amount: fromCents(rest),
    referenceId: due.id,
    referenceTable: "fee_installments",
    description: `Not owed: ${reason === "left" ? "left" : reason === "paused" ? "paused" : reason === "service_stopped" ? "service stopped" : "billing cancelled"} for all of ${due.description ?? due.periodKey}`,
    transactionDate: todayInIst(),
  });
}

/**
 * Puts back what was written off for time away on dues the student is now back
 * for part of (period ends on or after `backOn`), then settles again any still
 * wholly inside other time away.
 */
export async function undoAwayWriteOffs(
  exec: Executor,
  assignment: { id: string; academicYearId: string },
  backOn: string,
  feeHeadId?: string,
) {
  const written = await exec
    .select()
    .from(feeInstallments)
    .where(
      and(
        eq(feeInstallments.studentFeeAssignmentId, assignment.id),
        sql`${feeInstallments.awayWrittenOff} > 0`,
        feeHeadId ? eq(feeInstallments.feeHeadId, feeHeadId) : undefined,
      ),
    );
  const spans = await periodSpans(exec, assignment.academicYearId, written);
  const back = written.filter((d) => (spans.get(d.id)?.endDate ?? "") >= backOn);
  for (const due of back) {
    const cents = toCents(due.awayWrittenOff);
    const net = toCents(due.netAmount) + cents;
    const paid = toCents(due.paidAmount);
    await exec
      .update(feeInstallments)
      .set({
        discountAmount: fromCents(toCents(due.discountAmount) - cents),
        netAmount: fromCents(net),
        awayWrittenOff: "0",
        paymentStatus:
          due.paymentStatus === "cancelled"
            ? "cancelled"
            : paid === 0n
              ? "unpaid"
              : paid >= net
                ? "paid"
                : "partial",
      })
      .where(eq(feeInstallments.id, due.id));
    await exec.insert(financialTransactions).values({
      organizationId: due.organizationId,
      schoolId: due.schoolId,
      studentId: due.studentId,
      academicYearId: due.academicYearId,
      transactionType: "waiver_applied",
      direction: "credit",
      amount: fromCents(cents),
      referenceId: due.id,
      referenceTable: "fee_installments",
      description: `Owed again: back for part of ${due.description ?? due.periodKey}`,
      transactionDate: todayInIst(),
    });
  }
  await cancelReopenedForTimeAway(
    exec,
    back.filter((d) => d.paymentStatus !== "cancelled").map((d) => d.id),
  );
}

/**
 * Reopens the dues an automatic step cancelled for `reason`, where the student
 * is back for any part of the period (it ends on or after `backOn`). Dues a
 * person cancelled are never reopened here.
 *
 * After time away, a due dated while they were gone is due the day they are
 * back: it wasn't owed until then, so it can't be late on arrival. A due that
 * was never made before they left gets the same date (`notLateBefore`), so
 * making dues early or monthly makes no difference.
 */
async function reopenDuesCancelledFor(
  exec: Executor,
  assignment: { id: string; academicYearId: string },
  reason: DueCancelReason,
  backOn: string,
  feeHeadId?: string,
) {
  await lockDuesOf(exec, assignment.id);
  const cancelled = await exec
    .select({ id: feeInstallments.id, periodKey: feeInstallments.periodKey })
    .from(feeInstallments)
    .where(
      and(
        eq(feeInstallments.studentFeeAssignmentId, assignment.id),
        eq(feeInstallments.paymentStatus, "cancelled"),
        eq(feeInstallments.cancelReason, reason),
        feeHeadId ? eq(feeInstallments.feeHeadId, feeHeadId) : undefined,
      ),
    );
  const spans = await periodSpans(exec, assignment.academicYearId, cancelled);
  const ids = cancelled.filter((d) => (spans.get(d.id)?.endDate ?? "") >= backOn).map((d) => d.id);
  const wasAway = reason === "left" || reason === "paused" || reason === "record_cancelled";
  if (ids.length > 0) {
    await exec
      .update(feeInstallments)
      .set({
        paymentStatus: "unpaid",
        cancelReason: null,
        cancelledAt: null,
        ...(wasAway
          ? {
              dueDate: sql`greatest(${feeInstallments.dueDate}, least(${backOn}::date, (select ${academicYears.endDate} from ${academicYears} where ${academicYears.id} = ${assignment.academicYearId})))`,
            }
          : {}),
      })
      .where(inArray(feeInstallments.id, ids));
    await cancelIfStillAway(exec, assignment, ids);
  }
  if (wasAway) await undoAwayWriteOffs(exec, assignment, backOn);
  await feesBillingService.settleConcessions(exec, assignment.id);
  await syncConcessionLedger(exec, assignment.id);
  return ids.length;
}

/**
 * A student can be away for two reasons at once: billing paused, then left; left,
 * then paused; or left with the record cancelled. Undoing one must not bill the
 * months the other still covers. Of the dues just reopened, this cancels again
 * those another reason holds, under that reason, so undoing it reopens them.
 */
export async function cancelIfStillAway(
  exec: Executor,
  assignment: { id: string; academicYearId: string },
  reopenedIds: string[],
) {
  if (reopenedIds.length === 0) return;
  const [row] = await exec
    .select({
      status: studentFeeAssignments.status,
      pauses: studentFeeAssignments.pauses,
      leftOn: studentEnrollments.leftOn,
      leavingHistory: studentEnrollments.leavingHistory,
    })
    .from(studentFeeAssignments)
    .innerJoin(studentEnrollments, eq(studentEnrollments.id, studentFeeAssignments.enrollmentId))
    .where(eq(studentFeeAssignments.id, assignment.id));
  if (!row) return;
  const left = awayRangesOf(row.leavingHistory, []);
  if (row.leftOn) left.push({ from: row.leftOn, to: null });
  const dues = await exec
    .select({ id: feeInstallments.id, periodKey: feeInstallments.periodKey })
    .from(feeInstallments)
    .where(inArray(feeInstallments.id, reopenedIds));
  const spans = await periodSpans(exec, assignment.academicYearId, dues);
  const again = new Map<DueCancelReason, string[]>();
  for (const due of dues) {
    const span = spans.get(due.id);
    // One-off charges have no period; the one-time fee is owed however long they stay.
    if (!span || due.periodKey === "once") continue;
    const reason: DueCancelReason | null = wholeInsideAway(span, left)
      ? "left"
      : row.status === "cancelled"
        ? "record_cancelled"
        : wholeInsideAway(span, [...left, ...row.pauses])
          ? "paused"
          : null;
    if (reason) again.set(reason, [...(again.get(reason) ?? []), due.id]);
  }
  for (const [reason, ids] of again) {
    await exec
      .update(feeInstallments)
      .set({ paymentStatus: "cancelled", cancelReason: reason, cancelledAt: new Date() })
      .where(inArray(feeInstallments.id, ids));
  }
}

/** Every span this record's student has been away, still away included. */
export async function awayNow(exec: Executor, assignmentId: string) {
  const [row] = await exec
    .select({
      pauses: studentFeeAssignments.pauses,
      leftOn: studentEnrollments.leftOn,
      leavingHistory: studentEnrollments.leavingHistory,
    })
    .from(studentFeeAssignments)
    .innerJoin(studentEnrollments, eq(studentEnrollments.id, studentFeeAssignments.enrollmentId))
    .where(eq(studentFeeAssignments.id, assignmentId));
  if (!row) return [];
  const away = awayRangesOf(row.leavingHistory, row.pauses);
  if (row.leftOn) away.push({ from: row.leftOn, to: null });
  return away;
}

/**
 * A due of the plan a student moved off, kept because it was paid. Once all of
 * that money goes back it isn't owed: the plan they are on now charges instead.
 */
async function leftBehindByMove(exec: Executor, due: typeof feeInstallments.$inferSelect): Promise<boolean> {
  if (toCents(due.paidAmount) !== 0n || !due.studentFeeAssignmentId) return false;
  const [record] = await exec
    .select()
    .from(studentFeeAssignments)
    .where(eq(studentFeeAssignments.id, due.studentFeeAssignmentId));
  const since = record?.planMoves.at(-1)?.startsOn;
  if (!record || record.planMoves.length === 0) return false;
  const lines = await exec
    .select({ feeStructureId: feeStructureLines.feeStructureId })
    .from(feeStructureLines)
    .where(eq(feeStructureLines.feeHeadId, due.feeHeadId));
  // Not a plan's fee at all: a bus.
  if (!lines.some((l) => record.planMoves.some((m) => m.fromStructureId === l.feeStructureId))) return false;
  const span = (await periodSpans(exec, due.academicYearId, [due])).get(due.id);
  if (since && due.periodKey !== "once" && span && span.startDate < since) return false;
  // Time away counts as theirs here: a month refunded while billing is paused is
  // "paused", and comes back with it. Called "moved" it would never be asked for.
  const planned = (await feesBillingService.plansFor(exec, [record], { ignoreAway: true })).get(record.id) ?? [];
  return !planned.some((d) => d.feeHeadId === due.feeHeadId && d.periodKey === due.periodKey);
}

/**
 * A service's month the student had stopped it before: due after the day it was
 * stopped, and not taken up again for that month.
 */
async function serviceStoppedBefore(exec: Executor, due: typeof feeInstallments.$inferSelect): Promise<boolean> {
  const subs = await exec
    .select()
    .from(studentOptionalFeeSubscriptions)
    .where(
      and(
        eq(studentOptionalFeeSubscriptions.studentId, due.studentId),
        eq(studentOptionalFeeSubscriptions.academicYearId, due.academicYearId),
        eq(studentOptionalFeeSubscriptions.feeHeadId, due.feeHeadId),
      ),
    );
  const mine = subs.filter(
    (s) => s.subscribedFrom.slice(0, 7) <= due.periodKey && (!s.subscribedTo || due.periodKey <= s.subscribedTo.slice(0, 7)),
  );
  // Stopping is the last thing that happens to a subscription.
  return mine.length > 0 && mine.every((s) => s.status !== "active" && istDateOf(s.updatedAt) < due.dueDate);
}

/**
 * For a move made before moves listed the dues they kept: was this one paid or
 * waived by the day of the move, and not priced since? Only as good as the day.
 */
async function settledByDayOfMove(exec: Executor, due: typeof feeInstallments.$inferSelect, movedAt: string): Promise<boolean> {
  if (due.priceHistory.some((h) => h.at >= movedAt)) return false;
  const movedOn = istDateOf(new Date(movedAt));
  const [paidBefore] = await exec
    .select({ id: feePayments.id })
    .from(paymentAllocations)
    .innerJoin(feePayments, eq(feePayments.id, paymentAllocations.paymentId))
    .where(and(eq(paymentAllocations.installmentId, due.id), lte(feePayments.paymentDate, movedOn)))
    .limit(1);
  const [waivedBefore] = paidBefore
    ? []
    : await exec
        .select({ id: financialTransactions.id })
        .from(financialTransactions)
        .where(
          and(
            eq(financialTransactions.referenceId, due.id),
            eq(financialTransactions.transactionType, "waiver_applied"),
            lte(financialTransactions.transactionDate, movedOn),
          ),
        )
        .limit(1);
  return Boolean(paidBefore ?? waivedBefore);
}

/**
 * A due that was paid or waived when the student changed plan kept its old
 * price. With that money gone, or the waiver undone, it is asked for again, and what they owe is the new plan's
 * price, as if it had been unpaid all along. A closed session is left as it was.
 */
async function priceOfPlanMovedTo(exec: Executor, due: typeof feeInstallments.$inferSelect) {
  if (toCents(due.paidAmount) !== 0n || toCents(due.discountAmount) !== 0n || !due.studentFeeAssignmentId) return;
  const [record] = await exec
    .select({ assignment: studentFeeAssignments, session: academicYears.status })
    .from(studentFeeAssignments)
    .innerJoin(academicYears, eq(academicYears.id, studentFeeAssignments.academicYearId))
    .where(eq(studentFeeAssignments.id, due.studentFeeAssignmentId));
  if (!record || record.session === "closed") return;
  const moves = record.assignment.planMoves;
  const move = moves.filter((m) => m.kept?.includes(due.id)).at(-1) ?? moves.at(-1);
  if (!move) return;
  if (move.kept) {
    // Unpaid at the move, or unpaid again since: the price it has stands.
    if (!move.kept.includes(due.id)) return;
    await exec
      .update(studentFeeAssignments)
      .set({ planMoves: moves.map((m) => (m.kept ? { ...m, kept: m.kept.filter((id) => id !== due.id) } : m)) })
      .where(eq(studentFeeAssignments.id, record.assignment.id));
  } else if (!(await settledByDayOfMove(exec, due, move.at))) return;
  const planned = (await feesBillingService.plansFor(exec, [record.assignment], { ignoreAway: true }))
    .get(record.assignment.id)
    ?.find((d) => d.feeHeadId === due.feeHeadId && d.periodKey === due.periodKey);
  if (!planned || planned.feeStructureId !== move.toStructureId || planned.amountCents === toCents(due.amount)) return;
  const amount = fromCents(planned.amountCents);
  await exec
    .update(feeInstallments)
    .set({
      amount,
      concessionAmount: "0",
      netAmount: amount,
      priceHistory: [...due.priceHistory, { from: due.amount, to: amount, at: new Date().toISOString(), by: null }],
    })
    .where(eq(feeInstallments.id, due.id));
  await feesBillingService.settleConcessions(exec, record.assignment.id);
}

/**
 * R3 after money goes back. A refund, bounce or reversal can reopen a due the
 * student was wholly away for: a family paid the year ahead, the child left in
 * November, and the school refunds December to March. Those months were never
 * owed, so a due that is back to nothing paid is cancelled (as "left" or
 * "paused", so rejoining or restoring reopens it), not owed. A due left part
 * paid (part of the month given back) has the rest written off as a discount
 * with a non-cash ledger row: it shows paid at what the school kept.
 *
 * A service's months after it was stopped are the same ("service_stopped").
 *
 * Returns the dues it settled; what was reopened on them is not owed again
 * anywhere.
 */
export async function cancelReopenedForTimeAway(
  exec: Executor,
  installmentIds: string[],
): Promise<Set<string>> {
  const cancelled = new Set<string>();
  if (installmentIds.length === 0) return cancelled;
  const dues = await exec
    .select()
    .from(feeInstallments)
    .where(
      and(
        inArray(feeInstallments.id, installmentIds),
        inArray(feeInstallments.paymentStatus, ["unpaid", "partial"]),
      ),
    );
  for (const due of dues) {
    if (!due.studentFeeAssignmentId || due.periodKey.startsWith("one:")) continue;
    const assignmentId = due.studentFeeAssignmentId;
    if (await leftBehindByMove(exec, due)) {
      await exec
        .update(feeInstallments)
        .set({ paymentStatus: "cancelled", cancelReason: "moved", cancelledAt: new Date() })
        .where(eq(feeInstallments.id, due.id));
      await syncConcessionLedger(exec, assignmentId);
      cancelled.add(due.id);
      continue;
    }
    const stopped = await serviceStoppedBefore(exec, due);
    if (due.periodKey === "once") {
      await priceOfPlanMovedTo(exec, due);
      continue;
    }
    const [row] = await exec
      .select({ enrollment: studentEnrollments, pauses: studentFeeAssignments.pauses })
      .from(studentFeeAssignments)
      .innerJoin(studentEnrollments, eq(studentEnrollments.id, studentFeeAssignments.enrollmentId))
      .where(eq(studentFeeAssignments.id, assignmentId));
    if (!row) continue;
    const [span] = [...(await periodSpans(exec, due.academicYearId, [due])).values()];
    if (!span) continue;
    const period = { startDate: span.startDate, endDate: span.endDate };
    const leaving = awayRangesOf(row.enrollment.leavingHistory, []);
    if (row.enrollment.leftOn) leaving.push({ from: row.enrollment.leftOn, to: null });
    // The service first: coming back must not bring a stopped one back.
    const reason: DueCancelReason | null = stopped
      ? "service_stopped"
      : wholeInsideAway(period, leaving)
        ? "left"
        : wholeInsideAway(period, [...leaving, ...row.pauses])
          ? "paused"
          : null;
    if (!reason) {
      await priceOfPlanMovedTo(exec, due);
      continue;
    }
    const paidCents = toCents(due.paidAmount);
    if (paidCents === 0n) {
      // First, so it is at the right price if they come back.
      await priceOfPlanMovedTo(exec, due);
      await exec
        .update(feeInstallments)
        .set({ paymentStatus: "cancelled", cancelReason: reason, cancelledAt: new Date() })
        .where(eq(feeInstallments.id, due.id));
      await syncConcessionLedger(exec, assignmentId);
    } else {
      if (toCents(due.netAmount) - paidCents <= 0n) continue;
      await writeOffAway(exec, due, reason);
    }
    cancelled.add(due.id);
  }
  return cancelled;
}

export class FeesBillingService {
  // -------------------------------------------------------------------------
  // Which structure a student is on
  // -------------------------------------------------------------------------

  /**
   * The live structures of a class this session, with the sections each covers.
   */
  private async structuresOfClass(
    exec: Executor,
    schoolId: string,
    academicYearId: string,
    classId: string,
  ) {
    const rows = await exec
      .select({
        id: feeStructures.id,
        billingStartedAt: feeStructures.billingStartedAt,
      })
      .from(feeStructures)
      .where(
        and(
          eq(feeStructures.schoolId, schoolId),
          eq(feeStructures.academicYearId, academicYearId),
          eq(feeStructures.classId, classId),
          eq(feeStructures.isActive, true),
        ),
      )
      .orderBy(asc(feeStructures.createdAt));
    if (rows.length === 0) return [];
    const links = await exec
      .select({
        feeStructureId: feeStructureSections.feeStructureId,
        sectionId: feeStructureSections.sectionId,
      })
      .from(feeStructureSections)
      .where(
        inArray(
          feeStructureSections.feeStructureId,
          rows.map((r) => r.id),
        ),
      );
    return rows.map((row) => ({
      ...row,
      sectionIds: new Set(
        links.filter((l) => l.feeStructureId === row.id).map((l) => l.sectionId),
      ),
    }));
  }


  // -------------------------------------------------------------------------
  // Billing a student
  // -------------------------------------------------------------------------

  /**
   * Gives a student a fee record. The structure is found rather than trusted,
   * so a caller cannot put a student on another class's or branch's structure.
   *
   * Billing starts from the school's first day on mskool (the session's start
   * unless it joined part-way, ADR-087) for anyone present at Start billing:
   * which months actually charge is the schedule's business. Someone admitted
   * later starts from their enrollment date, never before that first day.
   */
  async assignFeeStructure(
    scope: DataScope,
    input: AssignFeeStructureInput,
    actorId: string | null,
    exec: Executor = db,
  ) {
    const schoolId = requireSchoolId(scope);

    const [enrollment] = await this.toBill(exec, schoolId, [input.enrollmentId]);
    if (!enrollment) {
      throw refuse("NOT_FOUND", "Enrollment not found in this school.");
    }
    await assertSessionOpen(exec, enrollment.academicYearId, "bill");
    const notEnrolled = NOT_ENROLLED_REASONS[enrollment.enrollmentStatus];
    if (notEnrolled) {
      throw refuse("CONFLICT", `This student cannot be billed. ${notEnrolled}`);
    }

    const structures = await this.structuresOfClass(
      exec,
      schoolId,
      enrollment.academicYearId,
      enrollment.classId,
    );
    if (structures.length === 0) {
      throw refuse(
        "CONFLICT",
        "This class has no active fee structure for the session, so there is nothing to bill.",
      );
    }
    const structure = input.feeStructureId
      ? structures.find((s) => s.id === input.feeStructureId)
      : pickStructure(structures, enrollment.sectionId);
    if (!structure) {
      throw refuse(
        input.feeStructureId ? "BAD_REQUEST" : "CONFLICT",
        input.feeStructureId
          ? "That fee structure is not for this student's class."
          : "This class has more than one fee structure. Choose which one this student is on.",
      );
    }

    const year = await this.firstDayOf(exec, enrollment.academicYearId);
    const past = await this.pastOf(exec, schoolId, [enrollment.studentId], enrollment.academicYearId);
    const decided = decideBilling(enrollment, structure.billingStartedAt, year, {
      earlier: past.earlier.has(enrollment.studentId),
      billedBefore: past.billedBefore,
    });
    const effectiveFrom = input.feeEffectiveFrom ?? decided.effectiveFrom;
    const joiningMonthFullCharge = input.joiningMonthFullCharge ?? true;
    const isNewStudent = decided.isNewStudent;

    const [assignment] = await exec
      .insert(studentFeeAssignments)
      .values({
        organizationId: scope.organizationId,
        schoolId,
        studentId: enrollment.studentId,
        enrollmentId: enrollment.id,
        academicYearId: enrollment.academicYearId,
        feeStructureId: structure.id,
        feeEffectiveFrom: effectiveFrom,
        joiningMonthFullCharge,
        isNewStudent,
        createdBy: actorId,
      })
      .returning();

    if (!assignment) {
      throw new Error("Failed to create fee assignment.");
    }
    return assignment;
  }

  /** Enrollments with what billing needs to know of each. One of another school is left out. */
  private async toBill(exec: Executor, schoolId: string, enrollmentIds: string[]) {
    return exec
      .select({
        id: studentEnrollments.id,
        studentId: studentEnrollments.studentId,
        academicYearId: studentEnrollments.academicYearId,
        classId: studentEnrollments.classId,
        sectionId: studentEnrollments.sectionId,
        enrollmentDate: studentEnrollments.enrollmentDate,
        enrollmentStatus: studentEnrollments.enrollmentStatus,
        createdAt: studentEnrollments.createdAt,
        isNewAdmission: studentEnrollments.isNewAdmission,
        admissionDate: students.admissionDate,
      })
      .from(studentEnrollments)
      .innerJoin(students, eq(students.id, studentEnrollments.studentId))
      .where(and(inArray(studentEnrollments.id, enrollmentIds), eq(studentEnrollments.schoolId, schoolId)));
  }

  /** The session's dates that decide from when a student is billed. */
  private async firstDayOf(exec: Executor, academicYearId: string): Promise<FirstDay> {
    const [year] = await exec
      .select({ startDate: academicYears.startDate, onMskoolFrom: academicYears.onMskoolFrom, billFromStart: feeSessionSettings.billFromStart })
      .from(academicYears)
      .leftJoin(feeSessionSettings, and(eq(feeSessionSettings.academicYearId, academicYears.id), eq(feeSessionSettings.schoolId, academicYears.schoolId)))
      .where(eq(academicYears.id, academicYearId));
    return year;
  }

  /** Who was at this school in another session, and whether it ever billed one. */
  private async pastOf(exec: Executor, schoolId: string, studentIds: string[], academicYearId: string) {
    const [earlier, [billedBefore]] = await Promise.all([
      studentIds.length === 0
        ? []
        : exec
            .selectDistinct({ studentId: studentEnrollments.studentId })
            .from(studentEnrollments)
            .where(
              and(
                eq(studentEnrollments.schoolId, schoolId),
                inArray(studentEnrollments.studentId, studentIds),
                ne(studentEnrollments.academicYearId, academicYearId),
              ),
            ),
      exec
        .select({ id: studentFeeAssignments.id })
        .from(studentFeeAssignments)
        .where(and(eq(studentFeeAssignments.schoolId, schoolId), ne(studentFeeAssignments.academicYearId, academicYearId)))
        .limit(1),
    ]);
    return { earlier: new Set(earlier.map((e) => e.studentId)), billedBefore: Boolean(billedBefore) };
  }

  /** Fee record and dues together, so a student is never left half billed. */
  async billEnrollment(scope: DataScope, input: AssignFeeStructureInput, actorId: string | null) {
    return moneySave("bill a student", requireSchoolId(scope), (tx, touch) => this.billOne(tx, touch, scope, input, actorId));
  }

  /**
   * One student's fee record and dues, and with them whatever the school already
   * took on paper (ADR-113). EVERY way of billing a student comes through here, so
   * no button and no nightly job can bill somebody as unpaid while their old
   * payments sit in the class sheet. `billTogether` is the same for students with
   * nothing waiting there.
   */
  private async billOne(tx: Tx, touch: Touch, scope: DataScope, input: AssignFeeStructureInput, actorId: string | null) {
    const sheet = await feesOldService.beforeBilling(tx, scope, input.enrollmentId);
    const assignment = await this.assignFeeStructure(scope, input, actorId, tx);
    touch(assignment.studentId);
    const { inserted } = await this.generateInstallments(scope, assignment.id, tx);
    if (sheet) await feesOldService.saveRow(tx, touch, scope, sheet, actorId);
    return { assignment, inserted };
  }

  /**
   * `billOne` for several students of one class in one save (ADR-123): a trip to the
   * database per step, not per step per student. All of them or none. Anything out
   * of the ordinary (somebody left, moved class, has old payments waiting) stops
   * it, and the caller tries fewer; one student alone goes through `billOne`, which
   * says what is wrong. Fees must come out exactly as `billOne` makes them:
   * `fees-bill-class.integration.test.ts` compares the two.
   */
  private async billTogether(
    tx: Tx,
    touch: Touch,
    scope: DataScope,
    at: { academicYearId: string; classId: string },
    group: { enrollmentId: string; structureId: string }[],
    actorId: string,
  ): Promise<Map<string, { assignmentId: string; installmentsCreated: number }>> {
    const schoolId = requireSchoolId(scope);
    const found = await this.toBill(tx, schoolId, group.map((g) => g.enrollmentId));
    const enrollmentOf = new Map(found.map((e) => [e.id, e]));
    const studentIds = found.map((e) => e.studentId);
    // The session row stays locked, so closing it waits for this.
    await assertSessionOpen(tx, at.academicYearId, "bill");
    const [structures, year, past, waiting] = await Promise.all([
      this.structuresOfClass(tx, schoolId, at.academicYearId, at.classId),
      this.firstDayOf(tx, at.academicYearId),
      this.pastOf(tx, schoolId, studentIds, at.academicYearId),
      feesOldService.needOwnSave(tx, at.academicYearId, found, { lock: true }),
    ]);
    const structureOf = new Map(structures.map((x) => [x.id, x]));

    const values = group.map(({ enrollmentId, structureId }) => {
      const e = enrollmentOf.get(enrollmentId);
      const structure = structureOf.get(structureId);
      if (
        !e ||
        !structure ||
        e.classId !== at.classId ||
        e.academicYearId !== at.academicYearId ||
        NOT_ENROLLED_REASONS[e.enrollmentStatus] ||
        waiting.has(e.studentId)
      ) {
        throw refuse("CONFLICT", "These students can't be billed together.");
      }
      const decided = decideBilling(e, structure.billingStartedAt, year, {
        earlier: past.earlier.has(e.studentId),
        billedBefore: past.billedBefore,
      });
      return {
        organizationId: scope.organizationId,
        schoolId,
        studentId: e.studentId,
        enrollmentId: e.id,
        academicYearId: at.academicYearId,
        feeStructureId: structure.id,
        feeEffectiveFrom: decided.effectiveFrom,
        joiningMonthFullCharge: true,
        isNewStudent: decided.isNewStudent,
        createdBy: actorId,
      };
    });
    const made = await tx
      .insert(studentFeeAssignments)
      .values(values)
      .returning({ id: studentFeeAssignments.id, studentId: studentFeeAssignments.studentId });
    touch(...made.map((m) => m.studentId));
    const dues = await this.generateMany(scope, made.map((m) => m.id), tx, {});
    return new Map(
      made.map((m) => {
        const mine = dues.get(m.id);
        if (!mine) throw new Error("A fee record was made without its dues.");
        return [m.studentId, { assignmentId: m.id, installmentsCreated: mine.inserted }];
      }),
    );
  }

  /**
   * Automatic billing for a new admission, once their structure has started
   * billing. It never fails the admission: anything it cannot decide stays on
   * the "not billed" list, and the sweep tries again.
   */
  async billIfReady(scope: DataScope, enrollmentId: string, actorId: string | null) {
    const schoolId = requireSchoolId(scope);
    const [enrollment] = await db
      .select({
        academicYearId: studentEnrollments.academicYearId,
        classId: studentEnrollments.classId,
        sectionId: studentEnrollments.sectionId,
      })
      .from(studentEnrollments)
      .where(
        and(eq(studentEnrollments.id, enrollmentId), eq(studentEnrollments.schoolId, schoolId)),
      );
    if (!enrollment) return null;

    const [existing] = await db
      .select({ id: studentFeeAssignments.id })
      .from(studentFeeAssignments)
      .where(eq(studentFeeAssignments.enrollmentId, enrollmentId));
    if (existing) return null;

    const structures = await this.structuresOfClass(
      db,
      schoolId,
      enrollment.academicYearId,
      enrollment.classId,
    );
    const structure = pickStructure(structures, enrollment.sectionId);
    if (!structure?.billingStartedAt) return null;

    try {
      return await this.billEnrollment(scope, { enrollmentId }, actorId);
    } catch (error) {
      console.error("[fees] automatic billing skipped:", error);
      return null;
    }
  }

  /**
   * `billIfReady` for students of one class admitted together (ADR-124). A group
   * that can't be billed is tried in halves, down to one student. Never throws.
   */
  async billManyIfReady(
    scope: DataScope,
    at: { academicYearId: string; classId: string },
    enrollmentIds: string[],
    actorId: string,
  ): Promise<void> {
    if (enrollmentIds.length === 0) return;
    const schoolId = requireSchoolId(scope);
    try {
      const structures = await this.structuresOfClass(db, schoolId, at.academicYearId, at.classId);
      if (!structures.some((s) => s.billingStartedAt)) return;
      const rows = await db
        .select({ enrollmentId: studentEnrollments.id, sectionId: studentEnrollments.sectionId })
        .from(studentEnrollments)
        .leftJoin(studentFeeAssignments, eq(studentFeeAssignments.enrollmentId, studentEnrollments.id))
        .where(
          and(
            inArray(studentEnrollments.id, enrollmentIds),
            eq(studentEnrollments.schoolId, schoolId),
            isNull(studentFeeAssignments.id),
          ),
        );
      const ready = rows.flatMap((r) => {
        const structure = pickStructure(structures, r.sectionId);
        return structure?.billingStartedAt ? [{ enrollmentId: r.enrollmentId, structureId: structure.id }] : [];
      });
      await inHalves(
        ready,
        BILL_GROUP,
        async (group) => {
          const [first] = group;
          if (group.length === 1 && first) {
            await this.billEnrollment(scope, { enrollmentId: first.enrollmentId }, actorId);
            return;
          }
          await moneySave("bill new students", schoolId, (tx, touch) =>
            this.billTogether(tx, touch, scope, at, group, actorId),
          );
        },
        (_, error) => console.error("[fees] automatic billing skipped:", error),
      );
    } catch (error) {
      console.error("[fees] automatic billing skipped:", error);
    }
  }

  /**
   * "Start billing" for a structure: switches it on and bills everyone it
   * covers. Safe to press twice. From here on, admissions are billed on their
   * own.
   */
  async startBilling(scope: DataScope, feeStructureId: string, actorId: string) {
    const schoolId = requireSchoolId(scope);
    const [structure] = await db
      .select({
        id: feeStructures.id,
        academicYearId: feeStructures.academicYearId,
        classId: feeStructures.classId,
        isActive: feeStructures.isActive,
      })
      .from(feeStructures)
      .where(and(eq(feeStructures.id, feeStructureId), eq(feeStructures.schoolId, schoolId)));
    if (!structure || !structure.isActive) {
      throw refuse("NOT_FOUND", "Fee structure not found in this school.");
    }
    await assertSessionOpen(db, structure.academicYearId, "bill");
    const [line] = await db
      .select({ id: feeStructureLines.id })
      .from(feeStructureLines)
      .where(eq(feeStructureLines.feeStructureId, structure.id))
      .limit(1);
    if (!line) {
      throw refuse("CONFLICT", "Add at least one fee to this structure before billing starts.");
    }
    return this.billCohort(
      scope,
      {
        academicYearId: structure.academicYearId,
        classId: structure.classId,
        feeStructureId: structure.id,
      },
      actorId,
    );
  }

  /**
   * "Bill all students in this class": sorts every enrollment into exactly one
   * bucket.
   *
   *   skipped   already has a fee record, which is what makes it safe to press
   *             twice
   *   refused   has left, is suspended or cancelled, or the class has several
   *             structures and nothing says which is theirs
   *   billed    fee record and dues in ONE transaction, up to 25 students in
   *             each; a group that fails is tried in halves, so one student's
   *             trouble is only theirs
   *
   * A class with no active structure refuses as a whole.
   */
  async billClass(
    scope: DataScope,
    input: BillClassInput,
    actorId: string,
  ): Promise<BillClassOutput> {
    return this.billCohort(scope, input, actorId);
  }

  /** Start billing from the class sheet: as many students as fit in the time, the caller asks for the rest. */
  async billFromSheet(scope: DataScope, input: BillClassInput, actorId: string, opts: { skip: string[]; until: number }) {
    return this.billCohort(scope, input, actorId, opts);
  }

  /**
   * What each student of a class owes this session, for the sheet of old payments:
   * dues already made as they stand, and the ones still to come as they would be
   * made. A student not billed yet is worked out both as new and as old, because
   * the sheet can ask. Reads only.
   */
  async sheetDues(exec: Executor, schoolId: string, academicYearId: string, enrollments: SheetEnrollment[]) {
    const out = new Map<string, SheetStudent>();
    if (enrollments.length === 0) return out;
    const studentIds = enrollments.map((e) => e.studentId);
    const classIds = [...new Set(enrollments.map((e) => e.classId))];
    const [assignments, structuresBy, [year], past] = await Promise.all([
      exec
        .select()
        .from(studentFeeAssignments)
        .where(and(eq(studentFeeAssignments.schoolId, schoolId), eq(studentFeeAssignments.academicYearId, academicYearId), inArray(studentFeeAssignments.studentId, studentIds))),
      Promise.all(classIds.map(async (id) => [id, await this.structuresOfClass(exec, schoolId, academicYearId, id)] as const)),
      exec
        .select({ startDate: academicYears.startDate, onMskoolFrom: academicYears.onMskoolFrom, billFromStart: feeSessionSettings.billFromStart })
        .from(academicYears)
        .leftJoin(feeSessionSettings, and(eq(feeSessionSettings.academicYearId, academicYears.id), eq(feeSessionSettings.schoolId, academicYears.schoolId)))
        .where(eq(academicYears.id, academicYearId)),
      this.pastOf(exec, schoolId, studentIds, academicYearId),
    ]);
    const structuresOf = new Map(structuresBy);
    const billedOf = new Map(assignments.map((a) => [a.studentId, a]));
    const asked: { row: AssignmentRow; studentId: string; as: "new" | "old" | null }[] = [];

    for (const e of enrollments) {
      const billed = billedOf.get(e.studentId);
      if (billed) {
        out.set(e.studentId, { assignment: billed, planId: billed.feeStructureId, newUnknown: false, isNew: billed.isNewStudent, dues: [] });
        asked.push({ row: billed, studentId: e.studentId, as: null });
        continue;
      }
      const structures = structuresOf.get(e.classId) ?? [];
      const plan = pickStructure(structures, e.sectionId) ?? (structures.length === 1 ? structures[0] : undefined);
      if (!plan) {
        out.set(e.studentId, { assignment: null, planId: null, newUnknown: false, isNew: false, dues: [] });
        continue;
      }
      const facts = { earlier: past.earlier.has(e.studentId), billedBefore: past.billedBefore };
      const guess = decideBilling(e, plan.billingStartedAt, year, facts);
      out.set(e.studentId, { assignment: null, planId: plan.id, newUnknown: newIsAGuess(e, year, facts), isNew: guess.isNewStudent, dues: [] });
      for (const as of ["new", "old"] as const) {
        const decided = decideBilling({ ...e, isNewAdmission: as === "new" }, plan.billingStartedAt, year, facts);
        asked.push({
          studentId: e.studentId,
          as,
          row: {
            id: randomUUID(),
            organizationId: e.organizationId,
            schoolId,
            studentId: e.studentId,
            enrollmentId: e.id,
            academicYearId,
            feeStructureId: plan.id,
            feeEffectiveFrom: decided.effectiveFrom,
            joiningMonthFullCharge: true,
            isNewStudent: decided.isNewStudent,
            pauses: [],
            plans: [],
            planMoves: [],
            status: "active",
            createdBy: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        });
      }
    }

    const missing = await this.missingDues(exec, asked.map((a) => a.row), new Set(), "all");
    const made = assignments.length
      ? await exec.select().from(feeInstallments).where(inArray(feeInstallments.studentFeeAssignmentId, assignments.map((a) => a.id)))
      : [];
    const services = new Set(
      (
        await exec
          .select({ studentId: studentOptionalFeeSubscriptions.studentId, feeHeadId: studentOptionalFeeSubscriptions.feeHeadId })
          .from(studentOptionalFeeSubscriptions)
          .where(and(eq(studentOptionalFeeSubscriptions.academicYearId, academicYearId), inArray(studentOptionalFeeSubscriptions.studentId, studentIds)))
      ).map((s) => `${s.studentId}|${s.feeHeadId}`),
    );
    for (const { row, studentId, as } of asked) {
      const mine = out.get(studentId)!;
      const planned = missing.get(row.id)?.rows ?? [];
      const all = [...made.filter((d) => as === null && d.studentFeeAssignmentId === row.id && !d.periodKey.startsWith("one:")), ...planned];
      for (const d of all) {
        const twin = as === null ? undefined : mine.dues.find((x) => x.only !== null && x.only !== as && x.feeHeadId === d.feeHeadId && x.periodKey === d.periodKey && x.netAmount === d.netAmount);
        // The same fee either way is one fee.
        if (twin) twin.only = null;
        else {
          mine.dues.push({
            id: "id" in d && d.id ? d.id : null,
            feeHeadId: d.feeHeadId,
            periodKey: d.periodKey,
            description: d.description ?? "",
            dueDate: d.dueDate,
            netAmount: d.netAmount,
            paidAmount: d.paidAmount ?? "0",
            status: d.paymentStatus ?? "unpaid",
            monthly: d.periodMonth != null,
            service: services.has(`${studentId}|${d.feeHeadId}`),
            only: as,
          });
        }
      }
    }
    return out;
  }

  private async billCohort(
    scope: DataScope,
    input: BillClassInput & { feeStructureId?: string },
    actorId: string,
    opts: { skip?: string[]; until?: number } = {},
  ): Promise<BillClassOutput & { more?: boolean }> {
    const schoolId = requireSchoolId(scope);

    const [klass] = await db
      .select({ id: classes.id })
      .from(classes)
      .where(and(eq(classes.id, input.classId), eq(classes.schoolId, schoolId)));
    if (!klass) {
      throw refuse("BAD_REQUEST", "Class not found in this school.");
    }

    const [year] = await db
      .select({ id: academicYears.id })
      .from(academicYears)
      .where(
        and(
          eq(academicYears.id, input.academicYearId),
          eq(academicYears.schoolId, schoolId),
        ),
      );
    if (!year) {
      throw refuse("BAD_REQUEST", "Academic year not found in this school.");
    }
    await assertSessionOpen(db, year.id);

    if (input.sectionId) {
      const [section] = await db
        .select({ classId: sections.classId })
        .from(sections)
        .where(and(eq(sections.id, input.sectionId), eq(sections.schoolId, schoolId)));
      if (!section) {
        throw refuse("BAD_REQUEST", "Section not found in this school.");
      }
      if (section.classId !== input.classId) {
        throw refuse("BAD_REQUEST", "The section is not in the class being billed.");
      }
    }

    const result: BillClassOutput = {
      feeStructureId: null,
      refusal: null,
      billedCount: 0,
      skippedCount: 0,
      refusedCount: 0,
      billed: [],
      skipped: [],
      refused: [],
    };

    const structures = await this.structuresOfClass(
      db,
      schoolId,
      input.academicYearId,
      input.classId,
    );
    if (structures.length === 0) {
      result.refusal =
        "No active fee structure for this class this session, so there is nothing to bill.";
      return result;
    }
    const only = input.feeStructureId ?? (structures.length === 1 ? structures[0]?.id : null);
    result.feeStructureId = only ?? null;

    const enrollments = await db
      .select({
        enrollmentId: studentEnrollments.id,
        studentId: studentEnrollments.studentId,
        sectionId: studentEnrollments.sectionId,
        enrollmentStatus: studentEnrollments.enrollmentStatus,
        isNewAdmission: studentEnrollments.isNewAdmission,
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
          eq(studentEnrollments.academicYearId, input.academicYearId),
          eq(studentEnrollments.classId, input.classId),
          input.sectionId ? eq(studentEnrollments.sectionId, input.sectionId) : undefined,
        ),
      )
      .orderBy(asc(students.firstName), asc(students.lastName));

    const existing =
      enrollments.length === 0
        ? []
        : await db
            .select({
              id: studentFeeAssignments.id,
              studentId: studentFeeAssignments.studentId,
              status: studentFeeAssignments.status,
            })
            .from(studentFeeAssignments)
            .where(
              and(
                eq(studentFeeAssignments.schoolId, schoolId),
                eq(studentFeeAssignments.academicYearId, input.academicYearId),
                inArray(
                  studentFeeAssignments.studentId,
                  enrollments.map((e) => e.studentId),
                ),
              ),
            );
    const assignmentOf = new Map(existing.map((a) => [a.studentId, a]));

    // Billing starts now for every structure this run bills. Stamped first, so
    // the first month's due date can't already be past. Everyone here was enrolled
    // before the stamp, so they count as existing.
    const toStart = new Set<string>(input.feeStructureId ? [input.feeStructureId] : []);
    if (!input.feeStructureId) {
      for (const e of enrollments) {
        if (NOT_ENROLLED_REASONS[e.enrollmentStatus]) continue;
        const picked = pickStructure(structures, e.sectionId);
        const id = picked?.id ?? (structures.length === 1 ? structures[0]?.id : null);
        if (id) toStart.add(id);
      }
    }
    if (toStart.size > 0) {
      // A class with a sheet of old payments: its families wait for Finished.
      // One transaction, so a payment typed meanwhile is seen here or refused there.
      await db.transaction(async (tx) => {
        await feesOldService.classStarted(tx, input.academicYearId, input.classId, actorId);
        await tx
          .update(feeStructures)
          .set({ billingStartedAt: new Date() })
          .where(and(inArray(feeStructures.id, [...toStart]), isNull(feeStructures.billingStartedAt)));
      });
    }

    type Who = Omit<BillClassOutput["skipped"][number], "assignmentId">;
    const toBill: { who: Who; enrollmentId: string; studentId: string; isNewAdmission: boolean | null; structureId: string }[] = [];
    for (const e of enrollments) {
      if (opts.skip?.includes(e.studentId)) continue;
      const who = {
        studentId: e.studentId,
        enrollmentId: e.enrollmentId,
        studentName: [e.firstName, e.middleName, e.lastName]
          .filter((part): part is string => Boolean(part))
          .join(" "),
        admissionNumber: e.admissionNumber,
      };

      const notEnrolled = NOT_ENROLLED_REASONS[e.enrollmentStatus];
      if (notEnrolled) {
        if (!input.feeStructureId) result.refused.push({ ...who, reason: notEnrolled });
        continue;
      }

      const picked = pickStructure(structures, e.sectionId);
      if (input.feeStructureId && picked && picked.id !== input.feeStructureId) continue;

      const prior = assignmentOf.get(e.studentId);
      if (prior?.status === "active") {
        result.skipped.push({ ...who, assignmentId: prior.id });
        continue;
      }
      if (prior) {
        result.refused.push({
          ...who,
          reason: `Fee billing is ${prior.status} for this student. Restore it from the student's page.`,
        });
        continue;
      }

      const structureId = picked?.id ?? (structures.length === 1 ? structures[0]?.id : null);
      if (!structureId) {
        if (!input.feeStructureId) {
          result.refused.push({
            ...who,
            reason: "This class has more than one fee structure. Choose which one this student is on.",
          });
        }
        continue;
      }
      toBill.push({ who, enrollmentId: e.enrollmentId, studentId: e.studentId, isNewAdmission: e.isNewAdmission, structureId });
    }

    // Somebody with old payments waiting is several saves in one: they go alone, last.
    const alone = await feesOldService.needOwnSave(db, input.academicYearId, toBill);
    const together = toBill.filter((b) => !alone.has(b.studentId));
    const queue: (typeof toBill)[] = [];
    for (let i = 0; i < together.length; i += BILL_GROUP) queue.push(together.slice(i, i + BILL_GROUP));
    for (const b of toBill) if (alone.has(b.studentId)) queue.push([b]);

    let more = false;
    for (let group = queue.shift(); group; group = queue.shift()) {
      const [first] = group;
      if (!first) continue;
      // A long class outlasts one request; the caller asks again for the rest.
      if (opts.until && Date.now() > opts.until) {
        more = true;
        break;
      }
      try {
        const billed = await moneySave("bill a class", schoolId, async (tx, touch) => {
          if (group.length > 1) return this.billTogether(tx, touch, scope, input, group, actorId);
          const { assignment, inserted } = await this.billOne(
            tx,
            touch,
            scope,
            { enrollmentId: first.enrollmentId, feeStructureId: first.structureId },
            actorId,
          );
          return new Map([[first.studentId, { assignmentId: assignment.id, installmentsCreated: inserted }]]);
        });
        for (const b of group) {
          const one = billed.get(b.studentId);
          if (one) result.billed.push({ ...b.who, ...one });
        }
      } catch (error) {
        // Billed by somebody else meanwhile: a second press, or the hourly run.
        const theirs = new Map<string, string>();
        if (isUniqueViolation(error)) {
          const rows = await db
            .select({ id: studentFeeAssignments.id, studentId: studentFeeAssignments.studentId })
            .from(studentFeeAssignments)
            .where(
              and(
                eq(studentFeeAssignments.schoolId, schoolId),
                inArray(studentFeeAssignments.studentId, group.map((b) => b.studentId)),
                eq(studentFeeAssignments.academicYearId, input.academicYearId),
              ),
            );
          for (const row of rows) theirs.set(row.studentId, row.id);
        }
        for (const b of group) {
          const assignmentId = theirs.get(b.studentId);
          if (assignmentId) result.skipped.push({ ...b.who, assignmentId });
        }
        const left = group.filter((b) => !theirs.has(b.studentId));
        if (left.length === 0) continue;
        if (group.length > 1) {
          // Nobody in it was billed. Without the ones already done it may go
          // through whole; otherwise halves, down to the student it stops at.
          const half = Math.ceil(left.length / 2);
          queue.unshift(...(theirs.size > 0 || left.length === 1 ? [left] : [left.slice(0, half), left.slice(half)]));
          continue;
        }
        const reason =
          error instanceof Error && error.name === "ServiceRefusal"
            ? error.message
            : "Could not be billed. Try again.";
        result.refused.push({ ...first.who, reason });
      }
    }
    // Back in the class's own order, whichever group each was in.
    const place = new Map(enrollments.map((e, i) => [e.studentId, i]));
    for (const list of [result.billed, result.skipped, result.refused]) {
      list.sort((x, y) => (place.get(x.studentId) ?? 0) - (place.get(y.studentId) ?? 0));
    }

    result.billedCount = result.billed.length;
    result.skippedCount = result.skipped.length;
    result.refusedCount = result.refused.length;
    return more ? { ...result, more } : result;
  }

  // -------------------------------------------------------------------------
  // What a student owes: the plan
  // -------------------------------------------------------------------------

  /**
   * How far ahead each student's dues are made (ADR-051). An explicit date is
   * that date, and `"all"` is `null`: the whole session.
   *
   * Left out, it is the end of this month, or further when the school has
   * already created the months ahead for everyone or for the student's class
   * ("Create all remaining months"). A school that bills the whole session up
   * front does it once; whoever is admitted, moved or given a bus after that
   * gets the same months as everybody else, not just this one.
   */
  private async throughOf(
    exec: Executor,
    assignments: AssignmentRow[],
    requested: string | "all" | undefined,
  ): Promise<Map<string, string | null>> {
    if (requested !== undefined) {
      return new Map(assignments.map((a) => [a.id, requested === "all" ? null : requested]));
    }
    const thisMonth = endOfMonthIso(todayInIst());
    const runs = await exec
      .select({
        academicYearId: feeDuesRuns.academicYearId,
        classId: feeDuesRuns.classId,
        through: sql<string>`max(${feeDuesRuns.through})::text`,
      })
      .from(feeDuesRuns)
      .where(
        and(
          inArray(feeDuesRuns.academicYearId, [...new Set(assignments.map((a) => a.academicYearId))]),
          gt(feeDuesRuns.through, thisMonth),
        ),
      )
      .groupBy(feeDuesRuns.academicYearId, feeDuesRuns.classId);
    if (runs.length === 0) return new Map(assignments.map((a) => [a.id, thisMonth]));
    const enrolled = await exec
      .select({ id: studentEnrollments.id, classId: studentEnrollments.classId })
      .from(studentEnrollments)
      .where(inArray(studentEnrollments.id, assignments.map((a) => a.enrollmentId)));
    const classOf = new Map(enrolled.map((e) => [e.id, e.classId]));
    return new Map(
      assignments.map((a) => [
        a.id,
        runs
          .filter(
            (r) =>
              r.academicYearId === a.academicYearId &&
              (r.classId === null || r.classId === classOf.get(a.enrollmentId)),
          )
          .reduce((far, r) => (r.through > far ? r.through : far), thisMonth),
      ]),
    );
  }

  /**
   * A due can't be late before it existed. Once billing has started, a due
   * created after its date (automatic was paused, or the student was missed) is
   * due the day it was made, or the session's last day if that has passed. The
   * earliest due date by structure; none for one that hasn't started.
   */
  private async notLateBefore(exec: Executor, structureIds: string[]): Promise<Map<string, string>> {
    const rows = await exec
      .select({
        id: feeStructures.id,
        startedAt: feeStructures.billingStartedAt,
        sessionEnd: academicYears.endDate,
      })
      .from(feeStructures)
      .innerJoin(academicYears, eq(academicYears.id, feeStructures.academicYearId))
      .where(inArray(feeStructures.id, structureIds));
    const today = todayInIst();
    return new Map(
      rows.filter((r) => r.startedAt).map((r) => [r.id, today < r.sessionEnd ? today : r.sessionEnd]),
    );
  }

  /**
   * THE ONE LOADER for what a student owes: their whole session, written or not.
   * Generation, concessions and the screens all read through this, so they
   * cannot disagree.
   */
  async planFor(exec: Executor, assignment: AssignmentRow): Promise<PlannedDue[]> {
    return (await this.plansFor(exec, [assignment])).get(assignment.id) ?? [];
  }

  /**
   * `planFor` for many students in the same few queries: the monthly run bills a
   * whole school, and a trip to the database per student per table took hours.
   */
  async plansFor(
    exec: Executor,
    assignments: AssignmentRow[],
    options: { ignoreAway?: boolean } = {},
  ): Promise<Map<string, PlannedDue[]>> {
    const out = new Map<string, PlannedDue[]>();
    if (assignments.length === 0) return out;
    const plansOf = (a: AssignmentRow) => [a.feeStructureId, ...a.plans.map((span) => span.feeStructureId)];
    const firstPlanOf = (a: AssignmentRow) => a.planMoves[0]?.fromStructureId ?? a.feeStructureId;
    const yearIds = [...new Set(assignments.map((a) => a.academicYearId))];

    // Nothing here depends on anything else here, so they go in one trip.
    const [rows, structures, enrollments, years, subscriptions] = await Promise.all([
      exec
        .select({
          feeHeadId: feeStructureLines.feeHeadId,
          headName: feeHeads.name,
          frequency: feeStructureLines.frequency,
          whoPays: feeStructureLines.whoPays,
          periodKey: feeLinePeriods.periodKey,
          label: feeLinePeriods.label,
          startDate: feeLinePeriods.startDate,
          endDate: feeLinePeriods.endDate,
          dueDate: feeLinePeriods.dueDate,
          amount: feeLinePeriods.amount,
          termId: feeLinePeriods.termId,
          feeStructureId: feeStructureLines.feeStructureId,
        })
        .from(feeLinePeriods)
        .innerJoin(feeStructureLines, eq(feeStructureLines.id, feeLinePeriods.feeStructureLineId))
        .innerJoin(feeHeads, eq(feeHeads.id, feeStructureLines.feeHeadId))
        .where(inArray(feeStructureLines.feeStructureId, [...new Set(assignments.flatMap(plansOf))])),

      exec
        .select({ id: feeStructures.id, billingStartedAt: feeStructures.billingStartedAt })
        .from(feeStructures)
        .where(inArray(feeStructures.id, [...new Set(assignments.map(firstPlanOf))])),

      exec
        .select({
          id: studentEnrollments.id,
          leavingHistory: studentEnrollments.leavingHistory,
          enrollmentDate: studentEnrollments.enrollmentDate,
          createdAt: studentEnrollments.createdAt,
          isNewAdmission: studentEnrollments.isNewAdmission,
          admissionDate: students.admissionDate,
        })
        .from(studentEnrollments)
        .innerJoin(students, eq(students.id, studentEnrollments.studentId))
        .where(inArray(studentEnrollments.id, assignments.map((a) => a.enrollmentId))),

      exec
        .select({
          id: academicYears.id,
          startDate: academicYears.startDate,
          endDate: academicYears.endDate,
          onMskoolFrom: academicYears.onMskoolFrom,
          billFromStart: feeSessionSettings.billFromStart,
          takenBeforeMskool: feeSessionSettings.takenBeforeMskool,
          dueDay: feeSessionSettings.dueDay,
          chargedMonths: feeSessionSettings.chargedMonths,
        })
        .from(academicYears)
        .leftJoin(
          feeSessionSettings,
          and(
            eq(feeSessionSettings.academicYearId, academicYears.id),
            eq(feeSessionSettings.schoolId, academicYears.schoolId),
          ),
        )
        .where(inArray(academicYears.id, yearIds)),

      exec
        .select({ ...getTableColumns(studentOptionalFeeSubscriptions), headName: feeHeads.name })
        .from(studentOptionalFeeSubscriptions)
        .innerJoin(feeHeads, eq(feeHeads.id, studentOptionalFeeSubscriptions.feeHeadId))
        .where(
          and(
            inArray(studentOptionalFeeSubscriptions.studentId, assignments.map((a) => a.studentId)),
            inArray(studentOptionalFeeSubscriptions.academicYearId, yearIds),
            eq(studentOptionalFeeSubscriptions.status, "active"),
          ),
        ),
    ]);
    const startedOf = new Map(structures.map((r) => [r.id, r.billingStartedAt]));
    const enrollmentOf = new Map(enrollments.map((r) => [r.id, r]));
    const yearOf = new Map(years.map((r) => [r.id, r]));
    const subscriptionsOf = new Map<string, typeof subscriptions>();
    for (const sub of subscriptions) {
      const key = `${sub.studentId}|${sub.academicYearId}`;
      subscriptionsOf.set(key, [...(subscriptionsOf.get(key) ?? []), sub]);
    }

    for (const assignment of assignments) {
      const mine = new Set(plansOf(assignment));
      const enrollment = enrollmentOf.get(assignment.enrollmentId);
      const year = yearOf.get(assignment.academicYearId);
      const awayRanges = options.ignoreAway ? [] : awayRangesOf(enrollment?.leavingHistory ?? [], assignment.pauses);
      const startedAt = startedOf.get(firstPlanOf(assignment)) ?? null;
      const planned = planDues({
        rows: rowsOfPlans(assignment, rows.filter((row) => mine.has(row.feeStructureId))).map(
          (row): ScheduleRow => ({
            ...row,
            frequency: row.frequency as LineFrequency,
            amountCents: toCents(row.amount),
          }),
        ),
        effectiveFrom: assignment.feeEffectiveFrom,
        joiningMonthFullCharge: assignment.joiningMonthFullCharge,
        isNewStudent: assignment.isNewStudent,
        billingStartedOn: startedAt ? istDateOf(startedAt) : null,
        awayRanges,
        takenBefore: takenBeforeFor(
          year,
          enrollment
            ? {
                admissionDate: enrollment.admissionDate,
                enrollmentDate: enrollment.enrollmentDate,
                typedOn: istDateOf(enrollment.createdAt),
                isNewAdmission: enrollment.isNewAdmission,
                admittedAfterStart: Boolean(startedAt && enrollment.createdAt > startedAt),
              }
            : null,
        ),
      });
      out.set(assignment.id, [
        ...planned,
        ...subscriptionDues(
          subscriptionsOf.get(`${assignment.studentId}|${assignment.academicYearId}`) ?? [],
          year,
          assignment.feeEffectiveFrom,
          awayRanges,
        ),
      ]);
    }
    return out;
  }

  async dueDayOf(exec: Executor, schoolId: string, academicYearId: string): Promise<number> {
    const [settings] = await exec
      .select({ dueDay: feeSessionSettings.dueDay })
      .from(feeSessionSettings)
      .where(
        and(
          eq(feeSessionSettings.schoolId, schoolId),
          eq(feeSessionSettings.academicYearId, academicYearId),
        ),
      );
    return settings?.dueDay ?? 1;
  }

  /** A student's concession rules, oldest first. Voided ones stop applying. */
  async concessionRulesOf(exec: Executor, assignmentId: string): Promise<ConcessionRule[]> {
    return (await this.concessionRulesFor(exec, [assignmentId])).get(assignmentId) ?? [];
  }

  private async concessionRulesFor(exec: Executor, assignmentIds: string[]): Promise<Map<string, ConcessionRule[]>> {
    const rows = await exec
      .select({
        id: feeConcessions.id,
        assignmentId: feeConcessions.studentFeeAssignmentId,
        feeHeadId: feeConcessions.feeHeadId,
        validFrom: feeConcessions.validFrom,
        validTo: feeConcessions.validTo,
        calculationType: feeConcessions.calculationType,
        value: feeConcessions.value,
        coveredPeriods: feeConcessions.coveredPeriods,
        coveredShares: feeConcessions.coveredShares,
      })
      .from(feeConcessions)
      .where(
        and(
          inArray(feeConcessions.studentFeeAssignmentId, assignmentIds),
          eq(feeConcessions.status, "active"),
        ),
      )
      .orderBy(asc(feeConcessions.createdAt));
    const out = new Map<string, ConcessionRule[]>();
    for (const row of rows) {
      const rule: ConcessionRule = {
        id: row.id,
        window: { feeHeadId: row.feeHeadId, validFrom: row.validFrom, validTo: row.validTo },
        calculationType: row.calculationType,
        valueCents: toCents(row.value),
        coveredPeriods: row.coveredPeriods,
        fixedShares: row.coveredShares
          ? Object.fromEntries(
              Object.entries(row.coveredShares).map(([key, cents]) => [key, BigInt(cents)]),
            )
          : null,
      };
      out.set(row.assignmentId, [...(out.get(row.assignmentId) ?? []), rule]);
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // The generator
  // -------------------------------------------------------------------------

  /**
   * Idempotent by construction: it works out the student's whole set of dues
   * and inserts with ON CONFLICT DO NOTHING on assignment, head and period, so
   * re-runs fill what is missing and never rewrite what exists.
   *
   * `through` limits which dues are written: only those due on or before that
   * date (see `throughOf` for what leaving it out means). `"all"` forces the
   * whole session. `only` narrows it to the fees somebody paid ahead for. A student
   * who has left, or whose billing is suspended, gets nothing new.
   */
  async generateInstallments(
    scope: DataScope,
    assignmentId: string,
    exec: Executor = db,
    options: { through?: string | "all"; only?: (due: { feeHeadId: string; periodKey: string }) => boolean } = {},
  ): Promise<{ inserted: number; through: string | null }> {
    const done = await this.generateMany(scope, [assignmentId], exec, options);
    const result = done.get(assignmentId);
    if (!result) throw refuse("NOT_FOUND", "Fee assignment not found in this school.");
    return result;
  }

  /**
   * The generator, for one student or many. One transaction, so either all of
   * them get their dues or none does. A record outside the scope is left out of
   * the answer.
   */
  private async generateMany(
    scope: DataScope,
    assignmentIds: string[],
    exec: Executor,
    options: { through?: string | "all"; only?: (due: { feeHeadId: string; periodKey: string }) => boolean },
    touch?: Touch,
  ): Promise<Map<string, { inserted: number; through: string | null }>> {
    if (exec === db) {
      return moneySave("make dues", requireSchoolId(scope), (tx, touch) => this.generateMany(scope, assignmentIds, tx, options, touch));
    }
    const ids = [...new Set(assignmentIds)].sort();
    // The fee records first (`lockFeeRecord`), in id order, before reading them.
    await exec
      .select({ id: studentFeeAssignments.id })
      .from(studentFeeAssignments)
      .where(inArray(studentFeeAssignments.id, ids))
      .orderBy(asc(studentFeeAssignments.id))
      .for("no key update");
    const assignments = await this.assignmentsIn(scope, ids, exec);
    if (assignments.length === 0) return new Map();
    touch?.(...assignments.map((a) => a.studentId));
    // Share-locked, so closing the session can't miss dues made right now; and
    // a closed session gets nothing new.
    const closed = new Set<string>();
    for (const yearId of [...new Set(assignments.filter((a) => a.status === "active").map((a) => a.academicYearId))].sort()) {
      if ((await lockSessionRow(exec, yearId))?.status === "closed") closed.add(yearId);
    }

    const missing = await this.missingDues(exec, assignments, closed, options.through);
    const values = assignments.flatMap((a) => missing.get(a.id)?.rows ?? []).filter((r) => !options.only || options.only(r));
    const result = new Map(
      assignments.map((a) => [a.id, { inserted: 0, through: missing.get(a.id)?.through ?? null }]),
    );
    const conceded = new Set<string>();
    // Postgres takes 65,535 values in one statement; a due has 16.
    for (let i = 0; i < values.length; i += 2000) {
      const inserted = await exec
        .insert(feeInstallments)
        .values(values.slice(i, i + 2000))
        .onConflictDoNothing({
          target: [
            feeInstallments.studentFeeAssignmentId,
            feeInstallments.feeHeadId,
            feeInstallments.periodKey,
          ],
        })
        .returning({
          assignmentId: feeInstallments.studentFeeAssignmentId,
          concessionAmount: feeInstallments.concessionAmount,
        });
      for (const row of inserted) {
        const of = row.assignmentId ? result.get(row.assignmentId) : undefined;
        if (!of || !row.assignmentId) continue;
        of.inserted += 1;
        if (toCents(row.concessionAmount) > 0n) conceded.add(row.assignmentId);
      }
    }
    // Kept on the concession, so these dues stay covered from now on.
    for (const [id, keys] of assignments.flatMap((a) => missing.get(a.id)?.covers ?? [])) {
      await exec
        .update(feeConcessions)
        .set({ coveredPeriods: sql`${feeConcessions.coveredPeriods} || ${JSON.stringify(keys)}::jsonb` })
        .where(eq(feeConcessions.id, id));
    }
    await syncConcessionLedgers(exec, [...conceded]);
    return result;
  }

  /**
   * A session's fees that should exist and don't, for closing it: what isn't
   * billed by then is never asked for. All of them, not those dated inside the
   * session: billing started late dates its dues late. `write` bills them. Runs in
   * the caller's transaction, which holds the session row.
   */
  async billRestOf(
    tx: Tx,
    touch: Touch,
    scope: DataScope,
    year: { id: string },
    write: boolean,
  ): Promise<{ fees: number; cents: bigint }> {
    const rows = await tx
      .select({ id: studentFeeAssignments.id })
      .from(studentFeeAssignments)
      .where(
        and(
          eq(studentFeeAssignments.schoolId, requireSchoolId(scope)),
          eq(studentFeeAssignments.academicYearId, year.id),
          eq(studentFeeAssignments.status, "active"),
        ),
      )
      .orderBy(asc(studentFeeAssignments.id));
    let fees = 0;
    let cents = 0n;
    const short: string[] = [];
    for (let i = 0; i < rows.length; i += DUES_READ_GROUP) {
      const group = await this.assignmentsIn(scope, rows.slice(i, i + DUES_READ_GROUP).map((r) => r.id), tx);
      for (const [id, one] of await this.missingDues(tx, group, new Set(), "all")) {
        // A fee priced at zero isn't money left behind.
        const owed = one.rows.filter((r) => toCents(r.netAmount) > 0n);
        if (owed.length === 0) continue;
        short.push(id);
        fees += owed.length;
        for (const r of owed) cents += toCents(r.netAmount);
      }
    }
    if (write && short.length > 0) await this.generateMany(scope, short, tx, { through: "all" }, touch);
    return { fees, cents };
  }

  /**
   * The school now brings fees in from the session's start, though some students
   * were billed from the day it joined (ADR-113). Their fees start earlier and the
   * months between are made. Nothing already billed changes: the start only ever
   * moves back. A start day someone picked by hand is left as it is.
   */
  async startEarlier(tx: Tx, touch: Touch, scope: DataScope, year: { id: string; startDate: string; onMskoolFrom: string | null }): Promise<{ classIds: string[]; students: number }> {
    const schoolId = requireSchoolId(scope);
    const rows = await tx
      .select({
        assignment: studentFeeAssignments,
        startedAt: feeStructures.billingStartedAt,
        classId: studentEnrollments.classId,
        admissionDate: students.admissionDate,
        enrollmentDate: studentEnrollments.enrollmentDate,
        createdAt: studentEnrollments.createdAt,
        isNewAdmission: studentEnrollments.isNewAdmission,
      })
      .from(studentFeeAssignments)
      .innerJoin(studentEnrollments, eq(studentEnrollments.id, studentFeeAssignments.enrollmentId))
      .innerJoin(students, eq(students.id, studentFeeAssignments.studentId))
      .innerJoin(feeStructures, eq(feeStructures.id, studentFeeAssignments.feeStructureId))
      .where(
        and(
          eq(studentFeeAssignments.schoolId, schoolId),
          eq(studentFeeAssignments.academicYearId, year.id),
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
        ),
      )
      .orderBy(asc(studentFeeAssignments.id))
      .for("no key update", { of: studentFeeAssignments });
    if (rows.length === 0) return { classIds: [], students: 0 };

    const past = await this.pastOf(tx, schoolId, rows.map((r) => r.assignment.studentId), year.id);
    const joined = { ...year, billFromStart: false };
    const start = { ...year, billFromStart: true };
    // Everyone going to the same day is one update.
    const groups = new Map<string, { from: string; isNew: boolean; ids: string[] }>();
    for (const r of rows) {
      const facts = { earlier: past.earlier.has(r.assignment.studentId), billedBefore: past.billedBefore };
      const was = decideBilling(r, r.startedAt, joined, facts);
      const now = decideBilling(r, r.startedAt, start, facts);
      const byHand = r.assignment.feeEffectiveFrom !== was.effectiveFrom;
      const from = !byHand && now.effectiveFrom < r.assignment.feeEffectiveFrom ? now.effectiveFrom : r.assignment.feeEffectiveFrom;
      // Joined in July: here before the school joined mskool, but new this session.
      const isNew = r.assignment.isNewStudent || (now.isNewStudent && r.isNewAdmission === null && !newIsAGuess(r, start, facts));
      if (from === r.assignment.feeEffectiveFrom && isNew === r.assignment.isNewStudent) continue;
      const key = `${from}|${isNew}`;
      const group = groups.get(key) ?? { from, isNew, ids: [] };
      group.ids.push(r.assignment.id);
      groups.set(key, group);
    }
    const percents = await tx
      .select()
      .from(feeConcessions)
      .where(
        and(
          inArray(feeConcessions.studentFeeAssignmentId, [...groups.values()].flatMap((g) => g.ids)),
          eq(feeConcessions.status, "active"),
          eq(feeConcessions.calculationType, "percentage"),
        ),
      );
    const conceded = new Set(percents.map((p) => p.studentFeeAssignmentId));
    const were = await this.plansFor(tx, rows.map((r) => r.assignment).filter((a) => conceded.has(a.id)));

    for (const g of groups.values()) {
      await tx.update(studentFeeAssignments).set({ feeEffectiveFrom: g.from, isNewStudent: g.isNew }).where(inArray(studentFeeAssignments.id, g.ids));
    }
    // "10% off" covers the months it was given for, by name. The ones that now come
    // before them are covered too, when its own dates reach back that far.
    if (percents.length > 0) {
      const are = await this.plansFor(tx, await this.assignmentsIn(scope, [...conceded], tx));
      for (const p of percents) {
        const had = new Set((were.get(p.studentFeeAssignmentId) ?? []).map((d) => concessionKey(d.feeHeadId, d.periodKey)));
        const fresh = (are.get(p.studentFeeAssignmentId) ?? []).filter((d) => !had.has(concessionKey(d.feeHeadId, d.periodKey)));
        const more = coveredPeriodsFor(fresh, new Set(), p).filter((key) => !p.coveredPeriods.includes(key));
        if (more.length === 0) continue;
        await tx.update(feeConcessions).set({ coveredPeriods: [...p.coveredPeriods, ...more] }).where(eq(feeConcessions.id, p.id));
      }
    }

    const ids = rows.map((r) => r.assignment.id);
    for (let i = 0; i < ids.length; i += DUES_READ_GROUP) {
      await this.generateMany(scope, ids.slice(i, i + DUES_READ_GROUP), tx, {}, touch);
    }
    return { classIds: [...new Set(rows.map((r) => r.classId))], students: rows.length };
  }

  private async assignmentsIn(scope: DataScope, ids: string[], exec: Executor) {
    return exec
      .select()
      .from(studentFeeAssignments)
      .where(and(inArray(studentFeeAssignments.id, ids), scopeWhere(atSchoolLevel(scope), ASSIGNMENT_SCOPE)))
      .orderBy(asc(studentFeeAssignments.id));
  }

  /**
   * The dues each student should have by their cut-off and doesn't, and which of
   * them each percentage concession newly covers. Reads only.
   */
  private async missingDues(
    exec: Executor,
    assignments: AssignmentRow[],
    closed: Set<string>,
    requested: string | "all" | undefined,
  ): Promise<Map<string, MissingDues>> {
    const throughs = await this.throughOf(exec, assignments, requested);
    const out = new Map<string, MissingDues>(
      assignments.map((a) => [a.id, { through: throughs.get(a.id) ?? null, rows: [], covers: [] }]),
    );
    const billable = assignments.filter((a) => a.status === "active" && !closed.has(a.academicYearId));
    if (billable.length === 0) return out;
    const gone = new Set(
      (
        await exec
          .select({ id: studentEnrollments.id, status: studentEnrollments.enrollmentStatus })
          .from(studentEnrollments)
          .where(inArray(studentEnrollments.id, billable.map((a) => a.enrollmentId)))
      )
        .filter((e) => !(ENROLLED_STATUSES as readonly string[]).includes(e.status))
        .map((e) => e.id),
    );
    const here = billable.filter((a) => !gone.has(a.enrollmentId));
    if (here.length === 0) return out;

    const ids = here.map((a) => a.id);
    const [plans, rules, created] = await Promise.all([
      this.plansFor(exec, here),
      this.concessionRulesFor(exec, ids),
      exec
        .select({
          assignmentId: feeInstallments.studentFeeAssignmentId,
          feeHeadId: feeInstallments.feeHeadId,
          periodKey: feeInstallments.periodKey,
          amount: feeInstallments.amount,
        })
        .from(feeInstallments)
        .where(inArray(feeInstallments.studentFeeAssignmentId, ids)),
    ]);
    const createdOf = new Map<string, typeof created>();
    for (const row of created) {
      if (!row.assignmentId) continue;
      const list = createdOf.get(row.assignmentId);
      if (list) list.push(row);
      else createdOf.set(row.assignmentId, [row]);
    }

    const wanted = here.flatMap((assignment) => {
      const plan = plans.get(assignment.id) ?? [];
      const through = throughs.get(assignment.id) ?? null;
      const have = createdOf.get(assignment.id) ?? [];
      // Only what isn't there yet. The insert would skip a period already
      // created, but the database checks a row before it looks for the conflict: a
      // concession worked out on the old price of a created due, on a schedule since
      // made cheaper, was refused, and with it every later month for that student.
      const exists = new Set(have.map((row) => concessionKey(row.feeHeadId, row.periodKey)));
      const due = plan.filter(
        (d) => !exists.has(concessionKey(d.feeHeadId, d.periodKey)) && (!through || d.dueDate <= through),
      );
      if (due.length === 0) return [];
      const amounts = new Map(
        plan.map((d) => [concessionKey(d.feeHeadId, d.periodKey), d.amountCents]),
      );
      for (const row of have) {
        amounts.set(concessionKey(row.feeHeadId, row.periodKey), toCents(row.amount));
      }
      const given = rules.get(assignment.id) ?? [];
      const reaching = coverNewDues(given, plan, exists);
      const shares = concessionShares(
        reaching,
        [...amounts.entries()].map(([key, amountCents]) => ({ key, amountCents })),
      );
      const making = new Set(due.map((d) => concessionKey(d.feeHeadId, d.periodKey)));
      const covers = reaching.flatMap((rule, i): [string, string[]][] => {
        const more = rule.coveredPeriods.slice(given[i]?.coveredPeriods.length ?? 0).filter((key) => making.has(key));
        return rule.id && more.length > 0 ? [[rule.id, more]] : [];
      });
      return [{ assignment, due, shares, covers }];
    });
    if (wanted.length === 0) return out;

    const floors = await this.notLateBefore(exec, [...new Set(wanted.map((w) => w.assignment.feeStructureId))]);
    for (const { assignment, due, shares, covers } of wanted) {
      out.get(assignment.id)?.covers.push(...covers);
      const floor = floors.get(assignment.feeStructureId);
      const rows = due.map((d) => {
        const share = shares.get(concessionKey(d.feeHeadId, d.periodKey)) ?? 0n;
        return {
          organizationId: assignment.organizationId,
          schoolId: assignment.schoolId,
          studentFeeAssignmentId: assignment.id,
          studentId: assignment.studentId,
          academicYearId: assignment.academicYearId,
          feeHeadId: d.feeHeadId,
          periodKey: d.periodKey,
          description: d.description,
          amount: fromCents(d.amountCents),
          concessionAmount: fromCents(share),
          netAmount: fromCents(d.amountCents - share),
          dueDate: floor && d.dueDate < floor ? floor : d.dueDate,
          periodMonth: d.periodMonth,
          periodYear: d.periodYear,
          termId: d.termId,
        };
      });
      out.get(assignment.id)?.rows.push(...rows);
    }
    return out;
  }

  /**
   * Writes every concession's share onto dues that have never been paid. Money
   * already received is not renegotiated, so a due with any payment, or that is
   * waived or cancelled, keeps what it has. A due already created keeps its own
   * amount, so shares are worked out from that amount, not today's schedule.
   */
  async recomputeAssignmentConcessions(
    scope: DataScope,
    assignmentId: string,
    exec?: Tx,
  ): Promise<{ recomputed: true }> {
    const run = async (tx: Tx, touch?: Touch) => {
      await lockFeeRecord(tx, assignmentId);
      const [assignment] = await tx
        .select()
        .from(studentFeeAssignments)
        .where(
          and(
            eq(studentFeeAssignments.id, assignmentId),
            scopeWhere(atSchoolLevel(scope), ASSIGNMENT_SCOPE),
          ),
        );
      if (!assignment) {
        throw refuse("NOT_FOUND", "Fee assignment not found in this school.");
      }

      touch?.(assignment.studentId);
      const locked = await tx
        .select({
          id: feeInstallments.id,
          feeHeadId: feeInstallments.feeHeadId,
          periodKey: feeInstallments.periodKey,
          amount: feeInstallments.amount,
          discountAmount: feeInstallments.discountAmount,
          paidAmount: feeInstallments.paidAmount,
          paymentStatus: feeInstallments.paymentStatus,
        })
        .from(feeInstallments)
        .where(eq(feeInstallments.studentFeeAssignmentId, assignment.id))
        .orderBy(asc(feeInstallments.id))
        .for("update");

      const plan = await this.planFor(tx, assignment);
      const amounts = new Map(
        plan.map((d) => [concessionKey(d.feeHeadId, d.periodKey), d.amountCents]),
      );
      for (const row of locked) {
        amounts.set(concessionKey(row.feeHeadId, row.periodKey), toCents(row.amount));
      }
      const shares = concessionShares(
        await this.concessionRulesOf(tx, assignment.id),
        [...amounts.entries()].map(([key, amountCents]) => ({ key, amountCents })),
      );

      for (const row of locked) {
        if (row.paymentStatus !== "unpaid" || toCents(row.paidAmount) !== 0n) continue;
        const amountCents = toCents(row.amount);
        const discountCents = toCents(row.discountAmount);
        const room = amountCents - discountCents;
        const raw = shares.get(concessionKey(row.feeHeadId, row.periodKey)) ?? 0n;
        const share = raw > room ? room : raw;
        await tx
          .update(feeInstallments)
          .set({
            concessionAmount: fromCents(share),
            netAmount: fromCents(room - share),
          })
          .where(eq(feeInstallments.id, row.id));
      }
      await syncConcessionLedger(tx, assignment.id);
    };

    if (exec) await run(exec);
    else await moneySave("recompute concessions", requireSchoolId(scope), run);
    return { recomputed: true };
  }

  /**
   * After dues became owed again (a payment undone, a cancelled month back):
   * a concession withdrawn while they weren't owed comes off them now, as
   * withdrawing promises ("dues not yet paid go back to full"). Left alone, it
   * would go at the next change to any concession, with nobody looking. A closed
   * session stays as it was. Call `lockFeeRecord` and `lockDuesOf` before changing
   * any due, then this.
   */
  async settleConcessions(exec: Executor, assignmentId: string): Promise<void> {
    const [record] = await exec
      .select({ organizationId: studentFeeAssignments.organizationId, schoolId: studentFeeAssignments.schoolId })
      .from(studentFeeAssignments)
      .innerJoin(academicYears, eq(academicYears.id, studentFeeAssignments.academicYearId))
      .where(
        and(
          eq(studentFeeAssignments.id, assignmentId),
          ne(academicYears.status, "closed"),
          exists(
            exec
              .select({ one: sql`1` })
              .from(feeConcessions)
              .where(eq(feeConcessions.studentFeeAssignmentId, assignmentId)),
          ),
        ),
      );
    if (!record) return;
    await this.recomputeAssignmentConcessions({ ...record, classId: null, sectionId: null }, assignmentId, exec as Tx);
  }

  // -------------------------------------------------------------------------
  // Previous dues
  // -------------------------------------------------------------------------

  /**
   * Records dues from before this session: from an earlier session, or with no
   * origin when they predate the school's use of the app. Writes the
   * `opening_balance` ledger row in the SAME transaction. The student and the
   * sessions are re-read through the caller's scope, because a foreign key
   * proves a row exists, not that it belongs here.
   */
  async createOpeningBalance(
    scope: DataScope,
    input: CreateOpeningBalanceInput,
    actorId: string | null,
    outer?: Tx,
  ) {
    const schoolId = requireSchoolId(scope);
    const originId = input.originAcademicYearId ?? null;

    if (input.academicYearId === originId) {
      throw refuse("BAD_REQUEST", "An opening balance cannot originate from the year it lands in.");
    }
    if (toCents(input.amount) <= 0n) {
      throw refuse("BAD_REQUEST", "Enter an amount above zero.");
    }

    return moneySave("add previous dues", schoolId, async (tx, touch) => {
      const [balance] = await this.openingBalancesIn(tx, touch, scope, { academicYearId: input.academicYearId, originId }, [input], actorId);
      if (!balance) throw new Error("Failed to record the previous dues.");
      return balance;
    }, outer);
  }

  /**
   * Previous dues for many students of one session, 25 in each save (ADR-127). A
   * student who can't have them is named with the reason; everybody else is saved.
   */
  async createOpeningBalances(
    scope: DataScope,
    input: { academicYearId: string; rows: { studentId: string; amount: string }[] },
    actorId: string | null,
  ): Promise<{ saved: string[]; failed: { studentId: string; message: string }[] }> {
    const schoolId = requireSchoolId(scope);
    const saved: string[] = [];
    const failed: { studentId: string; message: string }[] = [];
    await inHalves(
      input.rows,
      BILL_GROUP,
      async (group) => {
        await moneySave("add previous dues", schoolId, (tx, touch) =>
          this.openingBalancesIn(tx, touch, scope, { academicYearId: input.academicYearId, originId: null }, group, actorId),
        );
        saved.push(...group.map((g) => g.studentId));
      },
      (row, error) => {
        const known = error instanceof Error && error.name === "ServiceRefusal";
        if (!known) console.error("[fees] previous dues not saved:", error);
        failed.push({ studentId: row.studentId, message: known ? error.message : "Couldn't save this one. Try again." });
      },
    );
    return { saved, failed };
  }

  /** The dues and their ledger rows, for students of one session. All of them or none. */
  private async openingBalancesIn(
    tx: Tx,
    touch: Touch,
    scope: DataScope,
    at: { academicYearId: string; originId: string | null },
    rows: { studentId: string; amount: string; description?: string | null }[],
    actorId: string | null,
  ) {
    const schoolId = requireSchoolId(scope);
    const studentIds = rows.map((r) => r.studentId);
    if (rows.some((r) => toCents(r.amount) <= 0n)) {
      throw refuse("BAD_REQUEST", "Enter an amount above zero.");
    }
    touch(...studentIds);
    const yearIds = at.originId ? [at.academicYearId, at.originId] : [at.academicYearId];
    const [here, years] = await Promise.all([
      tx
        .select({ id: students.id })
        .from(students)
        .where(and(inArray(students.id, studentIds), eq(students.schoolId, schoolId))),
      tx
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(and(inArray(academicYears.id, yearIds), eq(academicYears.schoolId, schoolId))),
    ]);
    // Named twice counts as not found: one student, one entry.
    if (here.length !== rows.length) {
      throw refuse("BAD_REQUEST", "Student not found in this school.");
    }
    if (years.length !== yearIds.length) {
      throw refuse("BAD_REQUEST", "Academic year not found in this school.");
    }
    await assertSessionOpen(tx, at.academicYearId);

    const existing = await tx
      .select({ id: openingBalances.id, studentId: openingBalances.studentId, status: openingBalances.status })
      .from(openingBalances)
      .where(
        and(
          inArray(openingBalances.studentId, studentIds),
          eq(openingBalances.academicYearId, at.academicYearId),
          at.originId
            ? eq(openingBalances.originAcademicYearId, at.originId)
            : isNull(openingBalances.originAcademicYearId),
          isNull(openingBalances.sourcePaymentId),
        ),
      )
      .orderBy(asc(openingBalances.id))
      // Two people re-entering a cancelled entry at once: the second waits,
      // finds it live and is refused, so the ledger counts it once.
      .for("update");
    const taken = () =>
      refuse("CONFLICT", "This student already has previous dues recorded. Cancel that entry to correct it.");
    if (existing.some((e) => e.status !== "cancelled")) throw taken();

    const idOf = new Map(existing.map((e) => [e.studentId, e.id]));
    const values = (r: (typeof rows)[number]) => ({
      amount: r.amount,
      description: r.description ?? null,
      paidAmount: "0",
      status: "unpaid" as const,
    });
    const fresh = rows.filter((r) => !idOf.has(r.studentId));
    const [again, made] = await Promise.all([
      Promise.all(
        rows
          .filter((r) => idOf.has(r.studentId))
          .map((r) =>
            tx
              .update(openingBalances)
              .set(values(r))
              .where(eq(openingBalances.id, idOf.get(r.studentId)!))
              .returning(),
          ),
      ),
      fresh.length === 0
        ? []
        : tx
            .insert(openingBalances)
            .values(
              fresh.map((r) => ({
                ...values(r),
                organizationId: scope.organizationId,
                schoolId,
                studentId: r.studentId,
                academicYearId: at.academicYearId,
                originAcademicYearId: at.originId,
                createdBy: actorId,
              })),
            )
            // Entered by someone else in the same moment.
            .onConflictDoNothing()
            .returning(),
    ]);
    const balances = [...again.flat(), ...made];
    if (balances.length !== rows.length) throw taken();

    await tx.insert(financialTransactions).values(
      balances.map((balance) => ({
        organizationId: scope.organizationId,
        schoolId,
        studentId: balance.studentId,
        academicYearId: at.academicYearId,
        transactionType: "opening_balance" as const,
        direction: "credit" as const,
        amount: balance.amount,
        referenceId: balance.id,
        referenceTable: "opening_balances",
        description: balance.description ?? "Opening balance carried forward",
        transactionDate: todayInIst(),
        createdBy: actorId,
      })),
    );
    return balances;
  }

  /**
   * Cancels previous dues entered by mistake, so the right amount can be
   * entered. Only when nothing has been paid on it: money received is corrected
   * through a refund first. The ledger gets an offsetting row (hard rule 3).
   */
  async cancelOpeningBalance(
    scope: DataScope,
    input: VoidOpeningBalanceInput & { id: string },
    actorId: string,
  ) {
    return moneySave("cancel previous dues", requireSchoolId(scope), async (tx, touch) => {
      const [balance] = await tx
        .select()
        .from(openingBalances)
        .where(
          and(
            eq(openingBalances.id, input.id),
            scopeWhere(atSchoolLevel(scope), OPENING_BALANCE_SCOPE),
          ),
        )
        .for("update");
      if (!balance) {
        throw refuse("NOT_FOUND", "Previous dues entry not found.");
      }
      touch(balance.studentId);
      if (balance.status === "cancelled") {
        throw refuse("CONFLICT", "This entry was already cancelled.");
      }
      await assertSessionOpen(tx, balance.academicYearId);
      if (toCents(balance.paidAmount) !== 0n) {
        throw refuse(
          "CONFLICT",
          "Money was already paid on this entry. Refund that payment before cancelling it.",
        );
      }
      const [updated] = await tx
        .update(openingBalances)
        .set({ status: "cancelled" })
        .where(eq(openingBalances.id, balance.id))
        .returning();
      await tx.insert(financialTransactions).values({
        organizationId: balance.organizationId,
        schoolId: balance.schoolId,
        studentId: balance.studentId,
        academicYearId: balance.academicYearId,
        transactionType: "opening_balance",
        direction: "debit",
        amount: balance.amount,
        referenceId: balance.id,
        referenceTable: "opening_balances",
        description: `Previous dues cancelled: ${input.reason}`,
        transactionDate: todayInIst(),
        createdBy: actorId,
      });
      return updated ?? null;
    });
  }

  /** The year's opening balances: the accountant's carry-forward view. */
  async listOpeningBalances(
    scopes: DataScope[],
    academicYearId: string,
    studentId?: string,
  ) {
    return db
      .select()
      .from(openingBalances)
      .where(
        and(
          scopeWhere(scopes.map(atSchoolLevel), OPENING_BALANCE_SCOPE),
          eq(openingBalances.academicYearId, academicYearId),
          studentId ? eq(openingBalances.studentId, studentId) : undefined,
          ne(openingBalances.status, "cancelled"),
        ),
      )
      .orderBy(asc(openingBalances.createdAt));
  }

  // -------------------------------------------------------------------------
  // One-off charges and due corrections
  // -------------------------------------------------------------------------

  /**
   * A bill that is not part of any fee structure: a dress, a notebook, a
   * damage fine. It is an ordinary due, so it collects on an ordinary receipt,
   * but it never attracts a late fee. The student needs no fee record.
   */
  async createOneOffCharge(
    scope: DataScope,
    input: Omit<CreateOneOffChargeInput, "paid">,
    exec: Tx | typeof db = db,
    // `notify: false` when the charge is paid on the spot: the receipt tells the family.
    // `alreadyPaid`: from a paper receipt, so it goes in even as the session closes.
    opts: { notify?: boolean; alreadyPaid?: boolean } = {},
  ) {
    const schoolId = requireSchoolId(scope);
    if (toCents(input.amount) <= 0n) {
      throw refuse("BAD_REQUEST", "Enter an amount above zero.");
    }
    return moneySave("add a one-off charge", schoolId, async (tx, touch) => {
      touch(input.studentId);
      const [student] = await tx
        .select({ id: students.id })
        .from(students)
        .where(and(eq(students.id, input.studentId), eq(students.schoolId, schoolId)));
      if (!student) {
        throw refuse("BAD_REQUEST", "Student not found in this school.");
      }
      const headId = input.feeHeadId ?? (await this.oneOffHeadOf(tx, scope));
      const [head] = await tx
        .select({ id: feeHeads.id })
        .from(feeHeads)
        .where(
          and(
            eq(feeHeads.id, headId),
            eq(feeHeads.schoolId, schoolId),
            eq(feeHeads.isActive, true),
          ),
        );
      if (!head) {
        throw refuse("BAD_REQUEST", "Fee type not found in this school.");
      }
      const [year] = await tx
        .select({
          id: academicYears.id,
          startDate: academicYears.startDate,
          endDate: academicYears.endDate,
        })
        .from(academicYears)
        .where(
          and(eq(academicYears.id, input.academicYearId), eq(academicYears.schoolId, schoolId)),
        );
      if (!year) {
        throw refuse("BAD_REQUEST", "Academic year not found in this school.");
      }
      await assertSessionOpen(tx, year.id, opts.alreadyPaid ? "write" : "bill");
      if (input.dueDate && (input.dueDate < year.startDate || input.dueDate > year.endDate)) {
        throw refuse("BAD_REQUEST", "The charge's date has to be inside the session.");
      }

      const [assignment] = await tx
        .select({ id: studentFeeAssignments.id })
        .from(studentFeeAssignments)
        .where(
          and(
            eq(studentFeeAssignments.studentId, input.studentId),
            eq(studentFeeAssignments.academicYearId, year.id),
          ),
        );

      const dueDate = input.dueDate ?? todayInIst();
      const periodKey = `one:${input.clientReference ?? randomUUID()}`;
      if (input.clientReference) {
        const [already] = await tx
          .select()
          .from(feeInstallments)
          .where(
            and(
              eq(feeInstallments.studentId, input.studentId),
              eq(feeInstallments.academicYearId, year.id),
              eq(feeInstallments.periodKey, periodKey),
            ),
          );
        if (already) {
          if (already.description === input.description && toCents(already.amount) === toCents(input.amount)) {
            return already;
          }
          throw refuse(
            "CONFLICT",
            `The charge before this was saved: ${already.description} for ₹${already.amount}. This one was not.`,
          );
        }
      }
      const [due] = await tx
        .insert(feeInstallments)
        .values({
          organizationId: scope.organizationId,
          schoolId,
          studentFeeAssignmentId: assignment?.id ?? null,
          studentId: input.studentId,
          academicYearId: year.id,
          feeHeadId: head.id,
          periodKey,
          description: input.description,
          amount: input.amount,
          netAmount: input.amount,
          dueDate,
          lateFeeExempt: true,
        })
        .returning();
      if (due && opts.notify !== false) {
        // Label and date only: amounts stay out of notification text.
        await notificationService.emit(tx, {
          kind: "fees.charge_added",
          organizationId: scope.organizationId,
          schoolId,
          studentId: input.studentId,
          sourceId: due.id,
          params: { label: input.description, dueDate },
          dedupeKey: `fees.charge_added:${due.id}`,
        });
      }
      return due ?? null;
    }, exec);
  }

  /**
   * The hidden fee type one-off charges go under: every due needs a fee type, but
   * staff only say what the charge is for. Made the first time a school needs it.
   */
  private async oneOffHeadOf(tx: Tx, scope: DataScope): Promise<string> {
    const schoolId = requireSchoolId(scope);
    const find = async () => {
      const [row] = await tx
        .select({ id: feeHeads.id })
        .from(feeHeads)
        .where(and(eq(feeHeads.schoolId, schoolId), eq(feeHeads.isSystem, true)));
      return row?.id ?? null;
    };
    const existing = await find();
    if (existing) return existing;
    // A school may already have its own type by this name, so the hidden one
    // tries a second name rather than taking theirs over.
    for (const name of ["One-off charges", "One-off charges (app)"]) {
      const [made] = await tx
        .insert(feeHeads)
        .values({
          organizationId: scope.organizationId,
          schoolId,
          name,
          category: "fine",
          isSystem: true,
        })
        .onConflictDoNothing()
        .returning({ id: feeHeads.id });
      if (made) return made.id;
      // Another request may have just made the hidden one.
      const raced = await find();
      if (raced) return raced;
    }
    throw refuse("CONFLICT", "Couldn't set up one-off charges for this school. Please try again.");
  }

  /**
   * Cancels a due created by mistake. Never-paid only: money received is
   * corrected through a refund. Unlike a waiver, nothing was forgiven, so the
   * ledger is not involved.
   */
  async cancelDue(scope: DataScope, installmentId: string) {
    return moneySave("cancel a due", requireSchoolId(scope), async (tx, touch) => {
      const [due] = await tx
        .select()
        .from(feeInstallments)
        .where(
          and(
            eq(feeInstallments.id, installmentId),
            scopeWhere(atSchoolLevel(scope), INSTALLMENT_SCOPE),
          ),
        )
        .for("update");
      if (!due) {
        throw refuse("NOT_FOUND", "Due not found in this school.");
      }
      touch(due.studentId);
      if (due.paymentStatus !== "unpaid" || toCents(due.paidAmount) !== 0n) {
        throw refuse(
          "CONFLICT",
          "Only a due with no payment on it can be cancelled. Refund the payment first.",
        );
      }
      await assertSessionOpen(tx, due.academicYearId);
      const [updated] = await tx
        .update(feeInstallments)
        .set({ paymentStatus: "cancelled", cancelReason: "staff", cancelledAt: new Date() })
        .where(eq(feeInstallments.id, due.id))
        .returning();
      if (due.studentFeeAssignmentId) await syncConcessionLedger(tx, due.studentFeeAssignmentId);
      return updated ?? null;
    });
  }

  /**
   * Decision 3: a due staff cancelled by hand can be owed again, with a note
   * saying why. Only "staff" cancellations: the automatic ones (left, paused,
   * service stopped, not new) are undone by undoing their cause. Refused for a
   * period the student was wholly away for.
   */
  async restoreDue(scope: DataScope, installmentId: string, note: string, actorId: string) {
    const why = note.trim();
    if (why.length < 3) throw refuse("BAD_REQUEST", "Say why this due is owed again.");
    return moneySave("charge a due again", requireSchoolId(scope), async (tx, touch) => {
      const [found] = await tx
        .select({ recordId: feeInstallments.studentFeeAssignmentId, academicYearId: feeInstallments.academicYearId })
        .from(feeInstallments)
        .where(
          and(
            eq(feeInstallments.id, installmentId),
            scopeWhere(atSchoolLevel(scope), INSTALLMENT_SCOPE),
          ),
        );
      if (!found) throw refuse("NOT_FOUND", "Due not found in this school.");
      // The order every fee write locks in: session, fee record, due.
      await assertSessionOpen(tx, found.academicYearId);
      if (found.recordId) {
        await lockFeeRecord(tx, found.recordId);
        await lockDuesOf(tx, found.recordId);
      }
      const [due] = await tx.select().from(feeInstallments).where(eq(feeInstallments.id, installmentId)).for("update");
      if (!due) throw refuse("NOT_FOUND", "Due not found in this school.");
      touch(due.studentId);
      if (due.paymentStatus !== "cancelled") throw refuse("CONFLICT", "This due isn't cancelled.");
      if (due.cancelReason !== "staff") {
        throw refuse(
          "CONFLICT",
          "This due was cancelled automatically (the student left, was paused, stopped a service, or isn't a new admission). Undo that instead.",
        );
      }
      if (due.studentFeeAssignmentId) {
        const lines = await tx
          .select({ whoPays: feeStructureLines.whoPays })
          .from(studentFeeAssignments)
          .innerJoin(feeStructureLines, eq(feeStructureLines.feeStructureId, studentFeeAssignments.feeStructureId))
          .where(
            and(
              eq(studentFeeAssignments.id, due.studentFeeAssignmentId),
              eq(studentFeeAssignments.isNewStudent, false),
              eq(feeStructureLines.feeHeadId, due.feeHeadId),
            ),
          );
        if (lines.length > 0 && lines.every((l) => l.whoPays === "new_students")) {
          throw refuse("CONFLICT", "This fee is only for new students. Mark the student as a new admission first.");
        }
        const reopened = await tx
          .update(feeInstallments)
          .set({ paymentStatus: "unpaid", cancelReason: null, cancelledAt: null })
          .where(eq(feeInstallments.id, due.id))
          .returning({ id: feeInstallments.id });
        // The same test refunds use: back to unpaid, then cancelled again if it
        // is for time away.
        const away = await cancelReopenedForTimeAway(tx, reopened.map((r) => r.id));
        if (away.size > 0) {
          const [now] = await tx
            .select({ reason: feeInstallments.cancelReason })
            .from(feeInstallments)
            .where(eq(feeInstallments.id, due.id));
          throw refuse(
            "CONFLICT",
            now?.reason === "moved"
              ? "This due is from the fee plan the student was on before, so it isn't owed."
              : now?.reason === "service_stopped"
                ? "This service was stopped before this month, so it isn't owed. Start the service again instead."
                : "The student was away for all of this period, so it isn't owed.",
          );
        }
      }
      const [updated] = await tx
        .update(feeInstallments)
        .set({
          paymentStatus: "unpaid",
          cancelReason: null,
          cancelledAt: null,
          restoredAt: new Date(),
          restoredBy: actorId,
          restoreNote: why,
        })
        .where(eq(feeInstallments.id, due.id))
        .returning();
      if (!due.studentFeeAssignmentId) return updated ?? null;
      await this.settleConcessions(tx, due.studentFeeAssignmentId);
      await syncConcessionLedger(tx, due.studentFeeAssignmentId, actorId);
      const [now] = await tx.select().from(feeInstallments).where(eq(feeInstallments.id, due.id));
      return now ?? null;
    });
  }

  // -------------------------------------------------------------------------
  // Leaving, rejoining, suspending
  // -------------------------------------------------------------------------

  /**
   * A student left: dues for periods that start after the leaving date stop
   * being owed, if nothing was paid on them. A period they were there for any
   * part of stays owed (decision 4). One-off charges stay (decision 6). Each
   * cancelled due is marked "left", so rejoining can reopen exactly those.
   */
  async cancelDuesAfterLeaving(exec: Executor, enrollmentId: string, leftOn: string) {
    const [assignment] = await exec
      .select({ id: studentFeeAssignments.id, academicYearId: studentFeeAssignments.academicYearId })
      .from(studentFeeAssignments)
      .where(eq(studentFeeAssignments.enrollmentId, enrollmentId));
    if (!assignment) return;
    // A closed session's fees are frozen: the student can still be marked left
    // (say, not promoted), and nothing in that session changes.
    if ((await lockSessionRow(exec, assignment.academicYearId))?.status === "closed") return;
    await lockFeeRecord(exec, assignment.id);
    await cancelDuesStartingAfter(exec, assignment, leftOn, "left");
  }

  /**
   * A student came back: every due leaving cancelled for a period they are back
   * for any part of is owed again, and the generator adds any period not created
   * while they were away. Periods wholly inside the time away stay cancelled.
   */
  async reopenDuesOnRejoining(exec: Executor, scope: DataScope, enrollmentId: string) {
    const [assignment] = await exec
      .select({ id: studentFeeAssignments.id, academicYearId: studentFeeAssignments.academicYearId })
      .from(studentFeeAssignments)
      .where(eq(studentFeeAssignments.enrollmentId, enrollmentId));
    if (!assignment) return;
    // Rejoining after the session closed changes nothing in it.
    if ((await lockSessionRow(exec, assignment.academicYearId))?.status === "closed") return;
    await lockFeeRecord(exec, assignment.id);
    await reopenDuesCancelledFor(exec, assignment, "left", todayInIst());
    await this.generateInstallments(scope, assignment.id, exec);
  }

  /**
   * Corrects whether a student is a new admission (decision 13). Turning it on
   * creates (or reopens) the new-students-only dues; turning it off cancels the
   * unpaid ones as "not_new". Refused once any of them has money on it, so a
   * paid admission fee is never quietly undone.
   */
  async setNewStudent(scope: DataScope, assignmentId: string, isNewStudent: boolean) {
    return moneySave("change new or old student", requireSchoolId(scope), async (tx, touch) => {
      // The enrollment first, then the fee record: the order leaving and
      // rejoining take them, so the two can't block each other.
      const [record] = await tx
        .select({ enrollmentId: studentFeeAssignments.enrollmentId })
        .from(studentFeeAssignments)
        .where(eq(studentFeeAssignments.id, assignmentId));
      if (record) {
        await tx
          .select({ id: studentEnrollments.id })
          .from(studentEnrollments)
          .where(eq(studentEnrollments.id, record.enrollmentId))
          .for("no key update");
      }
      const [assignment] = await tx
        .select()
        .from(studentFeeAssignments)
        .where(
          and(
            eq(studentFeeAssignments.id, assignmentId),
            scopeWhere(atSchoolLevel(scope), ASSIGNMENT_SCOPE),
          ),
        )
        .for("update");
      if (!assignment) throw refuse("NOT_FOUND", "Fee assignment not found in this school.");
      touch(assignment.studentId);
      await assertSessionOpen(tx, assignment.academicYearId);
      if (assignment.isNewStudent === isNewStudent) return assignment;
      await lockDuesOf(tx, assignment.id);

      const newOnlyHeads = (
        await tx
          .select({ feeHeadId: feeStructureLines.feeHeadId })
          .from(feeStructureLines)
          .where(
            and(
              inArray(feeStructureLines.feeStructureId, [
                assignment.feeStructureId,
                ...assignment.plans.map((span) => span.feeStructureId),
              ]),
              eq(feeStructureLines.whoPays, "new_students"),
            ),
          )
      ).map((row) => row.feeHeadId);
      const newOnlyDues =
        newOnlyHeads.length === 0
          ? []
          : await tx
              .select({
                id: feeInstallments.id,
                feeHeadId: feeInstallments.feeHeadId,
                periodKey: feeInstallments.periodKey,
                cancelledAt: feeInstallments.cancelledAt,
                amount: feeInstallments.amount,
                priceHistory: feeInstallments.priceHistory,
                paidAmount: feeInstallments.paidAmount,
                paymentStatus: feeInstallments.paymentStatus,
                cancelReason: feeInstallments.cancelReason,
              })
              .from(feeInstallments)
              .where(
                and(
                  eq(feeInstallments.studentFeeAssignmentId, assignment.id),
                  inArray(feeInstallments.feeHeadId, newOnlyHeads),
                ),
              )
              .for("update");
      // A due settled by a discount has no money on it but is settled all the
      // same; if its receipt fell through it would be owed by the wrong student.
      //
      // A fee can be for new students on one plan and for everybody on another
      // they moved to: only what their plans stop asking for changes here.
      const planned = new Map(
        ((await this.plansFor(tx, [{ ...assignment, isNewStudent }], { ignoreAway: true })).get(assignment.id) ?? []).map((d) => [
          concessionKey(d.feeHeadId, d.periodKey),
          d.amountCents,
        ]),
      );
      const askedOf = (d: { feeHeadId: string; periodKey: string }) => planned.get(concessionKey(d.feeHeadId, d.periodKey));
      if (
        newOnlyDues.some(
          (d) => d.paymentStatus !== "unpaid" && d.paymentStatus !== "cancelled" && !d.periodKey.startsWith("one:") && askedOf(d) === undefined,
        )
      ) {
        throw refuse(
          "CONFLICT",
          "A fee for new students already has money on it (or was waived), so this can't change. Refund it first.",
        );
      }

      const [updated] = await tx
        .update(studentFeeAssignments)
        .set({ isNewStudent })
        .where(eq(studentFeeAssignments.id, assignment.id))
        .returning();
      if (!updated) throw new Error("Failed to update the fee record.");
      await tx
        .update(studentEnrollments)
        .set({ isNewAdmission: isNewStudent })
        .where(eq(studentEnrollments.id, assignment.enrollmentId));

      if (isNewStudent) {
        const returning = newOnlyDues.filter((d) => d.cancelReason === "not_new" && askedOf(d) !== undefined);
        const back = returning.map((d) => d.id);
        if (back.length > 0) {
          await tx
            .update(feeInstallments)
            .set({ paymentStatus: "unpaid", cancelReason: null, dueDate: dueDateOnReturn(assignment.academicYearId), cancelledAt: null })
            .where(inArray(feeInstallments.id, back));
          // Moved to another plan meanwhile: it comes back at that plan's price.
          for (const due of returning) {
            if (!assignment.planMoves.some((m) => due.cancelledAt && new Date(m.at) >= due.cancelledAt)) continue;
            const amount = fromCents(askedOf(due) ?? 0n);
            if (toCents(due.amount) === toCents(amount)) continue;
            await tx
              .update(feeInstallments)
              .set({
                amount,
                concessionAmount: "0",
                netAmount: amount,
                priceHistory: [...due.priceHistory, { from: due.amount, to: amount, at: new Date().toISOString(), by: null }],
              })
              .where(and(eq(feeInstallments.id, due.id), eq(feeInstallments.discountAmount, "0")));
          }
          await cancelIfStillAway(tx, updated, back);
          await this.settleConcessions(tx, updated.id);
        }
        if (updated.status === "active") await this.generateInstallments(scope, updated.id, tx);
      } else {
        // Those already cancelled for time away too, or coming back would bring them back.
        const off = newOnlyDues
          .filter(
            (d) =>
              !d.periodKey.startsWith("one:") &&
              askedOf(d) === undefined &&
              (d.paymentStatus === "unpaid" || ["left", "paused", "record_cancelled"].includes(d.cancelReason ?? "")),
          )
          .map((d) => d.id);
        if (off.length > 0) {
          await tx
            .update(feeInstallments)
            .set({ paymentStatus: "cancelled", cancelReason: "not_new", cancelledAt: new Date() })
            .where(inArray(feeInstallments.id, off));
        }
      }
      await syncConcessionLedger(tx, assignment.id);
      return updated;
    });
  }

  /**
   * Pauses, restores or cancels a student's billing.
   *
   * - Pause ("long leave"): starts a pause span today and cancels, as "paused",
   *   the never-paid dues of periods that start after today. Restoring ends the
   *   span: periods wholly inside it are not owed (decision 9); a period the
   *   student is back for any part of is reopened or created.
   * - Cancel: the same, as "record_cancelled". It is remembered as time away
   *   too, so what is owed after restoring doesn't depend on whether the months
   *   in between happened to be created before it was cancelled.
   */
  async setAssignmentStatus(
    scope: DataScope,
    assignmentId: string,
    status: "active" | "suspended" | "cancelled",
  ) {
    return moneySave("pause, restart or cancel billing", requireSchoolId(scope), async (tx, touch) => {
      const [current] = await tx
        .select()
        .from(studentFeeAssignments)
        .where(
          and(
            eq(studentFeeAssignments.id, assignmentId),
            scopeWhere(atSchoolLevel(scope), ASSIGNMENT_SCOPE),
          ),
        )
        .for("update");
      if (!current) {
        throw refuse("NOT_FOUND", "Fee assignment not found in this school.");
      }
      touch(current.studentId);
      await assertSessionOpen(tx, current.academicYearId);
      if (current.status === status) return current;
      const today = todayInIst();

      let pauses = current.pauses;
      if (status === "active") {
        pauses = pauses.map((p) => (p.to === null ? { ...p, to: today } : p));
      } else if (!pauses.some((p) => p.to === null)) {
        pauses = [...pauses, { from: today, to: null }];
      }

      const [assignment] = await tx
        .update(studentFeeAssignments)
        .set({ status, pauses })
        .where(eq(studentFeeAssignments.id, current.id))
        .returning();
      if (!assignment) throw new Error("Failed to update the fee record.");

      if (status === "suspended") {
        await cancelDuesStartingAfter(tx, assignment, today, "paused");
      } else if (status === "cancelled") {
        await cancelDuesStartingAfter(tx, assignment, today, "record_cancelled");
      } else {
        await reopenDuesCancelledFor(tx, assignment, "paused", today);
        await reopenDuesCancelledFor(tx, assignment, "record_cancelled", today);
        await this.generateInstallments(scope, assignment.id, tx);
      }
      return assignment;
    });
  }

  // -------------------------------------------------------------------------
  // School and session settings
  // -------------------------------------------------------------------------

  /**
   * Decision 2: once billing has started in a session, its start date can't
   * move and it can't get shorter. Quarters and half-years are named from the
   * session's first month, so a new start would rename them and bill the same
   * months twice (fee rules R1). Extending the end is fine.
   */
  async assertSessionDatesMayMove(
    academicYearId: string,
    before: { startDate: string; endDate: string },
    next: { startDate: string; endDate: string },
  ) {
    if (next.startDate === before.startDate && next.endDate >= before.endDate) return;
    const [started] = await db
      .select({ id: feeStructures.id })
      .from(feeStructures)
      .where(
        and(
          eq(feeStructures.academicYearId, academicYearId),
          sql`${feeStructures.billingStartedAt} is not null`,
        ),
      )
      .limit(1);
    // Dues can exist without "Start billing" (a student billed by hand), and
    // they are named by the session's months just the same.
    const [due] = started
      ? [started]
      : await db
          .select({ id: feeInstallments.id })
          .from(feeInstallments)
          .where(
            and(
              eq(feeInstallments.academicYearId, academicYearId),
              sql`${feeInstallments.studentFeeAssignmentId} is not null`,
            ),
          )
          .limit(1);
    if (due) {
      throw refuse(
        "CONFLICT",
        "Fees are already being billed in this session, so its start date can't move and it can't be made shorter. You can still extend its end.",
      );
    }
  }

  /** The school's fee generation mode. */
  async getFeeGenerationMode(scope: DataScope) {
    const schoolId = requireSchoolId(scope);
    const [school] = await db
      .select({ mode: schools.feeGenerationMode })
      .from(schools)
      .where(
        and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)),
      );
    if (!school) throw refuse("NOT_FOUND", "School not found.");
    return { mode: school.mode };
  }

  /**
   * Pauses or resumes adding each month's dues. Neither removes or rewrites a
   * due. Resuming catches up on the next sweep, because it only fills what is
   * missing.
   */
  async setFeeGenerationMode(scope: DataScope, mode: FeeGenerationMode) {
    const schoolId = requireSchoolId(scope);
    const [school] = await db
      .update(schools)
      .set({ feeGenerationMode: mode })
      .where(
        and(eq(schools.id, schoolId), eq(schools.organizationId, scope.organizationId)),
      )
      .returning({ mode: schools.feeGenerationMode });
    if (!school) throw refuse("NOT_FOUND", "School not found.");
    return { mode: school.mode };
  }

  /**
   * The months charged, the due day, receipt numbering and the fee heads taken
   * before mskool (ADR-087) for a session, with their defaults.
   */
  async getSessionSettings(scope: DataScope, academicYearId: string) {
    const schoolId = requireSchoolId(scope);
    const [settings] = await db
      .select({
        chargedMonths: feeSessionSettings.chargedMonths,
        dueDay: feeSessionSettings.dueDay,
        takenBeforeMskool: feeSessionSettings.takenBeforeMskool,
      })
      .from(feeSessionSettings)
      .where(
        and(
          eq(feeSessionSettings.schoolId, schoolId),
          eq(feeSessionSettings.academicYearId, academicYearId),
        ),
      );
    const [sequence] = await db
      .select({
        prefix: receiptNumberSequences.prefix,
        lastNumber: receiptNumberSequences.lastNumber,
      })
      .from(receiptNumberSequences)
      .where(
        and(
          eq(receiptNumberSequences.schoolId, schoolId),
          eq(receiptNumberSequences.academicYearId, academicYearId),
        ),
      );
    return {
      chargedMonths: settings?.chargedMonths ?? [],
      dueDay: settings?.dueDay ?? 1,
      receiptPrefix: sequence?.prefix ?? "RCP",
      nextReceiptNumber: (sequence?.lastNumber ?? 0) + 1,
      takenBeforeMskool: settings?.takenBeforeMskool ?? [],
    };
  }

  /**
   * What unticking a fee under "Fees already collected" would charge, before it
   * is saved: the nightly job adds those dues to every student who was here
   * before the first day, and ticking it again doesn't take them back. Worked
   * out by the same planner that makes the dues; amounts are before concessions.
   */
  async previewTakenBefore(
    scope: DataScope,
    academicYearId: string,
    takenBeforeMskool: string[],
  ): Promise<{ studentCount: number; amount: string }> {
    const schoolId = requireSchoolId(scope);
    const [year] = await db
      .select({
        startDate: academicYears.startDate,
        onMskoolFrom: academicYears.onMskoolFrom,
        billFromStart: feeSessionSettings.billFromStart,
        saved: feeSessionSettings.takenBeforeMskool,
      })
      .from(academicYears)
      .leftJoin(
        feeSessionSettings,
        and(eq(feeSessionSettings.academicYearId, academicYears.id), eq(feeSessionSettings.schoolId, schoolId)),
      )
      .where(and(eq(academicYears.id, academicYearId), eq(academicYears.schoolId, schoolId)));
    const back = (year?.saved ?? []).filter((id) => !takenBeforeMskool.includes(id));
    if (!year || back.length === 0) return { studentCount: 0, amount: "0.00" };
    const from = takenBeforeDay(year);

    const read = (moved: boolean) => db
      .select({
        assignment: {
          id: studentFeeAssignments.id,
          feeEffectiveFrom: studentFeeAssignments.feeEffectiveFrom,
          joiningMonthFullCharge: studentFeeAssignments.joiningMonthFullCharge,
          isNewStudent: studentFeeAssignments.isNewStudent,
          pauses: studentFeeAssignments.pauses,
        },
        startedAt: feeStructures.billingStartedAt,
        leavingHistory: studentEnrollments.leavingHistory,
        enrollmentDate: studentEnrollments.enrollmentDate,
        createdAt: studentEnrollments.createdAt,
        isNewAdmission: studentEnrollments.isNewAdmission,
        admissionDate: students.admissionDate,
        feeHeadId: feeStructureLines.feeHeadId,
        headName: feeHeads.name,
        frequency: feeStructureLines.frequency,
        whoPays: feeStructureLines.whoPays,
        periodKey: feeLinePeriods.periodKey,
        label: feeLinePeriods.label,
        startDate: feeLinePeriods.startDate,
        endDate: feeLinePeriods.endDate,
        dueDate: feeLinePeriods.dueDate,
        amount: feeLinePeriods.amount,
        termId: feeLinePeriods.termId,
      })
      .from(studentFeeAssignments)
      .innerJoin(studentEnrollments, eq(studentEnrollments.id, studentFeeAssignments.enrollmentId))
      .innerJoin(students, eq(students.id, studentFeeAssignments.studentId))
      .innerJoin(feeStructures, eq(feeStructures.id, firstPlanOf))
      .innerJoin(
        feeStructureLines,
        moved ? eq(feeStructureLines.schoolId, studentFeeAssignments.schoolId) : eq(feeStructureLines.feeStructureId, studentFeeAssignments.feeStructureId),
      )
      .innerJoin(feeHeads, eq(feeHeads.id, feeStructureLines.feeHeadId))
      .innerJoin(feeLinePeriods, eq(feeLinePeriods.feeStructureLineId, feeStructureLines.id))
      .where(
        and(
          moved ? onSeveralPlans : onOnePlan,
          eq(studentFeeAssignments.schoolId, schoolId),
          eq(studentFeeAssignments.academicYearId, academicYearId),
          eq(studentFeeAssignments.status, "active"),
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
          inArray(feeStructureLines.feeHeadId, back),
          sql`${feeLinePeriods.startDate} < ${from}`,
          sql`not exists (
            select 1 from ${feeInstallments}
            where ${feeInstallments.studentFeeAssignmentId} = ${studentFeeAssignments.id}
              and ${feeInstallments.feeHeadId} = ${feeStructureLines.feeHeadId}
              and ${feeInstallments.periodKey} = ${feeLinePeriods.periodKey}
          )`,
        ),
      );

    const rows = [...(await read(false)), ...(await read(true))];

    const charged = new Set<string>();
    let total = 0n;
    for (const row of rows) {
      const was = wasHereBefore(from, {
        admissionDate: row.admissionDate,
        enrollmentDate: row.enrollmentDate,
        typedOn: istDateOf(row.createdAt),
        isNewAdmission: row.isNewAdmission,
        admittedAfterStart: Boolean(row.startedAt && row.createdAt > row.startedAt),
      });
      // Anyone who came later is charged these already, whatever is ticked.
      if (!was) continue;
      const dues = planDues({
        rows: [{ ...row, frequency: row.frequency as LineFrequency, amountCents: toCents(row.amount) }],
        effectiveFrom: row.assignment.feeEffectiveFrom,
        joiningMonthFullCharge: row.assignment.joiningMonthFullCharge,
        isNewStudent: row.assignment.isNewStudent,
        billingStartedOn: row.startedAt ? istDateOf(row.startedAt) : null,
        awayRanges: awayRangesOf(row.leavingHistory, row.assignment.pauses),
        takenBefore: null,
      });
      for (const due of dues) {
        charged.add(row.assignment.id);
        total += due.amountCents;
      }
    }
    return { studentCount: charged.size, amount: fromCents(total) };
  }

  async setSessionSettings(
    scope: DataScope,
    academicYearId: string,
    input: {
      chargedMonths?: string[];
      dueDay?: number;
      receiptPrefix?: string;
      nextReceiptNumber?: number;
      takenBeforeMskool?: string[];
    },
    /** Run in the same save: refused, the settings aren't changed either. */
    also?: (tx: Tx) => Promise<unknown>,
  ) {
    const schoolId = requireSchoolId(scope);
    const [year] = await db
      .select({
        id: academicYears.id,
        startDate: academicYears.startDate,
        endDate: academicYears.endDate,
      })
      .from(academicYears)
      .where(and(eq(academicYears.id, academicYearId), eq(academicYears.schoolId, schoolId)));
    if (!year) {
      throw refuse("BAD_REQUEST", "Academic year not found in this school.");
    }
    await assertSessionOpen(db, year.id);

    if (input.chargedMonths) {
      const valid = new Set(
        monthsBetween(year.startDate, year.endDate).map((m) => monthKey(m.year, m.month)),
      );
      if (input.chargedMonths.some((key) => !valid.has(key))) {
        throw refuse("BAD_REQUEST", "Those months are not all in this session.");
      }
    }

    const takenBeforeMskool =
      input.takenBeforeMskool === undefined ? undefined : [...new Set(input.takenBeforeMskool)];
    if (takenBeforeMskool && takenBeforeMskool.length > 0) {
      const found = await db
        .select({ id: feeHeads.id })
        .from(feeHeads)
        .where(and(eq(feeHeads.schoolId, schoolId), inArray(feeHeads.id, takenBeforeMskool)));
      if (found.length !== takenBeforeMskool.length) {
        throw refuse("BAD_REQUEST", "Those fee heads are not all in this school.");
      }
    }

    await db.transaction(async (tx) => {
      if (
        input.chargedMonths !== undefined ||
        input.dueDay !== undefined ||
        takenBeforeMskool !== undefined
      ) {
        await tx
          .insert(feeSessionSettings)
          .values({
            schoolId,
            academicYearId,
            organizationId: scope.organizationId,
            chargedMonths: input.chargedMonths ?? [],
            dueDay: input.dueDay ?? 1,
            takenBeforeMskool: takenBeforeMskool ?? [],
          })
          .onConflictDoUpdate({
            target: [feeSessionSettings.schoolId, feeSessionSettings.academicYearId],
            set: {
              ...(input.chargedMonths !== undefined
                ? { chargedMonths: input.chargedMonths }
                : {}),
              ...(input.dueDay !== undefined ? { dueDay: input.dueDay } : {}),
              ...(takenBeforeMskool !== undefined ? { takenBeforeMskool } : {}),
            },
          });
      }
      if (input.receiptPrefix !== undefined || input.nextReceiptNumber !== undefined) {
        await tx
          .insert(receiptNumberSequences)
          .values({ schoolId, academicYearId })
          .onConflictDoNothing();
        const [current] = await tx
          .select({ lastNumber: receiptNumberSequences.lastNumber })
          .from(receiptNumberSequences)
          .where(
            and(
              eq(receiptNumberSequences.schoolId, schoolId),
              eq(receiptNumberSequences.academicYearId, academicYearId),
            ),
          )
          .for("update");
        const nextLast =
          input.nextReceiptNumber !== undefined ? input.nextReceiptNumber - 1 : undefined;
        if (nextLast !== undefined && nextLast < (current?.lastNumber ?? 0)) {
          throw refuse(
            "CONFLICT",
            "Receipts have already been issued past that number. Choose a higher one.",
          );
        }
        await tx
          .update(receiptNumberSequences)
          .set({
            ...(input.receiptPrefix !== undefined ? { prefix: input.receiptPrefix } : {}),
            ...(nextLast !== undefined ? { lastNumber: nextLast } : {}),
          })
          .where(
            and(
              eq(receiptNumberSequences.schoolId, schoolId),
              eq(receiptNumberSequences.academicYearId, academicYearId),
            ),
          );
      }
      await also?.(tx);
    });

    return this.getSessionSettings(scope, academicYearId);
  }

  // -------------------------------------------------------------------------
  // Month-by-month generation (ADR-051)
  // -------------------------------------------------------------------------

  /**
   * "Generate dues up to {month}" for every billed student still with the
   * school, optionally one class; `through` left out follows `throughOf`. A
   * second run is a no-op.
   *
   * Students go in groups. A group is first read without locking anything, so an
   * hourly run with nothing to add costs a few queries and holds nobody up; only
   * students missing a due are then locked and written. If a group is refused it
   * is done again one student at a time, so one bad record never costs the
   * others their month.
   */
  async generateThrough(
    scope: DataScope,
    input: { academicYearId: string; through?: string; classId?: string | null },
  ) {
    const schoolId = requireSchoolId(scope);
    const filters = [
      eq(studentFeeAssignments.schoolId, schoolId),
      eq(studentFeeAssignments.academicYearId, input.academicYearId),
      eq(studentFeeAssignments.status, "active"),
      inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
    ];
    if (input.classId) filters.push(eq(studentEnrollments.classId, input.classId));
    const rows = await db
      .select({ id: studentFeeAssignments.id })
      .from(studentFeeAssignments)
      .innerJoin(
        studentEnrollments,
        eq(studentEnrollments.id, studentFeeAssignments.enrollmentId),
      )
      .where(and(...filters))
      .orderBy(asc(studentFeeAssignments.id));

    let inserted = 0;
    let studentsWithNewDues = 0;
    const failed: { assignmentId: string; reason: string }[] = [];
    const options = { through: input.through };
    const count = (done: Map<string, { inserted: number }>) => {
      for (const one of done.values()) {
        inserted += one.inserted;
        if (one.inserted > 0) studentsWithNewDues += 1;
      }
    };
    const short: string[] = [];
    for (let i = 0; i < rows.length; i += DUES_READ_GROUP) {
      const ids = rows.slice(i, i + DUES_READ_GROUP).map((r) => r.id);
      try {
        const missing = await this.missingDues(
          db,
          await this.assignmentsIn(scope, ids, db),
          new Set(),
          input.through,
        );
        short.push(...ids.filter((id) => (missing.get(id)?.rows.length ?? 0) > 0));
      } catch {
        // One of them can't be worked out. Found out below, by itself.
        short.push(...ids);
      }
    }
    for (let i = 0; i < short.length; i += DUES_GROUP) {
      const ids = short.slice(i, i + DUES_GROUP);
      try {
        count(await this.generateMany(scope, ids, db, options));
      } catch {
        for (const id of ids) {
          try {
            count(await this.generateMany(scope, [id], db, options));
          } catch (error) {
            failed.push({
              assignmentId: id,
              reason: error instanceof Error ? error.message : "Unknown error.",
            });
          }
        }
      }
    }
    return {
      through: input.through ?? endOfMonthIso(todayInIst()),
      studentCount: rows.length,
      studentsWithNewDues,
      inserted,
      failed,
    };
  }

  /**
   * Starts creating dues for everyone in the background and returns at once. The
   * result lands on the run's row for `latestDuesRun` to read. `wait` is for tests.
   */
  async startDuesRun(
    scope: DataScope,
    input: StartFeeDuesRunInput,
    actorId: string | null,
    opts: { wait?: boolean } = {},
  ) {
    const schoolId = requireSchoolId(scope);
    const [year] = await db
      .select({ id: academicYears.id, endDate: academicYears.endDate })
      .from(academicYears)
      .where(and(eq(academicYears.id, input.academicYearId), eq(academicYears.schoolId, schoolId)));
    if (!year) throw refuse("BAD_REQUEST", "Academic year not found in this school.");
    await assertSessionOpen(db, year.id, "bill");
    if (input.classId) {
      // #19: a class from elsewhere would run over nobody and report "done".
      const [klass] = await db
        .select({ id: classes.id })
        .from(classes)
        .where(and(eq(classes.id, input.classId), eq(classes.schoolId, schoolId)));
      if (!klass) throw refuse("BAD_REQUEST", "Class not found in this school.");
    }

    // A server restart can strand a run. Nothing is lost, it just never finished.
    await db
      .update(feeDuesRuns)
      .set({ status: "failed", finishedAt: new Date() })
      .where(
        and(
          eq(feeDuesRuns.schoolId, schoolId),
          eq(feeDuesRuns.academicYearId, year.id),
          eq(feeDuesRuns.status, "running"),
          lt(feeDuesRuns.startedAt, new Date(Date.now() - DUES_RUN_STALE_MS)),
        ),
      );

    const thisMonth = endOfMonthIso(todayInIst());
    const through =
      input.upTo === "rest" || year.endDate < thisMonth ? year.endDate : thisMonth;
    const [run] = await db
      .insert(feeDuesRuns)
      .values({
        organizationId: scope.organizationId,
        schoolId,
        academicYearId: year.id,
        classId: input.classId ?? null,
        through,
        startedBy: actorId,
      })
      .onConflictDoNothing()
      .returning();
    if (!run) {
      throw refuse("CONFLICT", "Dues are already being created. Wait for that to finish.");
    }

    const work = this.finishDuesRun(scope, run.id, {
      academicYearId: year.id,
      through,
      classId: input.classId ?? null,
    });
    if (opts.wait) await work;
    else void work;
    return run;
  }

  private async finishDuesRun(
    scope: DataScope,
    runId: string,
    input: { academicYearId: string; through: string; classId: string | null },
  ) {
    try {
      const out = await this.generateThrough(scope, input);
      await db
        .update(feeDuesRuns)
        .set({
          status: "done",
          studentCount: out.studentCount,
          studentsWithNewDues: out.studentsWithNewDues,
          insertedCount: out.inserted,
          failedCount: out.failed.length,
          finishedAt: new Date(),
        })
        .where(eq(feeDuesRuns.id, runId));
    } catch (error) {
      console.error("[fees] dues run failed", error);
      await db
        .update(feeDuesRuns)
        .set({ status: "failed", finishedAt: new Date() })
        .where(eq(feeDuesRuns.id, runId))
        .catch(() => undefined);
    }
  }

  async latestDuesRun(scope: DataScope, academicYearId: string) {
    const schoolId = requireSchoolId(scope);
    const [run] = await db
      .select()
      .from(feeDuesRuns)
      .where(and(eq(feeDuesRuns.schoolId, schoolId), eq(feeDuesRuns.academicYearId, academicYearId)))
      .orderBy(desc(feeDuesRuns.startedAt))
      .limit(1);
    if (!run) return null;
    const stranded =
      run.status === "running" && run.startedAt.getTime() < Date.now() - DUES_RUN_STALE_MS;
    return stranded ? { ...run, status: "failed" as const } : run;
  }

  /**
   * The sweep for `monthly_auto` schools: bills new admissions whose structure
   * has started billing, then brings every billed student of every open session
   * up to the end of this month. Safe to run any number of times, because it
   * only fills what is missing, so it catches up after downtime by itself.
   *
   * It covers every open session, not just the current one, so switching
   * sessions in mid-March cannot lose the old session's March dues.
   *
   * A best-effort Redis lease keeps N API instances from doing the same work at
   * once; if Redis is down it sweeps anyway, the homework sweeper's rule.
   *
   * `schoolIds` narrows the sweep to those schools for tests.
   */
  async runMonthlySweep(
    opts: { schoolIds?: string[] } = {},
  ): Promise<{ schools: number; inserted: number; failed: number; summary: string }> {
    const holder = `fees-${randomUUID().slice(0, 8)}`;
    let leaseHeld = false;
    let redisAvailable = true;
    try {
      leaseHeld =
        (await getRedis().set(FEES_SWEEP_LEASE_KEY, holder, "PX", FEES_SWEEP_LEASE_TTL_MS, "NX")) ===
        "OK";
    } catch {
      redisAvailable = false;
    }
    if (redisAvailable && !leaseHeld) {
      return {
        schools: 0,
        inserted: 0,
        failed: 0,
        summary: "skipped (another instance holds the lease)",
      };
    }

    try {
      const through = endOfMonthIso(todayInIst());
      const targets = await db
        .select({
          organizationId: schools.organizationId,
          schoolId: schools.id,
          academicYearId: academicYears.id,
          status: academicYears.status,
        })
        .from(schools)
        .innerJoin(
          academicYears,
          and(
            eq(academicYears.schoolId, schools.id),
            // The running session bills. One made current before sessions had a
            // status (or written straight in) is still "upcoming": it runs too.
            // A closing session still gets its own remaining months: a school
            // that makes next year current in February must not lose March.
            // A closed session bills nothing.
            or(
              eq(academicYears.status, "active"),
              eq(academicYears.status, "closing"),
              and(eq(academicYears.isCurrent, true), eq(academicYears.status, "upcoming")),
            ),
          ),
        )
        .where(
          and(
            eq(schools.feeGenerationMode, "monthly_auto"),
            eq(schools.isActive, true),
            opts.schoolIds ? inArray(schools.id, opts.schoolIds) : undefined,
          ),
        );

      let inserted = 0;
      let failed = 0;
      const schoolIds = new Set<string>();
      for (const target of targets) {
        schoolIds.add(target.schoolId);
        const scope: DataScope = {
          organizationId: target.organizationId,
          schoolId: target.schoolId,
          classId: null,
          sectionId: null,
        };
        let result: Awaited<ReturnType<FeesBillingService["generateThrough"]>>;
        try {
          // A closing session takes no new admissions' fees ("bill" refuses them).
          if (target.status !== "closing") {
            await this.billUnbilledAdmissions(scope, target.academicYearId);
          }
          result = await this.generateThrough(scope, {
            academicYearId: target.academicYearId,
          });
        } catch (error) {
          // One school's trouble must not leave every school after it unbilled.
          failed += 1;
          console.error(`[fees-worker] school ${target.schoolId} skipped this time:`, error);
          continue;
        }
        inserted += result.inserted;
        failed += result.failed.length;
        for (const failure of result.failed) {
          console.error(
            `[fees-worker] could not create dues for assignment ${failure.assignmentId}: ${failure.reason}`,
          );
        }
      }
      return {
        schools: schoolIds.size,
        inserted,
        failed,
        summary: `${schoolIds.size} monthly school(s), ${inserted} due(s) added through ${through}, ${failed} failed`,
      };
    } finally {
      if (leaseHeld) {
        try {
          const current = await getRedis().get(FEES_SWEEP_LEASE_KEY);
          if (current === holder) await getRedis().del(FEES_SWEEP_LEASE_KEY);
        } catch {
          // Lease expiry is the fallback release path.
        }
      }
    }
  }

  /** The retry for automatic billing, in case an admission's attempt missed. */
  private async billUnbilledAdmissions(scope: DataScope, academicYearId: string) {
    const schoolId = requireSchoolId(scope);
    const unbilled = await db
      .select({ id: studentEnrollments.id })
      .from(studentEnrollments)
      .innerJoin(
        feeStructures,
        and(
          eq(feeStructures.classId, studentEnrollments.classId),
          eq(feeStructures.academicYearId, studentEnrollments.academicYearId),
          eq(feeStructures.isActive, true),
          sql`${feeStructures.billingStartedAt} IS NOT NULL`,
        ),
      )
      .leftJoin(
        studentFeeAssignments,
        eq(studentFeeAssignments.enrollmentId, studentEnrollments.id),
      )
      .where(
        and(
          eq(studentEnrollments.schoolId, schoolId),
          eq(studentEnrollments.academicYearId, academicYearId),
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
          isNull(studentFeeAssignments.id),
        ),
      );
    for (const row of unbilled) {
      await this.billIfReady(scope, row.id, null);
    }
  }
}

/**
 * The fees this school took before its first day on mskool (ADR-087), when
 * they apply to this student: only someone who was there before that day
 * (`wasHereBefore`) paid them already. A student
 * admitted on or after it is charged them as usual. A school that counts from
 * the session start (no first day) took them in the run-up to the session, so
 * they cover lines starting on that day and students in by then.
 */
function takenBeforeFor(
  year: { onMskoolFrom: string | null; billFromStart: boolean | null; startDate: string; takenBeforeMskool: string[] | null } | undefined,
  joined: JoinFacts | null,
): { headIds: Set<string>; from: string } | null {
  const heads = year?.takenBeforeMskool ?? [];
  if (!year || heads.length === 0) return null;
  const from = takenBeforeDay(year);
  if (joined && !wasHereBefore(from, joined)) return null;
  return { headIds: new Set(heads), from };
}

/**
 * Fees "taken before" are those starting before this day. A school billing from
 * the session's start has every fee on its sheet, to be ticked there: leaving one
 * out would hide it, and the money already paid for it. So none start before.
 */
export function takenBeforeDay(year: { startDate: string; onMskoolFrom: string | null; billFromStart?: boolean | null }): string {
  if (year.billFromStart) return year.startDate;
  return year.onMskoolFrom ?? nextDay(year.startDate);
}

/** Services bill monthly at their own price, from their own window. */
function subscriptionDues(
  subscriptions: (typeof studentOptionalFeeSubscriptions.$inferSelect & { headName: string })[],
  year: { startDate: string; endDate: string; dueDay: number | null; chargedMonths: string[] | null } | undefined,
  feeEffectiveFrom: string,
  awayRanges: { from: string; to: string | null }[],
): PlannedDue[] {
  if (!year) return [];
  const dueDay = year.dueDay ?? 1;
  // "Months you charge for" holds for services too; none saved means every month.
  const charged = new Set(year.chargedMonths ?? []);

  const out: PlannedDue[] = [];
  for (const sub of subscriptions) {
    const from = [sub.subscribedFrom, year.startDate, feeEffectiveFrom].sort().pop();
    const to = sub.subscribedTo && sub.subscribedTo < year.endDate ? sub.subscribedTo : year.endDate;
    if (!from || from > to) continue;
    for (const m of monthsBetween(from, to)) {
      const key = monthKey(m.year, m.month);
      if (charged.size > 0 && !charged.has(key)) continue;
      const span = periodSpanOf(key, year, new Map());
      if (span && wholeInsideAway(span, awayRanges)) continue;
      out.push({
        feeHeadId: sub.feeHeadId,
        periodKey: key,
        // What a receipt prints: "Bus, Route 3 — January 2027".
        description: dueDescription(sub.serviceDetail ? `${sub.headName}, ${sub.serviceDetail}` : sub.headName, key),
        amountCents: toCents(sub.monthlyAmount),
        dueDate: dueDateIn(m.year, m.month, dueDay),
        periodMonth: m.month,
        periodYear: m.year,
        termId: null,
        concessionEligible: false,
      });
    }
  }
  return out;
}

/** The calendar date an instant falls on in India. */
function istDateOf(instant: Date): string {
  return new Date(instant.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export const feesBillingService = new FeesBillingService();
