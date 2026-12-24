import { db } from "@repo/db";
import {
  academicCalendar,
  academicYears,
  attendancePolicies,
  dailyAttendanceStatus,
  studentEnrollments,
  terms,
} from "@repo/db/schema";
import { and, eq, sql, type AnyColumn, type SQL } from "drizzle-orm";

import {
  WORKING_DAY_TYPES,
  attendancePercent,
  hasAttendanceMarks,
  countAttendance,
  countingStart,
  enrolledRanges,
  mskoolCoverage,
  schoolCountingStart,
  type AttendanceCounts,
  type MskoolCoverage,
  type AttendanceStatusValue,
  type DateRange,
} from "./attendance-counting";
import { todayInIst } from "./enrollment-status";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Accepts an open transaction or the root db. */
export type AttendanceExecutor = Tx | typeof db;

/** Everything the counting rules need for a set of students in one school year. */
export type CountingInputs = {
  workingDates: string[];
  lateCountsAsPresent: boolean;
  statusesByStudent: Map<string, { date: string; status: AttendanceStatusValue }[]>;
  rangesByStudent: Map<string, DateRange[]>;
  /**
   * The year's dates and its first day on mskool (ADR-087, null = the
   * session start); null when the year is not this school's.
   */
  year: { startDate: string; endDate: string; onMskoolFrom: string | null } | null;
  terms: { id: string; startDate: string; endDate: string }[];
};

type LoadedRow = {
  working: string[] | null;
  late: boolean | null;
  year: { startDate: string; endDate: string; onMskoolFrom: string | null } | null;
  terms: { id: string; startDate: string; endDate: string }[] | null;
  enrollments:
    | {
        studentId: string;
        enrollmentDate: string;
        leftOn: string | null;
        leavingHistory: { leftOn: string | null; rejoinedOn: string }[] | null;
      }[]
    | null;
  statuses: [string, string, AttendanceStatusValue][] | null;
  /** The first day this school marked anyone this session. */
  school_first_mark: string | null;
};

/**
 * ONE statement, whatever the number of students: the year's working days,
 * the school's late rule, the year and its terms, the students' enrolment
 * rows and their daily statuses (hard rule 5: never `attendance_records`).
 * One statement because each separate query inside a transaction costs a
 * full round trip to the database (about 0.2 s remote), and this read sits
 * on every attendance save. Every part is pinned to the school, the year
 * and the named students.
 */
