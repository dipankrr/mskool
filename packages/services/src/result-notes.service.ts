import type { DataScope } from "@repo/authz";
import type { SaveResultRemarksInput, SetAdjustmentInput } from "@repo/contracts";
import { db } from "@repo/db";
import { exams, resultAdjustments, resultHolds, resultRemarks, studentEnrollments } from "@repo/db/schema";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { requireSchoolId } from "./academic.service";
import type { DbLike } from "./exam-shared";
import { mulDivHalfUp } from "./exams-maths";
import { computeResult } from "./result-engine";
import { loadClassResults, type ResultTarget } from "./result-loader";
import { refuse } from "./service-error";

/**
 * PER-STUDENT NOTES ON A RESULT (ADR-079, rules page §5.4, §9, §9a): the
 * class teacher's remark, a hold (families see "Result withheld" until it is
 * released), and a manual adjustment with its reason. Each write is a fixed
 * number of queries for any number of students.
 */

type Table = typeof resultRemarks | typeof resultHolds | typeof resultAdjustments;

export const resultKeyOf = (t: ResultTarget) => ({
  resultKind: t.kind,
  examId: t.kind === "exam" ? t.examId : null,
  termId: t.kind === "term" ? t.termId : null,
});

function keyWhere(table: Table, academicYearId: string, t: ResultTarget) {
  return and(
    eq(table.academicYearId, academicYearId),
    eq(table.resultKind, t.kind),
    t.kind === "exam" ? eq(table.examId, t.examId) : isNull(table.examId),
    t.kind === "term" ? eq(table.termId, t.termId) : isNull(table.termId),
  );
}

async function assertEnrolled(exec: DbLike, schoolId: string, academicYearId: string, classId: string, studentIds: string[], sectionId?: string) {
  const rows = await exec
    .select({ studentId: studentEnrollments.studentId })
    .from(studentEnrollments)
    .where(and(eq(studentEnrollments.schoolId, schoolId), eq(studentEnrollments.academicYearId, academicYearId), eq(studentEnrollments.classId, classId), sectionId ? eq(studentEnrollments.sectionId, sectionId) : undefined, inArray(studentEnrollments.studentId, studentIds)));
  if (new Set(rows.map((r) => r.studentId)).size !== new Set(studentIds).size) throw refuse("BAD_REQUEST", "A student isn't in this class this year.");
}

export class ResultNotesService {
  /** Remarks and live holds for one result's students. Two queries; the result view reads this. */
  async forResult(exec: DbLike, schoolId: string, academicYearId: string, target: ResultTarget, studentIds: string[]) {
    if (studentIds.length === 0) return { remarks: new Map<string, string>(), holds: new Map<string, string>() };
    const [remarks, holds] = await Promise.all([
      exec
        .select({ studentId: resultRemarks.studentId, remark: resultRemarks.remark })
        .from(resultRemarks)
        .where(and(eq(resultRemarks.schoolId, schoolId), inArray(resultRemarks.studentId, studentIds), keyWhere(resultRemarks, academicYearId, target))),
      exec
        .select({ studentId: resultHolds.studentId, reason: resultHolds.reason })
        .from(resultHolds)
        .where(and(eq(resultHolds.schoolId, schoolId), inArray(resultHolds.studentId, studentIds), isNull(resultHolds.releasedAt), keyWhere(resultHolds, academicYearId, target))),
    ]);
    return { remarks: new Map(remarks.map((r) => [r.studentId, r.remark])), holds: new Map(holds.map((h) => [h.studentId, h.reason])) };
  }

  /** Many students' remarks in one call; null clears one. */
  async saveRemarks(scope: DataScope, userId: string, input: SaveResultRemarksInput) {
    const schoolId = requireSchoolId(scope);
    const last = [...new Map(input.remarks.map((r) => [r.studentId, r])).values()];
    return db.transaction(async (tx) => {
      await assertEnrolled(tx, schoolId, input.academicYearId, input.classId, last.map((r) => r.studentId), input.sectionId);
      const cleared = last.filter((r) => r.remark === null).map((r) => r.studentId);
      const kept = last.filter((r): r is { studentId: string; remark: string } => r.remark !== null);
      // Remarks are notes, not results: the students' old rows are replaced in two statements.
      await tx.delete(resultRemarks).where(and(eq(resultRemarks.schoolId, schoolId), inArray(resultRemarks.studentId, last.map((r) => r.studentId)), keyWhere(resultRemarks, input.academicYearId, input.target)));
      if (kept.length) {
        await tx.insert(resultRemarks).values(kept.map((r) => ({ organizationId: scope.organizationId, schoolId, studentId: r.studentId, academicYearId: input.academicYearId, ...resultKeyOf(input.target), remark: r.remark, createdBy: userId })));
      }
      return { saved: kept.length, cleared: cleared.length };
    });
  }

