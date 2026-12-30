import type {
  CorrectPricesInput,
  MovePlanInput,
  MovePlanPreview,
  OldPrices,
  PlanChoices,
} from "@repo/contracts";
import { scopeWhere, type DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  classes,
  feeConcessions,
  feeHeads,
  feeInstallments,
  feeLinePeriods,
  feeStructureLines,
  feeStructures,
  feeStructureSections,
  sections,
  studentEnrollments,
  studentFeeAssignments,
  students,
  type FeePlanSpan,
} from "@repo/db/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { moneySave } from "./fees-guard";
import { atSchoolLevel, requireSchoolId } from "./academic.service";
import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import {
  assertSessionOpen,
  billedFromPlan,
  cancelIfStillAway,
  dueDateOnReturn,
  feesBillingService,
  lockDuesOf,
  lockFeeRecord,
  periodSpans,
  syncConcessionLedger,
} from "./fees-billing.service";
import {
  concessionKey,
  concessionShares,
  coveredPeriodsFor,
  coverNewDues,
  fromCents,
  pickStructure,
  toCents,
  type PlannedDue,
} from "./fees-maths";
import { refuse } from "./service-error";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;
type Assignment = typeof studentFeeAssignments.$inferSelect;
type Due = typeof feeInstallments.$inferSelect;

const keyOf = (d: { feeHeadId: string; periodKey: string }) => concessionKey(d.feeHeadId, d.periodKey);
const nameOf = (s: { firstName: string; middleName: string | null; lastName: string | null }) =>
  [s.firstName, s.middleName, s.lastName].filter(Boolean).join(" ");
const sum = (values: bigint[]) => values.reduce((a, b) => a + b, 0n);

type Left = "paid" | "paid_more" | "discount" | "waived";
interface Repriced {
  due: Due;
  amount: bigint;
  concession: bigint;
  net: bigint;
  /** Why it can't change, or null when it can. */
  left: Left | null;
}

/** Runs `work` over `items`, a few at a time. */
async function inTurns<T, R>(items: T[], work: (item: T) => Promise<R>, atOnce = 5): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(atOnce, items.length) }, async () => {
      for (let i = next++; i < items.length; i = next++) out[i] = await work(items[i] as T);
    }),
  );
  return out;
}

/** Thrown to undo a preview, which is the real change, rolled back. */
class PreviewOnly extends Error {
  constructor(readonly preview: MovePlanPreview) {
    super("preview");
  }
}

/**
 * PUTTING FEES RIGHT AFTER BILLING (docs/design/fee-corrections.md).
 *
 * Two tools: give dues already made their plan's changed price, and move a
 * student to another plan from a chosen day. Both show what will change first,
 * neither takes a due below what was paid on it, and both leave a record.
 */
export class FeesCorrectionService {
  // -------------------------------------------------------------------------
  // The new price of a due
  // -------------------------------------------------------------------------

  /**
   * What each of a record's dues becomes at new prices. A percentage concession
   * is worked out again; a flat one keeps its share. A due already part paid
   * keeps a concession that has changed since that payment.
   */
  private async reprice(exec: Executor, assignment: Assignment, dues: Due[], prices: Map<string, bigint>): Promise<Repriced[]> {
    const touched = dues.filter((d) => prices.has(keyOf(d)) && prices.get(keyOf(d)) !== toCents(d.amount));
    if (touched.length === 0) return [];
    const planned = await feesBillingService.planFor(exec, assignment);
    const rules = await feesBillingService.concessionRulesOf(exec, assignment.id);
    const sharesAt = (at: Map<string, bigint>) => {
      const amounts = new Map(planned.map((d) => [keyOf(d), d.amountCents]));
      for (const d of dues) amounts.set(keyOf(d), toCents(d.amount));
      for (const [key, price] of at) if (amounts.has(key)) amounts.set(key, price);
      return concessionShares(rules, [...amounts].map(([key, amountCents]) => ({ key, amountCents })));
    };
    const old = sharesAt(new Map());
    const fresh = sharesAt(prices);
    return touched.map((due) => {
      const key = keyOf(due);
      const amount = prices.get(key) ?? 0n;
      const paid = toCents(due.paidAmount);
      const discount = toCents(due.discountAmount);
      const has = toCents(due.concessionAmount);
      const share = paid > 0n && has !== (old.get(key) ?? 0n) ? has : (fresh.get(key) ?? 0n);
      const room = amount > discount ? amount - discount : 0n;
      const concession = share < room ? share : room;
      const net = room - concession;
      const left: Left | null =
        due.paymentStatus === "waived"
          ? "waived"
          : discount > 0n
            ? "discount"
            : due.paymentStatus === "paid"
              ? "paid"
              : paid > net
                ? "paid_more"
                : null;
      return { due, amount, concession, net, left };
    });
  }

