import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import {
  classResultDefaults,
  classSubjectMappings,
  classSubjectResultSettings,
  classes,
  examComponents,
  examSubjectSchedules,
  exams,
  gradingScaleBands,
  gradingScales,
  passCriteria,
  passRules,
  resultAdjustments,
  resultSetupLineSources,
  resultSetupLines,
  resultSetups,
  sections,
  studentComponentResults,
  studentEnrollments,
  studentSubjectExceptions,
  students as studentsTable,
  subjectParts,
  subjectTypes,
  subjects,
  terms,
} from "@repo/db/schema";
import { ENROLLED_STATUSES } from "./enrollment-status";
import type { DbLike } from "./exam-shared";
import { toHundredths, type GradeBand } from "./exams-maths";
import {
  linesForChoice,
  type EngineInput,
  type LineDef,
  type MarkCell,
  type PassRule,
  type ResultDef,
  type Sitting,
  type SourceRef,
  type StudentInput,
  type SubjectDef,
  type WhenFailed,
} from "./result-engine";
import { byRoll } from "./roll-order";
import { subjectsTaken } from "./subject-lookup";

/**
 * Loads everything one class's results need and builds the engine input
 * (ADR-079). A FIXED number of queries, in two parallel waves, whatever the
 * number of students, subjects or exams (rules page §13): no query inside a
 * loop. The calculation itself is `computeResult` (pure).
 *
 * Identity of a part is its NAME, case-insensitive ("Theory"): that is how a
 * line's "Theory only" and a subject's "Theory must pass on its own" match a
 * component in any exam.
 */

export type ResultTarget =
  | { kind: "exam"; examId: string }
  | { kind: "term"; termId: string }
  | { kind: "final" };

export const resultIdOf = (t: ResultTarget) =>
  t.kind === "exam" ? `exam:${t.examId}` : t.kind === "term" ? `term:${t.termId}` : "final";

export const partKey = (name: string) => name.trim().toLowerCase();

/** Exam types that are their own sources. Supplementary and improvement lay over the exam they link to. */
const OVERLAY_TYPES = new Set(["supplementary", "improvement"]);

export interface LoadedClass {
  input: EngineInput;
  targetId: string;
  /** For the screen: names and the setup each result uses. */
  meta: {
    subjects: { subjectId: string; name: string; counts: boolean; marks: "number" | "grade"; combinedOf: string[]; partOf: string | null; sequence: number }[];
    roster: { studentId: string; firstName: string; lastName: string; admissionNumber: string; rollNumber: string | null; sectionId: string | null; sectionName: string | null }[];
    setups: Map<string, { isDefault: boolean; choice: string; confirmed: boolean; label: string }>;
    /** How many sources a default could pick from: a default over 2 or more needs the one-tap confirm. */
    defaultCandidates: Map<string, number>;
    /** The grading scales this class's results read: publishing locks their bands. */
    scaleIds: string[];
    /** ADR-080, for the class sheet: what a card's columns and parts are called. */
    sourceLabels: Map<string, string>;
    partNames: Map<string, string>;
    /** The year's terms with their dates (a term card's attendance runs over its term). */
    terms: { id: string; name: string; startDate: string; endDate: string }[];
    /** The grade key: the class's default scale and each subject's own, when different. */
    gradeKey: { defaultScaleId: string | null; subjectScaleIds: Map<string, string>; scales: Map<string, { name: string; bands: { label: string; min: string; max: string; gradePoint: string | null }[] }> };
  };
}