export async function loadCountingInputs(
  exec: AttendanceExecutor,
  input: { schoolId: string; academicYearId: string; studentIds: readonly string[] },
): Promise<CountingInputs> {
  const studentIds = [...new Set(input.studentIds)];
  const ids = studentIds.length
    ? sql.join(
        studentIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )
    : sql`NULL::uuid`;
  const working = [...WORKING_DAY_TYPES].map((t) => sql`${t}`);

  const rows = (await exec.execute(sql`
    SELECT
      (SELECT json_agg(c.date ORDER BY c.date)
         FROM ${academicCalendar} c
        WHERE c.school_id = ${input.schoolId}
          AND c.academic_year_id = ${input.academicYearId}
          AND c.day_type::text IN (${sql.join(working, sql`, `)})) AS working,
      (SELECT p.late_counts_as_present
         FROM ${attendancePolicies} p
        WHERE p.school_id = ${input.schoolId}) AS late,
      (SELECT json_build_object('startDate', y.start_date, 'endDate', y.end_date,
                                'onMskoolFrom', CASE WHEN y.attendance_from_start THEN NULL ELSE y.on_mskool_from END)
         FROM ${academicYears} y
        WHERE y.id = ${input.academicYearId}
          AND y.school_id = ${input.schoolId}) AS year,
      (SELECT json_agg(json_build_object('id', t.id, 'startDate', t.start_date, 'endDate', t.end_date))
         FROM ${terms} t
        WHERE t.academic_year_id = ${input.academicYearId}
          AND t.school_id = ${input.schoolId}) AS terms,
      (SELECT json_agg(json_build_object(
                'studentId', e.student_id,
                'enrollmentDate', e.enrollment_date,
                'leftOn', e.left_on,
                'leavingHistory', e.leaving_history))
         FROM ${studentEnrollments} e
        WHERE e.school_id = ${input.schoolId}
          AND e.academic_year_id = ${input.academicYearId}
          AND e.student_id IN (${ids})) AS enrollments,
      (SELECT json_agg(json_build_array(d.student_id, d.date, d.status))
         FROM ${dailyAttendanceStatus} d
        WHERE d.school_id = ${input.schoolId}
          AND d.academic_year_id = ${input.academicYearId}
          AND d.student_id IN (${ids})) AS statuses,
      (SELECT min(d.date)::text
         FROM ${dailyAttendanceStatus} d
        WHERE d.school_id = ${input.schoolId}
          AND d.academic_year_id = ${input.academicYearId}) AS school_first_mark
  `)) as unknown as LoadedRow[];
  const row = rows[0];
  const enrollments = row?.enrollments ?? [];
  const statuses = (row?.statuses ?? []).map(([studentId, date, status]) => ({
    studentId,
    date,
    status,
  }));

  const statusesByStudent = new Map<string, { date: string; status: AttendanceStatusValue }[]>();
  for (const row of statuses) {
    const list = statusesByStudent.get(row.studentId) ?? [];
    list.push({ date: row.date, status: row.status as AttendanceStatusValue });
    statusesByStudent.set(row.studentId, list);
  }

  const spansByStudent = new Map<string, (typeof enrollments)[number][]>();
  for (const row of enrollments) {
    const list = spansByStudent.get(row.studentId) ?? [];
    list.push(row);
    spansByStudent.set(row.studentId, list);
  }

  // A school that starts using the app partway through its session (most
  // first schools do) has no marks for the months before. Counting from the
  // first day the SCHOOL marked anyone keeps those months out of every
  // child's working days, so an existing child is not shown at 15%. A school
  // that marked from the session's first day is unaffected; a section that
  // fell behind after the school started still shows its unmarked days.
  // A first day on mskool set on the session (ADR-087) replaces the first mark,
  // unless the school is marking the days before it too.
  const schoolStart = schoolCountingStart(row?.year?.onMskoolFrom ?? null, row?.school_first_mark ?? null);

  const rangesByStudent = new Map<string, DateRange[]>();
  for (const studentId of studentIds) {
    const marks = statusesByStudent.get(studentId) ?? [];
    let first: string | null = null;
    for (const m of marks) if (first == null || m.date < first) first = m.date;
    rangesByStudent.set(
      studentId,
      enrolledRanges(
        (spansByStudent.get(studentId) ?? []).map((s) => ({
          enrollmentDate: countingStart(s.enrollmentDate, schoolStart),
          leftOn: s.leftOn,
          leavingHistory: s.leavingHistory ?? [],
        })),
        first,
      ),
    );
  }

  return {
    workingDates: row?.working ?? [],
    lateCountsAsPresent: row?.late ?? true,
    statusesByStudent,
    rangesByStudent,
    year: row?.year ?? null,
    terms: row?.terms ?? [],
  };
}

export type AttendanceToDate = AttendanceCounts & { percentage: string };

/**
 * The "so far" figure (ADR-061): each student's counts over [from, to],
 * stopping at `asOf` (today in IST by default) and at the days they were on
 * the books. This is the number decisions read: term results, exam
 * eligibility, report cards and the family screens. With no `from`/`to`,
 * the whole school year.
 */
export async function attendanceToDate(
  exec: AttendanceExecutor,
  input: {
    schoolId: string;
    academicYearId: string;
    studentIds: readonly string[];
    from?: string;
    to?: string;
    asOf?: string;
  },
): Promise<Map<string, AttendanceToDate>> {
  const out = new Map<string, AttendanceToDate>();
  if (input.studentIds.length === 0) return out;

  const inputs = await loadCountingInputs(exec, input);
  // The year must be this school's; its dates are the default period.
  if (!inputs.year) return out;
  const from = input.from ?? inputs.year.startDate;
  const to = input.to ?? inputs.year.endDate;
  const asOf = input.asOf ?? todayInIst();
  for (const studentId of new Set(input.studentIds)) {
    const counts = countAttendance({
      workingDates: inputs.workingDates,
      statuses: inputs.statusesByStudent.get(studentId) ?? [],
      ranges: inputs.rangesByStudent.get(studentId) ?? [],
      from,
      to,
      asOf,
      lateCountsAsPresent: inputs.lateCountsAsPresent,
    });
    // Nothing marked in the period: no figure, as when no summary row existed.
    if (!hasAttendanceMarks(counts)) continue;
    out.set(studentId, {
      ...counts,
      percentage: attendancePercent(counts.daysAttended, counts.workingDays),
    });
  }
  return out;
}

/** How much of a period mskool saw, and from when (ADR-087). */
export type MskoolPeriodCoverage = {
  coverage: MskoolCoverage;
  /** The first day on mskool when the period is "partly" or "none"; null when "fully". */
  since: string | null;
};

