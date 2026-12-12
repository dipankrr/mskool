import type { DataScope } from "@repo/authz";
import type { SetupAnswersInput, SetupStatusOutput } from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  classes,
  classSubjectMappings,
  feeHeads,
  feePayments,
  feeSessionSettings,
  feeStructures,
  gradingScales,
  openingBalances,
  passRules,
  receiptNumberSequences,
  reportCardTemplates,
  schools,
  schoolSetup,
  sections,
  sectionTeacherAssignments,
  setupStepSkips,
  staff,
  studentEnrollments,
  subjects,
  subjectTypes,
  terms,
} from "@repo/db/schema";
import { and, count, countDistinct, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import { ENROLLED_STATUSES } from "./enrollment-status";
import { refuse } from "./service-error";
import { buildSetupSteps, isMidYear, SKIPPABLE, type SetupFacts } from "./setup-steps";

/**
 * SCHOOL SETUP (ADR-087). Every step's state is read from the school's records
 * on each call; only the day-one answers and skips are stored.
 */

const num = (rows: { total: number }[]) => rows[0]?.total ?? 0;

async function currentSession(schoolId: string) {
  const [row] = await db
    .select({
      id: academicYears.id,
      name: academicYears.name,
      startDate: academicYears.startDate,
      endDate: academicYears.endDate,
      onMskoolFrom: academicYears.onMskoolFrom,
    })
    .from(academicYears)
    .where(and(eq(academicYears.schoolId, schoolId), eq(academicYears.isCurrent, true)));
  return row ?? null;
}

async function loadFacts(schoolId: string) {
  const session = await currentSession(schoolId);
  const [school] = await db
    .select({
      phone: schools.phone,
      city: schools.city,
      prefix: schools.admissionNumberPrefix,
      digits: schools.admissionNumberDigits,
      start: schools.admissionNumberStart,
      classTeachersEnabled: schools.classTeachersEnabled,
    })
    .from(schools)
    .where(eq(schools.id, schoolId));
  const [setupRow] = await db.select().from(schoolSetup).where(eq(schoolSetup.schoolId, schoolId));
  const skips = await db.select({ step: setupStepSkips.step }).from(setupStepSkips).where(eq(setupStepSkips.schoolId, schoolId));

  const activeClasses = await db
    .select({ id: classes.id })
    .from(classes)
    .where(and(eq(classes.schoolId, schoolId), eq(classes.isActive, true)));
  const classIds = activeClasses.map((c) => c.id);

  const bySchool = <T extends { schoolId: unknown }>(t: T) => eq(t.schoolId as never, schoolId);

  const [subjectCount, subjectTypeCount, gradingScaleCount, passRuleCount, feeHeadCount, staffCount, staffWithLogin] =
    await Promise.all([
      db.select({ total: count() }).from(subjects).where(and(bySchool(subjects), eq(subjects.isActive, true))),
      db.select({ total: count() }).from(subjectTypes).where(and(bySchool(subjectTypes), eq(subjectTypes.isActive, true))),
      db.select({ total: count() }).from(gradingScales).where(and(bySchool(gradingScales), eq(gradingScales.isActive, true))),
      db.select({ total: count() }).from(passRules).where(and(bySchool(passRules), eq(passRules.isActive, true))),
      db
        .select({ total: count() })
        .from(feeHeads)
        .where(and(bySchool(feeHeads), eq(feeHeads.isActive, true), eq(feeHeads.isSystem, false))),
      db.select({ total: count() }).from(staff).where(and(bySchool(staff), inArray(staff.status, ["active", "on_leave"]))),
      db
        .select({ total: count() })
        .from(staff)
        .where(and(bySchool(staff), inArray(staff.status, ["active", "on_leave"]), isNotNull(staff.userId))),
    ]);

  const facts: SetupFacts = {
    session,
    answered: Boolean(setupRow?.answeredAt),
    answers: (setupRow?.answers ?? {}) as SetupAnswersInput,
    school: {
      phone: Boolean(school?.phone),
      address: Boolean(school?.city),
      admissionFormatSet: Boolean(school && (school.prefix !== "" || school.digits != null || school.start != null)),
      classTeachersEnabled: Boolean(school?.classTeachersEnabled),
    },
    termCount: 0,
    classCount: classIds.length,
    classesNoSection: classIds.length,
    subjectCount: num(subjectCount),
    classesNoSubjects: classIds.length,
    hasCalendar: false,
    staffCount: num(staffCount),
    staffWithLogin: num(staffWithLogin),
    studentCount: 0,
    sectionCount: 0,
    teachingPairs: 0,
    teachingPairsNoTeacher: 0,
    sectionsNoClassTeacher: 0,
    feeHeadCount: num(feeHeadCount),
    classesNoFeePlan: classIds.length,
    feePlans: 0,
    feePlansBilling: 0,
    feeSettingsSaved: false,
    takenBeforeCount: 0,
    receiptNumberSet: false,
    oldDuesStudents: 0,
    subjectTypeCount: num(subjectTypeCount),
    gradingScaleCount: num(gradingScaleCount),
    passRuleCount: num(passRuleCount),
    reportCardDesigns: 0,
  };

  let paymentCount = 0;
  if (session) {
    const y = session.id;
    const inYear = <T extends { schoolId: unknown; academicYearId: unknown }>(t: T) =>
      and(eq(t.schoolId as never, schoolId), eq(t.academicYearId as never, y));

    const [
      termCount,
      sectionRows,
      mapped,
      calendarRow,
      studentCount,
      pairs,
      pairsTaught,
      classTeacherSections,
      plans,
      feeSettings,
      receipt,
      oldDues,
      designs,
      payments,
    ] = await Promise.all([
      db.select({ total: count() }).from(terms).where(inYear(terms)),
      db
        .select({ id: sections.id, classId: sections.classId })
        .from(sections)
        .where(and(inYear(sections), eq(sections.status, "active"))),
      db.selectDistinct({ classId: classSubjectMappings.classId }).from(classSubjectMappings).where(inYear(classSubjectMappings)),
      db.select({ id: academicCalendar.id }).from(academicCalendar).where(inYear(academicCalendar)).limit(1),
      db
        .select({ total: countDistinct(studentEnrollments.studentId) })
        .from(studentEnrollments)
        .where(and(inYear(studentEnrollments), inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]))),
      // Every (section, subject) the class studies.
      db
        .select({ total: count() })
        .from(sections)
        .innerJoin(
          classSubjectMappings,
          and(eq(classSubjectMappings.classId, sections.classId), eq(classSubjectMappings.academicYearId, y)),
        )
        .where(and(inYear(sections), eq(sections.status, "active"))),
      // …of which have a subject teacher.
      db
        .select({
          total: sql<number>`count(distinct (${sectionTeacherAssignments.sectionId}, ${sectionTeacherAssignments.subjectId}))::int`,
        })
        .from(sectionTeacherAssignments)
        .innerJoin(sections, eq(sections.id, sectionTeacherAssignments.sectionId))
        .innerJoin(
          classSubjectMappings,
          and(
            eq(classSubjectMappings.classId, sections.classId),
            eq(classSubjectMappings.academicYearId, y),
            eq(classSubjectMappings.subjectId, sectionTeacherAssignments.subjectId),
          ),
        )
        .where(
          and(
            inYear(sectionTeacherAssignments),
            eq(sectionTeacherAssignments.role, "subject_teacher"),
            isNull(sectionTeacherAssignments.effectiveTo),
            eq(sections.status, "active"),
          ),
        ),
      db
        .selectDistinct({ sectionId: sectionTeacherAssignments.sectionId })
        .from(sectionTeacherAssignments)
        .where(
          and(
            inYear(sectionTeacherAssignments),
            eq(sectionTeacherAssignments.role, "class_teacher"),
            isNull(sectionTeacherAssignments.effectiveTo),
          ),
        ),
      db
        .select({ classId: feeStructures.classId, started: feeStructures.billingStartedAt })
        .from(feeStructures)
        .where(and(inYear(feeStructures), eq(feeStructures.isActive, true))),
      db.select({ taken: feeSessionSettings.takenBeforeMskool, months: feeSessionSettings.chargedMonths }).from(feeSessionSettings).where(inYear(feeSessionSettings)),
      db.select({ n: receiptNumberSequences.lastNumber }).from(receiptNumberSequences).where(inYear(receiptNumberSequences)),
      db
        .select({ total: countDistinct(openingBalances.studentId) })
        .from(openingBalances)
        .where(and(inYear(openingBalances), ne(openingBalances.status, "cancelled" as never))),
      db
        .select({ total: count() })
        .from(reportCardTemplates)
        .where(and(bySchool(reportCardTemplates), eq(reportCardTemplates.isActive, true))),
      db.select({ total: count() }).from(feePayments).where(bySchool(feePayments)),
    ]);

    const sectioned = new Set(sectionRows.map((s) => s.classId));
    const mappedSet = new Set(mapped.map((m) => m.classId));
    const planned = new Set(plans.map((p) => p.classId));
    const withClassTeacher = new Set(classTeacherSections.map((s) => s.sectionId));
    facts.termCount = num(termCount);
    facts.sectionCount = sectionRows.length;
    facts.classesNoSection = classIds.filter((id) => !sectioned.has(id)).length;
    facts.classesNoSubjects = classIds.filter((id) => !mappedSet.has(id)).length;
    facts.hasCalendar = calendarRow.length > 0;
    facts.studentCount = num(studentCount);
    facts.teachingPairs = num(pairs);
    facts.teachingPairsNoTeacher = Math.max(0, num(pairs) - num(pairsTaught));
    facts.sectionsNoClassTeacher = sectionRows.filter((s) => !withClassTeacher.has(s.id)).length;
    facts.classesNoFeePlan = classIds.filter((id) => sectioned.has(id) && !planned.has(id)).length;
    facts.feePlans = plans.length;
    facts.feePlansBilling = plans.filter((p) => p.started != null).length;
    // Saving only "taken before mskool" makes the row too; the months are chosen when they're listed.
    facts.feeSettingsSaved = (feeSettings[0]?.months.length ?? 0) > 0;
    facts.takenBeforeCount = feeSettings[0]?.taken.length ?? 0;
    facts.receiptNumberSet = receipt.length > 0;
    facts.oldDuesStudents = num(oldDues);
    facts.reportCardDesigns = num(designs);
    paymentCount = num(payments);
  }

  return { facts, setupRow, skipped: new Set(skips.map((s) => s.step)), paymentCount };
}

