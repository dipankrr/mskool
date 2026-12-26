import { getRedis } from "@repo/authz";
import { db } from "@repo/db";
import { sql } from "drizzle-orm";
import { attendanceMarkersService } from "../attendance-markers.service";
import { feeHeldSql } from "../fees-hold";
import { loadTakers, sitsPaper } from "../subject-lookup";
import { notificationService, type EmitInput } from "./notification.service";

/**
 * TIMED REMINDERS, run from the minute tick (POST /api/cron/tick).
 *
 * Each reminder has an India-time window. The first tick inside the window
 * does the day's work; a Redis mark stops the next ticks from redoing it,
 * and every event carries a per-day key, so a lost mark (Redis down, two
 * servers) still notifies nobody twice.
 *
 *   attendance.not_marked  10:30  whoever marks a section that has no marks on a working day (ADR-105)
 *   student.birthday       08:00  the family of each child born on this day
 *   fees.due_soon          09:00  fees due in 3 days, not paid
 *   fees.overdue           09:00  fees due 7 days ago, still not paid (once)
 *   homework.due_tomorrow  18:00  app homework due tomorrow, not handed in
 *   exams.tomorrow         18:00  the family of each child with a paper tomorrow
 *   attendance.absent_run  12:00  class teacher, for a child absent three marked days in a row
 *   staff.role_ending      09:00  the person, three days before a time-limited role ends
 */

type Reminder = {
  name: string;
  /** Minutes after India midnight when the window opens and closes. */
  from: number;
  to: number;
  run: (today: string) => Promise<EmitInput[]>;
};

const IST_OFFSET_MS = 330 * 60_000;

