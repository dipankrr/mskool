import { and, eq, inArray } from "drizzle-orm";
import { classSubjectMappings, studentSubjectExceptions } from "@repo/db/schema";
import type { DbLike } from "./exam-shared";

/**
 * THE LOOKUP (ADR-079 §5): which subjects a student takes this year =
 * the class's subjects ± the student's exceptions. Compulsory subjects are
 * taken unless the student has "does not take"; optional (`isElective`)
 * subjects are taken only with "takes". Marks sheets, results, admit cards
 * and homework ask this, never the class subject list directly.
 */

export interface ClassSubjectRow {
  mappingId: string;
  subjectId: string;
  isElective: boolean;
}
export interface ExceptionRow {
  studentId: string;
  mappingId: string;
  takes: boolean;
}

/** Pure: the subject ids each student takes. */
export function subjectsTaken(
  classSubjects: readonly ClassSubjectRow[],
  studentIds: readonly string[],
  exceptions: readonly ExceptionRow[],
): Map<string, Set<string>> {
  const byStudent = new Map<string, Map<string, boolean>>();
  for (const e of exceptions) {
    let m = byStudent.get(e.studentId);
    if (!m) byStudent.set(e.studentId, (m = new Map()));
    m.set(e.mappingId, e.takes);
  }
  const out = new Map<string, Set<string>>();
  for (const studentId of studentIds) {
    const own = byStudent.get(studentId);
    const set = new Set<string>();
    for (const s of classSubjects) {
      const exception = own?.get(s.mappingId);
      const takes = exception ?? !s.isElective;
      if (takes) set.add(s.subjectId);
    }
    out.set(studentId, set);
  }
  return out;
}

/** Two queries, whatever the class size. */
export async function loadSubjectsTaken(
  exec: DbLike,
  input: { schoolId: string; classId: string; academicYearId: string; studentIds: readonly string[] },
): Promise<Map<string, Set<string>>> {
  const [classSubjects, exceptions] = await Promise.all([
    exec
      .select({ mappingId: classSubjectMappings.id, subjectId: classSubjectMappings.subjectId, isElective: classSubjectMappings.isElective })
      .from(classSubjectMappings)
      .where(
        and(
          eq(classSubjectMappings.schoolId, input.schoolId),
          eq(classSubjectMappings.classId, input.classId),
          eq(classSubjectMappings.academicYearId, input.academicYearId),
        ),
      ),
    input.studentIds.length === 0
      ? Promise.resolve([] as ExceptionRow[])
      : exec
          .select({ studentId: studentSubjectExceptions.studentId, mappingId: studentSubjectExceptions.mappingId, takes: studentSubjectExceptions.takes })
          .from(studentSubjectExceptions)
          .where(
            and(
              eq(studentSubjectExceptions.schoolId, input.schoolId),
              eq(studentSubjectExceptions.academicYearId, input.academicYearId),
              eq(studentSubjectExceptions.isActive, true),
              inArray(studentSubjectExceptions.studentId, [...input.studentIds]),
            ),
          ),
  ]);
  return subjectsTaken(classSubjects, input.studentIds, exceptions);
}
