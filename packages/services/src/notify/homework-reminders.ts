import { getRedis } from "@repo/authz";
import { db } from "@repo/db";
import { sql, type SQL } from "drizzle-orm";
import { homeworkTeachers } from "../homework-teachers";
import { notificationService, type EmitInput } from "./notification.service";
import { DEFAULT_NIGHT, beforeNight, inNight, istDate, istInstant, type NightHours } from "./time";

/**
 * HOMEWORK'S OWN CLOCK (ADR-129), run on every minute tick. Unlike the daily
 * reminders, these follow each homework's due time, so each tick handles the
 * moments that fell since the last one:
 *
 *   homework.due_tomorrow  work sent in the app, and quizzes, still not sent:
 *                          6 pm the evening before, 3 hours before, 30 minutes
 *                          before. One that falls in the school's night hours
 *                          moves to an hour before them. One already past when
 *                          the homework was given is skipped.
 *   homework.due_count     to the teacher at the due time: 34 of 40 sent.
 *
 * Every event carries its moment in its key, so a lost Redis mark (or two
 * servers) still tells nobody twice.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const EVENING_BEFORE = 18 * 60;
/** After an outage, only this much is caught up: a reminder an hour late is noise. */
const CATCH_UP_MS = 15 * MIN;
const MARK = "notify:homework-clock";
const LEADS = [3 * HOUR, 30 * MIN];

const rowsOf = <T>(r: unknown) => [...(r as Iterable<T>)];
const instant = (d: Date) => sql`${d.toISOString()}::timestamptz`;

type School = { id: string; night_from: number; night_to: number };
type OpenRow = {
  sa_id: string; student_id: string; organization_id: string; school_id: string;
  title: string; subject: string; due_at: string | Date; given_at: string | Date;
};

/** Work not yet sent, due in any of these spans (after the first instant, up to the second). */
async function openWork(spans: { after: Date; upTo: Date; schools?: string[] }[]): Promise<OpenRow[]> {
  if (spans.length === 0) return [];
  const due = sql.join(
    spans.map((s) => {
      const at: SQL = sql`(sa.effective_due_at > ${instant(s.after)} AND sa.effective_due_at <= ${instant(s.upTo)})`;
      return s.schools
        ? sql`(${at} AND a.school_id IN (${sql.join(s.schools.map((id) => sql`${id}::uuid`), sql`, `)}))`
        : at;
    }),
    sql` OR `,
  );
  return rowsOf<OpenRow>(
    await db.execute(sql`
      SELECT sa.id AS sa_id, e.student_id, a.organization_id, a.school_id, a.title, sub.name AS subject,
             sa.effective_due_at AS due_at, greatest(a.published_at, sa.created_at) AS given_at
      FROM student_assignments sa
      JOIN assignments a ON a.id = sa.assignment_id AND a.status = 'published' AND a.comes_back IN ('sent', 'questions')
      JOIN student_enrollments e ON e.id = sa.student_enrollment_id AND e.enrollment_status IN ('admitted', 'studying')
      JOIN subjects sub ON sub.id = a.subject_id
      WHERE sa.status IN ('assigned', 'in_progress', 'redo') AND (${due})
      ORDER BY sa.effective_due_at, a.title`),
  );
}

