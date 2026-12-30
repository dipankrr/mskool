import type { DataScope } from "@repo/authz";
import type { SaveMarksBatchInput, SaveMarksBatchOutput } from "@repo/contracts";
import { db } from "@repo/db";
import {
  classResultDefaults,
  classSubjectMappings,
  classSubjectResultSettings,
  examComponents,
  examSubjectSchedules,
  exams,
  gradingScaleBands,
  gradingScales,
  sections,
  studentComponentResults,
  studentEnrollments,
  subjectTypes,
} from "@repo/db/schema";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Tx } from "./exam-shared";
import { requireSchoolId } from "./academic.service";
import { ENROLLED_STATUSES } from "./enrollment-status";
import { toHundredths } from "./exams-maths";
import { refuse } from "./service-error";

/**
 * When marks can be typed. A published exam stays open for marks nobody typed
 * (a child added late); a mark already published only changes by a correction.
 */
export const MARKS_OPEN: readonly string[] = ["marks_entry", "under_verification", "published"];

/**
 * BATCH MARKS SAVE (ADR-079, rules page §13): the cells a teacher typed in
 * the last moment, in ONE call and a FIXED number of queries (about 6),
 * whatever the batch size. Same rules as the one-cell save: the paper, its
 * subject and section must match the gate pair; entry must be open; each
 * student must sit that section; verified, published and locked cells are
 * refused (corrections use the revision ledger, hard rule 7); a stale cell
 * (expectedUpdatedAt) is refused. A refused cell never blocks the others:
 * each comes back saved or with its reason, so the grid shows exactly what
 * reached the server.
 */
