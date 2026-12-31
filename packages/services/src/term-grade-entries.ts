import type { DataScope } from "@repo/authz";
import { db } from "@repo/db";
import {
  classSubjectMappings,
  examComponents,
  examSubjectSchedules,
  exams,
  studentComponentResults,
  subjectParts,
  subjectTypes,
  subjects,
  terms,
} from "@repo/db/schema";
import { and, asc, eq, inArray } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import type { DbLike, Tx } from "./exam-shared";
import { refuse } from "./service-error";

/**
 * TERM SUBJECTS GO WITH AN EXAM (ADR-079 §7, rules page §2.5). When an exam
 * carries the term's grades, each class it covers gets one hidden, date-less
 * entry per once-a-term subject (Discipline, Project), so they are typed in
 * that exam's marks entry, counted as missing until done and stored in the
 * normal marks table with its statuses and ledger. The entries never appear
 * on the Papers list, admit cards or date sheets.
 *
 * A grade subject's entry has one "Grade" part. A marks subject's entry copies
 * the class subject's parts and their full marks (Project: Written 20); with
 * no full marks set it has no parts, and the marks screen and Publish say so.
 */

type TermMapping = { mappingId: string; isGradedOnly: boolean };
type ComponentRow = { name: string; maxMarks: string; passMarks: string; weightagePercentage: string; isMandatoryPass: boolean; partId: string | null; sequenceNumber: number };

const GRADE_PART: ComponentRow = { name: "Grade", maxMarks: "100.00", passMarks: "0.00", weightagePercentage: "100.00", isMandatoryPass: false, partId: null, sequenceNumber: 0 };

/** What each term subject's hidden entry should hold. One query, whatever the count. */
export async function termEntryParts(tx: DbLike, mappings: TermMapping[]): Promise<Map<string, ComponentRow[]>> {
  const marksIds = mappings.filter((m) => !m.isGradedOnly).map((m) => m.mappingId);
  const parts = marksIds.length
    ? await tx.select().from(subjectParts).where(and(inArray(subjectParts.mappingId, marksIds), eq(subjectParts.isActive, true))).orderBy(asc(subjectParts.sequence))
    : [];
  const out = new Map<string, ComponentRow[]>();
  for (const m of mappings) {
    if (m.isGradedOnly) {
      out.set(m.mappingId, [GRADE_PART]);
      continue;
    }
    const own = parts.filter((p) => p.mappingId === m.mappingId && p.defaultMaxMarks !== null && Number(p.defaultMaxMarks) > 0);
    const total = own.reduce((s, p) => s + Number(p.defaultMaxMarks), 0);
    let weightLeft = 100;
    out.set(
      m.mappingId,
      own.map((p, i) => {
        const max = Number(p.defaultMaxMarks);
        const weight = i === own.length - 1 ? weightLeft : Math.round((max / total) * 10000) / 100;
        weightLeft = Math.round((weightLeft - weight) * 100) / 100;
        return { name: p.name, maxMarks: max.toFixed(2), passMarks: ((max * Number(p.defaultPassPercent)) / 100).toFixed(2), weightagePercentage: weight.toFixed(2), isMandatoryPass: p.mustPassOnOwn, partId: p.id, sequenceNumber: i };
      }),
    );
  }
  return out;
}

const sameParts = (a: { name: string; maxMarks: string; passMarks: string; isMandatoryPass: boolean }[], b: ComponentRow[]) =>
  a.length === b.length && a.every((x, i) => x.name === b[i]!.name && Number(x.maxMarks) === Number(b[i]!.maxMarks) && Number(x.passMarks) === Number(b[i]!.passMarks) && x.isMandatoryPass === b[i]!.isMandatoryPass);

/**
 * Brings one hidden entry in line with its subject today (type switched to
 * marks, full marks set later). Only while nothing is typed in it: once a
 * mark exists the entry keeps the parts it was typed against.
 */
export async function syncTermEntry(tx: Tx, entry: { scheduleId: string; organizationId: string; schoolId: string; mapping: TermMapping }) {
  const [typed] = await tx.select({ id: studentComponentResults.id }).from(studentComponentResults).where(eq(studentComponentResults.scheduleId, entry.scheduleId)).limit(1);
  if (typed) return;
  const [want, have] = await Promise.all([
    termEntryParts(tx, [entry.mapping]).then((m) => m.get(entry.mapping.mappingId) ?? []),
    tx.select().from(examComponents).where(eq(examComponents.scheduleId, entry.scheduleId)).orderBy(asc(examComponents.sequenceNumber)),
  ]);
  if (sameParts(have, want)) return;
  await tx.delete(examComponents).where(eq(examComponents.scheduleId, entry.scheduleId));
  if (want.length) await tx.insert(examComponents).values(want.map((c) => ({ ...c, organizationId: entry.organizationId, schoolId: entry.schoolId, scheduleId: entry.scheduleId })));
}