/** The families to remind for the moments in (since, at]. */
export async function dueReminders(at: Date, since: Date): Promise<EmitInput[]> {
  const schools = rowsOf<School>(
    await db.execute(sql`SELECT id, notification_night_from AS night_from, notification_night_to AS night_to FROM schools WHERE is_active`),
  );
  const nightOf = new Map<string, NightHours>(schools.map((s) => [s.id, { from: s.night_from, to: s.night_to }]));
  const within = (t: Date) => t > since && t <= at;
  const today = istDate(at);

  // Fixed moments of the day, worked out once per distinct night setting.
  const byNight = new Map<string, { night: NightHours; ids: string[] }>();
  for (const s of schools) {
    const key = `${s.night_from}-${s.night_to}`;
    const g = byNight.get(key) ?? { night: { from: s.night_from, to: s.night_to }, ids: [] };
    g.ids.push(s.id);
    byNight.set(key, g);
  }
  type Found = { row: OpenRow; moment: Date };
  const found: Found[] = [];
  for (const { night, ids } of byNight.values()) {
    const plain = istInstant(today, EVENING_BEFORE);
    const evening = inNight(plain, night) ? beforeNight(plain, night) : plain;
    if (within(evening)) {
      const from = istInstant(istDate(new Date(evening.getTime() + 24 * HOUR)), 0);
      const list = await openWork([{ after: new Date(from.getTime() - 1), upTo: new Date(from.getTime() + 24 * HOUR - 1), schools: ids }]);
      found.push(...list.map((row) => ({ row, moment: evening })));
    }
    if (night.from !== night.to) {
      const start = istInstant(today, night.from);
      const lastCall = new Date(start.getTime() - HOUR);
      if (within(lastCall)) {
        const length = ((night.to - night.from + 1440) % 1440) * MIN;
        const spans = LEADS.map((lead) => ({
          after: new Date(start.getTime() + lead - 1),
          upTo: new Date(start.getTime() + length + lead - 1),
          schools: ids,
        }));
        found.push(...(await openWork(spans)).map((row) => ({ row, moment: lastCall })));
      }
    }
  }
  // Moments that follow the due time itself, unless they fall in the night (told above).
  const timed = await openWork(
    LEADS.map((lead) => ({ after: new Date(since.getTime() + lead), upTo: new Date(at.getTime() + lead) })),
  );
  for (const row of timed) {
    const due = new Date(row.due_at).getTime();
    for (const lead of LEADS) {
      const moment = new Date(due - lead);
      if (within(moment) && !inNight(moment, nightOf.get(row.school_id) ?? DEFAULT_NIGHT)) found.push({ row, moment });
    }
  }

  // One message per child and moment, however many homework it covers.
  type Entry = { studentId: string; saId: string; label: string };
  const events = new Map<string, EmitInput & { params: { entries: Entry[]; dueAt: string; moment: string } }>();
  for (const { row, moment } of found) {
    if (new Date(row.given_at) >= moment) continue;
    const key = `homework.due_tomorrow:${row.student_id}:${moment.getTime()}`;
    const dueAt = new Date(row.due_at).toISOString();
    const ev = events.get(key) ?? {
      kind: "homework.due_tomorrow",
      organizationId: row.organization_id,
      schoolId: row.school_id,
      studentId: row.student_id,
      params: { entries: [], dueAt, moment: moment.toISOString() },
      dedupeKey: key,
    };
    if (!ev.params.entries.some((e) => e.saId === row.sa_id)) {
      ev.params.entries.push({ studentId: row.student_id, saId: row.sa_id, label: `${row.subject}: ${row.title}` });
    }
    if (dueAt < ev.params.dueAt) ev.params.dueAt = dueAt;
    events.set(key, ev);
  }
  return [...events.values()];
}

/** The teachers whose homework fell due in (since, at]: how many sent it, per class. */
export async function dueCounts(at: Date, since: Date): Promise<EmitInput[]> {
  const list = rowsOf<{
    id: string; organization_id: string; school_id: string; subject_id: string; subject: string; title: string; comes_back: string;
    due_at: string | Date; section_id: string; section_name: string; class_name: string; total: number; sent: number; whole: number;
  }>(
    await db.execute(sql`
      WITH due AS (
        SELECT DISTINCT sa.assignment_id, sa.section_id, sa.effective_due_at
        FROM student_assignments sa
        WHERE sa.effective_due_at > ${instant(since)} AND sa.effective_due_at <= ${instant(at)})
      SELECT a.id, a.organization_id, a.school_id, a.subject_id, sub.name AS subject, a.title, a.comes_back::text AS comes_back,
             d.effective_due_at AS due_at, s.id AS section_id, s.name AS section_name, c.name AS class_name,
             count(*) FILTER (WHERE sa.effective_due_at = d.effective_due_at)::int AS total,
             count(*) FILTER (WHERE sa.effective_due_at = d.effective_due_at AND sa.status IN ('submitted', 'checked', 'redo'))::int AS sent,
             count(*)::int AS whole
      FROM due d
      JOIN assignments a ON a.id = d.assignment_id AND a.status IN ('published', 'closed') AND a.comes_back IN ('sent', 'questions')
      JOIN subjects sub ON sub.id = a.subject_id
      JOIN sections s ON s.id = d.section_id
      JOIN classes c ON c.id = s.class_id
      JOIN student_assignments sa ON sa.assignment_id = d.assignment_id AND sa.section_id = d.section_id
      JOIN student_enrollments e ON e.id = sa.student_enrollment_id AND e.enrollment_status IN ('admitted', 'studying')
      GROUP BY a.id, sub.name, d.effective_due_at, s.id, c.id
      ORDER BY c.numeric_order, s.name`),
  ).filter((r) => r.total * 2 > r.whole); // One child given extra time is not the class's deadline.
  if (list.length === 0) return [];

  const teachers = await homeworkTeachers(db, list.map((r) => r.id));
  type Line = { sourceId: string; label: string; link: string };
  type Tally = { base: (typeof list)[number]; places: string[]; sections: string[]; sent: number; total: number };
  // A homework's classes with the same due time are one line.
  const tallies = new Map<string, Tally>();
  for (const r of list) {
    const key = `${r.id}:${new Date(r.due_at).getTime()}`;
    const t = tallies.get(key) ?? { base: r, places: [], sections: [], sent: 0, total: 0 };
    t.places.push(placeLabel(r.class_name, r.section_name));
    t.sections.push(r.section_id);
    t.sent += r.sent;
    t.total += r.total;
    tallies.set(key, t);
  }
  const byTeacher = new Map<string, { ev: Omit<EmitInput, "params">; lines: Line[]; first: Tally }>();
  for (const t of tallies.values()) {
    const b = t.base;
    const due = new Date(b.due_at).getTime();
    const link =
      t.sections.length === 1
        ? `/homework/${b.comes_back === "questions" ? "quiz" : "review"}?${new URLSearchParams({ id: b.id, sectionId: t.sections[0]!, subjectId: b.subject_id })}`
        : `/homework/${b.id}`;
    for (const userId of teachers.get(b.id) ?? []) {
      const key = `homework.due_count:${userId}:${due}`;
      const g = byTeacher.get(key) ?? {
        ev: { kind: "homework.due_count", organizationId: b.organization_id, schoolId: b.school_id, recipientUserId: userId, dedupeKey: key },
        lines: [],
        first: t,
      };
      g.lines.push({ sourceId: b.id, label: `${b.subject} ${t.places.join(", ")}: ${t.sent}/${t.total}`, link });
      byTeacher.set(key, g);
    }
  }
  return [...byTeacher.values()].map(({ ev, lines, first }) => ({
    ...ev,
    params: {
      lines,
      where: `${first.base.subject} ${first.places.join(", ")}`,
      homework: first.base.title,
      sent: first.sent,
      total: first.total,
    },
  }));
}

