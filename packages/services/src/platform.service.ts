import type { DataScope } from "@repo/authz";
import type {
  PlatformModuleKey,
  PlatformOverview,
  PlatformSchool,
  PlatformSchoolDetail,
  PlatformSetup,
  SetupStatusOutput,
} from "@repo/contracts";
import { inLanes } from "@repo/contracts/in-lanes";
import { db } from "@repo/db";
import { feeAlerts, organizations, schools, setupStepSkips, user } from "@repo/db/schema";
import { and, asc, desc, eq, isNull, sql, type SQL } from "drizzle-orm";

import { ENROLLED_STATUSES, LEFT_STATUSES, todayInIst } from "./enrollment-status";
import { feesDashboardService } from "./fees-dashboard.service";
import { SETUP_TITLES, stuckOn } from "./platform-stuck";
import { setupService } from "./setup.service";

/**
 * THE PLATFORM OWNER'S DASHBOARD (ADR-135).
 *
 * The one service that reads across organizations on purpose, so it takes no
 * DataScope. Its only door is `platformProcedure`, which asks `isOwner` on
 * every call. It reads and never writes. Each figure is one grouped query over
 * all the schools; only setup is worked out a school at a time.
 */

/** Live Postgres gives the whole API few connections; a dashboard takes at most this many. */
const LANES = 3;
const MONTHS_SHOWN = 6;

const inIst = (column: SQL) => sql`((${column}) at time zone 'Asia/Kolkata')::date`;
/** In a class and section. By the section, not by the `studying` mark alone: a few children have one and are still marked admitted. */
const IN_CLASS = sql`(e.section_id is not null and e.enrollment_status in ('studying', 'admitted'))`;
const list = (values: readonly string[]) => sql.join(values.map((v) => sql`${v}`), sql`, `);
const rowsOf = async <T>(query: SQL) => (await db.execute(query)) as unknown as T[];
const isoOf = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString());

function monthsBack(today: string, many: number): string[] {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return Array.from({ length: many }, (_, i) => new Date(Date.UTC(y, m - many + i, 1)).toISOString().slice(0, 7));
}

const daysBefore = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/** The same counts the setup page shows. */
export function setupSummary(schoolId: string, status: Pick<SetupStatusOutput, "steps" | "done" | "total">): PlatformSetup {
  return {
    schoolId,
    done: status.done,
    total: status.total,
    skipped: status.steps.filter((s) => s.state === "skip").length,
    stuckOn: stuckOn(status.steps),
  };
}

