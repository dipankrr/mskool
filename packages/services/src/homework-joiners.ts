import type { db } from "@repo/db";
import { sql } from "drizzle-orm";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * A child who joins a class gets the homework that class still has open
 * (ADR-129): given to the whole class, and with time left to do it. Before
 * this, homework went only to the children in the class at the moment it was
 * given, so a new child saw an empty list for days.
 *
 * Their due time is the one most of the class has, so a date the teacher moved
 * for this class alone counts. Homework given to picked children stays theirs.
 * One already on their list (the same homework went to their old class too)
 * follows them, unless it has been checked. No notification: it is one trip,
 * and the family sees the list when they open the app.
 */
export async function giveOpenHomework(tx: Tx, joined: { id: string; sectionId: string }[]): Promise<void> {
  if (joined.length === 0) return;
  const pairs = sql.join(
    joined.map((j) => sql`(${j.id}::uuid, ${j.sectionId}::uuid)`),
    sql`, `,
  );
  await tx.execute(sql`
    INSERT INTO student_assignments
      (organization_id, school_id, assignment_id, student_enrollment_id, section_id, effective_due_at, effective_close_at)
    SELECT a.organization_id, a.school_id, a.id, j.enrollment_id, j.section_id, d.due_at, d.close_at
    FROM (VALUES ${pairs}) AS j(enrollment_id, section_id)
    JOIN assignment_targets t ON t.section_id = j.section_id AND t.target_type = 'section'
    JOIN assignments a ON a.id = t.assignment_id AND a.status = 'published'
    CROSS JOIN LATERAL (
      SELECT
        coalesce(mode() WITHIN GROUP (ORDER BY sa.effective_due_at), a.due_at) AS due_at,
        coalesce(mode() WITHIN GROUP (ORDER BY sa.effective_close_at), a.close_at) AS close_at
      FROM student_assignments sa
      WHERE sa.assignment_id = a.id AND sa.section_id = j.section_id
    ) d
    WHERE d.close_at > now()
      AND NOT EXISTS (
        SELECT 1 FROM assignment_targets s WHERE s.assignment_id = a.id AND s.target_type = 'student'
      )
    ON CONFLICT (assignment_id, student_enrollment_id) DO UPDATE
      SET section_id = excluded.section_id, updated_at = now()
      WHERE student_assignments.status <> 'checked'
        AND student_assignments.section_id <> excluded.section_id
  `);
}
