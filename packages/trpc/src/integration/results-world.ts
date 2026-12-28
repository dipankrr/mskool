/** A small school for the exam tests: classes, subjects, children, exams, marks. Each call makes a new one. */
import type { DataScope } from "@repo/authz";
import { insertScopeNode } from "@repo/authz";
import { db } from "@repo/db";
import * as T from "@repo/db/schema";
import { marksBatchService, resultsPublishService, resultsV2Service } from "@repo/services";
let seq = 0;
export const uid = () => `${Date.now().toString(36)}${process.pid.toString(36)}${(++seq).toString(36)}`;
export type Comp = { name: string; max: number; pass: number; must?: boolean; /** The part's own day, when it isn't the paper's. */ date?: string };
export type Band = { gradeLabel: string; minMarks: string; maxMarks: string; gradePoint?: string | null };
/** Two terms unless told otherwise: the year cut into equal pieces. */
const TERMS: Record<number, [string, string][]> = {
  1: [["2026-04-01", "2027-03-31"]],
  2: [["2026-04-01", "2026-09-30"], ["2026-10-01", "2027-03-31"]],
  3: [["2026-04-01", "2026-07-31"], ["2026-08-01", "2026-11-30"], ["2026-12-01", "2027-03-31"]],
  4: [["2026-04-01", "2026-06-30"], ["2026-07-01", "2026-09-30"], ["2026-10-01", "2026-12-31"], ["2027-01-01", "2027-03-31"]],
};
export async function school(o: { terms?: 1 | 2 | 3 | 4; bands?: Band[] } = {}) {
  const U = uid();
  const [org] = await db.insert(T.organizations).values({ name: `Results ${U}`, legalName: "Results Test", slug: `brk-${U}` }).returning();
  const [sch] = await db.insert(T.schools).values({ organizationId: org!.id, name: `Results ${U}`, legalName: "Results Test", code: `B${U}`.toUpperCase().slice(0, 20) }).returning();
  const base = { organizationId: org!.id, schoolId: sch!.id };
  await insertScopeNode(db, { id: sch!.id, type: "school", organizationId: org!.id });
  const userId = `u-${U}`;
  await db.insert(T.user).values({ id: userId, name: "Results", email: `${U}@test.local`, emailVerified: true });
  const [year] = await db.insert(T.academicYears).values({ ...base, name: "2026-27", startDate: "2026-04-01", endDate: "2027-03-31", originalEndDate: "2027-03-31", isCurrent: true, status: "active" }).returning();
  const terms = (await db.insert(T.terms).values(TERMS[o.terms ?? 2]!.map(([startDate, endDate], i) => ({ ...base, academicYearId: year!.id, name: `Term ${i + 1}`, sequenceNumber: i + 1, startDate, endDate }))).returning()).sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const scope: DataScope = { organizationId: org!.id, schoolId: sch!.id, classId: null, sectionId: null };
  const [main] = await db.insert(T.subjectTypes).values({ ...base, name: "Main" }).returning();
  const [extra] = await db.insert(T.subjectTypes).values({ ...base, name: "Extra", countsTowardResult: false }).returning();
  const [graded] = await db.insert(T.subjectTypes).values({ ...base, name: "Graded", countsTowardResult: false, isGradedOnly: true }).returning();
  const [once] = await db.insert(T.subjectTypes).values({ ...base, name: "Once", assessmentMode: "term_grade" }).returning();
  const [onceGraded] = await db.insert(T.subjectTypes).values({ ...base, name: "Once graded", countsTowardResult: false, isGradedOnly: true, assessmentMode: "term_grade" }).returning();
  const [scale] = await db.insert(T.gradingScales).values({ ...base, name: "S", isDefault: true }).returning();
  const bands: Band[] = o.bands ?? [{ gradeLabel: "A", minMarks: "50.00", maxMarks: "100.00" }, { gradeLabel: "B", minMarks: "0.00", maxMarks: "50.00" }];
  await db.insert(T.gradingScaleBands).values(bands.map((b, i) => ({ ...base, gradingScaleId: scale!.id, sequenceNumber: i + 1, ...b })));
  let order = 0;
  const klass = async (sectionNames = ["A", "B"]) => {
    const [c] = await db.insert(T.classes).values({ ...base, name: `C${++order}`, numericOrder: order }).returning();
    await insertScopeNode(db, { id: c!.id, type: "class", organizationId: org!.id, schoolId: sch!.id });
    const secs = await db.insert(T.sections).values(sectionNames.map((name) => ({ ...base, academicYearId: year!.id, classId: c!.id, name }))).returning();
    for (const s of secs) await insertScopeNode(db, { id: s.id, type: "section", organizationId: org!.id, schoolId: sch!.id, classId: c!.id });
    return { id: c!.id, sections: secs.map((s) => s.id) };
  };
  const subject = async (classId: string, name: string, o: { elective?: boolean; graded?: boolean; oncePerTerm?: boolean; extra?: boolean } = {}) => {
    const [s] = await db.insert(T.subjects).values({ ...base, name: `${name} ${uid()}` }).returning();
    const [m] = await db.insert(T.classSubjectMappings).values({ ...base, academicYearId: year!.id, classId, subjectId: s!.id, subjectTypeId: o.oncePerTerm ? (o.graded ? onceGraded!.id : once!.id) : o.graded ? graded!.id : o.extra ? extra!.id : main!.id, isElective: !!o.elective, sequenceNumber: ++order }).returning();
    return { id: s!.id, mapping: m!.id };
  };
  const kid = async (classId: string, sectionId: string | null, joined = "2026-04-01") => {
    const n = uid();
    const [s] = await db.insert(T.students).values({ ...base, admissionNumber: n, firstName: `K${n}`, lastName: "Z", dateOfBirth: "2015-01-01", gender: "female" }).returning();
    const [e] = await db.insert(T.studentEnrollments).values({ ...base, studentId: s!.id, academicYearId: year!.id, classId, sectionId, enrollmentDate: joined, enrollmentStatus: sectionId ? "studying" : "admitted" }).returning();
    return { id: s!.id, enrollment: e!.id, sectionId, joined };
  };
  const exam = async (termIndex: number, o: Record<string, unknown> = {}) =>
    (await db.insert(T.exams).values({ ...base, academicYearId: year!.id, termId: terms[termIndex]!.id, name: `E${uid()}`, status: "marks_entry", createdBy: userId, ...o } as never).returning())[0]!;
  const paper = async (examId: string, classId: string, subjectId: string, date: string, comps: Comp[], o: { sectionId?: string | null; passMarks?: string; isTermGrade?: boolean } = {}) => {
    const pass = comps.reduce((a, c) => a + c.pass, 0);
    const total = comps.reduce((a, c) => a + c.max, 0);
    const [p] = await db.insert(T.examSubjectSchedules).values({ ...base, examId, classId, subjectId, sectionId: o.sectionId ?? null, examDate: date, startTime: "09:00:00", durationMinutes: 60, passMarks: o.passMarks ?? ((pass / total) * 100).toFixed(2), passMarksOwn: o.passMarks !== undefined, isTermGrade: o.isTermGrade ?? false }).returning();
    const cs = await db.insert(T.examComponents).values(comps.map((c, i) => ({ ...base, scheduleId: p!.id, name: c.name, maxMarks: c.max.toFixed(2), passMarks: c.pass.toFixed(2), weightagePercentage: ((c.max / total) * 100).toFixed(2), isMandatoryPass: !!c.must, partDate: c.date ?? null, sequenceNumber: i }))).returning();
    return { id: p!.id, comps: comps.map((c) => ({ ...c, id: cs.find((x) => x.name === c.name)!.id })), sectionId: o.sectionId ?? null, date, subjectId, examId };
  };
  type Cell = { studentId: string; componentId: string; marks?: string | null; grade?: string | null; isAbsent?: boolean; isExempted?: boolean; isMedical?: boolean };
  const enter = (p: { id: string; examId: string; subjectId: string }, sectionId: string, cells: Cell[]) =>
    marksBatchService.saveBatch(scope, userId, { examId: p.examId, scheduleId: p.id, sectionId, subjectId: p.subjectId, cells: cells.map((c) => ({ isAbsent: false, isExempted: false, isMedical: false, ...c })) } as never);
  const view = (classId: string, target: any) => resultsV2Service.classResult(scope, { academicYearId: year!.id, classId, target });
  const publish = (classId: string, target: any, digest: string, x: Record<string, unknown> = {}) => resultsPublishService.publish(scope, userId, { academicYearId: year!.id, classId, target, digest, ...x } as never);
  return { base, scope, userId, year: year!, terms, scaleId: scale!.id, klass, subject, kid, exam, paper, enter, view, publish };
}