/** Makes the missing hidden entries. Five queries plus two inserts, whatever the class count. */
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
    .select({ classId: classSubjectMappings.classId, subjectId: classSubjectMappings.subjectId, mappingId: classSubjectMappings.id, isGradedOnly: subjectTypes.isGradedOnly })
    .from(classSubjectMappings)
    .innerJoin(subjectTypes, eq(subjectTypes.id, classSubjectMappings.subjectTypeId))
    .where(and(eq(classSubjectMappings.schoolId, schoolId), eq(classSubjectMappings.academicYearId, exam.academicYearId), inArray(classSubjectMappings.classId, classIds), eq(subjectTypes.assessmentMode, "term_grade")))
    .for("share", { of: classSubjectMappings });
  const have = new Set(papers.filter((p) => p.isTermGrade).map((p) => `${p.classId}|${p.subjectId}`));
  const missing = mappings.filter((m) => !have.has(`${m.classId}|${m.subjectId}`));
  if (missing.length === 0) return { created: 0 };
  const tenant = { organizationId, schoolId };
  const partsOf = await termEntryParts(tx, missing);
  const created = await tx
    .insert(examSubjectSchedules)
    .values(missing.map((m) => ({ ...tenant, examId, classId: m.classId, subjectId: m.subjectId, examDate: term.endDate, startTime: "00:00:00", durationMinutes: 0, passMarks: "0.00", isTermGrade: true })))
    .returning({ id: examSubjectSchedules.id, classId: examSubjectSchedules.classId, subjectId: examSubjectSchedules.subjectId });
  const rows = created.flatMap((s) => {
    const m = missing.find((x) => x.classId === s.classId && x.subjectId === s.subjectId)!;
    return (partsOf.get(m.mappingId) ?? []).map((c) => ({ ...tenant, ...c, scheduleId: s.id }));
  });
  if (rows.length) await tx.insert(examComponents).values(rows);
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

/**
 * Publish's check on one class's hidden entries: each is brought up to date,
 * and one still without parts (a marks subject with no full marks set) or
 * newly given them (nobody could type its marks yet) stops the publish in words.
 */
export async function checkTermEntriesForPublish(tx: Tx, input: { organizationId: string; schoolId: string; examId: string; classId: string; academicYearId: string }) {
  const entries = await tx
    .select({ scheduleId: examSubjectSchedules.id, mappingId: classSubjectMappings.id, isGradedOnly: subjectTypes.isGradedOnly, name: subjects.name })
    .from(examSubjectSchedules)
    .innerJoin(subjects, eq(subjects.id, examSubjectSchedules.subjectId))
    .innerJoin(classSubjectMappings, and(eq(classSubjectMappings.classId, examSubjectSchedules.classId), eq(classSubjectMappings.subjectId, examSubjectSchedules.subjectId), eq(classSubjectMappings.academicYearId, input.academicYearId)))
    .innerJoin(subjectTypes, eq(subjectTypes.id, classSubjectMappings.subjectTypeId))
    .where(and(eq(examSubjectSchedules.examId, input.examId), eq(examSubjectSchedules.classId, input.classId), eq(examSubjectSchedules.isTermGrade, true)));
  if (entries.length === 0) return;
  const before = await tx.select({ scheduleId: examComponents.scheduleId }).from(examComponents).where(inArray(examComponents.scheduleId, entries.map((e) => e.scheduleId)));
  const hadParts = new Set(before.map((b) => b.scheduleId));
  for (const e of entries) await syncTermEntry(tx, { scheduleId: e.scheduleId, organizationId: input.organizationId, schoolId: input.schoolId, mapping: { mappingId: e.mappingId, isGradedOnly: e.isGradedOnly } });
  const after = await tx.select({ scheduleId: examComponents.scheduleId }).from(examComponents).where(inArray(examComponents.scheduleId, entries.map((e) => e.scheduleId)));
  const hasParts = new Set(after.map((a) => a.scheduleId));
  const noMarks = entries.filter((e) => !hasParts.has(e.scheduleId));
  if (noMarks.length) throw refuse("BAD_REQUEST", `Set the full marks for ${noMarks.map((e) => e.name).join(", ")} on the class's subjects first.`);
  const fresh = entries.filter((e) => !hadParts.has(e.scheduleId));
  if (fresh.length) throw refuse("BAD_REQUEST", `${fresh.map((e) => e.name).join(", ")} ${fresh.length === 1 ? "has" : "have"} no marks typed yet.`);
}