/** One school, or every running one. Closed schools and organizations are left out. */
async function schoolRows(today: string, schoolId?: string): Promise<PlatformSchool[]> {
  const monthStart = `${today.slice(0, 7)}-01`;
  const mine = sql`(select s.id from schools s join organizations o on o.id = s.organization_id
    where s.is_active and o.is_active ${schoolId ? sql`and s.id = ${schoolId}` : sql``})`;

  const figures = new Map<string, Record<string, unknown>>();
  const add = (query: SQL) => async () => {
    for (const { school_id, ...rest } of await rowsOf<Record<string, unknown> & { school_id: string }>(query)) {
      figures.set(school_id, { ...figures.get(school_id), ...rest });
    }
  };

  const base: { id: string; organization_id: string; organization_name: string; name: string; city: string | null; phone: string | null; joined_on: string; session_name: string | null }[] = [];

  await inLanes(
    [
      async () => {
        base.push(
          ...(await rowsOf<(typeof base)[number]>(sql`
            select s.id, s.organization_id, o.name as organization_name, s.name, s.city, s.phone,
              ${inIst(sql`s.created_at`)}::text as joined_on,
              (select y.name from academic_years y where y.school_id = s.id and y.is_current limit 1) as session_name
            from schools s join organizations o on o.id = s.organization_id
            where s.id in ${mine}
            order by o.name, s.created_at`)),
        );
      },
      add(sql`
        select st.school_id, count(*) filter (where st.status = 'active')::int as active,
          count(*) filter (where ${inIst(sql`st.created_at`)} >= ${monthStart}::date)::int as added,
          max(st.created_at) as student_at
        from students st where st.school_id in ${mine} group by st.school_id`),
      add(sql`
        select e.school_id,
          count(*) filter (where ${IN_CLASS})::int as studying,
          count(*)::int as this_session,
          count(*) filter (where e.section_id is not null)::int as placed,
          count(distinct e.section_id) filter (where ${IN_CLASS})::int as sections
        from student_enrollments e
        join academic_years y on y.id = e.academic_year_id and y.is_current
        join students st on st.id = e.student_id and st.status = 'active'
        where e.school_id in ${mine} and e.enrollment_status in (${list(ENROLLED_STATUSES)})
        group by e.school_id`),
      add(sql`
        select e.school_id, count(*)::int as left_month from student_enrollments e
        where e.school_id in ${mine} and e.left_on >= ${monthStart}::date and e.enrollment_status in (${list(LEFT_STATUSES)})
        group by e.school_id`),
      add(sql`
        select d.school_id, count(distinct d.section_id)::int as marked from daily_attendance_status d
        where d.school_id in ${mine} and d.date = ${today}::date group by d.school_id`),
      // Marks are made close to their day, so the date index finds the newest without reading the year.
      add(sql`
        select d.school_id, max(d.updated_at) as attendance_at from daily_attendance_status d
        where d.school_id in ${mine} and d.date >= ${daysBefore(today, 45)}::date group by d.school_id`),
      add(sql`
        select c.school_id, min(c.day_type::text) as day_type from academic_calendar c
        join academic_years y on y.id = c.academic_year_id and y.is_current
        where c.school_id in ${mine} and c.date = ${today}::date group by c.school_id`),
      add(sql`
        select p.school_id, max(p.created_at) as payment_at from fee_payments p
        where p.school_id in ${mine} group by p.school_id`),
      add(sql`
        select m.school_id, sum(m.amount)::numeric(14,2)::text as month_total,
          coalesce(sum(m.amount) filter (where m.day = ${today}::date), 0)::numeric(14,2)::text as today_total
        from ${moneyIn(mine, monthStart)} m group by m.school_id`),
      add(sql`
        select a.school_id, count(*)::int as alerts from fee_alerts a
        where a.school_id in ${mine} and a.resolved_at is null group by a.school_id`),
      add(sql`
        select f.school_id, max(x.updated_at) as visit_at,
          count(distinct f.id) filter (where x.updated_at > now() - interval '7 days')::int as staff_week
        from staff f join session x on x.user_id = f.user_id
        where f.school_id in ${mine} group by f.school_id`),
      // Setting up leaves these behind. An organization's admin is on one school's staff
      // but sets up the others too, so a visit alone would miss it. By creation: the
      // nightly jobs touch some of these rows.
      add(sql`
        select w.school_id, max(w.at) as setup_at from (
          ${sql.join(["academic_years", "classes", "sections", "subjects", "fee_heads", "fee_structures", "exams", "notices", "staff"].map((t) => sql`select school_id, created_at as at from ${sql.identifier(t)}`), sql` union all `)}
          union all select school_id, updated_at from school_setup
        ) w join schools s on s.id = w.school_id
        -- What came with the school itself isn't the school at work.
        where w.school_id in ${mine} and w.at > s.created_at + interval '5 minutes' group by w.school_id`),
      add(sql`
        select st.school_id, count(distinct st.id)::int as families,
          count(distinct a.user_id) filter (where exists (
            select 1 from session x where x.user_id = a.user_id and x.updated_at > now() - interval '7 days'))::int as families_week
        from student_portal_access a join students st on st.id = a.student_id and st.status = 'active'
        where a.is_active and st.school_id in ${mine} group by st.school_id`),
    ],
    LANES,
    (job) => job(),
  );

  return base.map((s) => {
    const f = figures.get(s.id) ?? {};
    const num = (key: string) => Number(f[key] ?? 0);
    const seen = ["visit_at", "attendance_at", "payment_at", "student_at", "setup_at"]
      .map((key) => isoOf((f[key] as string | Date | null | undefined) ?? null))
      .filter((d) => d !== null);
    return {
      id: s.id,
      organizationId: s.organization_id,
      organizationName: s.organization_name,
      name: s.name,
      city: s.city,
      phone: s.phone,
      joinedOn: s.joined_on,
      sessionName: s.session_name,
      studying: num("studying"),
      active: num("active"),
      thisSession: num("this_session"),
      notInClass: Math.max(0, num("active") - num("placed")),
      addedThisMonth: num("added"),
      leftThisMonth: num("left_month"),
      sections: num("sections"),
      sectionsMarkedToday: num("marked"),
      dayType: (f.day_type as PlatformSchool["dayType"]) ?? null,
      collectedToday: (f.today_total as string) ?? "0.00",
      collectedThisMonth: (f.month_total as string) ?? "0.00",
      feeAlerts: num("alerts"),
      lastActiveAt: seen.sort().at(-1) ?? null,
      staffActiveWeek: num("staff_week"),
      familiesActiveWeek: num("families_week"),
      familiesJoined: num("families"),
    };
  });
}