export async function loadClassResults(
  exec: DbLike,
  input: { schoolId: string; academicYearId: string; classId: string; target: ResultTarget },
): Promise<LoadedClass> {
  const { schoolId, academicYearId, classId } = input;

  // ---- Wave 1: everything keyed by school, year and class.
  const [mappings, roster, setups, termRows, examRows, schedules, rules, defaults, legacy, scales, bands, classRows] = await Promise.all([
    exec
      .select({
        mappingId: classSubjectMappings.id,
        subjectId: classSubjectMappings.subjectId,
        name: subjects.name,
        isElective: classSubjectMappings.isElective,
        sequence: classSubjectMappings.sequenceNumber,
        countsTowardResult: subjectTypes.countsTowardResult,
        isGradedOnly: subjectTypes.isGradedOnly,
        assessmentMode: subjectTypes.assessmentMode,
        hasType: subjectTypes.id,
        combineMethod: classSubjectResultSettings.combineMethod,
        combinedIntoMappingId: classSubjectResultSettings.combinedIntoMappingId,
        gradingScaleId: classSubjectResultSettings.gradingScaleId,
      })
      .from(classSubjectMappings)
      .innerJoin(subjects, eq(subjects.id, classSubjectMappings.subjectId))
      .leftJoin(subjectTypes, eq(subjectTypes.id, classSubjectMappings.subjectTypeId))
      .leftJoin(classSubjectResultSettings, eq(classSubjectResultSettings.mappingId, classSubjectMappings.id))
      .where(and(eq(classSubjectMappings.schoolId, schoolId), eq(classSubjectMappings.classId, classId), eq(classSubjectMappings.academicYearId, academicYearId)))
      .orderBy(asc(classSubjectMappings.sequenceNumber), asc(subjects.name)),
    exec
      .select({
        studentId: studentEnrollments.studentId,
        rollNumber: studentEnrollments.rollNumber,
        sectionId: studentEnrollments.sectionId,
        sectionName: sections.name,
        ownStream: studentEnrollments.stream,
        sectionStream: sections.stream,
        enrollmentDate: studentEnrollments.enrollmentDate,
        firstName: studentsTable.firstName,
        lastName: studentsTable.lastName,
        admissionNumber: studentsTable.admissionNumber,
      })
      .from(studentEnrollments)
      .innerJoin(studentsTable, eq(studentsTable.id, studentEnrollments.studentId))
      .leftJoin(sections, eq(sections.id, studentEnrollments.sectionId))
      .where(
        and(
          eq(studentEnrollments.schoolId, schoolId),
          eq(studentEnrollments.classId, classId),
          eq(studentEnrollments.academicYearId, academicYearId),
          inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
        ),
      )
      .orderBy(...byRoll(studentEnrollments.rollNumber), asc(studentsTable.lastName), asc(studentsTable.firstName)),
    exec
      .select()
      .from(resultSetups)
      .where(and(eq(resultSetups.schoolId, schoolId), eq(resultSetups.academicYearId, academicYearId), or(isNull(resultSetups.classId), eq(resultSetups.classId, classId)))),
    exec.select().from(terms).where(and(eq(terms.schoolId, schoolId), eq(terms.academicYearId, academicYearId))).orderBy(asc(terms.sequenceNumber)),
    exec.select().from(exams).where(and(eq(exams.schoolId, schoolId), eq(exams.academicYearId, academicYearId))),
    exec
      .select({ schedule: examSubjectSchedules })
      .from(examSubjectSchedules)
      .innerJoin(exams, eq(exams.id, examSubjectSchedules.examId))
      .where(and(eq(examSubjectSchedules.schoolId, schoolId), eq(examSubjectSchedules.classId, classId), eq(exams.academicYearId, academicYearId))),
    exec.select().from(passRules).where(and(eq(passRules.schoolId, schoolId), eq(passRules.isActive, true))),
    exec.select().from(classResultDefaults).where(and(eq(classResultDefaults.schoolId, schoolId), eq(classResultDefaults.academicYearId, academicYearId))),
    exec.select().from(passCriteria).where(and(eq(passCriteria.schoolId, schoolId), eq(passCriteria.academicYearId, academicYearId))),
    exec.select().from(gradingScales).where(eq(gradingScales.schoolId, schoolId)),
    exec
      .select({ band: gradingScaleBands })
      .from(gradingScaleBands)
      .innerJoin(gradingScales, eq(gradingScales.id, gradingScaleBands.gradingScaleId))
      .where(eq(gradingScales.schoolId, schoolId))
      .orderBy(asc(gradingScaleBands.sequenceNumber)),
    exec.select({ id: classes.id, numericOrder: classes.numericOrder, isActive: classes.isActive }).from(classes).where(eq(classes.schoolId, schoolId)),
  ]);

  const mappingIds = mappings.map((m) => m.mappingId);
  const studentIds = roster.map((r) => r.studentId);
  const scheduleIds = schedules.map((s) => s.schedule.id);
  const setupIds = setups.map((s) => s.id);

  // ---- Wave 2: everything keyed by the ids wave 1 found.
  const none = <T>() => Promise.resolve([] as T[]);
  const [parts, exceptions, lines, sources, components, marks, adjustments] = await Promise.all([
    mappingIds.length
      ? exec.select().from(subjectParts).where(and(inArray(subjectParts.mappingId, mappingIds), eq(subjectParts.isActive, true))).orderBy(asc(subjectParts.sequence))
      : none<typeof subjectParts.$inferSelect>(),
    studentIds.length
      ? exec
          .select({ studentId: studentSubjectExceptions.studentId, mappingId: studentSubjectExceptions.mappingId, takes: studentSubjectExceptions.takes })
          .from(studentSubjectExceptions)
          .where(and(eq(studentSubjectExceptions.schoolId, schoolId), eq(studentSubjectExceptions.academicYearId, academicYearId), eq(studentSubjectExceptions.isActive, true), inArray(studentSubjectExceptions.studentId, studentIds)))
      : none<{ studentId: string; mappingId: string; takes: boolean }>(),
    setupIds.length ? exec.select().from(resultSetupLines).where(inArray(resultSetupLines.setupId, setupIds)).orderBy(asc(resultSetupLines.sequence)) : none<typeof resultSetupLines.$inferSelect>(),
    setupIds.length
      ? exec
          .select({ source: resultSetupLineSources, setupId: resultSetupLines.setupId })
          .from(resultSetupLineSources)
          .innerJoin(resultSetupLines, eq(resultSetupLines.id, resultSetupLineSources.lineId))
          .where(inArray(resultSetupLines.setupId, setupIds))
          .orderBy(asc(resultSetupLineSources.sequence))
      : none<{ source: typeof resultSetupLineSources.$inferSelect; setupId: string }>(),
    scheduleIds.length ? exec.select().from(examComponents).where(inArray(examComponents.scheduleId, scheduleIds)).orderBy(asc(examComponents.sequenceNumber)) : none<typeof examComponents.$inferSelect>(),
    scheduleIds.length && studentIds.length
      ? exec
          .select({
            studentId: studentComponentResults.studentId,
            componentId: studentComponentResults.componentId,
            marksObtained: studentComponentResults.marksObtained,
            gradeObtained: studentComponentResults.gradeObtained,
            isAbsent: studentComponentResults.isAbsent,
            isExempted: studentComponentResults.isExempted,
            isMedical: studentComponentResults.isMedical,
          })
          .from(studentComponentResults)
          .where(and(eq(studentComponentResults.schoolId, schoolId), inArray(studentComponentResults.scheduleId, scheduleIds), inArray(studentComponentResults.studentId, studentIds)))
      : none<{ studentId: string; componentId: string; marksObtained: string | null; gradeObtained: string | null; isAbsent: boolean; isExempted: boolean; isMedical: boolean }>(),
    studentIds.length
      ? exec
          .select()
          .from(resultAdjustments)
          .where(and(eq(resultAdjustments.schoolId, schoolId), eq(resultAdjustments.academicYearId, academicYearId), eq(resultAdjustments.isActive, true), inArray(resultAdjustments.studentId, studentIds)))
      : none<typeof resultAdjustments.$inferSelect>(),
  ]);

  // ---- Grading scales.
  const bandsByScale = new Map<string, GradeBand[]>();
  for (const { band } of bands) {
    const list = bandsByScale.get(band.gradingScaleId) ?? [];
    list.push({ minMarks: toHundredths(band.minMarks), maxMarks: toHundredths(band.maxMarks), gradeLabel: band.gradeLabel, gradePoint: band.gradePoint ? toHundredths(band.gradePoint) : null });
    bandsByScale.set(band.gradingScaleId, list);
  }
  const classDefault = defaults.find((d) => d.classId === classId) ?? null;
  const schoolDefault = defaults.find((d) => d.classId === null) ?? null;
  const defaultScaleId = classDefault?.gradingScaleId ?? schoolDefault?.gradingScaleId ?? scales.find((s) => s.isDefault)?.id ?? null;
  const defaultScale = defaultScaleId ? bandsByScale.get(defaultScaleId) ?? null : null;

  // ---- Subjects.
  const bySubjectMapping = new Map(mappings.map((m) => [m.mappingId, m]));
  const partsByMapping = new Map<string, typeof parts>();
  for (const p of parts) partsByMapping.set(p.mappingId, [...(partsByMapping.get(p.mappingId) ?? []), p]);
  const typed = mappings.filter((m) => m.hasType !== null);
  const isTermGradeSubject = (m: (typeof mappings)[number]) => m.assessmentMode === "term_grade";
  const subjectDefs: SubjectDef[] = typed.map((m) => {
    const graded = !!m.isGradedOnly;
    const own = partsByMapping.get(m.mappingId) ?? [];
    const members = typed.filter((x) => x.combinedIntoMappingId === m.mappingId).map((x) => x.subjectId);
    return {
      subjectId: m.subjectId,
      counts: !!m.countsTowardResult && !graded,
      marks: graded ? "grade" : "number",
      parts: own.length ? own.map((p) => ({ partId: partKey(p.name), mustPassOnOwn: p.mustPassOnOwn })) : [{ partId: partKey("Written"), mustPassOnOwn: false }],
      combine: m.combineMethod ? { members, method: m.combineMethod } : null,
      partOf: m.combinedIntoMappingId ? bySubjectMapping.get(m.combinedIntoMappingId)?.subjectId ?? null : null,
      scale: (m.gradingScaleId ? bandsByScale.get(m.gradingScaleId) : null) ?? defaultScale,
    };
  });

  // ---- Pass rules.
  const ruleOf = (row: typeof passRules.$inferSelect): PassRule => ({
    subjectPassPercent: row.subjectPassPercent ? toHundredths(row.subjectPassPercent) : null,
    minSubjects: row.minSubjects,
    mustPassSubjectIds: row.mustPassSubjectIds,
    failingGrades: row.failingGrades,
    overallPercentMin: row.overallPercentMin ? toHundredths(row.overallPercentMin) : null,
    grace: row.graceAllowed && row.gracePerSubject && row.graceTotal ? { perSubject: toHundredths(row.gracePerSubject), total: toHundredths(row.graceTotal) } : null,
    absentFailsPaper: row.absentFailsPaper,
    exemptLeavesFullMarks: row.exemptLeavesFullMarks,
  });
  // Until a school names its rules, today's pass criteria stand in (class row over school row).
  const legacyRow = legacy.find((c) => c.classId === classId) ?? legacy.find((c) => c.classId === null) ?? null;
  const legacyRule: PassRule = {
    subjectPassPercent: null,
    minSubjects: legacyRow?.minSubjectsToPass ?? null,
    mustPassSubjectIds: legacyRow?.mandatoryPassSubjectIds ?? [],
    failingGrades: [],
    overallPercentMin: null,
    grace: legacyRow?.graceMarksAllowed && legacyRow.maxGracePerSubject && legacyRow.maxGraceTotal ? { perSubject: toHundredths(legacyRow.maxGracePerSubject), total: toHundredths(legacyRow.maxGraceTotal) } : null,
    absentFailsPaper: legacyRow?.absentMandatoryFails ?? true,
    exemptLeavesFullMarks: legacyRow?.exemptRenormalizes ?? true,
  };
  const rulesById = new Map(rules.map((r) => [r.id, ruleOf(r)]));
  const defaultRuleId = classDefault?.passRuleId ?? schoolDefault?.passRuleId ?? null;
  // A class with its own rule passes and fails even where the school as a whole doesn't.
  const noPassFail = classDefault?.noPassFail || (!classDefault?.passRuleId && !!schoolDefault?.noPassFail);
  const classRule = noPassFail ? null : (defaultRuleId && rulesById.get(defaultRuleId)) || legacyRule;

  // ---- Exams, papers and their order.
  const schedulesByExam = new Map<string, (typeof schedules)[number]["schedule"][]>();
  for (const { schedule } of schedules) schedulesByExam.set(schedule.examId, [...(schedulesByExam.get(schedule.examId) ?? []), schedule]);
  const firstDate = (examId: string) => (schedulesByExam.get(examId) ?? []).map((s) => s.examDate).sort()[0] ?? "9999-12-31";
  const classExams = examRows
    .filter((e) => schedulesByExam.has(e.id))
    .sort((a, b) => firstDate(a.id).localeCompare(firstDate(b.id)) || a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
  const countingInTerm = (termId: string) =>
    classExams.filter((e) => e.termId === termId && e.countsTowardTermResult && e.examType !== "mock" && !OVERLAY_TYPES.has(e.examType));

  // ---- Setups → result definitions. A class row wins over the school row; none = the default.
  const linesBySetup = new Map<string, typeof lines>();
  for (const l of lines) linesBySetup.set(l.setupId, [...(linesBySetup.get(l.setupId) ?? []), l]);
  const sourcesByLine = new Map<string, SourceRef[]>();
  for (const { source } of sources) {
    const ref: SourceRef = source.examId ? { exam: source.examId } : { result: `term:${source.termId}` };
    sourcesByLine.set(source.lineId, [...(sourcesByLine.get(source.lineId) ?? []), ref]);
  }
  const pick = (kind: "exam" | "term" | "final", key: (s: (typeof setups)[number]) => boolean) =>
    setups.find((s) => s.kind === kind && key(s) && s.classId === classId) ?? setups.find((s) => s.kind === kind && key(s) && s.classId === null) ?? null;

  const maxOrder = Math.max(...classRows.filter((c) => c.isActive).map((c) => c.numericOrder));
  const thisOrder = classRows.find((c) => c.id === classId)?.numericOrder ?? null;
  const results = new Map<string, ResultDef>();
  const setupMeta = new Map<string, { isDefault: boolean; choice: string; confirmed: boolean; label: string }>();
  const defaultCandidates = new Map<string, number>();

  const build = (id: string, kind: ResultDef["kind"], setup: (typeof setups)[number] | null, fallback: { method: ResultDef["method"]; lines: LineDef[]; choice: string }, label: string, extra: LineDef[] = []) => {
    const shape = setup
      ? {
          method: setup.method,
          lines: (linesBySetup.get(setup.id) ?? []).map((l): LineDef => ({
            sources: sourcesByLine.get(l.id) ?? [],
            best: l.best,
            parts: l.partNames ? l.partNames.map(partKey) : null,
            weight: l.weight ? toHundredths(l.weight) : null,
            mustPass: l.mustPass,
            subjects: l.subjectIds?.length ? l.subjectIds : null,
          })),
        }
      : fallback;
    shape.lines = [...shape.lines, ...extra];
    // A line for no particular subjects is for every subject no other line names (Class 11:
    // the sciences use their Theory/Practical lines, English and Maths the plain ones).
    const named = new Set(shape.lines.flatMap((l) => l.subjects ?? []));
    if (named.size > 0) {
      const others = typed.map((m) => m.subjectId).filter((s) => !named.has(s));
      shape.lines = shape.lines.map((l) => (l.subjects ? l : { ...l, subjects: others }));
    }
    // The nearer choice wins: the class's "no pass or fail" over a rule set on the result for every class.
    const setupRuleId = setup?.classId === null && classDefault?.noPassFail ? null : setup?.passRuleId;
    const passRule = setup?.noPassFail ? null : (setupRuleId && rulesById.get(setupRuleId)) || classRule;
    const whenFailed: WhenFailed =
      setup?.whenFailed === "compartment"
        ? { kind: "compartment", maxSubjects: setup.compartmentMaxSubjects ?? 1 }
        : setup?.whenFailed
          ? ({ kind: setup.whenFailed } as WhenFailed)
          : legacyRow?.compartmentAllowed && legacyRow.maxSubjectsForCompartment
            ? { kind: "compartment", maxSubjects: legacyRow.maxSubjectsForCompartment }
            : { kind: "not_promoted" };
    results.set(id, {
      resultId: id,
      kind,
      method: shape.method,
      lines: shape.lines,
      passRule,
      display: setup?.display ?? "full_marks",
      rank: { by: setup?.rankBy ?? "percent", ties: setup?.rankTies ?? "competition" },
      final:
        kind === "final"
          ? { whenFailed, minAttendance: setup?.minAttendancePercent ? toHundredths(setup.minAttendancePercent) : null, lastClass: thisOrder !== null && thisOrder === maxOrder }
          : null,
    });
    setupMeta.set(id, { isDefault: !setup, choice: setup?.choice ?? fallback.choice, confirmed: !!setup?.confirmedAt, label });
  };

  for (const e of classExams) {
    build(`exam:${e.id}`, "exam", pick("exam", (s) => s.examId === e.id), { ...linesForChoice({ kind: "one_only", source: { exam: e.id } }), choice: "one_only" }, e.name);
  }
  const termGradeSubjects = typed.filter((m) => isTermGradeSubject(m) && m.isGradedOnly).map((m) => m.subjectId);
  const termMarksSubjects = typed.filter((m) => isTermGradeSubject(m) && !m.isGradedOnly).map((m) => m.subjectId);
  for (const t of termRows) {
    const counting = countingInTerm(t.id);
    const last = counting[counting.length - 1];
    const fallback = last
      ? { ...linesForChoice({ kind: "one_only", source: { exam: last.id } }), choice: "one_only" }
      : { method: "add_up" as const, lines: [], choice: "one_only" };
    // Once-a-term subjects come only from the exams that carry them, on lines of their own, so the
    // term's other lines leave them alone. A grade takes the latest grade typed; marks take the
    // latest carrying exam's marks (Project 17/20), counted in the term like any subject.
    const carrying = classExams.filter((e) => e.termId === t.id && e.carriesTermGrades);
    const extra: LineDef[] = [];
    if (termGradeSubjects.length && carrying.length) extra.push({ sources: carrying.map((e) => ({ exam: e.id })), best: null, parts: null, weight: null, mustPass: false, subjects: termGradeSubjects });
    const latest = carrying[carrying.length - 1];
    if (termMarksSubjects.length && latest) extra.push({ sources: [{ exam: latest.id }], best: null, parts: null, weight: null, mustPass: false, subjects: termMarksSubjects });
    build(`term:${t.id}`, "term", pick("term", (s) => s.termId === t.id), fallback, t.name, extra);
    defaultCandidates.set(`term:${t.id}`, counting.length);
  }
  // The default final is the class's last term with an exam that counts, not the year's last term.
  const lastTerm = [...termRows].reverse().find((t) => countingInTerm(t.id).length > 0) ?? termRows[termRows.length - 1];
  build(
    "final",
    "final",
    pick("final", () => true),
    lastTerm ? { ...linesForChoice({ kind: "one_only", source: { result: `term:${lastTerm.id}` } }), choice: "one_only" } : { method: "add_up", lines: [], choice: "one_only" },
    "Final result",
  );

  defaultCandidates.set("final", termRows.filter((t) => countingInTerm(t.id).length > 0).length);
  const targetId = resultIdOf(input.target);
  if (!results.has(targetId)) throw new Error("That result isn't part of this class's year.");

  // ---- Sittings: which paper each student sits, its parts and cells.
  const componentsBySchedule = new Map<string, typeof components>();
  for (const c of components) componentsBySchedule.set(c.scheduleId, [...(componentsBySchedule.get(c.scheduleId) ?? []), c]);
  const marksByStudent = new Map<string, Map<string, (typeof marks)[number]>>();
  for (const m of marks) {
    let row = marksByStudent.get(m.studentId);
    if (!row) marksByStudent.set(m.studentId, (row = new Map()));
    row.set(m.componentId, m);
  }
  const cellOf = (m: (typeof marks)[number] | undefined): MarkCell => {
    if (!m) return { kind: "missing" };
    if (m.isMedical) return { kind: "medical" };
    if (m.isAbsent) return { kind: "absent" };
    if (m.isExempted) return { kind: "exempt" };
    if (m.gradeObtained !== null) return { kind: "grade", grade: m.gradeObtained };
    if (m.marksObtained !== null) return { kind: "marks", value: toHundredths(m.marksObtained) };
    return { kind: "missing" };
  };

  const taken = subjectsTaken(mappings, studentIds, exceptions);
  const adjustmentsBy = new Map<string, Map<string, Map<string, bigint>>>();
  for (const a of adjustments) {
    const rid = a.resultKind === "exam" ? `exam:${a.examId}` : a.resultKind === "term" ? `term:${a.termId}` : "final";
    const byResult = adjustmentsBy.get(a.studentId) ?? new Map<string, Map<string, bigint>>();
    const bySubject = byResult.get(rid) ?? new Map<string, bigint>();
    bySubject.set(a.subjectId, (bySubject.get(a.subjectId) ?? 0n) + toHundredths(a.marks));
    byResult.set(rid, bySubject);
    adjustmentsBy.set(a.studentId, byResult);
  }

  const studentInputs: StudentInput[] = roster.map((r) => {
    const sittings = new Map<string, Map<string, Sitting>>();
    const own = marksByStudent.get(r.studentId);
    const typed = (scheduleId: string) => (componentsBySchedule.get(scheduleId) ?? []).some((c) => cellOf(own?.get(c.id)).kind !== "missing");
    const paperFor = (examId: string, subjectId: string) => {
      const list = (schedulesByExam.get(examId) ?? []).filter((s) => s.subjectId === subjectId);
      const now = list.find((s) => s.sectionId !== null && s.sectionId === r.sectionId) ?? list.find((s) => s.sectionId === null) ?? null;
      if (now && typed(now.id)) return now;
      // Moved to another section after writing: the paper they wrote stays theirs.
      return list.find((s) => typed(s.id)) ?? now;
    };
    const sittingFor = (examId: string, subjectId: string): Sitting | null => {
      const paper = paperFor(examId, subjectId);
      if (!paper) return null;
      const comps = componentsBySchedule.get(paper.id) ?? [];
      if (comps.length === 0) return null;
      const hasAny = typed(paper.id);
      // Late admission: a paper written before the student joined is not a source, unless marks were entered.
      const written = comps.map((c) => c.partDate ?? paper.examDate).sort()[0] ?? paper.examDate;
      if (!hasAny && r.enrollmentDate > written) return null;
      return {
        parts: comps.map((c) => ({ partId: partKey(c.name), maxMarks: toHundredths(c.maxMarks), passMarks: toHundredths(c.passMarks), mustPass: c.isMandatoryPass })),
        passPercent: paper.passMarksOwn ? toHundredths(paper.passMarks) : null,
        cells: new Map(comps.map((c) => [partKey(c.name), cellOf(own?.get(c.id))])),
      };
    };
    for (const e of classExams) {
      const second = OVERLAY_TYPES.has(e.examType);
      const bySubject = new Map<string, Sitting>();
      for (const subjectId of new Set((schedulesByExam.get(e.id) ?? []).map((s) => s.subjectId))) {
        const s = sittingFor(e.id, subjectId);
        // A second chance is on its own result only for those who sat it.
        if (s && !(second && [...s.cells.values()].every((c) => c.kind === "missing"))) bySubject.set(subjectId, s);
      }
      sittings.set(e.id, bySubject);
    }
    // Second chances lay over the exam they link to.
    for (const e of classExams) {
      if (!OVERLAY_TYPES.has(e.examType) || !e.linkedExamId) continue;
      for (const subjectId of new Set((schedulesByExam.get(e.id) ?? []).map((s) => s.subjectId))) {
        const base = sittings.get(e.linkedExamId)?.get(subjectId);
        const extra = sittingFor(e.id, subjectId);
        if (!base || !extra || [...extra.cells.values()].every((c) => c.kind === "missing")) continue;
        base.overlays = [...(base.overlays ?? []), { kind: e.examType as "supplementary" | "improvement", cells: extra.cells, parts: extra.parts, passPercent: extra.passPercent, capAtPass: e.supplementaryCappedAtPass }];
      }
    }
    return {
      studentId: r.studentId,
      sectionId: r.sectionId,
      stream: r.ownStream ?? r.sectionStream ?? null,
      subjects: taken.get(r.studentId) ?? new Set(),
      sittings,
      adjustments: adjustmentsBy.get(r.studentId),
    };
  });

  return {
    input: { results, subjects: subjectDefs, students: studentInputs, defaultScale },
    targetId,
    meta: {
      subjects: typed.map((m) => ({
        subjectId: m.subjectId,
        name: m.name,
        counts: !!m.countsTowardResult && !m.isGradedOnly && !m.combinedIntoMappingId,
        marks: m.isGradedOnly ? "grade" : "number",
        combinedOf: typed.filter((x) => x.combinedIntoMappingId === m.mappingId).map((x) => x.subjectId),
        partOf: m.combinedIntoMappingId ? bySubjectMapping.get(m.combinedIntoMappingId)?.subjectId ?? null : null,
        sequence: m.sequence,
      })),
      roster: roster.map((r) => ({ studentId: r.studentId, firstName: r.firstName, lastName: r.lastName, admissionNumber: r.admissionNumber, rollNumber: r.rollNumber, sectionId: r.sectionId, sectionName: r.sectionName })),
      setups: setupMeta,
      defaultCandidates,
      scaleIds: [...new Set([defaultScaleId, ...typed.map((m) => m.gradingScaleId)].filter((id): id is string => Boolean(id)))],
      sourceLabels: new Map<string, string>([...examRows.map((e) => [`exam:${e.id}`, e.name] as const), ...termRows.map((t) => [`term:${t.id}`, t.name] as const)]),
      partNames: new Map([...[...parts].reverse().map((p) => [partKey(p.name), p.name] as const), ...[...components].reverse().map((c) => [partKey(c.name), c.name] as const)]),
      terms: termRows.map((t) => ({ id: t.id, name: t.name, startDate: t.startDate, endDate: t.endDate })),
      gradeKey: {
        defaultScaleId,
        subjectScaleIds: new Map(typed.filter((m) => m.gradingScaleId && m.gradingScaleId !== defaultScaleId).map((m) => [m.subjectId, m.gradingScaleId!] as const)),
        scales: new Map(
          [defaultScaleId, ...typed.map((m) => m.gradingScaleId)]
            .filter((id): id is string => Boolean(id))
            .map((id) => [
              id,
              {
                name: scales.find((x) => x.id === id)?.name ?? "",
                bands: bands.filter((b) => b.band.gradingScaleId === id).map(({ band }) => ({ label: band.gradeLabel, min: band.minMarks, max: band.maxMarks, gradePoint: band.gradePoint })),
              },
            ]),
        ),
      },
    },
  };
}