export const setupService = {
  async getStatus(scope: DataScope): Promise<SetupStatusOutput> {
    const schoolId = requireSchoolId(scope);
    const { facts, setupRow, skipped, paymentCount } = await loadFacts(schoolId);
    const steps = buildSetupSteps(facts, skipped);
    const counted = steps.filter((s) => s.counted);
    return {
      session: facts.session,
      answered: facts.answered,
      answers: facts.answers,
      hidden: Boolean(setupRow?.hiddenAt),
      midYear: isMidYear(facts),
      canStartOver: facts.studentCount === 0 && paymentCount === 0,
      steps,
      done: counted.filter((s) => s.state === "done" || s.state === "skip").length,
      total: counted.length,
    };
  },

  /** The first-login answers, and the first day on mskool for the running session. */
  async saveAnswers(
    scope: DataScope,
    userId: string,
    input: { answers: SetupAnswersInput; onMskoolFrom?: string | null },
  ) {
    const schoolId = requireSchoolId(scope);
    const session = await currentSession(schoolId);
    return db.transaction(async (tx) => {
      if (input.onMskoolFrom !== undefined) {
        if (!session) throw refuse("BAD_REQUEST", "Create the session first, then set your first day on mskool.");
        const day = input.onMskoolFrom;
        if (day && (day < session.startDate || day > session.endDate)) {
          throw refuse("BAD_REQUEST", `Your first day must fall inside ${session.name} (${session.startDate} to ${session.endDate}).`);
        }
        await tx
          .update(academicYears)
          .set({ onMskoolFrom: day && day > session.startDate ? day : null })
          .where(eq(academicYears.id, session.id));
      }
      const values = {
        organizationId: scope.organizationId,
        schoolId,
        academicYearId: session?.id ?? null,
        answers: input.answers,
        answeredAt: new Date(),
        answeredBy: userId,
      };
      await tx
        .insert(schoolSetup)
        .values(values)
        .onConflictDoUpdate({ target: schoolSetup.schoolId, set: { ...values, organizationId: undefined, schoolId: undefined } });
      return { ok: true as const };
    });
  },

  async setHidden(scope: DataScope, hidden: boolean) {
    const schoolId = requireSchoolId(scope);
    await db
      .insert(schoolSetup)
      .values({ organizationId: scope.organizationId, schoolId, hiddenAt: hidden ? new Date() : null })
      .onConflictDoUpdate({ target: schoolSetup.schoolId, set: { hiddenAt: hidden ? new Date() : null } });
    return { ok: true as const };
  },

  async skip(scope: DataScope, userId: string, input: { step: string; reason?: string }) {
    const schoolId = requireSchoolId(scope);
    if (!SKIPPABLE.has(input.step)) throw refuse("BAD_REQUEST", "This step can't be skipped: the rest of setup needs it.");
    await db
      .insert(setupStepSkips)
      .values({ organizationId: scope.organizationId, schoolId, step: input.step, reason: input.reason ?? null, skippedBy: userId })
      .onConflictDoNothing();
    return { ok: true as const };
  },

  async unskip(scope: DataScope, input: { step: string }) {
    const schoolId = requireSchoolId(scope);
    await db.delete(setupStepSkips).where(and(eq(setupStepSkips.schoolId, schoolId), eq(setupStepSkips.step, input.step)));
    return { ok: true as const };
  },

  /**
   * Start over: clears the day-one answers and skips so the first-login
   * questions show again. Refused once a student or a payment exists. It does
   * not delete classes or other records: those are edited on their own pages.
   */
  async startOver(scope: DataScope) {
    const schoolId = requireSchoolId(scope);
    const { facts, paymentCount } = await loadFacts(schoolId);
    if (facts.studentCount > 0 || paymentCount > 0) {
      throw refuse("CONFLICT", "Setup can't start over once students or payments are in.");
    }
    await db.transaction(async (tx) => {
      await tx.delete(setupStepSkips).where(eq(setupStepSkips.schoolId, schoolId));
      await tx
        .update(schoolSetup)
        .set({ answers: {}, answeredAt: null, answeredBy: null })
        .where(eq(schoolSetup.schoolId, schoolId));
    });
    return { ok: true as const };
  },
};
