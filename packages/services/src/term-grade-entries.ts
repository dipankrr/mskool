import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  classSubjectMappings,
  examComponents,
  examSubjectSchedules,
  exams,
  studentComponentResults,
  subjectTypes,
  terms,
} from "@repo/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import type { Tx } from "./exam-shared";
import { refuse } from "./service-error";

/**
 * TERM GRADES GO WITH AN EXAM (ADR-079 §7, rules page §2.5). When an exam
 * carries the term's grades, each class it covers gets one hidden, date-less
 * entry per term-grade subject (Discipline, Neatness), so the grades are
 * typed in that exam's marks entry, counted as missing until done and
 * stored in the normal marks table with its statuses and ledger. The entries
 * never appear on the Papers list, admit cards or date sheets.
 */

/** Makes the missing hidden entries. Four queries plus two inserts, whatever the class count. */
export async function ensureTermGradeEntries(tx: Tx, organizationId: string, schoolId: string, examId: string) {
  const [exam] = await tx.select().from(exams).where(and(eq(exams.id, examId), eq(exams.schoolId, schoolId)));
  if (!exam || !exam.carriesTermGrades) return { created: 0 };
  const [papers, [term]] = await Promise.all([
    tx.select({ classId: examSubjectSchedules.classId, isTermGrade: examSubjectSchedules.isTermGrade, subjectId: examSubjectSchedules.subjectId }).from(examSubjectSchedules).where(eq(examSubjectSchedules.examId, examId)),
    tx.select({ endDate: terms.endDate }).from(terms).where(eq(terms.id, exam.termId)),
  ]);
  const classIds = [...new Set(papers.filter((p) => !p.isTermGrade).map((p) => p.classId))];
  if (classIds.length === 0 || !term) return { created: 0 };
  const mappings = await tx
    .select({ classId: classSubjectMappings.classId, subjectId: classSubjectMappings.subjectId })
    .from(classSubjectMappings)
    .innerJoin(subjectTypes, eq(subjectTypes.id, classSubjectMappings.subjectTypeId))
    .where(and(eq(classSubjectMappings.schoolId, schoolId), eq(classSubjectMappings.academicYearId, exam.academicYearId), inArray(classSubjectMappings.classId, classIds), eq(subjectTypes.assessmentMode, "term_grade")));
  const have = new Set(papers.filter((p) => p.isTermGrade).map((p) => `${p.classId}|${p.subjectId}`));
  const missing = mappings.filter((m) => !have.has(`${m.classId}|${m.subjectId}`));
  if (missing.length === 0) return { created: 0 };
  const tenant = { organizationId, schoolId };
  const created = await tx
    .insert(examSubjectSchedules)
    .values(missing.map((m) => ({ ...tenant, examId, classId: m.classId, subjectId: m.subjectId, examDate: term.endDate, startTime: "00:00:00", durationMinutes: 0, passMarks: "0.00", isTermGrade: true })))
    .returning({ id: examSubjectSchedules.id });
  await tx.insert(examComponents).values(created.map((s) => ({ ...tenant, scheduleId: s.id, name: "Grade", maxMarks: "100.00", passMarks: "0.00", weightagePercentage: "100.00" })));
  return { created: created.length };
}

/** The exam form's toggle. Off is refused once a grade has been typed in this exam. */
export async function setCarriesTermGrades(scope: DataScope, input: { examId: string; on: boolean }) {
  const schoolId = requireSchoolId(scope);
  return db.transaction(async (tx) => {
    const [exam] = await tx.select().from(exams).where(and(eq(exams.id, input.examId), eq(exams.schoolId, schoolId))).for("update");
    if (!exam) throw refuse("NOT_FOUND", "That exam was not found.");
    if (["published", "locked"].includes(exam.status)) throw refuse("CONFLICT", "This exam is published. Its term grades can't move now.");
    await tx.update(exams).set({ carriesTermGrades: input.on }).where(eq(exams.id, exam.id));
    if (input.on) return ensureTermGradeEntries(tx, scope.organizationId, schoolId, exam.id);
    const hidden = await tx.select({ id: examSubjectSchedules.id }).from(examSubjectSchedules).where(and(eq(examSubjectSchedules.examId, exam.id), eq(examSubjectSchedules.isTermGrade, true)));
    if (hidden.length === 0) return { created: 0 };
    const ids = hidden.map((h) => h.id);
    const [typed] = await tx.select({ id: studentComponentResults.id }).from(studentComponentResults).where(inArray(studentComponentResults.scheduleId, ids)).limit(1);
    if (typed) throw refuse("CONFLICT", "Term grades were already typed in this exam. Clear them first, or keep the toggle on.");
    // Configuration with no marks: removed outright.
    await tx.delete(examComponents).where(inArray(examComponents.scheduleId, ids));
    await tx.delete(examSubjectSchedules).where(inArray(examSubjectSchedules.id, ids));
    return { created: 0 };
  });
}
