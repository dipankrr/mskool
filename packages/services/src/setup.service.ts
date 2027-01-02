import type { DataScope } from "@repo/authz";
import type { SetupAnswersInput, SetupStatusOutput } from "@repo/contracts";
import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  attendancePolicies,
  classes,
  classSubjectMappings,
  dailyAttendanceStatus,
  exams,
  examSubjectSchedules,
  studentOptionalFeeSubscriptions,
  feeHeads,
  feeOldClasses,
  feePayments,
  feePrintSettings,
  feeSessionSettings,
  feeStructureLines,
  feeStructures,
  gradingScales,
  openingBalances,
  passRules,
  payrollSettings,
  payrollWays,
  receiptNumberSequences,
  reportCardTemplates,
  resultSetupLines,
  resultSetupLineSources,
  resultSetups,
  roleAssignments,
  schools,
  schoolSetup,
  sections,
  sectionTeacherAssignments,
  setupStepSkips,
  staff,
  staffAttendanceSettings,
  staffCalendarChanges,
  staffLeaveBalances,
  staffLeaveTypes,
  staffSalaries,
  studentComponentResults,
  studentEnrollments,
  studentFeeAssignments,
  studentPortalAccess,
  subjects,
  subjectTypes,
  terms,
  timetables,
} from "@repo/db/schema";
import { and, count, countDistinct, desc, eq, exists, gt, gte, inArray, isNotNull, isNull, lt, ne, notExists, or, sql, type SQLWrapper } from "drizzle-orm";
import { assertFirstDayFree, requireSchoolId, setFeesStartFor } from "./academic.service";
import { assignmentIsCurrent } from "./assignment-access.service";
import { ENROLLED_STATUSES } from "./enrollment-status";
import { refuse } from "./service-error";
import { buildSetupSteps, isMidYear, SCHOOL_STEPS, SKIPPABLE, type SetupFacts } from "./setup-steps";

/**
 * SCHOOL SETUP (ADR-087). Every step's state is read from the school's records
 * on each call; only the day-one answers and skips are stored.
 */

const num = (rows: { total: number }[]) => rows[0]?.total ?? 0;

/** Many one-number queries as one statement: each on its own is a trip to the database, on every page load. */
async function numbers<K extends string>(queries: Record<K, SQLWrapper>): Promise<Record<K, number>> {
  const keys = Object.keys(queries) as K[];
  const parts = keys.map((key) => sql`(${queries[key]}) as ${sql.identifier(key)}`);
  const [row] = (await db.execute(sql`select ${sql.join(parts, sql`, `)}`)) as unknown as Record<K, string | number | null>[];
  return Object.fromEntries(keys.map((key) => [key, Number(row?.[key] ?? 0)])) as Record<K, number>;
}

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

/** Staff attendance and payroll, which run on their own years, not the session's. */
async function staffPayFacts(schoolId: string): Promise<Pick<SetupFacts, "staffAttendance" | "payroll">> {
  const [[att], [pay], [way], totals] = await Promise.all([
    db
      .select({ startsOn: staffAttendanceSettings.startsOn, way: staffAttendanceSettings.checkInWay, teachingStartsAt: staffAttendanceSettings.teachingStartsAt, officeStartsAt: staffAttendanceSettings.officeStartsAt, teachersFromTimetable: staffAttendanceSettings.teachersFromTimetable })
      .from(staffAttendanceSettings)
      .where(eq(staffAttendanceSettings.schoolId, schoolId)),
    db
      .select({ firstMonth: payrollSettings.firstMonth, dayBasis: payrollSettings.dayBasis, dueDay: payrollSettings.dueDay })
      .from(payrollSettings)
      .where(eq(payrollSettings.schoolId, schoolId)),
    db.select({ way: payrollWays.way }).from(payrollWays).where(eq(payrollWays.schoolId, schoolId)).orderBy(desc(payrollWays.fromMonth)).limit(1),
    numbers({
      taken: db
        .select({ total: countDistinct(staffLeaveBalances.staffId) })
        .from(staffLeaveBalances)
        .where(and(eq(staffLeaveBalances.schoolId, schoolId), gt(staffLeaveBalances.takenBefore, "0"))),
      changes: db
        .select({ total: countDistinct(staffCalendarChanges.date) })
        .from(staffCalendarChanges)
        .where(and(eq(staffCalendarChanges.schoolId, schoolId), isNull(staffCalendarChanges.removedAt))),
      types: db.select({ total: count() }).from(staffLeaveTypes).where(and(eq(staffLeaveTypes.schoolId, schoolId), isNull(staffLeaveTypes.archivedAt))),
      noSalary: db
        .select({ total: count() })
        .from(staff)
        .where(
          and(
            eq(staff.schoolId, schoolId),
            inArray(staff.status, ["active", "on_leave"]),
            notExists(db.select({ one: sql`1` }).from(staffSalaries).where(and(eq(staffSalaries.staffId, staff.id), isNull(staffSalaries.replacedAt)))),
          ),
        ),
    }),
  ]);
  return {
    staffAttendance: att ? { startsOn: att.startsOn, leaveTakenPeople: totals.taken, calendarChanges: totals.changes, leaveTypes: totals.types, checkIn: att.way !== "off", teachingStartsAt: att.teachingStartsAt, officeStartsAt: att.officeStartsAt, teachersFromTimetable: att.teachersFromTimetable } : null,
    payroll: pay ? { ...pay, full: way?.way === "full", noSalary: totals.noSalary } : null,
  };
}