  private async savePrice(tx: Tx, r: Repriced, actorId: string | null) {
    const paid = toCents(r.due.paidAmount);
    await tx
      .update(feeInstallments)
      .set({
        amount: fromCents(r.amount),
        concessionAmount: fromCents(r.concession),
        netAmount: fromCents(r.net),
        ...(r.due.paymentStatus === "cancelled"
          ? {}
          : { paymentStatus: paid === 0n ? ("unpaid" as const) : paid >= r.net ? ("paid" as const) : ("partial" as const) }),
        priceHistory: [
          ...r.due.priceHistory,
          { from: r.due.amount, to: fromCents(r.amount), at: new Date().toISOString(), by: actorId },
        ],
      })
      .where(eq(feeInstallments.id, r.due.id));
  }

  private duesOf(exec: Executor, assignmentId: string) {
    return exec
      .select()
      .from(feeInstallments)
      .where(eq(feeInstallments.studentFeeAssignmentId, assignmentId))
      .orderBy(asc(feeInstallments.dueDate), asc(feeInstallments.id));
  }

  // -------------------------------------------------------------------------
  // Dues at an old price
  // -------------------------------------------------------------------------

  private async planOf(exec: Executor, scope: DataScope, structureId: string) {
    const [plan] = await exec
      .select({ id: feeStructures.id, academicYearId: feeStructures.academicYearId })
      .from(feeStructures)
      .where(and(eq(feeStructures.id, structureId), eq(feeStructures.schoolId, requireSchoolId(scope))));
    if (!plan) throw refuse("NOT_FOUND", "Fee structure not found in this school.");
    return plan;
  }

  /** One record's live dues whose amount isn't what this plan says now. */
  private async oldPricesOf(exec: Executor, assignment: Assignment, structureId: string) {
    const prices = new Map(
      (await feesBillingService.planFor(exec, assignment))
        .filter((d) => d.feeStructureId === structureId)
        .map((d) => [keyOf(d), d.amountCents]),
    );
    const dues = (await this.duesOf(exec, assignment.id)).filter((d) => d.paymentStatus !== "cancelled");
    return this.reprice(exec, assignment, dues, prices);
  }

  /** Records with any due that may be at an old price: cheap, and never misses one. */
  private async recordsToLookAt(structureId: string): Promise<Assignment[]> {
    const rows = await db
      .selectDistinctOn([studentFeeAssignments.id], { record: studentFeeAssignments })
      .from(studentFeeAssignments)
      .innerJoin(feeInstallments, eq(feeInstallments.studentFeeAssignmentId, studentFeeAssignments.id))
      .innerJoin(
        feeStructureLines,
        and(eq(feeStructureLines.feeStructureId, structureId), eq(feeStructureLines.feeHeadId, feeInstallments.feeHeadId)),
      )
      .innerJoin(
        feeLinePeriods,
        and(eq(feeLinePeriods.feeStructureLineId, feeStructureLines.id), eq(feeLinePeriods.periodKey, feeInstallments.periodKey)),
      )
      .where(
        and(
          billedFromPlan(structureId),
          sql`${feeInstallments.paymentStatus} <> 'cancelled'`,
          sql`${feeInstallments.amount} <> ${feeLinePeriods.amount}`,
        ),
      );
    return rows.map((r) => r.record);
  }