/** Cleared fee money by day, less refunds on receipts that still count: what the school's own Fees page calls collected. */
function moneyIn(mine: SQL, from: string): SQL {
  return sql`(
    select p.school_id, p.payment_date as day, p.total_amount as amount from fee_payments p
    where p.school_id in ${mine} and p.payment_status = 'cleared' and p.payment_date >= ${from}::date
    union all
    select r.school_id, r.refund_date, -r.refund_amount from fee_refunds r
    join fee_payments p on p.id = r.original_payment_id and p.payment_status = 'cleared'
    where r.school_id in ${mine} and r.refund_date >= ${from}::date
  )`;
}

const RUNNING = sql`(select s.id from schools s join organizations o on o.id = s.organization_id where s.is_active and o.is_active)`;

export const platformService = {
  /** Read from the database each time, so taking the mark away works at once. */
  async isOwner(userId: string): Promise<boolean> {
    const [row] = await db.select({ owner: user.isSuperAdmin }).from(user).where(eq(user.id, userId));
    return row?.owner === true;
  },

  async overview(): Promise<PlatformOverview> {
    const today = todayInIst();
    const months = monthsBack(today, MONTHS_SHOWN);
    const from = `${months[0]}-01`;
    const rows = await schoolRows(today);
    const [cash, added, totals, [health]] = await Promise.all([
      rowsOf<{ month: string; amount: string }>(sql`
        select to_char(m.day, 'YYYY-MM') as month, sum(m.amount)::numeric(16,2)::text as amount
        from ${moneyIn(RUNNING, from)} m where m.day <= ${today}::date group by 1`),
      rowsOf<{ month: string; total: number }>(sql`
        select to_char(${inIst(sql`st.created_at`)}, 'YYYY-MM') as month, count(*)::int as total
        from students st where st.school_id in ${RUNNING} and ${inIst(sql`st.created_at`)} >= ${from}::date group by 1`),
      rowsOf<{ month: string; today: string }>(sql`
        select coalesce(sum(m.amount), 0)::numeric(16,2)::text as month,
          coalesce(sum(m.amount) filter (where m.day = ${today}::date), 0)::numeric(16,2)::text as today
        from ${moneyIn(RUNNING, `${today.slice(0, 7)}-01`)} m`),
      rowsOf<{ failed: number; bytes: string }>(sql`
        select (select count(*)::int from push_deliveries where status = 'failed' and created_at > now() - interval '7 days') as failed,
          pg_database_size(current_database())::text as bytes`),
    ]);
    const cashOf = new Map(cash.map((r) => [r.month, r.amount]));
    const addedOf = new Map(added.map((r) => [r.month, r.total]));
    return {
      today,
      schools: rows,
      collectedToday: totals[0]?.today ?? "0.00",
      collectedThisMonth: totals[0]?.month ?? "0.00",
      months: months.map((month) => ({ month, collected: cashOf.get(month) ?? "0.00", studentsAdded: addedOf.get(month) ?? 0 })),
      failedPushesWeek: health?.failed ?? 0,
      databaseBytes: Number(health?.bytes ?? 0),
    };
  },

  /** One school's setup, worked out exactly as its own setup page does. Null for a school that isn't running. */
  async setup(schoolId: string): Promise<PlatformSetup | null> {
    const scope = await scopeOf(schoolId);
    return scope && setupSummary(schoolId, await setupService.getStatus(scope));
  },

  async school(schoolId: string): Promise<PlatformSchoolDetail | null> {
    const scope = await scopeOf(schoolId);
    if (!scope) return null;
    const today = todayInIst();
    const from = daysBefore(today, 13);

    const [row] = await schoolRows(today, schoolId);
    if (!row) return null;
    const [status, [info], skips] = await Promise.all([
      setupService.getStatus(scope),
      db.select().from(schools).where(eq(schools.id, schoolId)),
      db.select({ step: setupStepSkips.step, reason: setupStepSkips.reason }).from(setupStepSkips).where(eq(setupStepSkips.schoolId, schoolId)),
    ]);
    const [used, classRows, marked] = await Promise.all([
      rowsOf<Record<PlatformModuleKey, string | Date | null>>(sql`
        select
          (select max(updated_at) from daily_attendance_status where school_id = ${schoolId}) as "attendance",
          (select max(created_at) from fee_payments where school_id = ${schoolId}) as "fees",
          (select max(updated_at) from student_component_results where school_id = ${schoolId}) as "exams",
          (select max(created_at) from assignments where school_id = ${schoolId}) as "homework",
          (select max(created_at) from notices where school_id = ${schoolId}) as "notices",
          (select max(updated_at) from timetables where school_id = ${schoolId}) as "timetable",
          (select max(date)::timestamptz from staff_attendance_marks where school_id = ${schoolId}) as "staffAttendance",
          (select max(created_at) from salary_payments where school_id = ${schoolId}) as "payroll",
          (select published_at from org_public_sites where organization_id = ${scope.organizationId} and is_active) as "website"`),
      rowsOf<{ id: string; name: string; studying: number; sections: number }>(sql`
        select c.id, c.name, count(*)::int as studying, count(distinct e.section_id)::int as sections
        from student_enrollments e
        join academic_years y on y.id = e.academic_year_id and y.is_current
        join students st on st.id = e.student_id and st.status = 'active'
        join classes c on c.id = e.class_id
        where e.school_id = ${schoolId} and ${IN_CLASS}
        group by c.id, c.name, c.numeric_order order by c.numeric_order, c.name`),
      rowsOf<{ date: string; marked: number; day_type: PlatformSchool["dayType"] }>(sql`
        select to_char(d.day, 'YYYY-MM-DD') as date,
          (select count(distinct a.section_id)::int from daily_attendance_status a where a.school_id = ${schoolId} and a.date = d.day::date) as marked,
          (select c.day_type::text from academic_calendar c join academic_years y on y.id = c.academic_year_id and y.is_current
            where c.school_id = ${schoolId} and c.date = d.day::date limit 1) as day_type
        from generate_series(${from}::date, ${today}::date, interval '1 day') as d(day) order by d.day`),
    ]);
    const [people, alerts, feeView] = await Promise.all([
      rowsOf<{ id: string; name: string; designation: string | null; seen: string | Date | null; has_login: boolean }>(sql`
        select f.id, trim(concat_ws(' ', f.first_name, f.last_name)) as name, f.designation,
          (select max(x.updated_at) from session x where x.user_id = f.user_id) as seen, f.user_id is not null as has_login
        from staff f where f.school_id = ${schoolId} and f.status in ('active', 'on_leave')
        order by seen desc nulls last, f.created_at`),
      db
        .select({ id: feeAlerts.id, message: feeAlerts.message, firstSeenAt: feeAlerts.firstSeenAt })
        .from(feeAlerts)
        .where(and(eq(feeAlerts.schoolId, schoolId), isNull(feeAlerts.resolvedAt)))
        .orderBy(desc(feeAlerts.lastSeenAt), asc(feeAlerts.id))
        .limit(10),
      status.session ? feesDashboardService.overview([scope], { academicYearId: status.session.id } as never, true) : null,
    ]);

    const reasons = new Map(skips.map((s) => [s.step, s.reason]));
    const lastUsed = used[0];
    return {
      school: row,
      address: [info?.addressLine1, info?.addressLine2, info?.city, info?.state, info?.pincode].filter(Boolean).join(", ") || null,
      email: info?.email ?? null,
      principalName: info?.principalName ?? null,
      setup: setupSummary(schoolId, status),
      steps: status.steps
        .filter((s) => !s.later)
        .map((s) => ({
          key: s.key,
          module: s.module,
          title: SETUP_TITLES.get(s.key) ?? s.key,
          state: s.state,
          fact: s.fact,
          waitsOn: s.waitsOn,
          optional: s.optional,
          skipReason: s.state === "skip" ? (reasons.get(s.key) ?? null) : null,
        })),
      modules: (["attendance", "fees", "exams", "homework", "notices", "timetable", "staffAttendance", "payroll", "website"] as const).map((key) => ({
        key,
        lastUsedAt: isoOf(lastUsed?.[key] ?? null),
      })),
      classes: classRows,
      attendance: marked.map((d) => ({ date: d.date, sectionsMarked: d.marked, dayType: d.day_type })),
      people: people.filter((p) => p.has_login).slice(0, 8).map((p) => ({ id: p.id, name: p.name, designation: p.designation, lastSeenAt: isoOf(p.seen) })),
      staffTotal: people.length,
      staffWithLogin: people.filter((p) => p.has_login).length,
      feeAlerts: alerts.map((a) => ({ ...a, firstSeenAt: a.firstSeenAt.toISOString() })),
      fees: feeView && { due: feeView.allTimeDue, studentsWithDue: feeView.studentsWithDue, studentsBilled: feeView.studentsBilled },
    };
  },
};

/** The tenancy filter for one school's own services, built from its row and never from the caller. */
async function scopeOf(schoolId: string): Promise<(DataScope & { schoolId: string }) | null> {
  const [row] = await db
    .select({ organizationId: schools.organizationId })
    .from(schools)
    .innerJoin(organizations, eq(organizations.id, schools.organizationId))
    .where(and(eq(schools.id, schoolId), eq(schools.isActive, true), eq(organizations.isActive, true)));
  return row ? { organizationId: row.organizationId, schoolId, classId: null, sectionId: null } : null;
}