function istNow(at: Date): { date: string; minute: number } {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  return { date: ist.toISOString().slice(0, 10), minute: ist.getUTCHours() * 60 + ist.getUTCMinutes() };
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const rows = <T>(r: unknown) => [...(r as Iterable<T>)];

async function notMarked(today: string): Promise<EmitInput[]> {
  const r = await db.execute(sql`
    SELECT s.id AS section_id, s.organization_id, s.school_id, c.name AS class_name, s.name AS section_name
    FROM sections s
    JOIN classes c ON c.id = s.class_id
    JOIN academic_years y ON y.id = s.academic_year_id AND y.is_current
    JOIN academic_calendar cal ON cal.school_id = s.school_id AND cal.academic_year_id = s.academic_year_id
      AND cal.date = ${today}::date AND cal.day_type IN ('working', 'half_day')
    WHERE s.status = 'active'
      AND EXISTS (SELECT 1 FROM student_enrollments e WHERE e.section_id = s.id
                  AND e.enrollment_status IN ('admitted', 'studying'))
      AND NOT EXISTS (SELECT 1 FROM daily_attendance_status d WHERE d.section_id = s.id AND d.date = ${today}::date)`);
  type Open = { section_id: string; organization_id: string; school_id: string; class_name: string; section_name: string };
  const bySchool = new Map<string, Open[]>();
  for (const x of rows<Open>(r)) bySchool.set(x.school_id, [...(bySchool.get(x.school_id) ?? []), x]);
  const out: EmitInput[] = [];
  for (const [schoolId, list] of bySchool) {
    const organizationId = list[0]!.organization_id;
    const users = await attendanceMarkersService.remindUsers({ organizationId, schoolId }, list.map((x) => x.section_id), today, false);
    for (const x of list) {
      for (const userId of users.get(x.section_id) ?? []) {
        out.push({
          kind: "attendance.not_marked",
          organizationId,
          schoolId,
          recipientUserId: userId,
          params: { sectionId: x.section_id, section: `${x.class_name} ${x.section_name}`, date: today },
          dedupeKey: `attendance.not_marked:${x.section_id}:${userId}:${today}`,
        });
      }
    }
  }
  return out;
}

async function birthdays(today: string): Promise<EmitInput[]> {
  const md = today.slice(5);
  const r = await db.execute(sql`
    SELECT DISTINCT st.id AS student_id, e.organization_id, e.school_id
    FROM students st
    JOIN student_enrollments e ON e.student_id = st.id AND e.enrollment_status IN ('admitted', 'studying')
    JOIN academic_years y ON y.id = e.academic_year_id AND y.is_current
    WHERE to_char(st.date_of_birth, 'MM-DD') = ${md}
       -- 29 February birthdays are wished on 28 February in other years.
       OR (${md} = '02-28' AND to_char(st.date_of_birth, 'MM-DD') = '02-29'
           AND NOT (extract(year FROM ${today}::date)::int % 4 = 0))`);
  return rows<{ student_id: string; organization_id: string; school_id: string }>(r).map((x) => ({
    kind: "student.birthday",
    organizationId: x.organization_id,
    schoolId: x.school_id,
    studentId: x.student_id,
    dedupeKey: `student.birthday:${x.student_id}:${today}`,
  }));
}

/**
 * One event per child and due date, however many fee lines fall due that day.
 * The dates are a range for "due soon": a school billing monthly makes a due on
 * the 1st, so one due on the 1st to the 3rd didn't exist three days before and
 * its family was never told. The key still keeps it to once per due date.
 */
async function feesDue(kind: "fees.due_soon" | "fees.overdue", from: string, to = from): Promise<EmitInput[]> {
  const r = await db.execute(sql`
    SELECT DISTINCT i.student_id, i.organization_id, i.school_id, i.due_date::text AS due_date
    FROM fee_installments i
    JOIN academic_years y ON y.id = i.academic_year_id AND y.is_current
    JOIN student_enrollments e ON e.student_id = i.student_id AND e.academic_year_id = i.academic_year_id
      AND e.enrollment_status IN ('admitted', 'studying')
    WHERE i.due_date BETWEEN ${from}::date AND ${to}::date
      AND i.payment_status IN ('unpaid', 'partial')
      AND i.balance_amount > 0
      AND NOT ${feeHeldSql(sql`e.class_id`, sql`e.academic_year_id`)}`);
  return rows<{ student_id: string; organization_id: string; school_id: string; due_date: string }>(r).map((x) => ({
    kind,
    organizationId: x.organization_id,
    schoolId: x.school_id,
    studentId: x.student_id,
    params: { dueDate: x.due_date },
    dedupeKey: `${kind}:${x.student_id}:${x.due_date}`,
  }));
}

async function homeworkDueTomorrow(today: string): Promise<EmitInput[]> {
  const tomorrow = addDays(today, 1);
  // India day bounds as instants.
  const from = new Date(new Date(`${tomorrow}T00:00:00Z`).getTime() - IST_OFFSET_MS).toISOString();
  const to = new Date(new Date(`${addDays(tomorrow, 1)}T00:00:00Z`).getTime() - IST_OFFSET_MS).toISOString();
  const r = await db.execute(sql`
    SELECT sa.id AS sa_id, e.student_id, a.organization_id, a.school_id, a.title
    FROM student_assignments sa
    JOIN assignments a ON a.id = sa.assignment_id AND a.status = 'published' AND a.comes_back IN ('sent', 'questions')
    JOIN student_enrollments e ON e.id = sa.student_enrollment_id AND e.enrollment_status IN ('admitted', 'studying')
    WHERE sa.status IN ('assigned', 'in_progress', 'redo')
      AND sa.effective_due_at >= ${from}::timestamptz AND sa.effective_due_at < ${to}::timestamptz
    ORDER BY a.title`);
  const byChild = new Map<string, EmitInput & { params: { entries: { studentId: string; saId: string; label: string }[] } }>();
  for (const x of rows<{ sa_id: string; student_id: string; organization_id: string; school_id: string; title: string }>(r)) {
    const ev =
      byChild.get(x.student_id) ??
      ({
        kind: "homework.due_tomorrow",
        organizationId: x.organization_id,
        schoolId: x.school_id,
        studentId: x.student_id,
        params: { entries: [] },
        dedupeKey: `homework.due_tomorrow:${x.student_id}:${today}`,
      } as EmitInput & { params: { entries: { studentId: string; saId: string; label: string }[] } });
    ev.params.entries.push({ studentId: x.student_id, saId: x.sa_id, label: x.title });
    byChild.set(x.student_id, ev);
  }
  return [...byChild.values()];
}

/** One event per child with papers tomorrow, naming the subjects (optional subjects respected). */
async function examsTomorrow(today: string): Promise<EmitInput[]> {
  const tomorrow = addDays(today, 1);
  const papers = rows<{
    exam_id: string; exam_name: string; organization_id: string; school_id: string; academic_year_id: string;
    class_id: string; section_id: string | null; subject_id: string; subject_name: string;
  }>(
    await db.execute(sql`
      SELECT p.exam_id, x.name AS exam_name, x.organization_id, x.school_id, x.academic_year_id,
             p.class_id, p.section_id, p.subject_id, sub.name AS subject_name
      FROM exam_subject_schedules p
      JOIN exams x ON x.id = p.exam_id AND x.status IN ('scheduled', 'ongoing')
      JOIN academic_years y ON y.id = x.academic_year_id AND y.is_current
      JOIN subjects sub ON sub.id = p.subject_id
      WHERE p.exam_date = ${tomorrow}::date AND p.is_term_grade = false
      ORDER BY sub.name`),
  );
  const byChild = new Map<string, EmitInput & { params: { subjects: string[]; label: string; examId: string } }>();
  const bySchoolYear = new Map<string, typeof papers>();
  for (const p of papers) {
    const k = `${p.school_id}|${p.academic_year_id}`;
    bySchoolYear.set(k, [...(bySchoolYear.get(k) ?? []), p]);
  }
  for (const [, list] of bySchoolYear) {
    const first = list[0]!;
    const takers = await loadTakers(db, { schoolId: first.school_id, academicYearId: first.academic_year_id, classIds: [...new Set(list.map((p) => p.class_id))] });
    for (const p of list) {
      for (const t of takers) {
        if (!sitsPaper(t, { classId: p.class_id, sectionId: p.section_id, subjectId: p.subject_id })) continue;
        const ev =
          byChild.get(t.studentId) ??
          ({
            kind: "exams.tomorrow",
            organizationId: p.organization_id,
            schoolId: p.school_id,
            studentId: t.studentId,
            params: { subjects: [], label: p.exam_name, examId: p.exam_id },
            dedupeKey: `exams.tomorrow:${t.studentId}:${tomorrow}`,
          } as EmitInput & { params: { subjects: string[]; label: string; examId: string } });
        if (!ev.params.subjects.includes(p.subject_name)) ev.params.subjects.push(p.subject_name);
        byChild.set(t.studentId, ev);
      }
    }
  }
  return [...byChild.values()];
}

/** Children absent on their last three marked days, told once: the day the run reaches three. */
async function absentRun(today: string): Promise<EmitInput[]> {
  const r = await db.execute(sql`
    SELECT d.student_id, d.section_id, d.organization_id, d.school_id, s.first_name, s.last_name, st.user_id
    FROM daily_attendance_status d
    JOIN students s ON s.id = d.student_id
    JOIN section_teacher_assignments t ON t.section_id = d.section_id AND t.role = 'class_teacher'
      AND t.effective_from <= ${today}::date AND (t.effective_to IS NULL OR t.effective_to >= ${today}::date)
    JOIN staff st ON st.id = t.staff_id AND st.user_id IS NOT NULL AND st.status = 'active'
    WHERE d.date = ${today}::date AND d.status = 'absent'
      AND (SELECT count(*) FROM (SELECT x.status FROM daily_attendance_status x
             WHERE x.student_id = d.student_id AND x.date <= ${today}::date ORDER BY x.date DESC LIMIT 3) q
           WHERE q.status = 'absent') = 3
      AND COALESCE((SELECT x.status::text FROM daily_attendance_status x
             WHERE x.student_id = d.student_id AND x.date < ${today}::date ORDER BY x.date DESC OFFSET 2 LIMIT 1), 'present') <> 'absent'`);
  return rows<{ student_id: string; section_id: string; organization_id: string; school_id: string; first_name: string; last_name: string | null; user_id: string }>(r).map((x) => ({
    kind: "attendance.absent_run",
    organizationId: x.organization_id,
    schoolId: x.school_id,
    studentId: x.student_id,
    recipientUserId: x.user_id,
    params: { student: `${x.first_name} ${x.last_name ?? ""}`.trim(), sectionId: x.section_id },
    dedupeKey: `attendance.absent_run:${x.student_id}:${x.user_id}:${today}`,
  }));
}

const ROLE_NAMES: Record<string, string> = {
  org_admin: "admin",
  principal: "principal",
  class_teacher: "class teacher",
  subject_teacher: "teacher",
  vice_principal: "vice principal",
  staff_coordinator: "staff coordinator",
};

/** Roles given until a date, ending in three days. */
async function roleEnding(today: string): Promise<EmitInput[]> {
  const day = addDays(today, 3);
  const from = new Date(new Date(`${day}T00:00:00Z`).getTime() - IST_OFFSET_MS).toISOString();
  const to = new Date(new Date(`${addDays(day, 1)}T00:00:00Z`).getTime() - IST_OFFSET_MS).toISOString();
  const r = await db.execute(sql`
    SELECT r.id, r.user_id, r.organization_id, r.role_type::text AS role_type,
           CASE WHEN r.scope_type = 'school' THEN r.scope_id END AS school_id
    FROM role_assignments r
    WHERE r.revoked_at IS NULL AND r.expires_at >= ${from}::timestamptz AND r.expires_at < ${to}::timestamptz`);
  return rows<{ id: string; user_id: string; organization_id: string; role_type: string; school_id: string | null }>(r).map((x) => ({
    kind: "staff.role_ending",
    organizationId: x.organization_id,
    schoolId: x.school_id,
    recipientUserId: x.user_id,
    params: { role: ROLE_NAMES[x.role_type] ?? x.role_type.replace(/_/g, " "), date: day },
    dedupeKey: `staff.role_ending:${x.id}:${day}`,
  }));
}

export const REMINDERS: Reminder[] = [
  { name: "student.birthday", from: 8 * 60, to: 12 * 60, run: birthdays },
  { name: "fees.due_soon", from: 9 * 60, to: 13 * 60, run: (today) => feesDue("fees.due_soon", today, addDays(today, 3)) },
  { name: "fees.overdue", from: 9 * 60, to: 13 * 60, run: (today) => feesDue("fees.overdue", addDays(today, -7)) },
  { name: "attendance.not_marked", from: 10 * 60 + 30, to: 13 * 60, run: notMarked },
  { name: "homework.due_tomorrow", from: 18 * 60, to: 21 * 60, run: homeworkDueTomorrow },
  { name: "exams.tomorrow", from: 18 * 60, to: 21 * 60, run: examsTomorrow },
  { name: "attendance.absent_run", from: 12 * 60, to: 15 * 60, run: absentRun },
  { name: "staff.role_ending", from: 9 * 60, to: 13 * 60, run: roleEnding },
];

const DAY_MS = 26 * 3600_000;

/**
 * Runs every reminder whose window is open and has not run today. Never
 * throws: one failing reminder does not stop the others.
 */
export async function runReminders(at: Date = new Date(), list: Reminder[] = REMINDERS): Promise<string> {
  const { date, minute } = istNow(at);
  const done: string[] = [];
  for (const rem of list) {
    if (minute < rem.from || minute >= rem.to) continue;
    const mark = `notify:reminder:${rem.name}:${date}`;
    try {
      let fresh = true;
      try {
        fresh = (await getRedis().set(mark, "1", "PX", DAY_MS, "NX")) === "OK";
      } catch {
        // Redis down: run anyway; the per-day keys keep it to one each.
      }
      if (!fresh) continue;
      const events = await rem.run(date);
      for (let i = 0; i < events.length; i += 500) await notificationService.emitMany(db, events.slice(i, i + 500));
      done.push(`${rem.name} ${events.length}`);
    } catch (err) {
      console.error(`[reminders] ${rem.name} failed:`, err);
      try {
        await getRedis().del(mark);
      } catch {
        /* the next tick retries once Redis is back */
      }
      done.push(`${rem.name} failed`);
    }
  }
  return done.join(", ");
}