/** "6A", or "Nursery Rose" when the class or section is a word. */
function placeLabel(className: string, sectionName: string): string {
  const cls = className.replace(/^class\s+/i, "").trim();
  return sectionName.length <= 2 && cls.length <= 4 ? `${cls}${sectionName}` : `${cls} ${sectionName}`;
}

/** Work due two days ago that the teacher has not finished checking: one message each, that day only. */
export async function uncheckedHomework(today: string): Promise<EmitInput[]> {
  const from = new Date(istInstant(today, 0).getTime() - 48 * HOUR);
  const list = rowsOf<{ id: string; organization_id: string; school_id: string; title: string; subject: string; waiting: number }>(
    await db.execute(sql`
      SELECT a.id, a.organization_id, a.school_id, a.title, sub.name AS subject, count(*)::int AS waiting
      FROM assignments a
      JOIN subjects sub ON sub.id = a.subject_id
      JOIN student_assignments sa ON sa.assignment_id = a.id
      JOIN student_enrollments e ON e.id = sa.student_enrollment_id AND e.enrollment_status IN ('admitted', 'studying')
      WHERE a.due_at >= ${instant(from)} AND a.due_at < ${instant(new Date(from.getTime() + 24 * HOUR))}
        AND a.status IN ('published', 'closed')
        AND ((a.comes_back = 'brought' AND sa.check_status IS NULL)
          OR (a.comes_back IN ('sent', 'questions') AND sa.status = 'submitted'))
      GROUP BY a.id, sub.name
      ORDER BY a.due_at, a.title`),
  );
  const teachers = await homeworkTeachers(db, list.map((r) => r.id));
  const events = new Map<string, EmitInput & { params: { lines: { sourceId: string; label: string; link: string; waiting: number }[] } }>();
  for (const r of list) {
    for (const userId of teachers.get(r.id) ?? []) {
      const key = `homework.unchecked:${userId}:${today}`;
      const ev = events.get(key) ?? {
        kind: "homework.unchecked",
        organizationId: r.organization_id,
        schoolId: r.school_id,
        recipientUserId: userId,
        params: { lines: [] },
        dedupeKey: key,
      };
      ev.params.lines.push({ sourceId: r.id, label: `${r.subject}: ${r.title}`, link: `/homework/${r.id}`, waiting: r.waiting });
      events.set(key, ev);
    }
  }
  return [...events.values()];
}

/** One tick of homework's clock: everything since the last tick, at most a quarter of an hour. */
export async function runHomeworkClock(at: Date = new Date()): Promise<string> {
  let since = new Date(at.getTime() - CATCH_UP_MS);
  try {
    const last = Number(await getRedis().get(MARK));
    if (last > since.getTime() && last <= at.getTime()) since = new Date(last);
  } catch {
    // Redis down: look back the full span; the keys keep it to one each.
  }
  const [families, teachers] = await Promise.all([dueReminders(at, since), dueCounts(at, since)]);
  const events = [...families, ...teachers];
  for (let i = 0; i < events.length; i += 500) await notificationService.emitMany(db, events.slice(i, i + 500));
  try {
    await getRedis().set(MARK, String(at.getTime()), "PX", CATCH_UP_MS);
  } catch {
    // The next tick looks back the full span instead.
  }
  return events.length ? `homework due ${families.length}, counts ${teachers.length}` : "";
}

