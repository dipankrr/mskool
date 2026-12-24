import type { FeeCheck, FeeCheckItem, FeeCheckKind, FeeCheckMark } from "@repo/contracts";
import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  academicYears,
  classes,
  feeCheckDismissals,
  feeHeads,
  feeLinePeriods,
  feeSessionSettings,
  feeStructureLines,
  feeStructures,
  feeStructureSections,
  schools,
  sections,
  studentEnrollments,
  studentFeeAssignments,
  students,
  terms,
} from "@repo/db/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import { ENROLLED_STATUSES, todayInIst } from "./enrollment-status";
import { feesDashboardService } from "./fees-dashboard.service";
import { periodOptions, pickStructure, type LineFrequency } from "./fees-maths";
import { mainParents } from "./parent-contact";
import { refuse } from "./service-error";

const nameOf = (s: { firstName: string; middleName: string | null; lastName: string | null }) =>
  [s.firstName, s.middleName, s.lastName].filter(Boolean).join(" ");

const item = (id: string, name: string, more: Partial<FeeCheckItem> = {}): FeeCheckItem => ({
  id,
  name,
  fingerprint: "",
  place: null,
  details: [],
  count: null,
  studentId: null,
  classId: null,
  structureId: null,
  ...more,
});

/**
 * Fees check: what quietly loses money without anything being broken. A child
 * nobody bills, a class without a plan, a month left out. It only reads and
 * warns; the school decides, and can say "this is intended" (a free seat).
 */