  /** What "Correct their dues" would change on a plan, and what it would leave. */
  async oldPrices(scope: DataScope, structureId: string): Promise<OldPrices> {
    await this.planOf(db, scope, structureId);
    const records = await this.recordsToLookAt(structureId);
    if (records.length === 0) return { fees: [], left: [], leftCount: 0 };
    const [found, labels, who] = await Promise.all([
      inTurns(records, (record) => this.oldPricesOf(db, record, structureId)),
      db
        .select({
          feeHeadId: feeStructureLines.feeHeadId,
          head: feeHeads.name,
          periodKey: feeLinePeriods.periodKey,
          label: feeLinePeriods.label,
        })
        .from(feeLinePeriods)
        .innerJoin(feeStructureLines, eq(feeStructureLines.id, feeLinePeriods.feeStructureLineId))
        .innerJoin(feeHeads, eq(feeHeads.id, feeStructureLines.feeHeadId))
        .where(eq(feeStructureLines.feeStructureId, structureId))
        .orderBy(asc(feeHeads.name), asc(feeLinePeriods.startDate)),
      db
        .select({
          id: studentEnrollments.id,
          firstName: students.firstName,
          middleName: students.middleName,
          lastName: students.lastName,
          className: classes.name,
          sectionName: sections.name,
        })
        .from(studentEnrollments)
        .innerJoin(students, eq(students.id, studentEnrollments.studentId))
        .innerJoin(classes, eq(classes.id, studentEnrollments.classId))
        .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
        .where(inArray(studentEnrollments.id, records.map((r) => r.enrollmentId))),
    ]);
    const whoOf = new Map(who.map((w) => [w.id, w]));
    const enrollmentOf = new Map(records.map((r) => [r.id, r.enrollmentId]));
    const all = found.flat();
    const fees: OldPrices["fees"] = [];
    for (const row of labels) {
      const dues = all.filter((r) => !r.left && r.due.feeHeadId === row.feeHeadId && r.due.periodKey === row.periodKey);
      if (dues.length === 0) continue;
      let fee = fees.find((f) => f.feeHeadId === row.feeHeadId);
      if (!fee) fees.push((fee = { feeHeadId: row.feeHeadId, name: row.head, periods: [] }));
      fee.periods.push({
        periodKey: row.periodKey,
        label: row.label,
        dues: dues.length,
        students: new Set(dues.map((d) => d.due.studentId)).size,
        before: fromCents(sum(dues.map((d) => toCents(d.due.netAmount)))),
        after: fromCents(sum(dues.map((d) => d.net))),
      });
    }
    const labelOf = new Map(labels.map((l) => [keyOf(l), l]));
    const left = all.flatMap((r) => {
      if (!r.left) return [];
      const person = whoOf.get(enrollmentOf.get(r.due.studentFeeAssignmentId ?? "") ?? "");
      const label = labelOf.get(keyOf(r.due));
      return [
        {
          studentId: r.due.studentId,
          name: person ? nameOf(person) : "",
          place: person ? [person.className, person.sectionName].filter(Boolean).join(" ") : "",
          fee: label?.head ?? "",
          period: label?.label ?? "",
          why: r.left,
          paid: r.due.paidAmount,
          was: r.due.netAmount,
          now: fromCents(r.net),
        },
      ];
    });
    left.sort((a, b) => a.place.localeCompare(b.place) || a.name.localeCompare(b.name));
    return { fees, left: left.slice(0, 200), leftCount: left.length };
  }