export class MarksBatchService {
  async saveBatch(scope: DataScope, userId: string, input: SaveMarksBatchInput): Promise<SaveMarksBatchOutput> {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      const [paper] = await tx
        .select({
          examId: examSubjectSchedules.examId,
          classId: examSubjectSchedules.classId,
          sectionId: examSubjectSchedules.sectionId,
          subjectId: examSubjectSchedules.subjectId,
          examStatus: exams.status,
          allowsNegativeMarking: exams.allowsNegativeMarking,
          academicYearId: exams.academicYearId,
          isGradedOnly: subjectTypes.isGradedOnly,
        })
        .from(examSubjectSchedules)
        .innerJoin(exams, eq(exams.id, examSubjectSchedules.examId))
        .leftJoin(classSubjectMappings, and(eq(classSubjectMappings.classId, examSubjectSchedules.classId), eq(classSubjectMappings.subjectId, examSubjectSchedules.subjectId), eq(classSubjectMappings.academicYearId, exams.academicYearId)))
        .leftJoin(subjectTypes, eq(subjectTypes.id, classSubjectMappings.subjectTypeId))
        .where(and(eq(examSubjectSchedules.id, input.scheduleId), eq(examSubjectSchedules.schoolId, schoolId)))
        // The exam can't be published or moved on while these marks are being saved.
        .for("share", { of: exams });
      if (!paper || paper.examId !== input.examId || paper.subjectId !== input.subjectId) throw refuse("NOT_FOUND", "That paper was not found.");
      if (paper.sectionId && paper.sectionId !== input.sectionId) throw refuse("NOT_FOUND", "That paper is not written by this section.");
      if (!MARKS_OPEN.includes(paper.examStatus)) throw refuse("CONFLICT", "Marks entry is not open for this exam.");

      const studentIds = [...new Set(input.cells.map((c) => c.studentId))];
      const componentIds = [...new Set(input.cells.map((c) => c.componentId))];
      const [section, components, enrolled, existing] = await Promise.all([
        paper.sectionId
          ? Promise.resolve([{ id: input.sectionId }])
          : tx.select({ id: sections.id }).from(sections).where(and(eq(sections.id, input.sectionId), eq(sections.classId, paper.classId), eq(sections.schoolId, schoolId))),
        tx.select({ id: examComponents.id, maxMarks: examComponents.maxMarks }).from(examComponents).where(eq(examComponents.scheduleId, input.scheduleId)),
        tx
          .select({ studentId: studentEnrollments.studentId, sectionId: studentEnrollments.sectionId, classId: studentEnrollments.classId })
          .from(studentEnrollments)
          .where(
            and(
              eq(studentEnrollments.schoolId, schoolId),
              eq(studentEnrollments.academicYearId, paper.academicYearId),
              inArray(studentEnrollments.studentId, studentIds),
              inArray(studentEnrollments.enrollmentStatus, [...ENROLLED_STATUSES]),
            ),
          )
          // Nor can a child change class under their mark.
          .for("share"),
        tx
          .select()
          .from(studentComponentResults)
          .where(and(eq(studentComponentResults.examId, input.examId), inArray(studentComponentResults.studentId, studentIds), inArray(studentComponentResults.componentId, componentIds)))
          .for("update"),
      ]);
      if (section.length === 0) throw refuse("NOT_FOUND", "That section is not in this class.");
      // A typed grade must be one on this subject's scale. Read only when a
      // grade is in the batch; null when the school has no scale to check by.
      const allowedGrades = input.cells.some((c) => c.grade?.trim())
        ? await gradeLabelsFor(tx, schoolId, paper.academicYearId, paper.classId, paper.subjectId)
        : null;

      const maxOf = new Map(components.map((c) => [c.id, toHundredths(c.maxMarks)]));
      const enrolment = new Map(enrolled.map((e) => [e.studentId, e]));
      const current = new Map(existing.map((r) => [`${r.studentId}|${r.componentId}`, r]));
      const failed: SaveMarksBatchOutput["failed"] = [];
      const rows: (typeof studentComponentResults.$inferInsert)[] = [];
      const now = new Date();

      // Last cell per (student, part) wins inside one batch.
      const cells = [...new Map(input.cells.map((c) => [`${c.studentId}|${c.componentId}`, c])).values()];
      for (const c of cells) {
        const fail = (reason: string) => failed.push({ studentId: c.studentId, componentId: c.componentId, reason });
        const e = enrolment.get(c.studentId);
        if (!maxOf.has(c.componentId)) { fail("That part isn't on this paper."); continue; }
        if (!e || e.classId !== paper.classId) { fail("This student isn't in this class this year."); continue; }
        if (e.sectionId !== input.sectionId && !(e.sectionId === null && paper.sectionId === null)) { fail("This student isn't in this section."); continue; }
        const was = current.get(`${c.studentId}|${c.componentId}`);
        if (was && ["verified", "published", "locked"].includes(was.resultStatus)) {
          fail(was.resultStatus === "verified" ? "This mark is checked. Uncheck it to change it." : "This result is published. Use a correction.");
          continue;
        }
        if (was && c.expectedUpdatedAt && was.updatedAt.getTime() !== new Date(c.expectedUpdatedAt).getTime()) {
          fail("Someone else changed this mark. Refresh and type it again.");
          continue;
        }
        const absent = c.isAbsent || c.isMedical;
        const marks = absent || c.isExempted ? null : c.marks ?? null;
        if (marks !== null) {
          const v = toHundredths(marks);
          if (v < 0n && !paper.allowsNegativeMarking) { fail("This exam doesn't allow negative marks."); continue; }
          if (v > maxOf.get(c.componentId)!) { fail("More than the full marks."); continue; }
        }
        let grade = absent || c.isExempted ? null : c.grade?.trim() || null;
        if (grade !== null && paper.isGradedOnly === false) { fail("This subject takes marks, not a grade."); continue; }
        if (grade !== null && allowedGrades) {
          const match = allowedGrades.find((g) => g.toUpperCase() === grade!.toUpperCase());
          if (!match) { fail(`That grade isn't on this subject's scale. Use one of: ${allowedGrades.join(", ")}.`); continue; }
          grade = match;
        }
        const hasValue = marks !== null || grade !== null || absent || c.isExempted;
        rows.push({
          organizationId: scope.organizationId,
          schoolId,
          studentId: c.studentId,
          examId: input.examId,
          scheduleId: input.scheduleId,
          componentId: c.componentId,
          marksObtained: marks,
          gradeObtained: grade,
          isAbsent: absent,
          isMedical: c.isMedical,
          isExempted: c.isExempted,
          exemptionType: c.isExempted ? (c.exemptionType ?? null) : null,
          exemptionNote: c.isExempted ? c.exemptionNote?.trim() || null : null,
          // A cell sent without a remark keeps the one already saved.
          remark: c.remark === undefined ? (was?.remark ?? null) : c.remark?.trim() || null,
          resultStatus: hasValue ? "entered" : "draft",
          enteredBy: userId,
          enteredAt: now,
        });
      }

      if (rows.length === 0) return { saved: [], failed };
      const ex = (col: string) => sql.raw(`excluded.${col}`);
      const saved = await tx
        .insert(studentComponentResults)
        .values(rows)
        .onConflictDoUpdate({
          target: [studentComponentResults.studentId, studentComponentResults.examId, studentComponentResults.componentId],
          set: {
            marksObtained: ex("marks_obtained"),
            gradeObtained: ex("grade_obtained"),
            isAbsent: ex("is_absent"),
            isMedical: ex("is_medical"),
            isExempted: ex("is_exempted"),
            exemptionType: ex("exemption_type"),
            exemptionNote: ex("exemption_note"),
            remark: ex("remark"),
            resultStatus: ex("result_status"),
            enteredBy: ex("entered_by"),
            enteredAt: ex("entered_at"),
            updatedAt: now,
          },
          // A cell checked or published between the read and the write stays as it is.
          setWhere: sql`${studentComponentResults.resultStatus} IN ('draft', 'entered')`,
        })
        .returning();
      const back = new Set(saved.map((r) => `${r.studentId}|${r.componentId}`));
      for (const r of rows) {
        if (!back.has(`${r.studentId}|${r.componentId}`)) failed.push({ studentId: r.studentId, componentId: r.componentId, reason: "This mark was checked or published just now. Refresh." });
      }
      return {
        saved: saved.map((r) => ({
          id: r.id,
          studentId: r.studentId,
          componentId: r.componentId,
          resultStatus: r.resultStatus,
          marksObtained: r.marksObtained,
          gradeObtained: r.gradeObtained,
          isAbsent: r.isAbsent,
          isExempted: r.isExempted,
          isMedical: r.isMedical,
          remark: r.remark,
          updatedAt: r.updatedAt,
        })),
        failed,
      };
    });
  }
}

