import { db } from "@repo/db";
import { subjects, type assignments, type studentAssignments } from "@repo/db/schema";
import { eq, sql } from "drizzle-orm";
import { todayInIst } from "./enrollment-status";
import { notificationService, type EmitInput } from "./notify/notification.service";
import { fullName } from "./portal-child";

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

type DropFirst<T extends unknown[]> = T extends [unknown, ...infer R] ? R : never;
type Assignment = typeof assignments.$inferSelect;

/** "Maths: Chapter 4 sums", as a notification names a homework. */
export async function homeworkLabel(ex: Executor, a: Pick<Assignment, "subjectId" | "title">): Promise<string> {
  const [s] = await ex.select({ name: subjects.name }).from(subjects).where(eq(subjects.id, a.subjectId));
  return s ? `${s.name}: ${a.title}` : a.title;
}

/**
 * A family's question or handed-in work, as messages for the homework's
 * teachers. Only reads, so it can run beside other queries; sending is the
 * caller's last step (a failed send undoes whatever went out after it).
 */
export async function teacherNotices(
  ex: Executor,
  kind: "homework.question" | "homework.handed_in",
  actorId: string | null,
  a: Assignment,
  sa: Pick<typeof studentAssignments.$inferSelect, "id" | "sectionId">,
  child: { firstName: string; middleName: string | null; lastName: string },
  toClass = false,
): Promise<EmitInput[]> {
  const [teachers, label] = await Promise.all([homeworkTeachers(ex, [a.id]), homeworkLabel(ex, a)]);
  const to = (teachers.get(a.id) ?? []).filter((id) => id !== actorId);
  const pair = new URLSearchParams({ id: a.id, sectionId: sa.sectionId, subjectId: a.subjectId });
  const thread = new URLSearchParams({ id: a.id, studentAssignmentId: sa.id });
  const question = toClass ? `/homework/comments?id=${a.id}` : `/homework/thread?${thread.toString()}`;
  const params = {
    label,
    childName: fullName(child),
    saId: sa.id,
    link: kind === "homework.question" ? question : `/homework/${a.comesBack === "questions" ? "quiz" : "review"}?${pair.toString()}`,
  };
  return to.map((recipientUserId) => ({ kind, organizationId: a.organizationId, schoolId: a.schoolId, recipientUserId, sourceId: a.id, params }));
}

export async function tellTeachers(ex: Executor, ...what: DropFirst<Parameters<typeof teacherNotices>>): Promise<void> {
  await notificationService.emitMany(ex, await teacherNotices(ex, ...what));
}

/**
 * Who hears about a homework: whoever gave it, or, once they have left the
 * school, the teachers who have that class and subject now. Keyed by homework.
 */
export async function homeworkTeachers(ex: Executor, assignmentIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (assignmentIds.length === 0) return out;
  const today = todayInIst();
  const ids = sql.join([...new Set(assignmentIds)].map((id) => sql`${id}::uuid`), sql`, `);
  const rows = (await ex.execute(sql`
    WITH hw AS (
      SELECT a.id, a.created_by, a.subject_id, a.academic_year_id,
             EXISTS (SELECT 1 FROM staff s WHERE s.user_id = a.created_by AND s.organization_id = a.organization_id)
             AND NOT EXISTS (SELECT 1 FROM staff s WHERE s.user_id = a.created_by AND s.organization_id = a.organization_id AND s.status IN ('active', 'on_leave')) AS gone
      FROM assignments a WHERE a.id IN (${ids}))
    SELECT hw.id, hw.created_by AS user_id FROM hw WHERE NOT hw.gone AND hw.created_by IS NOT NULL
    UNION
    SELECT hw.id, s.user_id
    FROM hw
    JOIN assignment_targets t ON t.assignment_id = hw.id AND t.section_id IS NOT NULL
    JOIN section_teacher_assignments x ON x.section_id = t.section_id AND x.subject_id = hw.subject_id
      AND x.academic_year_id = hw.academic_year_id
      AND x.effective_from <= ${today}::date AND (x.effective_to IS NULL OR x.effective_to >= ${today}::date)
    JOIN staff s ON s.id = x.staff_id AND s.user_id IS NOT NULL AND s.status IN ('active', 'on_leave')
    WHERE hw.gone`)) as unknown as Iterable<{ id: string; user_id: string }>;
  for (const r of rows) out.set(r.id, [...(out.get(r.id) ?? []), r.user_id]);
  return out;
}