  /**
   * Gives the chosen periods' dues the plan's price. Each student is saved on
   * their own and worked out again under a lock, so a payment taken meanwhile
   * wins: that due is left as it is and shows up in the list again.
   */
  async correctPrices(scope: DataScope, structureId: string, input: CorrectPricesInput, actorId: string) {
    const plan = await this.planOf(db, scope, structureId);
    await assertSessionOpen(db, plan.academicYearId, "bill");
    const chosen = new Set(input.periods.map(keyOf));
    const seen = await this.oldPrices(scope, structureId);
    const periods = seen.fees.flatMap((f) => f.periods.filter((p) => chosen.has(concessionKey(f.feeHeadId, p.periodKey))));
    if (
      periods.reduce((n, p) => n + p.dues, 0) !== input.expected.dues ||
      sum(periods.map((p) => toCents(p.after))) !== toCents(input.expected.after)
    ) {
      throw refuse("CONFLICT", "Something changed since you looked, maybe a payment or another price. Check the list again.");
    }
    const records = await this.recordsToLookAt(structureId);
    const corrected = await inTurns(records, (record) =>
      moneySave("correct prices", requireSchoolId(scope), async (tx, touch) => {
        touch(record.studentId);
        await assertSessionOpen(tx, plan.academicYearId, "bill");
        await lockFeeRecord(tx, record.id);
        await lockDuesOf(tx, record.id);
        const [fresh] = await tx.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.id, record.id));
        if (!fresh) return 0;
        const changes = (await this.oldPricesOf(tx, fresh, structureId)).filter((r) => !r.left && chosen.has(keyOf(r.due)));
        for (const change of changes) await this.savePrice(tx, change, actorId);
        if (changes.length > 0) await syncConcessionLedger(tx, record.id, actorId);
        return changes.length;
      }),
    );
    return { corrected: corrected.reduce((a, b) => a + b, 0) };
  }

  // -------------------------------------------------------------------------
  // Moving to another plan
  // -------------------------------------------------------------------------

  /** The plans of a class, the one its section points to, and the student's own. */
  async planChoices(
    scope: DataScope,
    input: { studentId: string; academicYearId: string; classId?: string; sectionId?: string | null },
  ): Promise<PlanChoices> {
    const schoolId = requireSchoolId(scope);
    const [row] = await db
      .select({
        classId: studentEnrollments.classId,
        sectionId: studentEnrollments.sectionId,
        planId: feeStructures.id,
        planName: feeStructures.name,
        status: studentFeeAssignments.status,
      })
      .from(studentEnrollments)
      .leftJoin(studentFeeAssignments, eq(studentFeeAssignments.enrollmentId, studentEnrollments.id))
      .leftJoin(feeStructures, eq(feeStructures.id, studentFeeAssignments.feeStructureId))
      .where(
        and(
          eq(studentEnrollments.studentId, input.studentId),
          eq(studentEnrollments.academicYearId, input.academicYearId),
          eq(studentEnrollments.schoolId, schoolId),
        ),
      );
    if (!row) throw refuse("NOT_FOUND", "This student isn't in a class this session.");
    const plans = await db
      .select({
        id: feeStructures.id,
        name: feeStructures.name,
        startedAt: feeStructures.billingStartedAt,
        sectionIds: sql<string[]>`coalesce((select json_agg(${feeStructureSections.sectionId}) from ${feeStructureSections} where ${feeStructureSections.feeStructureId} = ${feeStructures.id}), '[]'::json)`,
      })
      .from(feeStructures)
      .where(
        and(
          eq(feeStructures.schoolId, schoolId),
          eq(feeStructures.academicYearId, input.academicYearId),
          eq(feeStructures.classId, input.classId ?? row.classId),
          eq(feeStructures.isActive, true),
        ),
      )
      .orderBy(asc(feeStructures.createdAt));
    const picked = pickStructure(
      plans.map((p) => ({ ...p, sectionIds: new Set(p.sectionIds) })),
      input.sectionId !== undefined ? input.sectionId : row.sectionId,
    );
    return {
      current: row.planId && row.planName && row.status !== "cancelled" ? { id: row.planId, name: row.planName } : null,
      suggestedId: picked?.id ?? null,
      plans: plans.map((p) => ({ id: p.id, name: p.name, started: p.startedAt !== null })),
    };
  }

  /**
   * What moving would do: the move itself, rolled back, so the screen can't
   * promise one thing and the save do another. Left without a start, it picks
   * one: the whole session, or the first day still to come (`later`).
   */
  async previewMove(
    scope: DataScope,
    input: { studentId: string; academicYearId: string; feeStructureId: string; startsOn?: string | null; skipHeads?: string[]; classId?: string; later?: boolean },
  ): Promise<MovePlanPreview> {
    const schoolId = requireSchoolId(scope);
    const [enrollment] = await db
      .select({ id: studentEnrollments.id })
      .from(studentEnrollments)
      .where(
        and(
          eq(studentEnrollments.studentId, input.studentId),
          eq(studentEnrollments.academicYearId, input.academicYearId),
          eq(studentEnrollments.schoolId, schoolId),
        ),
      );
    if (!enrollment) throw refuse("NOT_FOUND", "This student isn't in a class this session.");
    try {
      await db.transaction(async (tx) => {
        const preview = await this.moveWithin(
          tx,
          scope,
          enrollment.id,
          { feeStructureId: input.feeStructureId, startsOn: input.startsOn, skipHeads: input.skipHeads ?? [] },
          null,
          { classId: input.classId, later: input.later },
        );
        throw new PreviewOnly(preview);
      });
    } catch (error) {
      if (error instanceof PreviewOnly) return error.preview;
      throw error;
    }
    throw new Error("The preview was not undone.");
  }

  async movePlan(
    scope: DataScope,
    input: MovePlanInput & { studentId: string; academicYearId: string; expected?: string },
    actorId: string,
  ): Promise<MovePlanPreview> {
    const schoolId = requireSchoolId(scope);
    return moneySave("move to another plan", schoolId, async (tx, touch) => {
      touch(input.studentId);
      // The enrollment first: the order leaving and rejoining lock them in.
      const [enrollment] = await tx
        .select({ id: studentEnrollments.id })
        .from(studentEnrollments)
        .where(
          and(
            eq(studentEnrollments.studentId, input.studentId),
            eq(studentEnrollments.academicYearId, input.academicYearId),
            eq(studentEnrollments.schoolId, schoolId),
          ),
        )
        .for("no key update");
      if (!enrollment) throw refuse("NOT_FOUND", "This student isn't in a class this session.");
      return this.moveWithin(tx, scope, enrollment.id, input, actorId, { expected: input.expected });
    });
  }

  /**
   * Moves one student to another plan from a day both plans begin a period on.
   *
   * From that day every never-paid due becomes what the new plan says: the same
   * fee for the same month takes the new price in place (a student has one due
   * per fee and period), and one the new plan doesn't charge is cancelled as
   * "moved". Dues with money on them keep it: part paid ones take the new price
   * when it isn't below what was paid, the rest stay and are listed. A one-time
   * fee is never charged by both plans.
   */
  async moveWithin(
    tx: Tx,
    scope: DataScope,
    enrollmentId: string,
    input: { feeStructureId: string; startsOn?: string | null; skipHeads: string[] },
    actorId: string | null,
    options: { classId?: string; later?: boolean; expected?: string } = {},
  ): Promise<MovePlanPreview> {
    const [record] = await tx
      .select({ id: studentFeeAssignments.id, academicYearId: studentFeeAssignments.academicYearId })
      .from(studentFeeAssignments)
      .where(
        and(
          eq(studentFeeAssignments.enrollmentId, enrollmentId),
          scopeWhere(atSchoolLevel(scope), {
            organizationId: studentFeeAssignments.organizationId,
            schoolId: studentFeeAssignments.schoolId,
          }),
        ),
      );
    if (!record) throw refuse("CONFLICT", "This student isn't billed yet. Bill them on the new plan instead.");
    await assertSessionOpen(tx, record.academicYearId, "bill");
    await lockFeeRecord(tx, record.id);
    await lockDuesOf(tx, record.id);
    const [before] = await tx.select().from(studentFeeAssignments).where(eq(studentFeeAssignments.id, record.id));
    const [enrollment] = await tx
      .select({ classId: studentEnrollments.classId, status: studentEnrollments.enrollmentStatus })
      .from(studentEnrollments)
      .where(eq(studentEnrollments.id, enrollmentId));
    if (!before || !enrollment) throw refuse("NOT_FOUND", "Fee assignment not found in this school.");
    if (before.status !== "active" || !(ENROLLED_STATUSES as readonly string[]).includes(enrollment.status)) {
      throw refuse("CONFLICT", "This student's billing is stopped. Start it again before changing their plan.");
    }
    const plans = await tx
      .select({
        id: feeStructures.id,
        name: feeStructures.name,
        classId: feeStructures.classId,
        academicYearId: feeStructures.academicYearId,
        isActive: feeStructures.isActive,
        startedAt: feeStructures.billingStartedAt,
      })
      .from(feeStructures)
      .where(and(inArray(feeStructures.id, [before.feeStructureId, input.feeStructureId]), eq(feeStructures.schoolId, before.schoolId)));
    const from = plans.find((p) => p.id === before.feeStructureId);
    const to = plans.find((p) => p.id === input.feeStructureId);
    if (!from || !to || !to.isActive || to.academicYearId !== before.academicYearId || to.classId !== (options.classId ?? enrollment.classId)) {
      throw refuse("CONFLICT", "That fee plan isn't one of this class's plans this session.");
    }
    if (from.id === to.id) throw refuse("CONFLICT", `They are already on ${to.name}.`);
    if (!to.startedAt) {
      throw refuse("CONFLICT", `${to.name} hasn't started billing yet. Press Start billing on that plan first.`);
    }

    const dues = await this.duesOf(tx, before.id);
    const spans = await periodSpans(tx, before.academicYearId, dues);
    const oldPlan = await feesBillingService.planFor(tx, before);
    const whole = await feesBillingService.planFor(tx, { ...before, feeStructureId: to.id, plans: [] });
    const headNames = new Map(
      (
        await tx
          .select({ id: feeHeads.id, name: feeHeads.name, category: feeHeads.category })
          .from(feeHeads)
          .where(eq(feeHeads.schoolId, before.schoolId))
      ).map((h) => [h.id, h]),
    );
    // Services and one-off charges belong to the student, not to a plan.
    const planDues = dues.filter(
      (d) => !d.periodKey.startsWith("one:") && headNames.get(d.feeHeadId)?.category !== "optional",
    );

    // ---- From which day ----
    const starts = this.startsFor(oldPlan, whole, planDues, spans);
    if (starts.length === 0) {
      throw refuse(
        "CONFLICT",
        "The two plans never begin a month or term on the same day after what is already paid, so this student can't be moved part-way.",
      );
    }
    const today = todayInIst();
    const start =
      input.startsOn === undefined
        ? options.later
          ? (starts.find((s) => s.day > today) ?? starts.at(-1))
          : starts[0]
        : starts.find((s) => s.startsOn === input.startsOn);
    if (!start) throw refuse("CONFLICT", "The new plan can't start on that day any more. Choose the start again.");

    // ---- The record's plans ----
    const kept: FeePlanSpan[] = [];
    if (start.startsOn) {
      const earlier: FeePlanSpan[] = before.plans.length
        ? before.plans
        : [{ feeStructureId: from.id, from: null, until: null, skipHeads: [] }];
      for (const span of earlier) {
        if (!span.from || span.from < start.startsOn) {
          kept.push({ ...span, until: span.until && span.until < start.startsOn ? span.until : start.startsOn });
        }
      }
    }
    const last = kept.at(-1);
    // A one-time fee an earlier plan charges, or one with money on it already, is
    // never charged again. Moving the whole session has no earlier plan.
    const once = start.startsOn ? await this.onceHeadsOf(tx, before, kept, planDues) : new Set<string>();
    let spansNow: FeePlanSpan[];
    if (last?.feeStructureId === to.id) {
      // Back to the plan the months before are on: one unbroken stretch again.
      spansNow = [...kept.slice(0, -1), { ...last, until: null }];
    } else {
      spansNow = [
        ...kept,
        { feeStructureId: to.id, from: start.startsOn, until: null, skipHeads: [...new Set([...input.skipHeads, ...once])] },
      ];
    }
    const only = spansNow.length === 1 && spansNow[0]?.skipHeads.length === 0;
    const [record2] = await tx
      .update(studentFeeAssignments)
      .set({
        feeStructureId: to.id,
        plans: only ? [] : spansNow,
        planMoves: [
          ...before.planMoves,
          { fromStructureId: from.id, toStructureId: to.id, startsOn: start.startsOn, at: new Date().toISOString(), by: actorId },
        ],
      })
      .where(eq(studentFeeAssignments.id, before.id))
      .returning();
    if (!record2) throw new Error("Failed to move the fee record.");

    // ---- Concessions ----
    const plan = await feesBillingService.planFor(tx, record2);
    const concessionsLost = await this.stretchConcessions(tx, record2, oldPlan, plan, dues, start.startsOn, headNames);

    // ---- The dues ----
    const planned = new Map(plan.filter((d) => d.feeStructureId).map((d) => [keyOf(d), d]));
    const oldOf = new Map(oldPlan.map((d) => [keyOf(d), d]));
    const inReach = planDues.filter((d) => {
      if (d.periodKey === "once") {
        const now = planned.get(keyOf(d));
        // The same plan still charges it, or neither ever did: not this move's business.
        return now ? now.feeStructureId !== oldOf.get(keyOf(d))?.feeStructureId || d.cancelReason === "moved" : oldOf.has(keyOf(d));
      }
      const span = spans.get(d.id);
      return Boolean(span) && (!start.startsOn || (span?.startDate ?? "") >= start.startsOn);
    });
    const gone = inReach.filter((d) => !planned.has(keyOf(d)));
    const cancelIds = gone
      .filter((d) => d.paymentStatus === "unpaid" || (d.paymentStatus === "cancelled" && d.cancelReason !== "staff"))
      .map((d) => d.id);
    if (cancelIds.length > 0) {
      await tx
        .update(feeInstallments)
        .set({ paymentStatus: "cancelled", cancelReason: "moved", cancelledAt: new Date() })
        .where(inArray(feeInstallments.id, cancelIds));
    }
    const staying = inReach.filter((d) => planned.has(keyOf(d)));
    const repriced = await this.reprice(
      tx,
      record2,
      dues,
      new Map(staying.map((d) => [keyOf(d), planned.get(keyOf(d))?.amountCents ?? 0n])),
    );
    for (const change of repriced) if (!change.left) await this.savePrice(tx, change, actorId);
    const atOldPrice = repriced.filter((change) => change.left).map((change) => change.due.id);
    await tx
      .update(studentFeeAssignments)
      .set({ planMoves: record2.planMoves.map((m, i, all) => (i === all.length - 1 ? { ...m, kept: atOldPrice } : m)) })
      .where(eq(studentFeeAssignments.id, record2.id));
    // Owed again: this record left them behind once, or the old plan asked them
    // only of new students and this one asks everybody.
    const back = staying.filter((d) => d.cancelReason === "moved" || d.cancelReason === "not_new").map((d) => d.id);
    if (back.length > 0) {
      await tx
        .update(feeInstallments)
        .set({ paymentStatus: "unpaid", cancelReason: null, dueDate: dueDateOnReturn(record2.academicYearId), cancelledAt: null })
        .where(inArray(feeInstallments.id, back));
      await cancelIfStillAway(tx, record2, back);
    }
    await feesBillingService.recomputeAssignmentConcessions(scope, record2.id, tx);
    await feesBillingService.generateInstallments(scope, record2.id, tx);
    await syncConcessionLedger(tx, record2.id, actorId);

    // ---- What changed ----
    const after = await this.duesOf(tx, record2.id);
    const preview: MovePlanPreview = {
      from: { id: from.id, name: from.name },
      to: { id: to.id, name: to.name },
      starts,
      startsOn: start.startsOn,
      dueBefore: fromCents(owed(dues)),
      dueAfter: fromCents(owed(after)),
      sessionBefore: fromCents(await this.sessionTotal(tx, before, oldPlan, dues)),
      sessionAfter: fromCents(await this.sessionTotal(tx, record2, plan, after)),
      changes: changesOf(dues, after, repriced, gone),
      oneTime: whole
        .filter((d) => d.periodKey === "once" && !once.has(d.feeHeadId) && !oldOf.has(keyOf(d)))
        .map((d) => ({
          feeHeadId: d.feeHeadId,
          name: headNames.get(d.feeHeadId)?.name ?? d.description,
          amount: fromCents(d.amountCents),
          skipped: input.skipHeads.includes(d.feeHeadId),
        })),
      concessionsLost,
    };
    if (options.expected !== undefined && toCents(options.expected) !== toCents(preview.dueAfter)) {
      throw refuse("CONFLICT", "Something changed since you looked, maybe a payment. Check the new amounts again.");
    }
    return preview;
  }

  /**
   * The days a move can start: a day a period of either plan begins, that cuts
   * no quarter, term or month of either in half, and has no due already paid
   * that the new plan would charge again under another period.
   */
  private startsFor(
    oldPlan: PlannedDue[],
    whole: PlannedDue[],
    dues: Due[],
    spans: Map<string, { startDate: string; endDate: string }>,
  ) {
    const periods = [...oldPlan, ...whole].flatMap((d) => (d.span && d.periodKey !== "once" ? [d.span] : []));
    const paid = dues.filter(
      (d) => d.periodKey !== "once" && (d.paymentStatus === "paid" || d.paymentStatus === "partial" || d.paymentStatus === "waived"),
    );
    const days = [...new Set(periods.map((p) => p.startDate))].sort();
    // Only one-time fees: there is nothing to split.
    if (days.length === 0) return [{ startsOn: null, day: todayInIst() }];
    return days.flatMap((day, index) => {
      if (periods.some((p) => p.startDate < day && day <= p.endDate)) return [];
      const clash = paid.some((d) => {
        const span = spans.get(d.id);
        if (!span || span.endDate < day) return false;
        return whole.some(
          (n) =>
            n.span &&
            n.feeHeadId === d.feeHeadId &&
            n.periodKey !== d.periodKey &&
            n.periodKey !== "once" &&
            n.span.startDate >= day &&
            n.span.startDate <= span.endDate &&
            span.startDate <= n.span.endDate,
        );
      });
      return clash ? [] : [{ startsOn: index === 0 ? null : day, day }];
    });
  }

  /** One-time fees the plans before a move charge, or that already have money on them. */
  private async onceHeadsOf(tx: Tx, record: Assignment, kept: FeePlanSpan[], dues: Due[]) {
    const plan = await feesBillingService.planFor(tx, {
      ...record,
      feeStructureId: kept.at(-1)?.feeStructureId ?? record.feeStructureId,
      plans: kept,
    });
    const settled = dues.filter((d) => d.periodKey === "once" && ["paid", "partial", "waived"].includes(d.paymentStatus));
    return new Set([...plan.filter((d) => d.periodKey === "once" && d.feeStructureId), ...settled].map((d) => d.feeHeadId));
  }

  /**
   * A percentage concession follows the student: it covers the new plan's
   * periods in its dates too, which may be named differently (a quarter, not
   * three months). A flat one was split over particular periods when it was
   * given, so what sat on periods the new plan doesn't have is listed for a
   * person to give again.
   */
  private async stretchConcessions(
    tx: Tx,
    record: Assignment,
    oldPlan: PlannedDue[],
    plan: PlannedDue[],
    dues: Due[],
    startsOn: string | null,
    heads: Map<string, { name: string }>,
  ) {
    const lost: MovePlanPreview["concessionsLost"] = [];
    const rows = await tx
      .select()
      .from(feeConcessions)
      .where(and(eq(feeConcessions.studentFeeAssignmentId, record.id), eq(feeConcessions.status, "active")))
      .orderBy(asc(feeConcessions.createdAt));
    if (rows.length === 0) return lost;
    const before = new Set(oldPlan.map(keyOf));
    const now = new Set(plan.map(keyOf));
    const settled = new Set(dues.filter((d) => d.paymentStatus === "paid" || d.paymentStatus === "waived").map(keyOf));
    const fresh = plan.filter((d) => !before.has(keyOf(d)) && (!startsOn || d.periodKey === "once" || (d.span?.startDate ?? "") >= startsOn));
    for (const row of rows) {
      const name = row.feeHeadId ? (heads.get(row.feeHeadId)?.name ?? "") : "";
      if (row.calculationType === "percentage") {
        const more = coveredPeriodsFor(fresh, settled, row).filter((key) => !row.coveredPeriods.includes(key));
        if (more.length > 0) {
          await tx
            .update(feeConcessions)
            .set({ coveredPeriods: [...row.coveredPeriods, ...more] })
            .where(eq(feeConcessions.id, row.id));
        } else if (row.coveredPeriods.some((key) => before.has(key) && !settled.has(key)) && !row.coveredPeriods.some((key) => now.has(key))) {
          lost.push({ name, amount: null });
        }
        continue;
      }
      const gone = sum(
        Object.entries(row.coveredShares ?? {})
          .filter(([key]) => before.has(key) && !now.has(key) && !settled.has(key))
          .map(([, cents]) => BigInt(cents)),
      );
      if (gone > 0n) lost.push({ name, amount: fromCents(gone) });
    }
    return lost;
  }

  /** The whole session's fees after concessions, made or still to come. */
  private async sessionTotal(tx: Tx, record: Assignment, plan: PlannedDue[], dues: Due[]) {
    const made = new Set(dues.map(keyOf));
    const amounts = new Map(plan.map((d) => [keyOf(d), d.amountCents]));
    for (const d of dues) amounts.set(keyOf(d), toCents(d.amount));
    const shares = concessionShares(
      coverNewDues(await feesBillingService.concessionRulesOf(tx, record.id), plan, made),
      [...amounts].map(([key, amountCents]) => ({ key, amountCents })),
    );
    return (
      sum(dues.filter((d) => d.paymentStatus !== "cancelled").map((d) => toCents(d.netAmount))) +
      sum(plan.filter((d) => !made.has(keyOf(d))).map((d) => d.amountCents - (shares.get(keyOf(d)) ?? 0n)))
    );
  }
}