export const marksBatchService = new MarksBatchService();

/**
 * The grade labels a subject may be typed with: the subject's own scale, else
 * the class's result default, else the school's, else the school's default
 * scale. Three queries in one wave. Null when there is no scale at all.
 */
export async function gradeLabelsFor(tx: Tx, schoolId: string, academicYearId: string, classId: string, subjectId: string): Promise<string[] | null> {
  const [own, defaults, scales] = await Promise.all([
    tx
      .select({ scaleId: classSubjectResultSettings.gradingScaleId })
      .from(classSubjectMappings)
      .innerJoin(classSubjectResultSettings, eq(classSubjectResultSettings.mappingId, classSubjectMappings.id))
      .where(and(eq(classSubjectMappings.schoolId, schoolId), eq(classSubjectMappings.academicYearId, academicYearId), eq(classSubjectMappings.classId, classId), eq(classSubjectMappings.subjectId, subjectId))),
    tx
      .select({ classId: classResultDefaults.classId, scaleId: classResultDefaults.gradingScaleId })
      .from(classResultDefaults)
      .where(and(eq(classResultDefaults.schoolId, schoolId), eq(classResultDefaults.academicYearId, academicYearId), or(eq(classResultDefaults.classId, classId), isNull(classResultDefaults.classId)))),
    tx
      .select({ scaleId: gradingScales.id, isDefault: gradingScales.isDefault, label: gradingScaleBands.gradeLabel })
      .from(gradingScales)
      .innerJoin(gradingScaleBands, eq(gradingScaleBands.gradingScaleId, gradingScales.id))
      .where(eq(gradingScales.schoolId, schoolId))
      .orderBy(gradingScaleBands.sequenceNumber),
  ]);
  const scaleId =
    own.find((o) => o.scaleId)?.scaleId ??
    defaults.find((d) => d.classId === classId)?.scaleId ??
    defaults.find((d) => d.classId === null)?.scaleId ??
    scales.find((s) => s.isDefault)?.scaleId ??
    null;
  if (!scaleId) return null;
  const labels = scales.filter((s) => s.scaleId === scaleId).map((s) => s.label);
  return labels.length ? [...new Set(labels)] : null;
}
