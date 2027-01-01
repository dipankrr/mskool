import {
  atSchoolLevel,
  requireSchoolId,
  yearVisibilityWhere,
} from "./academic.service";
import {
  concessionKey,
  concessionShares,
  coveredPeriodsFor,
  coverNewDues,
  fromCents,
  monthsBetween,
  periodOptions,
  toCents,
  type LineFrequency,
  type PeriodOption,
  wholeInsideAway,
} from "./fees-maths";
import { currentBreakup, savedBreakups } from "./fee-breakup";
import { moneySave } from "./fees-guard";
import { assertSessionOpen, awayNow, billedFromPlan, cancelIfStillAway, cancelReopenedForTimeAway, dueDateOnReturn, feesBillingService, lockDuesOf, lockFeeRecord, undoAwayWriteOffs } from "./fees-billing.service";
import { todayInIst } from "./enrollment-status";
import { dueDescription, endOfMonthIso, isoOf, nextDay } from "./fees-maths";
import { refuse } from "./service-error";
import { notificationService } from "./notify/notification.service";
import { scopeWhere, type DataScope, type ScopeColumns } from "@repo/authz";
import type {
  CreateConcessionInput,
  CreateFeeHeadInput,
  CreateFeeStructureInput,
  CreateFeeStructureLineInput,
  CreateLateFeeRuleInput,
  CreateSubscriptionInput,
  UpdateSubscriptionInput,
  UpdateFeeHeadInput,
  UpdateFeeStructureInput,
  UpdateFeeStructureLineInput,
} from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  feeConcessions,
  feeHeads,
  feeInstallments,
  feeLinePeriods,
  feeSessionSettings,
  feeStructureLines,
  feeStructureSections,
  feeStructures,
  lateFeeRules,
  sections,
  studentFeeAssignments,
  studentOptionalFeeSubscriptions,
  students,
  terms,
  type FeeBreakupVersion,
} from "@repo/db/schema";
import { and, asc, eq, gt, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";

/**
 * FEES — the configuration layer. Phase 4, chunk F3.
 *
 * Knows nothing about HTTP. Every read takes a DataScope (or the plural
 * scopes) as a REQUIRED argument and filters by it (hard rule 1); every
 * create re-reads its parents through the caller's scope, because a FK proves
 * a row EXISTS, not that it belongs to your tenant (the section-service
 * pattern).
 *
 * Everything here is SCHOOL-level configuration: heads, structures, lines and
 * late-fee rules have no class/section dimension their own (a structure
 * ADDRESSES a class, but the right to manage fees is a school-office right,
 * not a class-teacher one), so the scope widens with `atSchoolLevel` — the
 * same entity-shape reasoning as subjects. Subscriptions and concessions are
 * STUDENT-level rows but are managed by the same office roles; their re-reads
 * key on the student's own school, so a class-scoped caller cannot smuggle a
 * student of another branch past the school gate.
 *
 * Money is a decimal STRING end to end (hard rule 4): the `money` arithmetic
 * helpers below work in integer paise (BigInt) so no float ever touches a
 * concession computation.
 *
 * NOT in the scope tree — no `scope_nodes` rows (hard rule 12 names
 * school/class/section only). The billing engine (F4) and collection (F5)
 * live in their own files; this file is the vocabulary's CRUD.
 */

const HEAD_SCOPE: ScopeColumns = {
  organizationId: feeHeads.organizationId,
  schoolId: feeHeads.schoolId,
};
const STRUCTURE_SCOPE: ScopeColumns = {
  organizationId: feeStructures.organizationId,
  schoolId: feeStructures.schoolId,
};
const LINE_SCOPE: ScopeColumns = {
  organizationId: feeStructureLines.organizationId,
  schoolId: feeStructureLines.schoolId,
};
const PERIOD_SCOPE: ScopeColumns = {
  organizationId: feeLinePeriods.organizationId,
  schoolId: feeLinePeriods.schoolId,
};
const RULE_SCOPE: ScopeColumns = {
  organizationId: lateFeeRules.organizationId,
  schoolId: lateFeeRules.schoolId,
};
const SUBSCRIPTION_SCOPE: ScopeColumns = {
  organizationId: studentOptionalFeeSubscriptions.organizationId,
  schoolId: studentOptionalFeeSubscriptions.schoolId,
};
const CONCESSION_SCOPE: ScopeColumns = {
  organizationId: feeConcessions.organizationId,
  schoolId: feeConcessions.schoolId,
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;

// ---------------------------------------------------------------------------

export class FeesService {
  // -------------------------------------------------------------------------
  // Fee heads
  // -------------------------------------------------------------------------

  /**
   * A duplicate name within the school is refused by
   * `fee_heads_school_name_uq`, not pre-checked here (ADR-022): the
   * constraint holds by construction and `translateErrors` words it.
   */
  async createFeeHead(scope: DataScope, input: CreateFeeHeadInput, actorId: string) {
    const schoolId = requireSchoolId(scope);

    const [head] = await db
      .insert(feeHeads)
      .values({
        ...input,
        organizationId: scope.organizationId,
        schoolId,
        createdBy: actorId,
      })
      .returning();

    if (!head) {
      throw new Error("Failed to create fee head.");
    }
    return head;
  }

  /**
   * The school's ACTIVE heads, alphabetical — a head picker is scanned by
   * eye. The inactive rows are history that structures, assignments and
   * ledger rows still point at (hard rule 2), not options for tomorrow's
   * structure.
   */
  async listFeeHeads(scopes: DataScope[]) {
    return db
      .select()
      .from(feeHeads)
      .where(
        and(
          scopeWhere(scopes.map(atSchoolLevel), HEAD_SCOPE),
          eq(feeHeads.isActive, true),
          eq(feeHeads.isSystem, false),
        ),
      )
      .orderBy(asc(feeHeads.name));
  }

  /** Single read — inactive rows resolve (the ledger must keep its FKs). */
  async getFeeHeadById(scope: DataScope, headId: string) {
    const [head] = await db
      .select()
      .from(feeHeads)
      .where(
        and(
          eq(feeHeads.id, headId),
          scopeWhere(atSchoolLevel(scope), HEAD_SCOPE),
        ),
      );
    return head ?? null;
  }

  async updateFeeHead(scope: DataScope, headId: string, input: UpdateFeeHeadInput) {
    if (input.category !== undefined) {
      const [onLine] = await db
        .select({ id: feeStructureLines.id })
        .from(feeStructureLines)
        .where(eq(feeStructureLines.feeHeadId, headId))
        .limit(1);
      const [onService] = await db
        .select({ id: studentOptionalFeeSubscriptions.id })
        .from(studentOptionalFeeSubscriptions)
        .where(eq(studentOptionalFeeSubscriptions.feeHeadId, headId))
        .limit(1);
      const [current] = await db
        .select({ category: feeHeads.category })
        .from(feeHeads)
        .where(eq(feeHeads.id, headId));
      if ((onLine || onService) && current && current.category !== input.category) {
        throw refuse(
          "CONFLICT",
          "This fee type is already in use, so its kind can't change. Create a new fee type instead.",
        );
      }
    }
    const [head] = await db
      .update(feeHeads)
      .set(input)
      .where(
        and(
          eq(feeHeads.id, headId),
          scopeWhere(atSchoolLevel(scope), HEAD_SCOPE),
        ),
      )
      .returning();
    return head ?? null;
  }

  /** Never a DELETE (hard rule 2) — the whole fee chain points at a head. */
  async deactivateFeeHead(scope: DataScope, headId: string) {
    const [head] = await db
      .update(feeHeads)
      .set({ isActive: false })
      .where(
        and(
          eq(feeHeads.id, headId),
          scopeWhere(atSchoolLevel(scope), HEAD_SCOPE),
        ),
      )
      .returning();
    return head ?? null;
  }

  // -------------------------------------------------------------------------
  // Fee structures
  // -------------------------------------------------------------------------

  /**
   * Creates the class-level template. Both parents are RE-READ through the
   * caller's scope first: the FKs to `classes` and `academic_years` never
   * mention `school_id`, so Postgres would happily accept a structure
   * pointing at another branch's class — the cross-tenant link the section
   * service refuses for the same shape.
   */
  async createFeeStructure(scope: DataScope, input: CreateFeeStructureInput, actorId: string) {
    const schoolId = requireSchoolId(scope);

    const [klass] = await db
      .select({ id: classes.id })
      .from(classes)
      .where(
        and(eq(classes.id, input.classId), eq(classes.schoolId, schoolId)),
      );
    if (!klass) {
      throw new Error("Class not found in this school.");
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
      throw new Error("Academic year not found in this school.");
    }

    const [structure] = await db
      .insert(feeStructures)
      .values({
        ...input,
        organizationId: scope.organizationId,
        schoolId,
        createdBy: actorId,
      })
      .returning();

    if (!structure) {
      throw new Error("Failed to create fee structure.");
    }
    return structure;
  }

  /**
   * The structures of ONE year, for structure pickers and the setup screen.
   * `includeHistory` is REQUIRED (the ADR-024 rule): when false, the read is
   * pinned to the current session via the year JOIN, so a stale or guessed
   * id for a closed year returns nothing.
   */
  async listFeeStructures(
    scopes: DataScope[],
    academicYearId: string,
    includeHistory: boolean,
  ) {
    return db
      .select()
      .from(feeStructures)
      .innerJoin(
        academicYears,
        eq(academicYears.id, feeStructures.academicYearId),
      )
      .where(
        and(
          scopeWhere(scopes.map(atSchoolLevel), STRUCTURE_SCOPE),
          eq(feeStructures.academicYearId, academicYearId),
          yearVisibilityWhere(includeHistory),
        ),
      )
      .orderBy(asc(feeStructures.name))
      .then((rows) => rows.map((row) => row.fee_structures));
  }

  /** Single read with the same year-visibility gate. */
  async getFeeStructureById(
    scope: DataScope,
    structureId: string,
    includeHistory: boolean,
  ) {
    const [row] = await db
      .select()
      .from(feeStructures)
      .innerJoin(
        academicYears,
        eq(academicYears.id, feeStructures.academicYearId),
      )
      .where(
        and(
          eq(feeStructures.id, structureId),
          scopeWhere(atSchoolLevel(scope), STRUCTURE_SCOPE),
          yearVisibilityWhere(includeHistory),
        ),
      );
    return row?.fee_structures ?? null;
  }

  async updateFeeStructure(
    scope: DataScope,
    structureId: string,
    input: UpdateFeeStructureInput,
  ) {
    const [structure] = await db
      .update(feeStructures)
      .set(input)
      .where(
        and(
          eq(feeStructures.id, structureId),
          scopeWhere(atSchoolLevel(scope), STRUCTURE_SCOPE),
        ),
      )
      .returning();
    return structure ?? null;
  }

  /**
   * Deactivation, never delete (hard rule 2): fee records keep pointing at a
   * structure. Its sections are released so a replacement can take them.
   */
  async deactivateFeeStructure(scope: DataScope, structureId: string) {
    return db.transaction(async (tx) => {
      const [target] = await tx
        .select({ id: feeStructures.id, academicYearId: feeStructures.academicYearId })
        .from(feeStructures)
        .where(
          and(eq(feeStructures.id, structureId), scopeWhere(atSchoolLevel(scope), STRUCTURE_SCOPE)),
        );
      if (!target) return null;
      await assertSessionOpen(tx, target.academicYearId);
      // Decision 10: retiring would not stop its students' billing, so it is
      // refused while anyone is billed from it.
      const onIt = await tx
        .select({ id: studentFeeAssignments.id })
        .from(studentFeeAssignments)
        .where(
          and(
            billedFromPlan(structureId),
            ne(studentFeeAssignments.status, "cancelled"),
          ),
        );
      if (onIt.length > 0) {
        const who = onIt.length === 1 ? "1 student is" : `${onIt.length} students are`;
        throw refuse(
          "CONFLICT",
          `${who} billed from this fee structure, so it can't be retired. Their dues would keep coming from it.`,
        );
      }
      const [structure] = await tx
        .update(feeStructures)
        .set({ isActive: false })
        .where(
          and(
            eq(feeStructures.id, structureId),
            scopeWhere(atSchoolLevel(scope), STRUCTURE_SCOPE),
          ),
        )
        .returning();
      if (structure) {
        await tx
          .delete(feeStructureSections)
          .where(eq(feeStructureSections.feeStructureId, structureId));
      }
      return structure ?? null;
    });
  }

  // -------------------------------------------------------------------------
  // Fee structure lines and their schedules
  // -------------------------------------------------------------------------

  /** The session as the schedule maths needs it. */
  private async sessionShape(exec: Executor, schoolId: string, academicYearId: string) {
    const [year] = await exec
      .select({ startDate: academicYears.startDate, endDate: academicYears.endDate })
      .from(academicYears)
      .where(and(eq(academicYears.id, academicYearId), eq(academicYears.schoolId, schoolId)));
    if (!year) {
      throw refuse("BAD_REQUEST", "Academic year not found in this school.");
    }
    const yearTerms = await exec
      .select({
        id: terms.id,
        name: terms.name,
        startDate: terms.startDate,
        endDate: terms.endDate,
      })
      .from(terms)
      .where(eq(terms.academicYearId, academicYearId))
      .orderBy(asc(terms.sequenceNumber));
    return { startDate: year.startDate, endDate: year.endDate, terms: yearTerms };
  }

  /**
   * Brings a session's fee lines in line with its charged months and due day
   * (decision 12), only where no due exists yet for that line and period: a
   * monthly line gains the months now charged and drops those no longer
   * charged, and every period's due date follows the due day unless it was set
   * by hand. Dues already created never change.
   */
  async applySettingsToLines(scope: DataScope, academicYearId: string, outer?: Tx) {
    const schoolId = requireSchoolId(scope);
    return (outer ?? db).transaction(async (tx) => {
      await assertSessionOpen(tx, academicYearId, "bill");
      const session = await this.sessionShape(tx, schoolId, academicYearId);
      const dueDay = await feesBillingService.dueDayOf(tx, schoolId, academicYearId);
      const [settings] = await tx
        .select({ chargedMonths: feeSessionSettings.chargedMonths })
        .from(feeSessionSettings)
        .where(
          and(
            eq(feeSessionSettings.schoolId, schoolId),
            eq(feeSessionSettings.academicYearId, academicYearId),
          ),
        );
      const charged = new Set(settings?.chargedMonths ?? []);
      const lines = await tx
        .select({
          id: feeStructureLines.id,
          feeHeadId: feeStructureLines.feeHeadId,
          feeStructureId: feeStructureLines.feeStructureId,
          frequency: feeStructureLines.frequency,
          amount: feeStructureLines.amount,
        })
        .from(feeStructureLines)
        .innerJoin(feeStructures, eq(feeStructures.id, feeStructureLines.feeStructureId))
        .where(
          and(
            eq(feeStructures.schoolId, schoolId),
            eq(feeStructures.academicYearId, academicYearId),
            eq(feeStructures.isActive, true),
          ),
        );

      let linesUpdated = 0;
      let periodsKept = 0;
      // Read for every line at once, decided in memory, written at once: a school has
      // some 40 lines, and a trip for each step of each took a minute.
      const [billedOf, everyRow] = await Promise.all([
        Promise.all(
          lines.map((line) =>
            tx
              .selectDistinct({ periodKey: feeInstallments.periodKey })
              .from(feeInstallments)
              .innerJoin(
                studentFeeAssignments,
                eq(studentFeeAssignments.id, feeInstallments.studentFeeAssignmentId),
              )
              .where(
                and(billedFromPlan(line.feeStructureId), eq(feeInstallments.feeHeadId, line.feeHeadId)),
              ),
          ),
        ),
        lines.length === 0
          ? []
          : tx
              .select()
              .from(feeLinePeriods)
              .where(inArray(feeLinePeriods.feeStructureLineId, lines.map((l) => l.id))),
      ]);
      const gone: { feeStructureId: string; feeHeadId: string; keys: string[] }[] = [];
      const goneIds: string[] = [];
      const moved = new Map<string, string[]>();
      const added: (typeof feeLinePeriods.$inferInsert)[] = [];
      for (const [i, line] of lines.entries()) {
        const billed = new Set(billedOf[i]!.map((r) => r.periodKey));
        const options = periodOptions(line.frequency, session, dueDay);
        const byKey = new Map(options.map((o) => [o.key, o]));
        const rows = everyRow.filter((row) => row.feeStructureLineId === line.id);
        const dropped: string[] = [];
        let changed = false;

        for (const row of rows) {
          if (billed.has(row.periodKey)) {
            periodsKept += 1;
            continue;
          }
          if (line.frequency === "monthly" && charged.size > 0 && !charged.has(row.periodKey)) {
            dropped.push(row.periodKey);
            goneIds.push(row.id);
            changed = true;
            continue;
          }
          const option = byKey.get(row.periodKey);
          if (option && !row.dueDateEdited && option.dueDate !== row.dueDate) {
            moved.set(option.dueDate, [...(moved.get(option.dueDate) ?? []), row.id]);
            changed = true;
          }
        }
        if (dropped.length > 0) {
          gone.push({ feeStructureId: line.feeStructureId, feeHeadId: line.feeHeadId, keys: dropped });
        }
        if (line.frequency === "monthly" && charged.size > 0) {
          const have = new Set(rows.map((r) => r.periodKey));
          const add = options.filter((o) => charged.has(o.key) && !have.has(o.key));
          if (add.length > 0) {
            added.push(
              ...add.map((o) => ({
                organizationId: scope.organizationId,
                schoolId,
                feeStructureLineId: line.id,
                periodKey: o.key,
                label: o.label,
                startDate: o.startDate,
                endDate: o.endDate,
                dueDate: o.dueDate,
                amount: line.amount,
                termId: o.termId,
              })),
            );
            changed = true;
          }
        }
        if (changed) linesUpdated += 1;
      }
      await this.assertNoFlatConcessions(tx, gone);
      if (goneIds.length > 0) await tx.delete(feeLinePeriods).where(inArray(feeLinePeriods.id, goneIds));
      await Promise.all(
        [...moved].map(([dueDate, ids]) =>
          tx.update(feeLinePeriods).set({ dueDate }).where(inArray(feeLinePeriods.id, ids)),
        ),
      );
      if (added.length > 0) await tx.insert(feeLinePeriods).values(added);
      return { linesUpdated, periodsKept };
    });
  }

  /**
   * Saves a session's settings and puts them on its fees, both or neither. Saved
   * first and then refused, a month taken out stopped billing for services while
   * the plans still charged it.
   */
  async saveSettingsOntoLines(
    scope: DataScope,
    academicYearId: string,
    data: Parameters<typeof feesBillingService.setSessionSettings>[2],
  ) {
    let applied: Awaited<ReturnType<FeesService["applySettingsToLines"]>> | undefined;
    const settings = await feesBillingService.setSessionSettings(scope, academicYearId, data, async (tx) => {
      applied = await this.applySettingsToLines(scope, academicYearId, tx);
    });
    return { ...settings, ...(applied ? { applied } : {}) };
  }

  /** Every period a line of this frequency could charge this session. */
  async listPeriodOptions(
    scope: DataScope,
    academicYearId: string,
    frequency: LineFrequency,
  ): Promise<PeriodOption[]> {
    const schoolId = requireSchoolId(scope);
    const session = await this.sessionShape(db, schoolId, academicYearId);
    const dueDay = await feesBillingService.dueDayOf(db, schoolId, academicYearId);
    return periodOptions(frequency, session, dueDay);
  }

  /**
   * Makes a line's schedule match what was asked. A row edited by hand keeps
   * that edit; everything else follows the line. Dues already created are never
   * touched: they carry their own amounts.
   *
   * With no periods named, a new line starts from the months the school charges.
   */
  /**
   * R6: a flat concession fixed its share of each period when it was given.
   * Dropping a period it covers from a schedule would drop that share with it,
   * so the student would get less than granted. Refused; void and give the
   * concession again, or keep the period.
   */
  private async assertNoFlatConcessionOn(tx: Tx, lineId: string, removedKeys: string[]) {
    if (removedKeys.length === 0) return;
    const [line] = await tx
      .select({ feeStructureId: feeStructureLines.feeStructureId, feeHeadId: feeStructureLines.feeHeadId })
      .from(feeStructureLines)
      .where(eq(feeStructureLines.id, lineId));
    if (!line) return;
    await this.assertNoFlatConcessions(tx, [{ ...line, keys: removedKeys }]);
  }

  /** The same for several fees at once. */
  private async assertNoFlatConcessions(
    tx: Tx,
    removed: { feeStructureId: string; feeHeadId: string; keys: string[] }[],
  ) {
    const plans = [...new Set(removed.map((r) => r.feeStructureId))];
    const covering = await Promise.all(
      plans.map((plan) =>
        tx
          .select({ coveredPeriods: feeConcessions.coveredPeriods })
          .from(feeConcessions)
          .innerJoin(studentFeeAssignments, eq(studentFeeAssignments.id, feeConcessions.studentFeeAssignmentId))
          .where(
            and(
              billedFromPlan(plan),
              eq(feeConcessions.status, "active"),
              eq(feeConcessions.calculationType, "flat"),
            ),
          ),
      ),
    );
    const hit = plans.flatMap((plan, i) => {
      const keys = new Set(
        removed.filter((r) => r.feeStructureId === plan).flatMap((r) => r.keys.map((key) => `${r.feeHeadId}:${key}`)),
      );
      return covering[i]!.flatMap((c) => c.coveredPeriods).filter((key) => keys.has(key));
    })[0];
    if (hit) {
      throw refuse(
        "CONFLICT",
        `A flat concession covers ${hit.slice(hit.indexOf(":") + 1)} for a student on this fee. Keep that period, or void the concession and give it again after the change.`,
      );
    }
  }

  private async syncSchedule(
    tx: Tx,
    args: {
      organizationId: string;
      schoolId: string;
      academicYearId: string;
      lineId: string;
      frequency: LineFrequency;
      amount: string;
      periodKeys?: string[];
      frequencyChanged: boolean;
    },
  ) {
    const session = await this.sessionShape(tx, args.schoolId, args.academicYearId);
    const dueDay = await feesBillingService.dueDayOf(tx, args.schoolId, args.academicYearId);
    const options = periodOptions(args.frequency, session, dueDay);
    const byKey = new Map(options.map((o) => [o.key, o]));

    if (args.frequencyChanged) {
      const old = await tx
        .select({ periodKey: feeLinePeriods.periodKey })
        .from(feeLinePeriods)
        .where(eq(feeLinePeriods.feeStructureLineId, args.lineId));
      await this.assertNoFlatConcessionOn(tx, args.lineId, old.map((r) => r.periodKey));
      await tx.delete(feeLinePeriods).where(eq(feeLinePeriods.feeStructureLineId, args.lineId));
    }
    const existing = await tx
      .select()
      .from(feeLinePeriods)
      .where(eq(feeLinePeriods.feeStructureLineId, args.lineId));

    let keys = args.periodKeys;
    if (!keys) {
      if (existing.length > 0) {
        keys = existing.map((row) => row.periodKey);
      } else if (args.frequency === "monthly") {
        const [settings] = await tx
          .select({ chargedMonths: feeSessionSettings.chargedMonths })
          .from(feeSessionSettings)
          .where(
            and(
              eq(feeSessionSettings.schoolId, args.schoolId),
              eq(feeSessionSettings.academicYearId, args.academicYearId),
            ),
          );
        const charged = settings?.chargedMonths ?? [];
        keys = charged.length > 0 ? charged : options.map((o) => o.key);
      } else if (args.frequency === "once") {
        keys = options.map((o) => o.key);
      } else {
        // A quarter, half-year or term is ticked when it holds a month the school
        // charges (#9): a school that bills October to March doesn't get April
        // to June ticked for it.
        const [settings] = await tx
          .select({ chargedMonths: feeSessionSettings.chargedMonths })
          .from(feeSessionSettings)
          .where(
            and(
              eq(feeSessionSettings.schoolId, args.schoolId),
              eq(feeSessionSettings.academicYearId, args.academicYearId),
            ),
          );
        const charged = new Set(settings?.chargedMonths ?? []);
        keys =
          charged.size === 0
            ? options.map((o) => o.key)
            : options
                .filter((o) =>
                  monthsBetween(o.startDate, o.endDate).some((m) =>
                    charged.has(`${m.year}-${String(m.month).padStart(2, "0")}`),
                  ),
                )
                .map((o) => o.key);
        if (keys.length === 0) keys = options.map((o) => o.key);
      }
    }
    const unknown = keys.find((key) => !byKey.has(key));
    if (unknown) {
      throw refuse("BAD_REQUEST", "Those periods are not all in this session.");
    }
    if (keys.length === 0) {
      throw refuse("BAD_REQUEST", "Choose at least one period for this fee.");
    }

    const wanted = new Set(keys);
    await this.assertNoFlatConcessionOn(
      tx,
      args.lineId,
      existing.filter((row) => !wanted.has(row.periodKey)).map((row) => row.periodKey),
    );
    const off = existing.filter((row) => !wanted.has(row.periodKey)).map((row) => row.id);
    const priced = existing.filter((row) => wanted.has(row.periodKey) && !row.amountEdited).map((row) => row.id);
    if (off.length > 0) await tx.delete(feeLinePeriods).where(inArray(feeLinePeriods.id, off));
    if (priced.length > 0) {
      await tx.update(feeLinePeriods).set({ amount: args.amount }).where(inArray(feeLinePeriods.id, priced));
    }
    const have = new Set(existing.map((row) => row.periodKey));
    const toAdd = keys.filter((key) => !have.has(key));
    if (toAdd.length > 0) {
      await tx.insert(feeLinePeriods).values(
        toAdd.map((key) => {
          const option = byKey.get(key);
          if (!option) throw refuse("BAD_REQUEST", "Those periods are not all in this session.");
          return {
            organizationId: args.organizationId,
            schoolId: args.schoolId,
            feeStructureLineId: args.lineId,
            periodKey: key,
            label: option.label,
            startDate: option.startDate,
            endDate: option.endDate,
            dueDate: option.dueDate,
            amount: args.amount,
            termId: option.termId,
          };
        }),
      );
    }
  }

  /**
   * Adds a fee to a structure and builds its schedule. The structure and the
   * head are both re-read in scope. An Optional head is refused: students opt
   * in to those through a service, and having it on a line too would bill the
   * same month twice.
   */
  async createFeeStructureLine(
    scope: DataScope,
    structureId: string,
    input: CreateFeeStructureLineInput,
  ) {
    const schoolId = requireSchoolId(scope);

    return db.transaction(async (tx) => {
      const [structure] = await tx
        .select({ id: feeStructures.id, academicYearId: feeStructures.academicYearId })
        .from(feeStructures)
        .where(and(eq(feeStructures.id, structureId), eq(feeStructures.schoolId, schoolId)));
      if (!structure) {
        throw refuse("NOT_FOUND", "Fee structure not found in this school.");
      }
      await assertSessionOpen(tx, structure.academicYearId, "bill");

      const [head] = await tx
        .select({ id: feeHeads.id, category: feeHeads.category })
        .from(feeHeads)
        .where(
          and(
            eq(feeHeads.id, input.feeHeadId),
            eq(feeHeads.schoolId, schoolId),
            eq(feeHeads.isActive, true),
          ),
        );
      if (!head) {
        throw refuse("NOT_FOUND", "Fee head not found in this school.");
      }
      if (head.category === "optional") {
        throw refuse(
          "BAD_REQUEST",
          "This is an optional fee type. Students join it as a service, so it cannot also sit on a fee structure.",
        );
      }

      const { periodKeys, breakup, ...values } = input;
      const [line] = await tx
        .insert(feeStructureLines)
        .values({
          ...values,
          breakups: savedBreakups([], breakup, values, new Date().toISOString()),
          organizationId: scope.organizationId,
          schoolId,
          feeStructureId: structureId,
        })
        .returning();
      if (!line) {
        throw new Error("Failed to create fee structure line.");
      }

      await this.syncSchedule(tx, {
        organizationId: scope.organizationId,
        schoolId,
        academicYearId: structure.academicYearId,
        lineId: line.id,
        frequency: line.frequency,
        amount: line.amount,
        periodKeys,
        frequencyChanged: false,
      });
      return line;
    });
  }

  async listFeeStructureLines(scope: DataScope, structureId: string) {
    const lines = await db
      .select()
      .from(feeStructureLines)
      .where(
        and(
          eq(feeStructureLines.feeStructureId, structureId),
          scopeWhere(atSchoolLevel(scope), LINE_SCOPE),
        ),
      )
      .orderBy(asc(feeStructureLines.createdAt));
    if (lines.length === 0) return [];
    const periods = await db
      .select()
      .from(feeLinePeriods)
      .where(
        inArray(
          feeLinePeriods.feeStructureLineId,
          lines.map((line) => line.id),
        ),
      )
      .orderBy(asc(feeLinePeriods.startDate));
    return lines.map((line) => ({
      ...line,
      breakup: currentBreakup(line.breakups),
      periods: periods.filter((period) => period.feeStructureLineId === line.id),
    }));
  }

  async updateFeeStructureLine(
    scope: DataScope,
    lineId: string,
    input: UpdateFeeStructureLineInput,
  ) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      const [current] = await tx
        .select({
          id: feeStructureLines.id,
          frequency: feeStructureLines.frequency,
          amount: feeStructureLines.amount,
          breakups: feeStructureLines.breakups,
          feeHeadId: feeStructureLines.feeHeadId,
          feeStructureId: feeStructureLines.feeStructureId,
          academicYearId: feeStructures.academicYearId,
        })
        .from(feeStructureLines)
        .innerJoin(feeStructures, eq(feeStructures.id, feeStructureLines.feeStructureId))
        .where(
          and(
            eq(feeStructureLines.id, lineId),
            scopeWhere(atSchoolLevel(scope), LINE_SCOPE),
          ),
        );
      if (!current) return null;
      await assertSessionOpen(tx, current.academicYearId, "bill");

      // Decision 1: once a line has dues, how often it charges is locked. A
      // new frequency names its periods differently, so the old dues would stay
      // and new ones would charge the same months again (fee rules R1).
      if (input.frequency !== undefined && input.frequency !== current.frequency) {
        // The hourly run locks a fee record before it reads the plan. Holding them
        // all, it can't be making the old kind of due while this looks for one.
        await tx
          .select({ id: studentFeeAssignments.id })
          .from(studentFeeAssignments)
          .where(billedFromPlan(current.feeStructureId))
          .orderBy(asc(studentFeeAssignments.id))
          .for("no key update");
        const [billed] = await tx
          .select({ id: feeInstallments.id })
          .from(feeInstallments)
          .innerJoin(
            studentFeeAssignments,
            eq(studentFeeAssignments.id, feeInstallments.studentFeeAssignmentId),
          )
          .where(
            and(
              billedFromPlan(current.feeStructureId),
              eq(feeInstallments.feeHeadId, current.feeHeadId),
            ),
          )
          .limit(1);
        if (billed) {
          throw refuse(
            "CONFLICT",
            "This fee already has dues, so how often it's charged can't change. You can still change its price or months.",
          );
        }
      }

      const { periodKeys, breakup, ...asked } = input;
      const breakups = savedBreakups(
        current.breakups,
        breakup,
        { frequency: asked.frequency ?? current.frequency, amount: asked.amount ?? current.amount },
        new Date().toISOString(),
      );
      const values = { ...asked, ...(breakups !== current.breakups ? { breakups } : {}) };
      // Changing only the months has no column to set; the schedule is the edit.
      const hasColumns = Object.values(values).some((value) => value !== undefined);
      const [line] = hasColumns
        ? await tx
            .update(feeStructureLines)
            .set(values)
            .where(eq(feeStructureLines.id, lineId))
            .returning()
        : await tx.select().from(feeStructureLines).where(eq(feeStructureLines.id, lineId));
      if (!line) return null;

      // A price typed on the schedule by hand would leave the parts not adding up.
      if (currentBreakup(line.breakups).length > 0) {
        await tx.update(feeLinePeriods).set({ amountEdited: false }).where(eq(feeLinePeriods.feeStructureLineId, lineId));
      }
      await this.syncSchedule(tx, {
        organizationId: scope.organizationId,
        schoolId,
        academicYearId: current.academicYearId,
        lineId,
        frequency: line.frequency,
        amount: line.amount,
        periodKeys,
        frequencyChanged: line.frequency !== current.frequency,
      });
      return line;
    });
  }

  /** Changes one row of a schedule: "₹1,200 from October" or a different date. */
  async updateLinePeriod(
    scope: DataScope,
    periodId: string,
    input: { amount?: string; dueDate?: string },
  ) {
    const [owner] = await db
      .select({ academicYearId: feeStructures.academicYearId, amount: feeLinePeriods.amount, breakups: feeStructureLines.breakups })
      .from(feeLinePeriods)
      .innerJoin(feeStructureLines, eq(feeStructureLines.id, feeLinePeriods.feeStructureLineId))
      .innerJoin(feeStructures, eq(feeStructures.id, feeStructureLines.feeStructureId))
      .where(and(eq(feeLinePeriods.id, periodId), scopeWhere(atSchoolLevel(scope), PERIOD_SCOPE)));
    if (!owner) return null;
    this.assertPartsStillAddUp(owner, input.amount);
    await assertSessionOpen(db, owner.academicYearId, "bill");
    const [period] = await db
      .update(feeLinePeriods)
      .set({
        ...(input.amount !== undefined ? { amount: input.amount, amountEdited: true } : {}),
        ...(input.dueDate !== undefined ? { dueDate: input.dueDate, dueDateEdited: true } : {}),
      })
      .where(
        and(
          eq(feeLinePeriods.id, periodId),
          scopeWhere(atSchoolLevel(scope), PERIOD_SCOPE),
        ),
      )
      .returning();
    return period ?? null;
  }

  private assertPartsStillAddUp(row: { amount: string; breakups: FeeBreakupVersion[] }, amount: string | undefined) {
    if (amount === undefined || toCents(amount) === toCents(row.amount) || currentBreakup(row.breakups).length === 0) return;
    throw refuse("CONFLICT", "This fee has a breakup, so its amount comes from its parts. Change the parts instead.");
  }

  /** `updateLinePeriod` for several rows, all or none: one month's price on every fee. */
  async updateLinePeriods(
    scope: DataScope,
    rows: { id: string; amount?: string; dueDate?: string }[],
  ): Promise<{ updated: number }> {
    return db.transaction(async (tx) => {
      const ids = rows.map((row) => row.id);
      const found = await tx
        .select({
          id: feeLinePeriods.id,
          amount: feeLinePeriods.amount,
          breakups: feeStructureLines.breakups,
          academicYearId: feeStructures.academicYearId,
        })
        .from(feeLinePeriods)
        .innerJoin(feeStructureLines, eq(feeStructureLines.id, feeLinePeriods.feeStructureLineId))
        .innerJoin(feeStructures, eq(feeStructures.id, feeStructureLines.feeStructureId))
        .where(and(inArray(feeLinePeriods.id, ids), scopeWhere(atSchoolLevel(scope), PERIOD_SCOPE)));
      if (found.length !== new Set(ids).size) {
        throw refuse("NOT_FOUND", "One of these months is no longer on the plan. Open it again.");
      }
      for (const row of found) this.assertPartsStillAddUp(row, rows.find((r) => r.id === row.id)?.amount);
      for (const yearId of new Set(found.map((f) => f.academicYearId))) await assertSessionOpen(tx, yearId, "bill");
      await Promise.all(
        rows.map((row) =>
          tx
            .update(feeLinePeriods)
            .set({
              ...(row.amount !== undefined ? { amount: row.amount, amountEdited: true } : {}),
              ...(row.dueDate !== undefined ? { dueDate: row.dueDate, dueDateEdited: true } : {}),
            })
            .where(eq(feeLinePeriods.id, row.id)),
        ),
      );
      return { updated: rows.length };
    });
  }

  /**
   * Puts one plan on other classes of its session: every fee, month, price and due
   * date, those changed by hand too. All the classes or none (ADR-126), so no class
   * is left with half a plan. Only classes without a plan; billing isn't started.
   */
  async copyFeeStructure(
    scope: DataScope,
    structureId: string,
    targets: { classId: string; name: string }[],
    actorId: string,
  ): Promise<{ made: number }> {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      const [source] = await tx
        .select({ academicYearId: feeStructures.academicYearId })
        .from(feeStructures)
        .where(and(eq(feeStructures.id, structureId), eq(feeStructures.schoolId, schoolId)));
      if (!source) throw refuse("NOT_FOUND", "Fee structure not found in this school.");
      await assertSessionOpen(tx, source.academicYearId, "bill");

      const classIds = [...new Set(targets.map((t) => t.classId))].sort();
      if (classIds.length !== targets.length) throw refuse("BAD_REQUEST", "A class is named twice.");
      // Locked, so the same copy pressed twice sees the first one's plans.
      const klasses = await tx
        .select({ id: classes.id, name: classes.name })
        .from(classes)
        .where(and(inArray(classes.id, classIds), eq(classes.schoolId, schoolId)))
        .orderBy(asc(classes.id))
        .for("update");
      if (klasses.length !== classIds.length) throw refuse("NOT_FOUND", "Class not found in this school.");
      const [taken, lines] = await Promise.all([
        tx
          .select({ classId: feeStructures.classId })
          .from(feeStructures)
          .where(
            and(
              inArray(feeStructures.classId, classIds),
              eq(feeStructures.academicYearId, source.academicYearId),
              eq(feeStructures.isActive, true),
            ),
          ),
        tx
          .select({ line: feeStructureLines, head: feeHeads.name, headActive: feeHeads.isActive })
          .from(feeStructureLines)
          .innerJoin(feeHeads, eq(feeHeads.id, feeStructureLines.feeHeadId))
          .where(eq(feeStructureLines.feeStructureId, structureId))
          .orderBy(asc(feeStructureLines.createdAt), asc(feeStructureLines.id)),
      ]);
      const has = klasses.find((k) => taken.some((t) => t.classId === k.id));
      if (has) throw refuse("CONFLICT", `${has.name} already has a fee plan this session.`);
      const retired = lines.find((l) => !l.headActive);
      if (retired) {
        throw refuse("CONFLICT", `${retired.head} has been retired, so it can't go on another plan.`);
      }
      const periods =
        lines.length === 0
          ? []
          : await tx
              .select()
              .from(feeLinePeriods)
              .where(inArray(feeLinePeriods.feeStructureLineId, lines.map((l) => l.line.id)));

      const tenant = { organizationId: scope.organizationId, schoolId };
      const plans = await tx
        .insert(feeStructures)
        .values(
          targets.map((t) => ({
            ...tenant,
            academicYearId: source.academicYearId,
            classId: t.classId,
            name: t.name,
            createdBy: actorId,
          })),
        )
        .returning({ id: feeStructures.id });
      if (lines.length === 0) return { made: plans.length };
      const madeLines = await tx
        .insert(feeStructureLines)
        .values(
          plans.flatMap((plan) =>
            lines.map(({ line }) => ({
              ...tenant,
              feeStructureId: plan.id,
              feeHeadId: line.feeHeadId,
              frequency: line.frequency,
              amount: line.amount,
              whoPays: line.whoPays,
              breakups: savedBreakups([], currentBreakup(line.breakups), line, new Date().toISOString()),
            })),
          ),
        )
        .returning({ id: feeStructureLines.id, feeHeadId: feeStructureLines.feeHeadId });
      const lineOfHead = new Map(lines.map(({ line }) => [line.feeHeadId, line.id]));
      const rows = madeLines.flatMap((made) =>
        periods
          .filter((p) => p.feeStructureLineId === lineOfHead.get(made.feeHeadId))
          .map((p) => ({
            ...tenant,
            feeStructureLineId: made.id,
            periodKey: p.periodKey,
            label: p.label,
            startDate: p.startDate,
            endDate: p.endDate,
            dueDate: p.dueDate,
            amount: p.amount,
            termId: p.termId,
            amountEdited: p.amountEdited,
            dueDateEdited: p.dueDateEdited,
          })),
      );
      // Several classes of a school with monthly fees pass Postgres's limit of
      // 65,535 values a statement if they go as one.
      for (let i = 0; i < rows.length; i += 1000) {
        await tx.insert(feeLinePeriods).values(rows.slice(i, i + 1000));
      }
      return { made: plans.length };
    });
  }

  /** Which sections a structure covers. A section can only be on one. */
  async setStructureSections(scope: DataScope, structureId: string, sectionIds: string[]) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      const [structure] = await tx
        .select({
          id: feeStructures.id,
          classId: feeStructures.classId,
          academicYearId: feeStructures.academicYearId,
        })
        .from(feeStructures)
        .where(and(eq(feeStructures.id, structureId), eq(feeStructures.schoolId, schoolId)));
      if (!structure) {
        throw refuse("NOT_FOUND", "Fee structure not found in this school.");
      }
      await assertSessionOpen(tx, structure.academicYearId, "bill");
      if (sectionIds.length > 0) {
        const found = await tx
          .select({ id: sections.id })
          .from(sections)
          .where(
            and(
              inArray(sections.id, sectionIds),
              eq(sections.classId, structure.classId),
              eq(sections.schoolId, schoolId),
            ),
          );
        if (found.length !== new Set(sectionIds).size) {
          throw refuse("BAD_REQUEST", "Those sections are not all in this structure's class.");
        }
        const taken = await tx
          .select({ sectionId: feeStructureSections.sectionId })
          .from(feeStructureSections)
          .where(
            and(
              inArray(feeStructureSections.sectionId, sectionIds),
              ne(feeStructureSections.feeStructureId, structureId),
            ),
          );
        if (taken.length > 0) {
          throw refuse("CONFLICT", "One of those sections is already on another fee structure.");
        }
      }
      await tx
        .delete(feeStructureSections)
        .where(eq(feeStructureSections.feeStructureId, structureId));
      if (sectionIds.length > 0) {
        await tx.insert(feeStructureSections).values(
          [...new Set(sectionIds)].map((sectionId) => ({ feeStructureId: structureId, sectionId })),
        );
      }
      return { sectionIds: [...new Set(sectionIds)] };
    });
  }

  async listStructureSections(scope: DataScope, structureId: string) {
    const rows = await db
      .select({ sectionId: feeStructureSections.sectionId })
      .from(feeStructureSections)
      .innerJoin(feeStructures, eq(feeStructures.id, feeStructureSections.feeStructureId))
      .where(
        and(
          eq(feeStructureSections.feeStructureId, structureId),
          scopeWhere(atSchoolLevel(scope), STRUCTURE_SCOPE),
        ),
      );
    return rows.map((row) => row.sectionId);
  }

  // -------------------------------------------------------------------------
  // Late fee rules
  // -------------------------------------------------------------------------

  async createLateFeeRule(scope: DataScope, input: CreateLateFeeRuleInput, actorId: string) {
    const schoolId = requireSchoolId(scope);

    // A structure-narrowed rule re-reads its parent in scope, like any child.
    if (input.feeStructureId) {
      const [structure] = await db
        .select({ id: feeStructures.id })
        .from(feeStructures)
        .where(
          and(
            eq(feeStructures.id, input.feeStructureId),
            eq(feeStructures.schoolId, schoolId),
          ),
        );
      if (!structure) {
        throw refuse("NOT_FOUND", "Fee structure not found in this school.");
      }
    }

    const [rule] = await db
      .insert(lateFeeRules)
      .values({
        ...input,
        organizationId: scope.organizationId,
        schoolId,
        createdBy: actorId,
      })
      .returning();

    if (!rule) {
      throw new Error("Failed to create late fee rule.");
    }
    return rule;
  }

  /** The ACTIVE rules — exactly what `computeLateFee` (F4) will consult. */
  async listActiveLateFeeRules(scopes: DataScope[], exec: Pick<typeof db, "select"> = db) {
    return exec
      .select()
      .from(lateFeeRules)
      .where(
        and(
          scopeWhere(scopes.map(atSchoolLevel), RULE_SCOPE),
          eq(lateFeeRules.isActive, true),
        ),
      )
      .orderBy(asc(lateFeeRules.effectiveFrom));
  }

  async deactivateLateFeeRule(scope: DataScope, ruleId: string) {
    const [rule] = await db
      .update(lateFeeRules)
      .set({ isActive: false })
      .where(
        and(
          eq(lateFeeRules.id, ruleId),
          scopeWhere(atSchoolLevel(scope), RULE_SCOPE),
        ),
      )
      .returning();
    return rule ?? null;
  }

  // -------------------------------------------------------------------------
  // Optional fee subscriptions
  // -------------------------------------------------------------------------

  /**
   * Subscribes a student to an opt-in service. The head must be ACTIVE and
   * `optional`-category: a subscription IS the opt-in, and a `regular` head
   * subscribed to would double-charge what the structure already bills. The
   * student re-read is school-level — subscriptions are office work, and the
   * school gate is what keeps another branch's student out.
   */
  async createSubscription(scope: DataScope, input: CreateSubscriptionInput, actorId: string) {
    const schoolId = requireSchoolId(scope);

    const [student] = await db
      .select({ id: students.id })
      .from(students)
      .where(
        and(eq(students.id, input.studentId), eq(students.schoolId, schoolId)),
      );
    if (!student) {
      throw refuse("BAD_REQUEST", "Student not found in this school.");
    }

    const [head] = await db
      .select({ id: feeHeads.id, category: feeHeads.category })
      .from(feeHeads)
      .where(
        and(
          eq(feeHeads.id, input.feeHeadId),
          eq(feeHeads.schoolId, schoolId),
          eq(feeHeads.isActive, true),
        ),
      );
    if (!head) {
      throw refuse("NOT_FOUND", "Fee head not found in this school.");
    }
    if (head.category !== "optional") {
      throw refuse("BAD_REQUEST", "Only optional-category fee heads can be subscribed to.");
    }

    await assertSessionOpen(db, input.academicYearId);
    const [running] = await db
      .select({ id: studentOptionalFeeSubscriptions.id })
      .from(studentOptionalFeeSubscriptions)
      .where(
        and(
          eq(studentOptionalFeeSubscriptions.studentId, input.studentId),
          eq(studentOptionalFeeSubscriptions.academicYearId, input.academicYearId),
          eq(studentOptionalFeeSubscriptions.feeHeadId, input.feeHeadId),
          eq(studentOptionalFeeSubscriptions.status, "active"),
        ),
      );
    if (running) {
      throw refuse("CONFLICT", "This student is already on this service.");
    }

    return moneySave("start a service", schoolId, async (tx, touch) => {
      touch(input.studentId);
      // Again under the lock, so closing can't happen between the check and
      // reopening the service's months.
      await assertSessionOpen(tx, input.academicYearId);
      const [subscription] = await tx
        .insert(studentOptionalFeeSubscriptions)
        .values({
          ...input,
          annualAmount: input.annualAmount ?? (await yearOf(tx, input)),
          organizationId: scope.organizationId,
          schoolId,
          createdBy: actorId,
        })
        // Started by someone else in the same moment.
        .onConflictDoNothing()
        .returning();

      if (!subscription) {
        throw refuse("CONFLICT", "This student is already on this service.");
      }

      // Coming back to a service: its cancelled months in the new window are
      // owed again, at the new price. Months with money on them stay as they are.
      const [assignment] = await tx
        .select({ id: studentFeeAssignments.id, academicYearId: studentFeeAssignments.academicYearId })
        .from(studentFeeAssignments)
        .where(
          and(
            eq(studentFeeAssignments.studentId, input.studentId),
            eq(studentFeeAssignments.academicYearId, input.academicYearId),
          ),
        );
      if (assignment) {
        await lockFeeRecord(tx, assignment.id);
        await lockDuesOf(tx, assignment.id);
        const back = await tx
          .update(feeInstallments)
          .set({
            paymentStatus: "unpaid",
            cancelReason: null,
            dueDate: dueDateOnReturn(assignment.academicYearId),
            cancelledAt: null,
            // One with something already given off it (a receipt's discount, a
            // waiver) keeps its own price: those records add up to it.
            amount: sql`case when ${feeInstallments.discountAmount} > 0 then ${feeInstallments.amount} else ${subscription.monthlyAmount}::numeric end`,
            concessionAmount: sql`case when ${feeInstallments.discountAmount} > 0 then ${feeInstallments.concessionAmount} else 0 end`,
            netAmount: sql`case when ${feeInstallments.discountAmount} > 0 then ${feeInstallments.netAmount} else ${subscription.monthlyAmount}::numeric end`,
          })
          .where(
            and(
              eq(feeInstallments.studentFeeAssignmentId, assignment.id),
              eq(feeInstallments.feeHeadId, input.feeHeadId),
              eq(feeInstallments.paymentStatus, "cancelled"),
              // Only what stopping the service cancelled: a month cancelled
              // because the student left, or by staff, stays cancelled.
              eq(feeInstallments.cancelReason, "service_stopped"),
              // By month, as a service's months are made: started on the 20th, the
              // month due on the 10th is owed.
              gte(feeInstallments.periodKey, subscription.subscribedFrom.slice(0, 7)),
              subscription.subscribedTo
                ? lte(feeInstallments.periodKey, subscription.subscribedTo.slice(0, 7))
                : undefined,
            ),
          )
          .returning({ id: feeInstallments.id });
        await cancelIfStillAway(tx, assignment, back.map((d) => d.id));
        // And the rest of a month written off when the service stopped.
        await undoAwayWriteOffs(tx, assignment, subscription.subscribedFrom, input.feeHeadId);
        // Its dues now, not at the next sweep: the family may be at the counter.
        await feesBillingService.generateInstallments(scope, assignment.id, tx);
      }
      return subscription;
    });
  }

  /**
   * A student's (or the school's) subscriptions for a year. `includeHistory`
   * REQUIRED — the year edge applies (ADR-024).
   */
  async listSubscriptions(
    scopes: DataScope[],
    academicYearId: string,
    includeHistory: boolean,
    studentId?: string,
  ) {
    return db
      .select()
      .from(studentOptionalFeeSubscriptions)
      .innerJoin(
        academicYears,
        eq(academicYears.id, studentOptionalFeeSubscriptions.academicYearId),
      )
      .where(
        and(
          scopeWhere(scopes.map(atSchoolLevel), SUBSCRIPTION_SCOPE),
          eq(studentOptionalFeeSubscriptions.academicYearId, academicYearId),
          studentId
            ? eq(studentOptionalFeeSubscriptions.studentId, studentId)
            : undefined,
          yearVisibilityWhere(includeHistory),
        ),
      )
      .then((rows) => rows.map((row) => row.student_optional_fee_subscriptions));
  }

  /**
   * Corrects a running service: its price, route and dates.
   *
   * - The price and route change from `changeFrom` on, for months nobody has paid
   *   towards. The months before it are made first, so they keep the old price; so
   *   does a month with money on it, and `stayed` counts those.
   * - A month the new dates leave out is cancelled as if the service had stopped
   *   before it, and one they take in is owed (again). Money on a month left out
   *   has to go back first, or it would sit on a fee nobody asked for.
   *
   * While any month still has the old price, that price is kept as a stopped row,
   * so the daily check can tell where it came from (R2). The running row keeps its
   * whole window: a month refunded later must not look like the service had stopped.
   */
  async updateSubscription(scope: DataScope, subscriptionId: string, input: UpdateSubscriptionInput, actorId: string) {
    const schoolId = requireSchoolId(scope);
    return moneySave("change a service", schoolId, async (tx, touch) => {
      const [was] = await tx
        .select()
        .from(studentOptionalFeeSubscriptions)
        .where(and(eq(studentOptionalFeeSubscriptions.id, subscriptionId), scopeWhere(atSchoolLevel(scope), SUBSCRIPTION_SCOPE)))
        .for("update");
      if (!was) return null;
      touch(was.studentId);
      await assertSessionOpen(tx, was.academicYearId);
      if (was.status !== "active") throw refuse("CONFLICT", "This service has stopped. Add it again instead.");
      const [year] = await tx.select().from(academicYears).where(eq(academicYears.id, was.academicYearId));
      if (!year) throw refuse("NOT_FOUND", "Session not found.");

      const month = (date: string) => date.slice(0, 7);
      const window = (row: { subscribedFrom: string; subscribedTo: string | null }) => {
        const from = month(row.subscribedFrom);
        const to = row.subscribedTo ? month(row.subscribedTo) : null;
        return (key: string) => key >= from && (to === null || key <= to);
      };
      const wasIn = window(was);
      const isIn = window(input);
      const amount = fromCents(toCents(input.monthlyAmount));
      const repriced = toCents(was.monthlyAmount) !== toCents(amount);
      const renamed = (was.serviceDetail ?? null) !== input.serviceDetail;

      const [assignment] = await tx
        .select({ id: studentFeeAssignments.id, academicYearId: studentFeeAssignments.academicYearId })
        .from(studentFeeAssignments)
        .where(and(eq(studentFeeAssignments.studentId, was.studentId), eq(studentFeeAssignments.academicYearId, was.academicYearId)));
      const ofThis = (id: string) => and(eq(feeInstallments.studentFeeAssignmentId, id), eq(feeInstallments.feeHeadId, was.feeHeadId));

      if (assignment) {
        await lockFeeRecord(tx, assignment.id);
        await lockDuesOf(tx, assignment.id);
        // The months before the change, at the price they had.
        const first = `${input.changeFrom}-01`;
        if ((repriced || renamed) && first > was.subscribedFrom) {
          const [y, m] = input.changeFrom.split("-").map(Number) as [number, number];
          const before = m === 1 ? isoOf(y - 1, 12, 31) : endOfMonthIso(isoOf(y, m - 1, 1));
          await feesBillingService.generateInstallments(scope, assignment.id, tx, { through: before, only: (due) => due.feeHeadId === was.feeHeadId });
        }
      }

      const [subscription] = await tx
        .update(studentOptionalFeeSubscriptions)
        .set({
          serviceDetail: input.serviceDetail,
          monthlyAmount: amount,
          annualAmount: await yearOf(tx, { academicYearId: was.academicYearId, ...input }),
          subscribedFrom: input.subscribedFrom,
          subscribedTo: input.subscribedTo,
        })
        .where(eq(studentOptionalFeeSubscriptions.id, was.id))
        .returning();
      if (!subscription) throw new Error("Failed to save the service.");
      if (!assignment) return { subscription, stayed: 0 };

      const dues = await tx.select().from(feeInstallments).where(ofThis(assignment.id)).orderBy(asc(feeInstallments.periodKey));
      const untouched = (due: (typeof dues)[number]) => toCents(due.paidAmount) === 0n && toCents(due.discountAmount) === 0n && ["unpaid", "cancelled"].includes(due.paymentStatus);

      const paidOut = dues.filter((due) => wasIn(due.periodKey) && !isIn(due.periodKey) && due.paymentStatus !== "cancelled" && toCents(due.paidAmount) > 0n);
      if (paidOut.length > 0) {
        throw refuse("CONFLICT", `${paidOut.map((due) => monthLabel(due.periodKey)).join(", ")} already ${paidOut.length === 1 ? "has" : "have"} money paid. Refund it first, or keep ${paidOut.length === 1 ? "that month" : "those months"} in the dates.`);
      }

      let stayed = 0;
      if (repriced || renamed) {
        const [head] = await tx.select({ name: feeHeads.name }).from(feeHeads).where(eq(feeHeads.id, was.feeHeadId));
        const name = input.serviceDetail ? `${head?.name ?? ""}, ${input.serviceDetail}` : (head?.name ?? "");
        for (const due of dues) {
          if (due.periodKey < input.changeFrom) continue;
          if (!untouched(due)) {
            if (repriced && due.paymentStatus !== "cancelled" && toCents(due.amount) !== toCents(amount)) stayed += 1;
            continue;
          }
          const moves = toCents(due.amount) !== toCents(amount) && repriced;
          await tx
            .update(feeInstallments)
            .set({
              description: dueDescription(name, due.periodKey),
              ...(moves
                ? {
                    amount,
                    concessionAmount: "0",
                    netAmount: amount,
                    priceHistory: [...due.priceHistory, { from: due.amount, to: amount, at: new Date().toISOString(), by: actorId }],
                  }
                : {}),
            })
            .where(eq(feeInstallments.id, due.id));
        }
      }
      if (repriced) {
        const old = dues.filter((due) => toCents(due.amount) === toCents(was.monthlyAmount) && (due.periodKey < input.changeFrom || !untouched(due)));
        const last = old.at(-1);
        if (last) {
          const until = endOfMonthIso(`${last.periodKey}-01`);
          await tx.insert(studentOptionalFeeSubscriptions).values({
            organizationId: was.organizationId,
            schoolId: was.schoolId,
            studentId: was.studentId,
            academicYearId: was.academicYearId,
            feeHeadId: was.feeHeadId,
            serviceDetail: was.serviceDetail,
            monthlyAmount: was.monthlyAmount,
            annualAmount: was.annualAmount,
            subscribedFrom: was.subscribedFrom,
            subscribedTo: until > was.subscribedFrom ? until : was.subscribedFrom,
            status: "cancelled",
            createdBy: was.createdBy,
          });
        }
      }

      // Months the new dates leave out. Those cancelled for time away too, or
      // coming back would bring the service back with them.
      const out = dues.filter(
        (due) =>
          wasIn(due.periodKey) &&
          !isIn(due.periodKey) &&
          (due.paymentStatus === "unpaid" || (due.paymentStatus === "cancelled" && ["left", "paused", "record_cancelled"].includes(due.cancelReason ?? ""))),
      );
      if (out.length > 0) {
        await tx
          .update(feeInstallments)
          .set({ paymentStatus: "cancelled", cancelReason: "service_stopped", cancelledAt: new Date() })
          .where(inArray(feeInstallments.id, out.map((due) => due.id)));
      }
      // Months they take in that were cancelled when the service stopped before.
      const back = dues.filter((due) => isIn(due.periodKey) && !wasIn(due.periodKey) && due.paymentStatus === "cancelled" && due.cancelReason === "service_stopped");
      if (back.length > 0) {
        const ids = back.map((due) => due.id);
        await tx
          .update(feeInstallments)
          .set({ paymentStatus: "unpaid", cancelReason: null, dueDate: dueDateOnReturn(assignment.academicYearId), cancelledAt: null })
          .where(inArray(feeInstallments.id, ids));
        for (const due of back) {
          if (toCents(due.discountAmount) > 0n || toCents(due.amount) === toCents(amount)) continue;
          await tx
            .update(feeInstallments)
            .set({ amount, concessionAmount: "0", netAmount: amount, priceHistory: [...due.priceHistory, { from: due.amount, to: amount, at: new Date().toISOString(), by: actorId }] })
            .where(eq(feeInstallments.id, due.id));
        }
        await cancelIfStillAway(tx, assignment, ids);
      }
      if (input.subscribedFrom < was.subscribedFrom) await undoAwayWriteOffs(tx, assignment, input.subscribedFrom, was.feeHeadId);
      else if (was.subscribedTo && (!input.subscribedTo || input.subscribedTo > was.subscribedTo)) {
        await undoAwayWriteOffs(tx, assignment, nextDay(was.subscribedTo), was.feeHeadId);
      }
      await feesBillingService.generateInstallments(scope, assignment.id, tx);
      return { subscription, stayed };
    });
  }

  /** Stopping a service also stops its future months that were already created. */
  async cancelSubscription(scope: DataScope, subscriptionId: string) {
    return moneySave("stop a service", requireSchoolId(scope), async (tx, touch) => {
      const [subscription] = await tx
        .update(studentOptionalFeeSubscriptions)
        .set({ status: "cancelled" })
        .where(
          and(
            eq(studentOptionalFeeSubscriptions.id, subscriptionId),
            scopeWhere(atSchoolLevel(scope), SUBSCRIPTION_SCOPE),
          ),
        )
        .returning();
      if (!subscription) return null;
      touch(subscription.studentId);
      await assertSessionOpen(tx, subscription.academicYearId);
      const [assignment] = await tx
        .select({ id: studentFeeAssignments.id })
        .from(studentFeeAssignments)
        .where(
          and(
            eq(studentFeeAssignments.studentId, subscription.studentId),
            eq(studentFeeAssignments.academicYearId, subscription.academicYearId),
          ),
        );
      if (assignment) {
        await lockFeeRecord(tx, assignment.id);
        await lockDuesOf(tx, assignment.id);
        await tx
          .update(feeInstallments)
          .set({ paymentStatus: "cancelled", cancelReason: "service_stopped", cancelledAt: new Date() })
          .where(
            and(
              eq(feeInstallments.studentFeeAssignmentId, assignment.id),
              eq(feeInstallments.feeHeadId, subscription.feeHeadId),
              eq(feeInstallments.paymentStatus, "unpaid"),
              eq(feeInstallments.paidAmount, "0"),
              gt(feeInstallments.dueDate, todayInIst()),
            ),
          );
        // Stopped while the student is away: those months are already cancelled
        // for that, and coming back must not bring the service back with them.
        await tx
          .update(feeInstallments)
          .set({ cancelReason: "service_stopped" })
          .where(
            and(
              eq(feeInstallments.studentFeeAssignmentId, assignment.id),
              eq(feeInstallments.feeHeadId, subscription.feeHeadId),
              eq(feeInstallments.paymentStatus, "cancelled"),
              inArray(feeInstallments.cancelReason, ["left", "paused", "record_cancelled"]),
              gt(feeInstallments.dueDate, todayInIst()),
            ),
          );
        // Part of a later month already paid: the rest of it isn't owed.
        const partPaid = await tx
          .select({ id: feeInstallments.id })
          .from(feeInstallments)
          .where(
            and(
              eq(feeInstallments.studentFeeAssignmentId, assignment.id),
              eq(feeInstallments.feeHeadId, subscription.feeHeadId),
              eq(feeInstallments.paymentStatus, "partial"),
              gt(feeInstallments.dueDate, todayInIst()),
            ),
          );
        await cancelReopenedForTimeAway(tx, partPaid.map((d) => d.id));
      }
      return subscription;
    });
  }

  // -------------------------------------------------------------------------
  // Fee concessions
  // -------------------------------------------------------------------------

  /**
   * A concession is a rule applied to each due it covers. When it is created it
   * fixes which periods it covers: dues already paid are left out, because money
   * received is not renegotiated. Applying it is part of adding it, in one
   * transaction, so a student never has a recorded concession and unchanged dues.
   *
   * `concession_amount` is what was actually applied, so the screen can say so.
   */
  async createConcession(
    scope: DataScope,
    assignmentId: string,
    input: CreateConcessionInput,
    actorId: string | null,
    // From the sheet of old payments: inside its own save, not news to the family,
    // and exactly these dues with exactly this much off each.
    opts: { tx?: Tx; quiet?: boolean; shares?: Map<string, bigint> } = {},
  ) {
    const schoolId = requireSchoolId(scope);

    return moneySave("give a concession", schoolId, async (tx, touch) => {
      await lockFeeRecord(tx, assignmentId);
      const [assignment] = await tx
        .select()
        .from(studentFeeAssignments)
        .where(
          and(
            eq(studentFeeAssignments.id, assignmentId),
            eq(studentFeeAssignments.schoolId, schoolId),
          ),
        );
      if (!assignment) {
        throw refuse("NOT_FOUND", "Fee assignment not found in this school.");
      }
      touch(assignment.studentId);
      await assertSessionOpen(tx, assignment.academicYearId);

      const existing = await tx
        .select({
          feeHeadId: feeInstallments.feeHeadId,
          periodKey: feeInstallments.periodKey,
          amount: feeInstallments.amount,
          discountAmount: feeInstallments.discountAmount,
          paidAmount: feeInstallments.paidAmount,
          paymentStatus: feeInstallments.paymentStatus,
        })
        .from(feeInstallments)
        .where(eq(feeInstallments.studentFeeAssignmentId, assignment.id))
        // Locked, so a payment landing now is either seen here (and its due left
        // out) or waits and finds the lower amount.
        .orderBy(asc(feeInstallments.id))
        .for("update");

      // The same concession twice is a second press (after a lost reply, or from
      // another desk), not a bigger concession: it would come off twice.
      const [twin] = await tx
        .select({ id: feeConcessions.id })
        .from(feeConcessions)
        .where(
          and(
            eq(feeConcessions.studentFeeAssignmentId, assignment.id),
            eq(feeConcessions.status, "active"),
            eq(feeConcessions.concessionType, input.concessionType),
            eq(feeConcessions.calculationType, input.calculationType),
            eq(feeConcessions.value, input.value),
            input.feeHeadId ? eq(feeConcessions.feeHeadId, input.feeHeadId) : isNull(feeConcessions.feeHeadId),
            eq(feeConcessions.validFrom, input.validFrom),
            input.validTo ? eq(feeConcessions.validTo, input.validTo) : isNull(feeConcessions.validTo),
          ),
        );
      if (twin) {
        throw refuse(
          "CONFLICT",
          "This student already has this same concession. To give more, withdraw it and add one for the full amount.",
        );
      }

      const frozen = new Set(
        existing
          .filter((row) => row.paymentStatus !== "unpaid" || toCents(row.paidAmount) !== 0n)
          .map((row) => concessionKey(row.feeHeadId, row.periodKey)),
      );

      // Away right now: months they may never come back for take no part of a flat
      // amount. A percentage covers them, so it is there if they do come back.
      const away = await awayNow(tx, assignment.id);
      const isAway = (due: { periodKey: string; span?: { startDate: string; endDate: string } }) =>
        due.periodKey !== "once" && due.span !== undefined && wholeInsideAway(due.span, away);
      const whole = (await feesBillingService.plansFor(tx, [assignment], { ignoreAway: true })).get(assignment.id) ?? [];
      const plan = whole.filter((due) => !isAway(due));
      if (input.feeHeadId && !plan.some((due) => due.feeHeadId === input.feeHeadId)) {
        throw refuse(
          "BAD_REQUEST",
          "That fee head is not part of the assigned structure, so the concession has nothing to apply to.",
        );
      }

      if (input.feeHeadId && plan.every((due) => due.feeHeadId !== input.feeHeadId || !due.concessionEligible)) {
        throw refuse(
          "CONFLICT",
          "Concessions don't cover services like transport. Stop the service and start it again at the lower price.",
        );
      }

      const coveredPeriods = opts.shares
        ? [...opts.shares.keys()].filter((key) => !frozen.has(key))
        : coveredPeriodsFor(plan, frozen, {
            feeHeadId: input.feeHeadId ?? null,
            validFrom: input.validFrom,
            validTo: input.validTo ?? null,
          });
      const cancelled = new Set(
        existing.filter((row) => row.paymentStatus === "cancelled").map((row) => concessionKey(row.feeHeadId, row.periodKey)),
      );
      const ifOwedAgain =
        opts.shares || input.calculationType === "flat"
          ? []
          : coveredPeriodsFor(whole, new Set([...frozen, ...coveredPeriods].filter((key) => !cancelled.has(key))), {
              feeHeadId: input.feeHeadId ?? null,
              validFrom: input.validFrom,
              validTo: input.validTo ?? null,
            });
      if (coveredPeriods.length === 0) {
        throw refuse(
          "CONFLICT",
          "Nothing is left for this concession to apply to: those dues are already paid or fall outside its dates.",
        );
      }

      const amounts = new Map(
        plan.map((due) => [concessionKey(due.feeHeadId, due.periodKey), due.amountCents]),
      );
      for (const row of existing) {
        amounts.set(concessionKey(row.feeHeadId, row.periodKey), toCents(row.amount));
      }
      // What earlier concessions and discounts leave on each due. A second
      // concession can only take from that, and what it records is what it took.
      const before = concessionShares(
        coverNewDues(
          await feesBillingService.concessionRulesOf(tx, assignment.id),
          plan,
          new Set(existing.map((row) => concessionKey(row.feeHeadId, row.periodKey))),
        ),
        [...amounts.entries()].map(([key, amountCents]) => ({ key, amountCents })),
      );
      const discountOf = new Map(
        existing.map((row) => [concessionKey(row.feeHeadId, row.periodKey), toCents(row.discountAmount)]),
      );
      const room = new Map(
        coveredPeriods.map((key) => {
          const left = (amounts.get(key) ?? 0n) - (before.get(key) ?? 0n) - (discountOf.get(key) ?? 0n);
          return [key, left > 0n ? left : 0n] as const;
        }),
      );
      const coveredTotal = [...room.values()].reduce((acc, left) => acc + left, 0n);
      if (coveredTotal === 0n) {
        throw refuse("CONFLICT", "Earlier concessions already cover those dues in full.");
      }
      const valueCents = toCents(input.value);
      if (input.calculationType === "flat" && valueCents > coveredTotal) {
        throw refuse(
          "BAD_REQUEST",
          `The concession cannot exceed what is left to pay on those dues. The most it can be is ${fromCents(coveredTotal)}.`,
        );
      }
      if (input.calculationType === "percentage" && valueCents > 10000n) {
        throw refuse("BAD_REQUEST", "A percentage concession can be at most 100%.");
      }

      // A flat amount is spread over what is left; a percentage is of the fee
      // itself, and stops at what is left.
      const split = opts.shares ?? concessionShares(
        [{ calculationType: input.calculationType, valueCents, coveredPeriods }],
        coveredPeriods.map((key) => ({
          key,
          amountCents: (input.calculationType === "flat" ? room : amounts).get(key) ?? 0n,
        })),
      );
      const appliedCents = [...split].reduce((acc, [key, part]) => {
        const left = room.get(key) ?? 0n;
        return acc + (part < left ? part : left);
      }, 0n);
      // A flat amount's split is fixed now, so later price changes can't move it.
      const coveredShares =
        input.calculationType === "flat"
          ? Object.fromEntries(coveredPeriods.map((key) => [key, String(split.get(key) ?? 0n)]))
          : null;

      const [concession] = await tx
        .insert(feeConcessions)
        .values({
          ...input,
          organizationId: scope.organizationId,
          schoolId,
          studentFeeAssignmentId: assignmentId,
          concessionAmount: fromCents(appliedCents),
          coveredPeriods: [...coveredPeriods, ...ifOwedAgain],
          coveredShares,
          approvedBy: actorId,
          approvedAt: new Date(),
          createdBy: actorId,
        })
        .returning();

      if (!concession) {
        throw new Error("Failed to create concession.");
      }

      await feesBillingService.recomputeAssignmentConcessions(scope, assignmentId, tx);

      // Only the running session's fees are news to the family.
      const [year] = await tx
        .select({ isCurrent: academicYears.isCurrent })
        .from(academicYears)
        .where(eq(academicYears.id, assignment.academicYearId));
      if (year?.isCurrent && !opts.quiet) {
        await notificationService.emit(tx, {
          kind: "fees.concession",
          organizationId: assignment.organizationId,
          schoolId: assignment.schoolId,
          studentId: assignment.studentId,
          sourceId: concession.id,
          dedupeKey: `fees.concession:${concession.id}`,
        });
      }
      return concession;
    }, opts.tx);
  }

  /**
   * Withdraws a concession given by mistake. Dues not yet paid go back to their
   * full amount; money already received against a reduced due is left alone.
   */
  async voidConcession(
    scope: DataScope,
    concessionId: string,
    reason: string,
    actorId: string,
  ) {
    return moneySave("withdraw a concession", requireSchoolId(scope), async (tx, touch) => {
      // The fee record first, as billing takes them: billing may add to this row.
      const [found] = await tx
        .select({ assignmentId: feeConcessions.studentFeeAssignmentId })
        .from(feeConcessions)
        .where(and(eq(feeConcessions.id, concessionId), scopeWhere(atSchoolLevel(scope), CONCESSION_SCOPE)));
      if (found) await lockFeeRecord(tx, found.assignmentId);
      const [concession] = await tx
        .update(feeConcessions)
        .set({
          status: "void",
          voidedAt: new Date(),
          voidedBy: actorId,
          voidReason: reason,
        })
        .where(
          and(
            eq(feeConcessions.id, concessionId),
            eq(feeConcessions.status, "active"),
            scopeWhere(atSchoolLevel(scope), CONCESSION_SCOPE),
          ),
        )
        .returning();
      if (!concession) {
        throw refuse("NOT_FOUND", "That concession could not be found, or was already withdrawn.");
      }
      const [owner] = await tx
        .select({ academicYearId: studentFeeAssignments.academicYearId, studentId: studentFeeAssignments.studentId })
        .from(studentFeeAssignments)
        .where(eq(studentFeeAssignments.id, concession.studentFeeAssignmentId));
      if (owner) {
        touch(owner.studentId);
        await assertSessionOpen(tx, owner.academicYearId);
      }
      await feesBillingService.recomputeAssignmentConcessions(
        scope,
        concession.studentFeeAssignmentId,
        tx,
      );
      return concession;
    });
  }

  async listConcessions(scope: DataScope, assignmentId: string) {
    return db
      .select()
      .from(feeConcessions)
      .where(
        and(
          eq(feeConcessions.studentFeeAssignmentId, assignmentId),
          scopeWhere(atSchoolLevel(scope), CONCESSION_SCOPE),
        ),
      )
      .orderBy(asc(feeConcessions.createdAt));
  }
}

export const feesService = new FeesService();

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLabel = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1] ?? key} ${key.slice(0, 4)}`;

/** What a service comes to over its months in the session. Kept with it; dues are made from the monthly price. */
async function yearOf(
  exec: Tx,
  sub: { academicYearId: string; monthlyAmount: string; subscribedFrom: string; subscribedTo?: string | null },
): Promise<string> {
  const [year] = await exec
    .select({ startDate: academicYears.startDate, endDate: academicYears.endDate })
    .from(academicYears)
    .where(eq(academicYears.id, sub.academicYearId));
  if (!year) return sub.monthlyAmount;
  const from = sub.subscribedFrom > year.startDate ? sub.subscribedFrom : year.startDate;
  const to = sub.subscribedTo && sub.subscribedTo < year.endDate ? sub.subscribedTo : year.endDate;
  return fromCents(toCents(sub.monthlyAmount) * BigInt(Math.max(1, monthsBetween(from, to).length)));
}
