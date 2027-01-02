import { db } from "@repo/db";
import { examSubjectSchedules, exams } from "@repo/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import { refuse } from "./service-error";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** While an exam is in one of these, its papers can still be taken off it. */
const PAPERS_CAN_CHANGE = ["draft", "scheduled", "ongoing"] as const;

/**
 * A class or section with papers in a coming exam can't be retired: the exam
 * would keep papers nobody sits. Later on the papers hold marks and stay as the
 * record, so they don't stop it.
 */
export async function assertPapersGone(tx: Tx, of: { classId: string } | { sectionId: string }, what: "class" | "section") {
  const [paper] = await tx
    .select({ name: exams.name })
    .from(examSubjectSchedules)
    .innerJoin(exams, eq(exams.id, examSubjectSchedules.examId))
    .where(
      and(
        "classId" in of
          ? eq(examSubjectSchedules.classId, of.classId)
          : eq(examSubjectSchedules.sectionId, of.sectionId),
        inArray(exams.status, [...PAPERS_CAN_CHANGE]),
      ),
    )
    .limit(1);
  if (paper) {
    throw refuse("CONFLICT", `${paper.name} has papers for this ${what}. Take the ${what} off that exam first.`);
  }
}