export class FeesCheckService {
  /** Everything wrong, by kind, before what the school marked as intended is taken out. */
  private async find(scope: DataScope, academicYearId: string): Promise<Map<FeeCheckKind, FeeCheckItem[]>> {
    const schoolId = requireSchoolId(scope);
    const found = new Map<FeeCheckKind, FeeCheckItem[]>();
    const add = (kind: FeeCheckKind, row: FeeCheckItem) => {
      const list = found.get(kind);
      if (list) list.push(row);
      else found.set(kind, [row]);
    };

    const [year] = await db
      .select({
        id: academicYears.id,
        schoolId: academicYears.schoolId,
        startDate: academicYears.startDate,
        endDate: academicYears.endDate,
        status: academicYears.status,
        isCurrent: academicYears.isCurrent,
        mode: schools.feeGenerationMode,
        chargedMonths: feeSessionSettings.chargedMonths,
      })
      .from(academicYears)
      .innerJoin(schools, eq(schools.id, academicYears.schoolId))
      .leftJoin(
        feeSessionSettings,
        and(eq(feeSessionSettings.academicYearId, academicYears.id), eq(feeSessionSettings.schoolId, academicYears.schoolId)),
      )
      .where(and(eq(academicYears.id, academicYearId), eq(academicYears.schoolId, schoolId)));
    if (!year) throw refuse("NOT_FOUND", "Academic year not found in this school.");
    // Nothing new is billed in a session that is ending, so there is nothing to put right.
    if (year.status === "closing" || year.status === "closed") return found;

    const [enrolled, plans, links, lines, yearTerms, noClass] = await Promise.all([
      db
        .select({
          studentId: students.id,
          firstName: students.firstName,
          middleName: students.middleName,
          lastName: students.lastName,
          dateOfBirth: students.dateOfBirth,
          admissionNumber: students.admissionNumber,
          classId: studentEnrollments.classId,
          className: classes.name,
          sectionId: studentEnrollments.sectionId,
          sectionName: sections.name,
          recordStatus: studentFeeAssignments.status,
          recordPlanId: studentFeeAssignments.feeStructureId,
        })
        .from(studentEnrollments)
        .innerJoin(students, eq(students.id, studentEnrollments.studentId))
        .innerJoin(classes, eq(classes.id, studentEnrollments.classId))
        .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
        .leftJoin(studentFeeAssignments, eq(studentFeeAssignments.enrollmentId, studentEnrollments.id))
        .where(
          and(
            eq(studentEnrollments.schoolId, schoolId),
            eq(studentEnrollments.academicYearId, academicYearId),
            inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
          ),
        )
        .orderBy(asc(classes.numericOrder), asc(sections.name), asc(students.firstName), asc(students.id)),
      db
        .select({
          id: feeStructures.id,
          name: feeStructures.name,
          classId: feeStructures.classId,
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
        .orderBy(asc(classes.numericOrder), asc(feeStructures.createdAt)),
      db
        .select({ planId: feeStructureSections.feeStructureId, sectionId: feeStructureSections.sectionId })
        .from(feeStructureSections)
        .innerJoin(feeStructures, eq(feeStructures.id, feeStructureSections.feeStructureId))
        .where(and(eq(feeStructures.schoolId, schoolId), eq(feeStructures.academicYearId, academicYearId))),
      db
        .select({
          id: feeStructureLines.id,
          planId: feeStructureLines.feeStructureId,
          frequency: feeStructureLines.frequency,
          amount: feeStructureLines.amount,
          headName: feeHeads.name,
          headActive: feeHeads.isActive,
          periodKey: feeLinePeriods.periodKey,
          periodLabel: feeLinePeriods.label,
          periodAmount: feeLinePeriods.amount,
        })
        .from(feeStructureLines)
        .innerJoin(feeStructures, eq(feeStructures.id, feeStructureLines.feeStructureId))
        .innerJoin(feeHeads, eq(feeHeads.id, feeStructureLines.feeHeadId))
        .leftJoin(feeLinePeriods, eq(feeLinePeriods.feeStructureLineId, feeStructureLines.id))
        .where(
          and(
            eq(feeStructures.schoolId, schoolId),
            eq(feeStructures.academicYearId, academicYearId),
            eq(feeStructures.isActive, true),
          ),
        )
        .orderBy(asc(feeHeads.name), asc(feeLinePeriods.startDate)),
      db
        .select({ id: terms.id, name: terms.name, startDate: terms.startDate, endDate: terms.endDate })
        .from(terms)
        .where(eq(terms.academicYearId, academicYearId))
        .orderBy(asc(terms.sequenceNumber)),
      // Active students with no class now or later. Another session's list says nothing.
      year.isCurrent
        ? db
            .select({
              id: students.id,
              firstName: students.firstName,
              middleName: students.middleName,
              lastName: students.lastName,
              admissionNumber: students.admissionNumber,
            })
            .from(students)
            .where(
              and(
                eq(students.schoolId, schoolId),
                eq(students.status, "active"),
                sql`not exists (
                  select 1 from ${studentEnrollments}
                  join ${academicYears} on ${academicYears.id} = ${studentEnrollments.academicYearId}
                  where ${studentEnrollments.studentId} = ${students.id}
                    and ${inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES])}
                    and ${academicYears.startDate} >= ${year.startDate}
                )`,
              ),
            )
            .orderBy(asc(students.firstName), asc(students.id))
        : [],
    ]);

    const planById = new Map(
      plans.map((plan) => [
        plan.id,
        { ...plan, sectionIds: new Set(links.filter((l) => l.planId === plan.id).map((l) => l.sectionId)) },
      ]),
    );
    const plansOf = new Map<string, { id: string; name: string; startedAt: Date | null; sectionIds: Set<string> }[]>();
    for (const plan of planById.values()) plansOf.set(plan.classId, [...(plansOf.get(plan.classId) ?? []), plan]);

    // --- Students nobody is billing, and why ---
    const classless = new Map<string, { name: string; count: number }>();
    const waiting = new Map<string, number>();
    for (const s of enrolled) {
      const place = [s.className, s.sectionName].filter(Boolean).join(" ");
      const who = { place, studentId: s.studentId, classId: s.classId };
      const classPlans = plansOf.get(s.classId) ?? [];
      const picked = pickStructure(classPlans, s.sectionId);
      if (!s.recordStatus) {
        if (classPlans.length === 0) {
          const row = classless.get(s.classId) ?? { name: s.className, count: 0 };
          row.count += 1;
          classless.set(s.classId, row);
        } else if (!picked) {
          add("plan_unclear", item(s.studentId, nameOf(s), { ...who, details: classPlans.map((p) => p.name) }));
        } else if (!picked.startedAt) {
          waiting.set(picked.id, (waiting.get(picked.id) ?? 0) + 1);
        } else {
          add("not_billed", item(s.studentId, nameOf(s), { ...who, details: [picked.name], structureId: picked.id }));
        }
        continue;
      }
      if (s.recordStatus === "cancelled") {
        add("record_cancelled", item(s.studentId, nameOf(s), who));
        continue;
      }
      if (picked && picked.id !== s.recordPlanId) {
        const paying = s.recordPlanId ? planById.get(s.recordPlanId)?.name : undefined;
        add(
          "wrong_plan",
          item(s.studentId, nameOf(s), {
            ...who,
            structureId: picked.id,
            fingerprint: `${s.recordPlanId}>${picked.id}`,
            details: [paying ?? "", picked.name],
          }),
        );
      }
    }
    for (const [classId, row] of classless) {
      add("class_no_plan", item(classId, row.name, { classId, count: row.count }));
    }
    for (const [planId, count] of waiting) {
      const plan = planById.get(planId);
      if (plan) add("not_started", item(planId, plan.name, { classId: plan.classId, structureId: planId, count }));
    }
    for (const s of noClass) add("no_class", item(s.id, nameOf(s), { studentId: s.id, details: [s.admissionNumber] }));

    // --- Plans that quietly charge too little, or for a fee that was retired ---
    const charged = new Set(year.chargedMonths ?? []);
    const byLine = new Map<string, typeof lines>();
    for (const row of lines) byLine.set(row.id, [...(byLine.get(row.id) ?? []), row]);
    for (const [lineId, rows] of byLine) {
      const line = rows[0];
      const plan = line ? planById.get(line.planId) : undefined;
      if (!line || !plan?.startedAt) continue;
      const about = { place: plan.name, classId: plan.classId, structureId: plan.id };
      const priced = new Map(rows.filter((r) => r.periodKey).map((r) => [r.periodKey, r]));
      const options = periodOptions(line.frequency as LineFrequency, { startDate: year.startDate, endDate: year.endDate, terms: yearTerms }, 1);
      const left = options
        .filter((o) => line.frequency !== "monthly" || charged.size === 0 || charged.has(o.key))
        .filter((o) => {
          const row = priced.get(o.key);
          return !row || Number(row.periodAmount) === 0;
        });
      if (left.length > 0) {
        add(
          "periods_missing",
          item(lineId, line.headName, { ...about, fingerprint: left.map((o) => o.key).join(","), details: left.map((o) => o.label) }),
        );
      }
      if (!line.headActive) add("retired_type", item(lineId, line.headName, about));
    }

    // --- Dues the nightly job should have made by now ---
    if (year.mode === "monthly_auto") {
      const yesterday = new Date(`${todayInIst()}T00:00:00Z`);
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      const missing = await feesDashboardService.countMissingDues(year, yesterday.toISOString().slice(0, 10), true);
      if (missing > 0) add("dues_missing", item(year.id, "", { count: missing }));
    }

    // --- The same child twice, and families no reminder can reach ---
    const children = new Map<string, typeof enrolled>();
    for (const s of enrolled) {
      const key = `${s.firstName.trim()} ${s.lastName?.trim() ?? ""}|${s.dateOfBirth}`.toLowerCase();
      children.set(key, [...(children.get(key) ?? []), s]);
    }
    for (const rows of children.values()) {
      const [first, ...others] = [...rows].sort((a, b) => a.studentId.localeCompare(b.studentId));
      if (!first || others.length === 0) continue;
      const last = others[others.length - 1];
      add(
        "same_child",
        item(first.studentId, nameOf(first), {
          studentId: last?.studentId ?? first.studentId,
          classId: first.classId,
          fingerprint: others.map((o) => o.studentId).join(","),
          place: [...new Set(rows.map((r) => [r.className, r.sectionName].filter(Boolean).join(" ")))].join(", "),
          details: rows.map((r) => r.admissionNumber),
        }),
      );
    }
    const parents = await mainParents(enrolled.map((s) => s.studentId));
    for (const s of enrolled) {
      const parent = parents.get(s.studentId);
      if (parent?.phone || parent?.whatsapp) continue;
      add(
        "no_phone",
        item(s.studentId, nameOf(s), {
          place: [s.className, s.sectionName].filter(Boolean).join(" "),
          studentId: s.studentId,
          classId: s.classId,
        }),
      );
    }
    return found;
  }

  async list(scope: DataScope, academicYearId: string): Promise<FeeCheck> {
    const schoolId = requireSchoolId(scope);
    const [found, marks] = await Promise.all([
      this.find(scope, academicYearId),
      db
        .select({
          kind: feeCheckDismissals.kind,
          subjectId: feeCheckDismissals.subjectId,
          fingerprint: feeCheckDismissals.fingerprint,
        })
        .from(feeCheckDismissals)
        .where(and(eq(feeCheckDismissals.schoolId, schoolId), eq(feeCheckDismissals.academicYearId, academicYearId))),
    ]);
    const intendedAs = new Map(marks.map((m) => [`${m.kind}:${m.subjectId}`, m.fingerprint]));
    const groups: FeeCheck["groups"] = [];
    const intended: FeeCheck["intended"] = [];
    for (const kind of ORDER) {
      const open: FeeCheckItem[] = [];
      for (const row of found.get(kind) ?? []) {
        if (intendedAs.get(`${kind}:${row.id}`) === row.fingerprint) intended.push({ ...row, kind });
        else open.push(row);
      }
      if (open.length > 0) groups.push({ kind, count: open.length, items: open.slice(0, MOST_SHOWN) });
    }
    return { groups, intended: intended.slice(0, MOST_SHOWN) };
  }

  async intend(scope: DataScope, academicYearId: string, input: FeeCheckMark, userId: string) {
    const schoolId = requireSchoolId(scope);
    // Only something the check really found, so a mark never points at another school's row.
    const found = await this.find(scope, academicYearId);
    if (!found.get(input.kind)?.some((row) => row.id === input.id && row.fingerprint === input.fingerprint)) {
      throw refuse("CONFLICT", "This has changed since you opened the list. Refresh and look again.");
    }
    const values = { fingerprint: input.fingerprint, dismissedBy: userId };
    await db
      .insert(feeCheckDismissals)
      .values({ organizationId: scope.organizationId, schoolId, academicYearId, kind: input.kind, subjectId: input.id, ...values })
      .onConflictDoUpdate({
        target: [
          feeCheckDismissals.schoolId,
          feeCheckDismissals.academicYearId,
          feeCheckDismissals.kind,
          feeCheckDismissals.subjectId,
        ],
        set: values,
      });
    return { ok: true as const };
  }

  async undo(scope: DataScope, academicYearId: string, input: { kind: FeeCheckKind; id: string }) {
    const schoolId = requireSchoolId(scope);
    await db
      .delete(feeCheckDismissals)
      .where(
        and(
          eq(feeCheckDismissals.schoolId, schoolId),
          eq(feeCheckDismissals.academicYearId, academicYearId),
          eq(feeCheckDismissals.kind, input.kind),
          eq(feeCheckDismissals.subjectId, input.id),
        ),
      );
    return { ok: true as const };
  }
}

/** What costs the school most, first. */
const ORDER: FeeCheckKind[] = [
  "class_no_plan",
  "not_started",
  "plan_unclear",
  "not_billed",
  "no_class",
  "record_cancelled",
  "dues_missing",
  "wrong_plan",
  "periods_missing",
  "retired_type",
  "same_child",
  "no_phone",
];
const MOST_SHOWN = 200;

export const feesCheckService = new FeesCheckService();