/**
 * `mskoolCoverage` for a period of one school year (default: the whole
 * year), reading the year's first day on mskool. Null when the year is not
 * the named school's. A "none" period has no attendance figure: show "—",
 * never 0 / 0.
 */
export async function loadMskoolCoverage(
  exec: AttendanceExecutor,
  input: { schoolId: string; academicYearId: string; from?: string; to?: string },
): Promise<MskoolPeriodCoverage | null> {
  const [year] = await exec
    .select({
      startDate: academicYears.startDate,
      endDate: academicYears.endDate,
      onMskoolFrom: academicYears.onMskoolFrom,
      fromStart: academicYears.attendanceFromStart,
    })
    .from(academicYears)
    .where(and(eq(academicYears.id, input.academicYearId), eq(academicYears.schoolId, input.schoolId)));
  if (!year) return null;
  const from = year.fromStart ? null : year.onMskoolFrom;
  const coverage = mskoolCoverage(input.from ?? year.startDate, input.to ?? year.endDate, from);
  return { coverage, since: coverage === "fully" ? null : from };
}

/** What the SQL so-far figure needs about one school year, read once per request. */
export type AttendanceSoFarContext = {
  schoolId: string;
  academicYearId: string;
  /** The first counted day: the year's start. */
  from: string;
  /** The last counted day: the year's end, or `asOf` if that is earlier. */
  to: string;
  lateCountsAsPresent: boolean;
  /**
   * Where the school's count starts (rule 4, `schoolCountingStart`): the
   * session's first day on mskool when set, else the first day this school
   * marked anyone this session.
   */
  schoolStart: string | null;
};

/**
 * Reads the year, the school's late rule and where its count starts: everything
 * `attendancePercentSql` needs besides the student. Null when the year is not
 * the named school's.
 */
export async function loadAttendanceSoFarContext(
  exec: AttendanceExecutor,
  input: { schoolId: string; academicYearId: string; asOf?: string },
): Promise<AttendanceSoFarContext | null> {
  const rows = (await exec.execute(sql`
    SELECT
      y.start_date::text AS start_date,
      y.end_date::text AS end_date,
      (CASE WHEN y.attendance_from_start THEN NULL ELSE y.on_mskool_from END)::text AS on_mskool_from,
      (SELECT p.late_counts_as_present
         FROM ${attendancePolicies} p
        WHERE p.school_id = ${input.schoolId}) AS late,
      (SELECT min(d.date)::text
         FROM ${dailyAttendanceStatus} d
        WHERE d.school_id = ${input.schoolId}
          AND d.academic_year_id = ${input.academicYearId}) AS school_first_mark
    FROM ${academicYears} y
    WHERE y.id = ${input.academicYearId}
      AND y.school_id = ${input.schoolId}
  `)) as unknown as {
    start_date: string;
    end_date: string;
    on_mskool_from: string | null;
    late: boolean | null;
    school_first_mark: string | null;
  }[];
  const row = rows[0];
  if (!row) return null;
  const asOf = input.asOf ?? todayInIst();
  return {
    schoolId: input.schoolId,
    academicYearId: input.academicYearId,
    from: row.start_date,
    to: asOf < row.end_date ? asOf : row.end_date,
    lateCountsAsPresent: row.late ?? true,
    schoolStart: schoolCountingStart(row.on_mskool_from, row.school_first_mark),
  };
}

/**
 * The whole-year "so far" percentage of `attendanceToDate`, as one SQL
 * expression on a student id: a whole number, or NULL when nothing was marked.
 * For lists that must filter on the figure before they page (the Students
 * list's "attendance below"), where loading every student's days into memory
 * would not do.
 *
 * It is the SQL twin of `countAttendance` + `enrolledRanges` +
 * `countingStart`, and must keep their four rules:
 * - working days are the calendar's working days the student was on the
 *   books: from the later of their enrolment date and the school's start
 *   (`context.schoolStart`: the first day on mskool, else the school's first
 *   mark) - or their own first mark, if earlier - minus each [leftOn, rejoinedOn)
 *   gap in their leaving history, up to a current `leftOn`; with no enrolment
 *   row this year, from their first mark;
 * - only marks on a working day in the period count;
 * - late counts as attended when the school says so;
 * - "so far" stops at `context.to`.
 * The percentage is rounded to two places first, as `attendancePercent` does,
 * then to a whole number. The integration test pins it to `attendanceToDate`.
 */