async function loadFacts(schoolId: string) {
  const bySchool = <T extends { schoolId: unknown }>(t: T) => eq(t.schoolId as never, schoolId);
  // The people who run the school don't count as the teachers it still has to add.
  const notRunningIt = sql`NOT EXISTS (
    SELECT 1 FROM ${roleAssignments} r
     WHERE r.user_id = ${staff.userId} AND r.organization_id = ${staff.organizationId}
       AND r.role_type IN ('org_admin', 'school_admin', 'principal') AND r.revoked_at IS NULL
  )`;
  const working = and(bySchool(staff), inArray(staff.status, ["active", "on_leave"]), notRunningIt);

  // Everything that doesn't depend on the session, in one go: one after the
  // other, this read took seconds against a database far away.
  const [
    session,
    [school],
    [setupRow],
    skips,
    activeClasses,
    totals,
    staffPay,
    [marking],
  ] = await Promise.all([
    currentSession(schoolId),
    db
    .select({
      phone: schools.phone,
      logo: feePrintSettings.logoObjectId,
      city: schools.city,
      prefix: schools.admissionNumberPrefix,
      digits: schools.admissionNumberDigits,
      start: schools.admissionNumberStart,
      classTeachersEnabled: schools.classTeachersEnabled,
    })
    .from(schools)
    // One row a branch (ADR-099).
    .leftJoin(feePrintSettings, eq(feePrintSettings.schoolId, schools.id))
    .where(eq(schools.id, schoolId)),
    db.select().from(schoolSetup).where(eq(schoolSetup.schoolId, schoolId)),
    db.select({ step: setupStepSkips.step, academicYearId: setupStepSkips.academicYearId }).from(setupStepSkips).where(eq(setupStepSkips.schoolId, schoolId)),
    db
      .select({ id: classes.id })
      .from(classes)
      .where(and(eq(classes.schoolId, schoolId), eq(classes.isActive, true))),
    numbers({
      subjects: db.select({ total: count() }).from(subjects).where(and(bySchool(subjects), eq(subjects.isActive, true))),
      subjectTypes: db.select({ total: count() }).from(subjectTypes).where(and(bySchool(subjectTypes), eq(subjectTypes.isActive, true))),
      gradingScales: db.select({ total: count() }).from(gradingScales).where(and(bySchool(gradingScales), eq(gradingScales.isActive, true))),
      passRules: db.select({ total: count() }).from(passRules).where(and(bySchool(passRules), eq(passRules.isActive, true))),
      feeHeads: db
        .select({ total: count() })
        .from(feeHeads)
        .where(and(bySchool(feeHeads), eq(feeHeads.isActive, true), eq(feeHeads.isSystem, false))),
      someHeads: db
        .select({ total: count() })
        .from(feeHeads)
        .where(and(bySchool(feeHeads), eq(feeHeads.isActive, true), eq(feeHeads.isSystem, false), eq(feeHeads.category, "optional"))),
      staff: db.select({ total: count() }).from(staff).where(working),
      staffWithLogin: db.select({ total: count() }).from(staff).where(and(working, isNotNull(staff.userId))),
      payments: db.select({ total: count() }).from(feePayments).where(bySchool(feePayments)),
    }),
    staffPayFacts(schoolId),
    db
      .select({ who: attendancePolicies.whoMarks, mode: attendancePolicies.markingMode })
      .from(attendancePolicies)
      .where(eq(attendancePolicies.schoolId, schoolId)),
  ]);
  const classIds = activeClasses.map((c) => c.id);
  const paymentCount = totals.payments;
  // Answers are about the session they were given for; a new one starts clean.
  const answers = setupRow && (setupRow.academicYearId === null || setupRow.academicYearId === session?.id) ? setupRow.answers : {};

  const facts: SetupFacts = {
    session,
    answered: Boolean(setupRow?.answeredAt),
    live: false,
    answers: answers as SetupAnswersInput,
    school: {
      phone: Boolean(school?.phone),
      address: Boolean(school?.city),
      logo: Boolean(school?.logo),
      admissionFormatSet: Boolean(school && (school.prefix !== "" || school.digits != null || school.start != null)),
      classTeachersEnabled: Boolean(school?.classTeachersEnabled),
    },
    termCount: 0,
    classCount: classIds.length,
    classesNoSection: classIds.length,
    subjectCount: totals.subjects,
    classesNoSubjects: classIds.length,
    hasCalendar: false,
    staffCount: totals.staff,
    staffWithLogin: totals.staffWithLogin,
    studentCount: 0,
    sectionCount: 0,
    teachingPairs: 0,
    teachingPairsNoTeacher: 0,
    sectionsNoClassTeacher: 0,
    feeHeadCount: totals.feeHeads,
    classesNoFeePlan: classIds.length,
    feePlans: 0,
    feePlansBilling: 0,
    feePlansInUse: 0,
    feePlansInUseBilling: 0,
    feeSettingsSaved: false,
    takenBeforeCount: 0,
    billFromStart: false,
    classesPlanned: 0,
    classesPaidIn: 0,
    receiptNumberSet: false,
    someFeeTypes: totals.someHeads,
    serviceStudents: 0,
    oldDuesStudents: 0,
    familiesJoined: 0,
    oldExams: 0,
    oldExamsMarked: 0,
    pastTermsLeftOut: [],
    subjectTypeCount: totals.subjectTypes,
    gradingScaleCount: totals.gradingScales,
    passRuleCount: totals.passRules,
    reportCardDesigns: 0,
    sectionsBefore: 0,
    sectionsInUse: 0,
    whoMarks: marking?.who ?? "section_teachers",
    everyPeriod: marking?.mode === "period_wise",
    timetable: "none",
    ...staffPay,
  };

  if (session) {
    const y = session.id;
    const inYear = <T extends { schoolId: unknown; academicYearId: unknown }>(t: T) =>
      and(eq(t.schoolId as never, schoolId), eq(t.academicYearId as never, y));

    const schoolFinal = and(inYear(resultSetups), eq(resultSetups.kind, "final"), isNull(resultSetups.classId));
    const [sectionRows, mapped, enrolled, classTeacherSections, plans, feeSettings, before, addingOld, oldExams, pastTerms, sums] = await Promise.all([
      db
        .select({ id: sections.id, classId: sections.classId })
        .from(sections)
        .where(and(inYear(sections), eq(sections.status, "active"))),
      db.selectDistinct({ classId: classSubjectMappings.classId }).from(classSubjectMappings).where(inYear(classSubjectMappings)),
      db
        .select({ classId: studentEnrollments.classId, sectionId: studentEnrollments.sectionId, students: countDistinct(studentEnrollments.studentId) })
        .from(studentEnrollments)
        .where(and(inYear(studentEnrollments), inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES])))
        .groupBy(studentEnrollments.classId, studentEnrollments.sectionId),
      db
        .selectDistinct({ sectionId: sectionTeacherAssignments.sectionId })
        .from(sectionTeacherAssignments)
        .where(
          and(
            inYear(sectionTeacherAssignments),
            eq(sectionTeacherAssignments.role, "class_teacher"),
            assignmentIsCurrent(),
          ),
        ),
      db
        .select({ classId: feeStructures.classId, started: feeStructures.billingStartedAt })
        .from(feeStructures)
        // A plan with no fees in it can't bill anyone, so it isn't a plan yet.
        .where(
          and(
            inYear(feeStructures),
            eq(feeStructures.isActive, true),
            exists(db.select({ one: sql`1` }).from(feeStructureLines).where(eq(feeStructureLines.feeStructureId, feeStructures.id))),
          ),
        ),
      db.select({ taken: feeSessionSettings.takenBeforeMskool, months: feeSessionSettings.chargedMonths, fromStart: feeSessionSettings.billFromStart }).from(feeSessionSettings).where(inYear(feeSessionSettings)),
      // Sections with any day before the first day: brought in or marked.
      session.onMskoolFrom
        ? db
            .select({ total: countDistinct(dailyAttendanceStatus.sectionId) })
            .from(dailyAttendanceStatus)
            .where(and(inYear(dailyAttendanceStatus), lt(dailyAttendanceStatus.date, session.onMskoolFrom)))
        : Promise.resolve([{ total: 0 }]),
      // Classes billing while their old payments are still being typed in (ADR-113).
      db
        .select({ classId: feeOldClasses.classId })
        .from(feeOldClasses)
        .where(and(inYear(feeOldClasses), isNotNull(feeOldClasses.startedAt), isNull(feeOldClasses.finishedAt))),
      session.onMskoolFrom
        ? db
            .select({
              examId: examSubjectSchedules.examId,
              // Marks in every paper: one typed out of seven isn't done.
              complete: sql<boolean>`bool_and(exists (select 1 from ${studentComponentResults} r where r.schedule_id = ${examSubjectSchedules}.id))`,
            })
            .from(examSubjectSchedules)
            .where(
              and(
                eq(examSubjectSchedules.schoolId, schoolId),
                gte(examSubjectSchedules.examDate, session.startDate),
                lt(examSubjectSchedules.examDate, session.onMskoolFrom),
              ),
            )
            .groupBy(examSubjectSchedules.examId)
        : Promise.resolve([]),
      // Terms over before the first day, and whether the school's final result was set up without them.
      session.onMskoolFrom
        ? db
            .select({
              name: terms.name,
              leftOut: sql<boolean>`${exists(
                db.select({ one: sql`1` }).from(resultSetups).where(schoolFinal),
              )} and ${notExists(
                db
                  .select({ one: sql`1` })
                  .from(resultSetups)
                  .innerJoin(resultSetupLines, eq(resultSetupLines.setupId, resultSetups.id))
                  .innerJoin(resultSetupLineSources, eq(resultSetupLineSources.lineId, resultSetupLines.id))
                  .leftJoin(exams, eq(exams.id, resultSetupLineSources.examId))
                  .where(and(schoolFinal, or(eq(resultSetupLineSources.termId, terms.id), eq(exams.termId, terms.id)))),
              )}`,
            })
            .from(terms)
            .where(and(inYear(terms), lt(terms.endDate, session.onMskoolFrom)))
            .orderBy(terms.sequenceNumber)
        : Promise.resolve([]),
      numbers({
        terms: db.select({ total: count() }).from(terms).where(inYear(terms)),
        // Every (section, subject) the class studies.
        pairs: db
          .select({ total: count() })
          .from(sections)
          .innerJoin(
            classSubjectMappings,
            and(eq(classSubjectMappings.classId, sections.classId), eq(classSubjectMappings.academicYearId, y)),
          )
          .where(and(inYear(sections), eq(sections.status, "active"))),
        // …of which have a subject teacher.
        pairsTaught: db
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
              assignmentIsCurrent(),
              eq(sections.status, "active"),
            ),
          ),
        receipts: db.select({ total: count() }).from(receiptNumberSequences).where(inYear(receiptNumberSequences)),
        oldDues: db
          .select({ total: countDistinct(openingBalances.studentId) })
          .from(openingBalances)
          .where(and(inYear(openingBalances), ne(openingBalances.status, "cancelled" as never))),
        designs: db
          .select({ total: count() })
          .from(reportCardTemplates)
          .where(and(bySchool(reportCardTemplates), eq(reportCardTemplates.isActive, true))),
        joined: db
          .select({ total: countDistinct(studentPortalAccess.studentId) })
          .from(studentPortalAccess)
          .innerJoin(studentEnrollments, eq(studentEnrollments.studentId, studentPortalAccess.studentId))
          .where(and(inYear(studentEnrollments), eq(studentPortalAccess.isActive, true))),
        onService: db
          .select({ total: countDistinct(studentOptionalFeeSubscriptions.studentId) })
          .from(studentOptionalFeeSubscriptions)
          .where(and(inYear(studentOptionalFeeSubscriptions), eq(studentOptionalFeeSubscriptions.status, "active"))),
        // Only whether there is one.
        calendarDays: db.select({ one: sql`1` }).from(academicCalendar).where(inYear(academicCalendar)).limit(1),
        billed: db.select({ one: sql`1` }).from(studentFeeAssignments).where(inYear(studentFeeAssignments)).limit(1),
        // One draft, and a row for each time it was published.
        timetables: db.select({ total: count() }).from(timetables).where(inYear(timetables)),
        published: db.select({ total: count() }).from(timetables).where(and(inYear(timetables), eq(timetables.status, "published"))),
        marked: db.select({ one: sql`1` }).from(dailyAttendanceStatus).where(inYear(dailyAttendanceStatus)).limit(1),
      }),
    ]);
    facts.serviceStudents = sums.onService;
    facts.sectionsBefore = num(before);
    // A school already marking or billing has told us where it is.
    facts.live = sums.billed > 0 || sums.marked > 0;
    facts.answered ||= facts.live;

    const sectioned = new Set(sectionRows.map((s) => s.classId));
    const mappedSet = new Set(mapped.map((m) => m.classId));
    const planned = new Set(plans.map((p) => p.classId));
    const withClassTeacher = new Set(classTeacherSections.map((s) => s.sectionId));
    facts.timetable = sums.published > 0 ? "published" : sums.timetables > 0 ? "draft" : "none";
    facts.termCount = sums.terms;
    facts.sectionCount = sectionRows.length;
    facts.classesNoSection = classIds.filter((id) => !sectioned.has(id)).length;
    facts.classesNoSubjects = classIds.filter((id) => !mappedSet.has(id)).length;
    facts.hasCalendar = sums.calendarDays > 0;
    facts.studentCount = enrolled.reduce((sum, r) => sum + r.students, 0);
    facts.sectionsInUse = new Set(enrolled.flatMap((r) => (r.sectionId ? [r.sectionId] : []))).size;
    facts.familiesJoined = sums.joined;
    facts.oldExams = oldExams.length;
    facts.oldExamsMarked = oldExams.filter((e) => e.complete).length;
    facts.pastTermsLeftOut = pastTerms.every((x) => x.leftOut) ? pastTerms.map((x) => x.name) : [];
    const peopled = new Set(enrolled.map((r) => r.classId));
    facts.teachingPairs = sums.pairs;
    facts.teachingPairsNoTeacher = Math.max(0, sums.pairs - sums.pairsTaught);
    facts.sectionsNoClassTeacher = sectionRows.filter((s) => !withClassTeacher.has(s.id)).length;
    facts.classesNoFeePlan = classIds.filter((id) => !planned.has(id)).length;
    facts.feePlans = plans.length;
    facts.feePlansBilling = plans.filter((p) => p.started != null).length;
    const inUse = plans.filter((p) => peopled.has(p.classId));
    facts.feePlansInUse = inUse.length;
    facts.feePlansInUseBilling = inUse.filter((p) => p.started != null).length;
    // Saving only "taken before mskool" makes the row too; the months are chosen when they're listed.
    facts.feeSettingsSaved = (feeSettings[0]?.months.length ?? 0) > 0;
    facts.takenBeforeCount = feeSettings[0]?.taken.length ?? 0;
    facts.billFromStart = feeSettings[0]?.fromStart === true;
    const billing = new Set(plans.filter((p) => p.started != null).map((p) => p.classId));
    const adding = new Set(addingOld.map((c) => c.classId));
    // Only classes still in use, with students: no other has anything to finish.
    const plannedClasses = classIds.filter((id) => planned.has(id) && peopled.has(id));
    facts.classesPlanned = plannedClasses.length;
    facts.classesPaidIn = plannedClasses.filter((id) => billing.has(id) && !adding.has(id)).length;
    facts.receiptNumberSet = sums.receipts > 0;
    facts.oldDuesStudents = sums.oldDues;
    facts.reportCardDesigns = sums.designs;
  }

  const skipped = new Set(
    skips.filter((s) => SCHOOL_STEPS.has(s.step) || s.academicYearId === null || s.academicYearId === session?.id).map((s) => s.step),
  );
  return { facts, setupRow, skipped, paymentCount };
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
      live: facts.live,
      collecting: facts.feePlansBilling > 0,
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
        const next = day && day > session.startDate ? day : null;
        if (next !== session.onMskoolFrom) await assertFirstDayFree(tx, session.id);
        await tx
          .update(academicYears)
          // Imported and filled days count from each student's own first mark,
          // so no school-wide switch is needed any more (old "mark" answers too).
          .set({ onMskoolFrom: next, attendanceFromStart: false })
          .where(eq(academicYears.id, session.id));
        if (next !== session.onMskoolFrom) {
          await setFeesStartFor(tx, { ...session, organizationId: scope.organizationId, schoolId }, { from: session.onMskoolFrom, to: next });
        }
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
    const session = await currentSession(schoolId);
    const values = { academicYearId: session?.id ?? null, reason: input.reason ?? null, skippedBy: userId };
    await db
      .insert(setupStepSkips)
      .values({ organizationId: scope.organizationId, schoolId, step: input.step, ...values })
      .onConflictDoUpdate({ target: [setupStepSkips.schoolId, setupStepSkips.step], set: values });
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