const isLive = (d: Due) => d.paymentStatus === "unpaid" || d.paymentStatus === "partial" || d.paymentStatus === "paid";
const owed = (dues: Due[]) => sum(dues.filter(isLive).map((d) => toCents(d.netAmount) - toCents(d.paidAmount)));

function changesOf(before: Due[], after: Due[], repriced: Repriced[], gone: Due[]): MovePlanPreview["changes"] {
  const was = new Map(before.map((d) => [d.id, d]));
  const leftOf = new Map(repriced.filter((r) => r.left).map((r) => [r.due.id, r]));
  const goneIds = new Set(gone.map((d) => d.id));
  return after.flatMap((now): MovePlanPreview["changes"] => {
    const old = was.get(now.id);
    const row = { name: now.description ?? "", paid: now.paidAmount };
    if (!old || (!isLive(old) && isLive(now))) return isLive(now) ? [{ ...row, kind: "new", was: null, now: now.netAmount }] : [];
    if (isLive(old) && !isLive(now) && now.paymentStatus === "cancelled") return [{ ...row, kind: "cancelled", was: old.netAmount, now: null }];
    if (!isLive(now) && now.paymentStatus !== "waived") return [];
    const stuck = leftOf.get(now.id);
    if (stuck) return [{ ...row, kind: "kept", was: old.netAmount, now: fromCents(stuck.net) }];
    if (goneIds.has(now.id)) return [{ ...row, kind: "kept", was: old.netAmount, now: null }];
    return old.netAmount !== now.netAmount ? [{ ...row, kind: "price", was: old.netAmount, now: now.netAmount }] : [];
  });
}

export const feesCorrectionService = new FeesCorrectionService();
