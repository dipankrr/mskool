import { feeOldClasses, studentEnrollments } from "@repo/db/schema";
import type { db } from "@repo/db";
import { and, eq, isNotNull, isNull, sql, type SQL } from "drizzle-orm";

type Reader = Pick<typeof db, "select">;

/**
 * A class that is billing while its old payments are still being typed in
 * (ADR-113). What it owes isn't known yet, so until somebody presses Finished
 * its families see no amount, get no reminder and are charged no late fee.
 */
export async function isFeeHeld(exec: Reader, studentId: string, academicYearId: string): Promise<boolean> {
  const [row] = await exec
    .select({ classId: feeOldClasses.classId })
    .from(studentEnrollments)
    .innerJoin(
      feeOldClasses,
      and(
        eq(feeOldClasses.classId, studentEnrollments.classId),
        eq(feeOldClasses.academicYearId, studentEnrollments.academicYearId),
        isNotNull(feeOldClasses.startedAt),
        isNull(feeOldClasses.finishedAt),
      ),
    )
    .where(and(eq(studentEnrollments.studentId, studentId), eq(studentEnrollments.academicYearId, academicYearId)))
    .limit(1);
  return Boolean(row);
}

/** The same, for a query over many enrollments: true when that class is held. */
export const feeHeldSql = (classId: SQL | string, academicYearId: SQL | string): SQL<boolean> =>
  sql<boolean>`EXISTS (SELECT 1 FROM fee_old_classes h WHERE h.class_id = ${classId} AND h.academic_year_id = ${academicYearId}
    AND h.started_at IS NOT NULL AND h.finished_at IS NULL)`;