export function attendancePercentSql(
  context: AttendanceSoFarContext,
  studentId: SQL | AnyColumn,
): SQL<number | null> {
  const working = [...WORKING_DAY_TYPES].map((t) => sql`${t}`);
  const workingTypes = sql.join(working, sql`, `);
  const attended = context.lateCountsAsPresent
    ? sql`d.status::text IN ('present', 'late')`
    : sql`d.status::text = 'present'`;
  const schoolFirst = context.schoolStart
    ? sql`${context.schoolStart}::date`
    : sql`NULL::date`;

  return sql<number | null>`(
    SELECT CASE WHEN m.marked > 0 THEN
             CASE WHEN wd.days > 0
                  THEN round(round(m.attended * 10000.0 / wd.days) / 100)::int
                  ELSE 0 END
           END
      FROM (
        SELECT
          count(*) FILTER (WHERE d.date BETWEEN ${context.from}::date AND ${context.to}::date
                             AND EXISTS (SELECT 1 FROM ${academicCalendar} c
                                          WHERE c.school_id = ${context.schoolId}
                                            AND c.academic_year_id = ${context.academicYearId}
                                            AND c.date = d.date
                                            AND c.day_type::text IN (${workingTypes}))) AS marked,
          count(*) FILTER (WHERE ${attended}
                             AND d.date BETWEEN ${context.from}::date AND ${context.to}::date
                             AND EXISTS (SELECT 1 FROM ${academicCalendar} c
                                          WHERE c.school_id = ${context.schoolId}
                                            AND c.academic_year_id = ${context.academicYearId}
                                            AND c.date = d.date
                                            AND c.day_type::text IN (${workingTypes}))) AS attended,
          min(d.date) AS first_mark
        FROM ${dailyAttendanceStatus} d
        WHERE d.student_id = ${studentId}
          AND d.school_id = ${context.schoolId}
          AND d.academic_year_id = ${context.academicYearId}
      ) m
      CROSS JOIN LATERAL (
        SELECT count(*) AS days
          FROM ${academicCalendar} c
         WHERE c.school_id = ${context.schoolId}
           AND c.academic_year_id = ${context.academicYearId}
           AND c.day_type::text IN (${workingTypes})
           AND c.date BETWEEN ${context.from}::date AND ${context.to}::date
           AND (
             EXISTS (
               SELECT 1 FROM ${studentEnrollments} e
                WHERE e.student_id = ${studentId}
                  AND e.school_id = ${context.schoolId}
                  AND e.academic_year_id = ${context.academicYearId}
                  AND c.date >= least(greatest(e.enrollment_date, ${schoolFirst}), m.first_mark)
                  AND (e.left_on IS NULL OR c.date < e.left_on)
                  AND NOT EXISTS (
                    SELECT 1 FROM jsonb_array_elements(coalesce(e.leaving_history, '[]'::jsonb)) g
                     WHERE g->>'leftOn' IS NOT NULL
                       AND c.date >= (g->>'leftOn')::date
                       AND c.date < (g->>'rejoinedOn')::date
                  )
             )
             OR (
               m.first_mark IS NOT NULL
               AND c.date >= m.first_mark
               AND NOT EXISTS (
                 SELECT 1 FROM ${studentEnrollments} e
                  WHERE e.student_id = ${studentId}
                    AND e.school_id = ${context.schoolId}
                    AND e.academic_year_id = ${context.academicYearId}
               )
             )
           )
      ) wd
  )`;
}

/**
 * Days marked this year so far and days the student came, as `{attended, marked}`
 * or NULL when nothing was marked. Marked days only, unlike
 * `attendancePercentSql`: it is what a parent can be told (ADR-102).
 */
export function attendanceDaysSql(
  context: AttendanceSoFarContext,
  studentId: SQL | AnyColumn,
): SQL<{ attended: number; marked: number } | null> {
  const attended = context.lateCountsAsPresent
    ? sql`d.status::text IN ('present', 'late')`
    : sql`d.status::text = 'present'`;
  return sql<{ attended: number; marked: number } | null>`(
    SELECT CASE WHEN count(*) > 0
                THEN json_build_object('attended', count(*) FILTER (WHERE ${attended}), 'marked', count(*)) END
      FROM ${dailyAttendanceStatus} d
     WHERE d.student_id = ${studentId}
       AND d.school_id = ${context.schoolId}
       AND d.academic_year_id = ${context.academicYearId}
       AND d.date BETWEEN ${context.from}::date AND ${context.to}::date
  )`;
}