  async hold(scope: DataScope, userId: string, input: { academicYearId: string; classId: string; target: ResultTarget; studentIds: string[]; reason: string }) {
    const schoolId = requireSchoolId(scope);
    const ids = [...new Set(input.studentIds)];
    return db.transaction(async (tx) => {
      await assertEnrolled(tx, schoolId, input.academicYearId, input.classId, ids);
      const live = await tx
        .select({ studentId: resultHolds.studentId })
        .from(resultHolds)
        .where(and(eq(resultHolds.schoolId, schoolId), inArray(resultHolds.studentId, ids), isNull(resultHolds.releasedAt), keyWhere(resultHolds, input.academicYearId, input.target)));
      const already = new Set(live.map((l) => l.studentId));
      const fresh = ids.filter((id) => !already.has(id));
      if (fresh.length) {
        await tx.insert(resultHolds).values(fresh.map((studentId) => ({ organizationId: scope.organizationId, schoolId, studentId, academicYearId: input.academicYearId, ...resultKeyOf(input.target), reason: input.reason.trim(), heldBy: userId })));
      }
      return { held: fresh.length, alreadyHeld: already.size };
    });
  }

  async release(scope: DataScope, userId: string, input: { academicYearId: string; classId: string; target: ResultTarget; studentIds: string[] }) {
    const schoolId = requireSchoolId(scope);
    const rows = await db
      .update(resultHolds)
      .set({ releasedAt: new Date(), releasedBy: userId })
      .where(and(eq(resultHolds.schoolId, schoolId), inArray(resultHolds.studentId, [...new Set(input.studentIds)]), isNull(resultHolds.releasedAt), keyWhere(resultHolds, input.academicYearId, input.target)))
      .returning({ studentId: resultHolds.studentId });
    return { released: rows.length };
  }

  /** Replaces a student's adjustment on one subject of one result; null marks removes it. */
  async setAdjustment(scope: DataScope, userId: string, input: SetAdjustmentInput) {
    const schoolId = requireSchoolId(scope);
    return db.transaction(async (tx) => {
      await assertEnrolled(tx, schoolId, input.academicYearId, input.classId, [input.studentId]);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`adjust:${input.studentId}:${input.subjectId}`}, 0))`);
      if (input.target.kind === "exam") {
        const [exam] = await tx.select({ status: exams.status }).from(exams).where(and(eq(exams.id, input.target.examId), eq(exams.schoolId, schoolId)));
        if (exam?.status === "locked") throw refuse("CONFLICT", "This exam is locked. Unlock it to change its results.");
      }
      await tx
        .update(resultAdjustments)
        .set({ isActive: false })
        .where(
          and(
            eq(resultAdjustments.schoolId, schoolId),
            eq(resultAdjustments.studentId, input.studentId),
            eq(resultAdjustments.subjectId, input.subjectId),
            eq(resultAdjustments.isActive, true),
            keyWhere(resultAdjustments, input.academicYearId, input.target),
          ),
        );
      if (input.marks === null) return { active: false };
      if (Number(input.marks) === 0) throw refuse("BAD_REQUEST", "An adjustment of 0 changes nothing. Remove it instead.");
      await tx.insert(resultAdjustments).values({
        organizationId: scope.organizationId,
        schoolId,
        studentId: input.studentId,
        academicYearId: input.academicYearId,
        ...resultKeyOf(input.target),
        subjectId: input.subjectId,
        marks: input.marks,
        reason: input.reason.trim(),
        createdBy: userId,
      });
      // Read the result back with it: it must land between 0 and the subject's full marks.
      const facts = await loadClassResults(tx, { schoolId, academicYearId: input.academicYearId, classId: input.classId, target: input.target });
      facts.input.students = facts.input.students.filter((s) => s.studentId === input.studentId);
      const subject = computeResult(facts.input, facts.targetId)[0]?.subjects.find((s) => s.subjectId === input.subjectId);
      if (!subject || subject.percent === null) throw refuse("BAD_REQUEST", "This student has no marks in that subject here, so there is nothing to adjust.");
      const without = subject.percent - (subject.graceMarks > 0n && subject.fullMarks ? mulDivHalfUp(subject.graceMarks, 10000n, subject.fullMarks) : 0n);
      if (without > 10000n) throw refuse("BAD_REQUEST", "That is more than the subject's full marks. Add fewer marks.");
      if (without < 0n) throw refuse("BAD_REQUEST", "That takes the subject below 0. Take away fewer marks.");
      return { active: true };
    });
  }
}

export const resultNotesService = new ResultNotesService();
