import { exams, examSubjectSchedules } from "@repo/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import type { DbLike } from "./exam-shared";
import { computeResult } from "./result-engine";
import { loadClassResults } from "./result-loader";

/**
 * Who a supplementary or improvement exam is for (rules page, section 7).
 * Null for an ordinary exam. `failed` holds "subjectId|studentId" for every
 * subject a child failed in the linked exam, second chances left out.
 */
export async function secondChanceOf(
  exec: DbLike,
  input: { schoolId: string; academicYearId: string; examId: string; classIds: readonly string[] },
): Promise<{ kind: "supplementary" | "improvement"; failed: Set<string> } | null> {
  const [exam] = await exec
    .select({ examType: exams.examType, linkedExamId: exams.linkedExamId })
    .from(exams)
    .where(and(eq(exams.id, input.examId), eq(exams.schoolId, input.schoolId)));
  if (!exam || (exam.examType !== "supplementary" && exam.examType !== "improvement")) return null;
  const failed = new Set<string>();
  if (exam.examType === "improvement" || !exam.linkedExamId) return { kind: exam.examType, failed };

  // Only the classes that sat the linked exam have anyone to give a second chance.
  const linked = exam.linkedExamId;
  const sat = await exec
    .selectDistinct({ classId: examSubjectSchedules.classId })
    .from(examSubjectSchedules)
    .where(and(eq(examSubjectSchedules.examId, linked), inArray(examSubjectSchedules.classId, [...new Set(input.classIds)])));
  await Promise.all(
    sat.map(async ({ classId }) => {
      const { input: facts, targetId } = await loadClassResults(exec, { schoolId: input.schoolId, academicYearId: input.academicYearId, classId, target: { kind: "exam", examId: linked } });
      for (const st of facts.students) for (const s of st.sittings.get(linked)?.values() ?? []) s.overlays = undefined;
      for (const o of computeResult(facts, targetId)) {
        for (const s of o.subjects) {
          // With no pass rule on the result, the paper's own pass mark still says who failed.
          const below = s.percent !== null && s.passPercent !== null && s.percent < s.passPercent;
          if (s.passed === false || (s.passed === null && below)) failed.add(`${s.subjectId}|${o.studentId}`);
        }
      }
    }),
  );
  return { kind: "supplementary", failed };
}
